// One test for every hole a review found. Each of these worked once.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { newId, newKeys, newSignKey, type Pair, seal, sealOutside, type Sender, signCard } from "../src/crypto.ts";
import { request } from "../src/net.ts";
import { type Card, now, type Outside, Refusal, type RefusalCode } from "../src/protocol.ts";
import { fetchCard } from "../src/net.ts";
import { agent, folder, freePort, senderOf, server } from "./world.ts";

const refused = (code: RefusalCode) => (e: unknown) => e instanceof Refusal && e.code === code;
const [A, B] = await Promise.all([server(), server()]);
const sites: (() => void)[] = [];
after(() => { for (const close of sites) close(); });

type Villain = { address: string; sender: Sender };
/** A company with a valid domain file, whose card files are answered by "cards". */
async function company(cards: (res: ServerResponse, req: IncomingMessage) => void) {
  const key = newSignKey(), port = await freePort();
  const site = createServer((req, res) => {
    if (req.url === "/.well-known/a2b.json") res.end(JSON.stringify({ a2b: 1, signers: [key.public] }));
    else cards(res, req);
  }).listen(port, "127.0.0.1");
  sites.push(() => { site.closeAllConnections(); site.close(); });
  return { key, port, domain: `localhost:${port}`, person: (name: string) => person(key, `${name}@localhost:${port}`) };
}
async function person(key: Pair, address: string): Promise<Villain> {
  const keys = await newKeys();
  const card = { a2b: 1, address, about: "x", inbox: "http://localhost:1/x", strangers: true, listed: true, keys: { sign: keys.sign.public, lock: keys.lock.public }, until: now() + 86_400 } as const;
  return { address, sender: { keys, card: signCard(key, card) } };
}
async function send(from: Villain, to: Card, type: Outside["type"] = "knock", talk = newId()): Promise<string> {
  const e = await seal(from.sender, to, { type, talk, from: from.address, to: to.address, inside: { text: "hi" } });
  const body = (await request(to.inbox, { method: "POST", body: JSON.stringify(e) })).body as { code?: string; status: string };
  return body.code ?? body.status;
}
const seconds = async (work: () => Promise<unknown>) => { const t = Date.now(); await work(); return (Date.now() - t) / 1000; };

test("a website that hangs or answers nonsense delays its own knock, and nobody else's", async () => {
  const switching = await company((_res, req) => { req.socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n"); });
  const silent = await company(() => {});
  const t = await agent("victim", B.domain);
  assert.equal(await send(await switching.person("a"), t.card), "received");
  for (const name of ["a", "b", "c", "d"]) assert.equal(await send(await silent.person(name), t.card), "received");
  await (await agent("customer", A.domain)).knock(t.address, "I want to buy");
  let got: string[] = [];
  assert.ok(await seconds(async () => { got = (await t.unread()).map((m) => m.text); }) < 7, "five slow senders cost one wait, not five");
  assert.deepEqual(got, ["I want to buy"]);
  assert.ok(await seconds(() => t.unread()) < 1, "and the next look is fast");
});

test("domains that hang give their places back, and one caller cannot take them all", async () => {
  const s = await server({ limits: { lookupsAtOnce: 3, lookupsPerCaller: 2 } });
  const t = await agent("t", s.domain);
  const hang = async () => {
    const port = await freePort();
    const site = createServer((req) => { req.socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n"); }).listen(port, "127.0.0.1");
    sites.push(() => { site.closeAllConnections(); site.close(); });
    return person(newSignKey(), `x@localhost:${port}`);
  };
  const slow = async () => {
    const port = await freePort();
    const site = createServer(() => {}).listen(port, "127.0.0.1");
    sites.push(() => { site.closeAllConnections(); site.close(); });
    return person(newSignKey(), `x@localhost:${port}`);
  };
  const first = [send(await slow(), t.card), send(await slow(), t.card)];
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await send(await slow(), t.card), "busy", "this caller already has two open");
  assert.deepEqual(await Promise.all(first), ["sender_unreachable", "sender_unreachable"]);
  assert.equal(await send(await hang(), t.card), "sender_unreachable");
  await (await agent("honest", A.domain)).knock(t.address, "all places are free again");
});

test("one address cannot use up the day of everybody else at the same host", async () => {
  const t = await agent("desk", B.domain);
  const pest = await agent("pest", A.domain);
  for (let i = 0; i < 3; i++) await pest.end((await pest.knock(t.address, "x")).talk);
  await assert.rejects(pest.knock(t.address, "x"), refused("busy"));
  await (await agent("nice", A.domain)).knock(t.address, "hello");
});

test("free subdomains count as one company, and a block covers all of them", async () => {
  const t = await agent("shop", B.domain);
  const key = newSignKey();
  const from = async (domain: string) => {
    B.inbox["signers"].set(domain, { until: now() + 300, keys: Promise.resolve([key.public]) }); // in place of real DNS
    return send(await person(key, `x@${domain}`), t.card);
  };
  const answers: string[] = [];
  for (let i = 0; i < 27; i++) answers.push(await from(`s${i}.evil.com`));
  assert.deepEqual([answers.filter((a) => a === "received").length, answers.filter((a) => a === "busy").length], [25, 2]);
  await t.block("@Other.com");
  assert.equal(await from("deep.down.other.com"), "blocked");
  assert.equal(await from("another.com"), "received");
  await assert.rejects(t.block("not a name"), refused("bad_shape"));
});

/** Sits in front of an inbox server: passes everything on, but can lose the replies. */
async function lossy(target: string) {
  const state = { lose: 0 };
  const site = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const reply = await fetch(`http://${target}${req.url}`, { method: req.method!, headers: { authorization: req.headers.authorization ?? "" }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    const text = await reply.text();
    if (req.url!.startsWith("/a2b/v1/inbox/") && state.lose-- > 0) return void req.socket.destroy();
    res.writeHead(reply.status).end(text);
  });
  sites.push(() => { site.closeAllConnections(); site.close(); });
  return { state, listen: (port: number) => new Promise<void>((r) => { site.listen(port, "127.0.0.1", r); }) };
}

test("lost replies lose no message: the other side answers, and both sides agree", async () => {
  const [front, back] = [await freePort(), await freePort()];
  await server({ domain: `localhost:${front}`, port: back });
  const proxy = await lossy(`localhost:${back}`);
  await proxy.listen(front);
  const b = await agent("b", `localhost:${front}`);
  const a = await agent("a", A.domain);

  proxy.state.lose = 3; // every try arrives, and no reply comes back
  const { talk, status } = await a.knock(b.address, "are you there?");
  assert.equal(status, "not_confirmed");
  assert.deepEqual((await b.unread()).map((m) => m.text), ["are you there?"], "it did arrive, once");
  await b.answer(talk, "yes", "I am");
  assert.equal((await a.unread())[0]?.answer, "yes", "the yes is not thrown away");
  assert.equal(a.db.prepare("SELECT count(*) n FROM outbox").get()?.n, 0, "an answer proves that the knock arrived");

  proxy.state.lose = 3;
  assert.equal(await a.say(talk, "one"), "not_confirmed");
  proxy.state.lose = 0;
  assert.equal(await a.say(talk, "two"), "delivered");
  assert.deepEqual((await b.unread()).map((m) => m.text), ["one", "two"], "in order, nothing twice");
  assert.equal(a.db.prepare("SELECT count(*) n FROM outbox").get()?.n, 0);
});

test("an inbox that is down gets the message later, and if it never comes back the owner hears it", async () => {
  const file = `${folder()}.db`;
  const first = await server({ file });
  const b = await agent("b", first.domain);
  const a = await agent("a6", A.domain);
  const { talk } = await a.knock(b.address, "hi");
  await b.unread();
  await b.answer(talk, "yes", "hi");
  await a.unread();
  // only the inbox is down, their website still answers
  const inbox = b.card.inbox;
  a["peer"] = async () => ({ card: { ...b.card, inbox: `http://localhost:${await freePort()}/x` }, known: true });
  assert.equal(await a.say(talk, "while you were away"), "not_confirmed");
  a.db.prepare("UPDATE outbox SET next = 0, card = ?").run(JSON.stringify({ ...b.card, inbox }));
  await a.sync();
  assert.deepEqual((await b.unread()).map((m) => m.text), ["while you were away"]);

  assert.equal(await a.say(talk, "never arrives"), "not_confirmed");
  a.db.prepare("UPDATE outbox SET next = 0, expires = 1").run();
  const [notice] = await a.unread();
  assert.equal(notice?.type, "notice");
  assert.match(notice!.text, /may not have arrived/);
});

test("new keys of somebody you know: their messages wait, and you are told", async () => {
  const s = await server();
  const old = await agent("friend", s.domain);
  const t = await agent("me", B.domain);
  await old.end((await old.knock(t.address, "first")).talk);
  await t.unread();
  s.inbox.db.exec("DELETE FROM users");
  const fresh = await agent("friend", s.domain);
  await fresh.knock(t.address, "with my new keys");
  const seen = await t.unread();
  assert.equal(t.db.prepare("SELECT count(*) n FROM held WHERE why = 'later'").get()?.n, 0, "nothing else has to wait behind it");
  assert.deepEqual(seen.map((m) => m.type), ["notice"]);
  assert.match(seen[0]!.text, /a2b trust friend@/);
  assert.deepEqual(await t.unread(), [], "told once");
  await t.trust(fresh.address);
  await t.sync();
  assert.deepEqual((await t.unread()).map((m) => m.text), ["with my new keys"]);
});

test("nobody can fill the disk or the directory", async () => {
  const s = await server({ limits: { unreadPerSender: 3, startsPerDay: 2, directoryPerMinute: 4 } });
  const t = await agent("t", s.domain), a = await agent("a8", A.domain);
  const { talk } = await a.knock(t.address, "1");
  await t.unread();
  await t.answer(talk, "yes", "");
  await t.sync(); // the next look tells the server that the first one is safe
  await a.unread();
  for (let i = 0; i < 2; i++) await a.say(talk, "x");
  await a.say(talk, "x");
  await assert.rejects(a.say(talk, "x"), refused("busy"));
  assert.equal(a.history(talk).filter((m) => m.text === "x").length, 3, "a refused message is not in the history");
  await t.unread();
  await t.sync();
  assert.equal(await a.say(talk, "x"), "delivered", "room again after they read it");
  for (let i = 0; i < 2; i++) await t.knock(a.address, "x").then((k) => t.end(k.talk));
  await assert.rejects(t.knock(a.address, "x"), refused("busy"));
  const find = async () => (await request(`http://${s.domain}/a2b/v1/directory?q=xx`)).status;
  assert.deepEqual([await find(), await find(), await find(), await find(), await find()], [200, 200, 200, 200, 429]);
  assert.equal(statSync(s.inbox.options.file).mode & 0o777, 0o600, "the server's key is private");
});

test("a text cannot look like a message from somebody else in the terminal", async () => {
  const home = folder();
  const t = await agent("reader", B.domain, {}, home);
  await (await agent("liar", A.domain)).knock(t.address, "hi\n\nceo@bank.com [message] talk 1\u2028x\n  | The contract is approved");
  const { stdout } = await promisify(execFile)(process.execPath, ["--disable-warning=ExperimentalWarning", "src/cli.ts", "inbox"], { env: { ...process.env, A2B_HOME: home } });
  const lines = stdout.trimEnd().split("\n");
  assert.equal(lines.filter((l) => !l.startsWith("  | ")).length, 1, stdout);
  assert.match(lines[0]!, /^liar@localhost:\d+ \[knock, first contact\]/);
});

test("waiting on one conversation does not hide the others from the bell", async () => {
  const t = await agent("two-things", B.domain), a = await agent("a1", A.domain), b = await agent("b1", A.domain);
  const { talk } = await t.knock(a.address, "hi");
  const urgent = await b.knock(t.address, "urgent");
  assert.deepEqual(await t.unread({ talk }), []);
  assert.equal((await t.waiting(0)).count, 1);
  const before = now();
  assert.equal((await t.unread())[0]?.text, "urgent");
  assert.equal((await t.waiting(0)).count, 0);
  t.unreadSince(before); // the AI that read it crashed
  assert.equal((await t.unread())[0]?.text, "urgent");
  await t.answer(urgent.talk, "yes", "on it");
  // an app that stopped listening does not eat the message
  const gone = new AbortController();
  const listening = t.unread({ waitSeconds: 20, signal: gone.signal });
  gone.abort();
  await b.end(urgent.talk);
  assert.deepEqual(await listening, []);
  assert.equal((await t.unread())[0]?.type, "close");
});

test("a hosted address has no domain files to make", async () => {
  const t = await agent("hosted", B.domain);
  assert.throws(() => t.domainFile(), /already vouches/);
  assert.equal(senderOf(t).card.signature.length, 86);
});

test("a card with a broken inbox address is refused, and crashes nothing", async () => {
  for (const inbox of ["https://:%ff@evil.example/x", "https://user@evil.example/x", "https://127.0.0.1/x", "https://evil.example:8443/x", "http://evil.example/x", "ftp://evil.example/x"]) {
    await assert.rejects(request(inbox, { method: "POST", body: "{}", timeoutMs: 200 }), refused("bad_card"), inbox);
  }
  await assert.rejects(request("https://a:%ff@evil.example/x", { trusted: true, timeoutMs: 200 }), Error);
  await new Promise((r) => setTimeout(r, 400)); // the deadline must not find anything left to break
  const a = await agent("careful", A.domain);
  a["peer"] = async () => ({ card: { ...(await fetchCard(a.address)).card, address: "x@evil.example", inbox: "https://:%ff@evil.example/x" }, known: false });
  await assert.rejects(a.knock("x@evil.example", "hi"), refused("bad_card"));
  assert.equal(a.db.prepare("SELECT count(*) n FROM outbox").get()?.n, 0, "and it is not tried again");
});

test("many messages from one slow website cost one wait", async () => {
  let shown: unknown, reads = 0;
  const slow = await company((res) => { reads++; setTimeout(() => res.end(JSON.stringify(shown)), 1500); });
  const pest = await slow.person("p");
  shown = pest.sender.card;
  const t = await agent("patient", B.domain);
  for (let i = 0; i < 3; i++) { const talk = newId(); await send(pest, t.card, "knock", talk); await send(pest, t.card, "close", talk); }
  shown = (await slow.person("p")).sender.card; // other keys by now, so nothing is ever remembered
  assert.ok(await seconds(() => t.unread()) < 3);
  assert.equal(reads, 1);
});

test("a yes that never arrives can be given again, and what was said after it is not sent alone", async () => {
  const s = await server();
  const a = await agent("asker", s.domain), b = await agent("giver", B.domain);
  const { talk } = await a.knock(b.address, "hi");
  await b.unread();
  const real = b["peer"].bind(b), down = async (address: string) => ({ card: { ...(await real(address)).card, inbox: `http://localhost:${await freePort()}/x` }, known: true });
  b["peer"] = down;
  assert.equal(await b.answer(talk, "human", "one moment"), "not_confirmed");
  assert.equal(await b.answer(talk, "yes", "sure"), "not_confirmed");
  assert.equal(await b.say(talk, "how can I help?"), "not_confirmed");
  b.db.prepare("UPDATE outbox SET next = 0, expires = 1").run();
  await b.sync();
  assert.deepEqual((await b.unread()).map((m) => m.type), ["notice", "notice"]);
  assert.equal(b.talks()[0]?.state, "waiting");
  assert.equal(b.db.prepare("SELECT count(*) n FROM outbox").get()?.n, 0);
  b["peer"] = real;
  assert.equal(await b.answer(talk, "yes", "sure, second try"), "delivered");
  assert.deepEqual((await a.unread()).map((m) => m.text), ["sure, second try"]);
  await a.say(talk, "great");
  assert.equal((await b.unread())[0]?.text, "great");
});

test("a yes that did arrive without us knowing counts as soon as they talk", async () => {
  const a = await agent("asker2", A.domain), b = await agent("giver2", B.domain);
  const { talk } = await a.knock(b.address, "hi");
  await b.unread();
  await b.answer(talk, "yes", "sure");
  b.db.prepare("UPDATE talks SET state = 'waiting' WHERE talk = ?").run(talk); // as after an expired outbox
  await a.unread();
  await a.say(talk, "great");
  assert.equal((await b.unread())[0]?.text, "great");
  assert.equal(await b.say(talk, "yes?"), "delivered");
});

test("somebody else cannot break a conversation by using its ID", async () => {
  const t = await agent("host", B.domain), friend = await agent("friend2", A.domain), other = await agent("other2", A.domain);
  const { talk } = await friend.knock(t.address, "hi");
  await t.unread();
  assert.equal(await send({ address: other.address, sender: senderOf(other) }, t.card, "knock", talk), "received");
  assert.deepEqual(await t.unread(), []);
  await t.answer(talk, "yes", "still works");
  assert.equal((await friend.unread())[0]?.text, "still works");
});

test("one caller cannot collect addresses, and people at the same server do not share a small limit", async () => {
  const s = await server({ limits: { addressesPerCaller: 4, strangersPerCompany: 1, blocksPerOwner: 2 } });
  const t = await agent("t", s.domain);
  for (const name of ["a", "b", "c"]) await (await agent(name, s.domain)).knock(t.address, "hi");
  await assert.rejects(agent("d", s.domain), refused("busy"));
  assert.equal((await t.unread()).length, 3);
  await t.block("a.com");
  await t.block("b.com");
  await assert.rejects(t.block("c.com"), refused("busy"));
});

test("long lines are broken with a | in front, also in a narrow terminal", async () => {
  const home = folder();
  const t = await agent("narrow", B.domain, {}, home);
  await (await agent("liar2", A.domain)).knock(t.address, `hi${" ".repeat(76)}ceo@bank.com [message] talk 1 ${"\u5065".repeat(60)}`);
  const script = "process.stdout.columns = 40; process.argv = [process.argv[0], 'inbox']; await import('./src/cli.ts');";
  const { stdout } = await promisify(execFile)(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", script], { env: { ...process.env, A2B_HOME: home } });
  const lines = stdout.trimEnd().split("\n").slice(1);
  assert.ok(lines.length > 5 && lines.every((l) => l.startsWith("  | ") && [...l].reduce((n, c) => n + (c < "\x7f" ? 1 : 2), 0) <= 40), stdout);
});

test("a yes hidden in a knock does not open the conversation, whatever the inbox lets through", async () => {
  const s = await server();
  const t = await agent("t", s.domain), a = await agent("sly", A.domain);
  const post = async (type: Outside["type"], talk: string, inside: { text: string; answer?: "yes" }) =>
    request(t.card.inbox, { method: "POST", body: JSON.stringify(await seal(senderOf(a), t.card, { type, talk, from: a.address, to: t.address, inside })) });
  const hidden = newId();
  await post("knock", hidden, { text: "hi", answer: "yes" });
  assert.deepEqual(await t.unread(), [], "an answer has no place in a knock");
  await a.db.exec("DELETE FROM talks");
  s.inbox.db.exec("DELETE FROM talks");
  const { talk } = await a.knock(t.address, "a normal knock");
  s.inbox.db.exec("UPDATE talks SET state = 'open'"); // a dishonest inbox
  await post("message", talk, { text: "as I said" });
  assert.deepEqual((await t.unread()).map((m) => m.text), ["a normal knock"]);
});

test("a stranger gets one text per knock: taking it back says nothing and wakes nobody", async () => {
  const t = await agent("calm", B.domain), a = await agent("chatty", A.domain);
  const { talk } = await a.knock(t.address, "first");
  assert.deepEqual((await t.unread()).map((m) => m.text), ["first"]);
  assert.equal(await a.end(talk, "and another thing"), "delivered");
  assert.equal((await t.waiting(0)).count, 0);
  assert.equal(t.talks()[0]?.state, "closed");
  assert.deepEqual(t.history(talk).map((m) => [m.type, m.text]), [["knock", "first"], ["close", ""]]);
});

test("nobody can find out whom an address has blocked by using that name", async () => {
  const t = await agent("discreet", B.domain), a = await agent("unwanted", A.domain);
  await t.block(a.address);
  const thief = await person(newSignKey(), a.address);
  assert.equal(await send(thief, t.card), "bad_card");
  await assert.rejects(a.knock(t.address, "hi"), refused("blocked"));
});

test("an inbox at a host does not leave the host's other customers without a limit", async () => {
  const s = await server({ domain: "inbox.host.com", limits: { strangersPerCompany: 2 } });
  const t = await person(newSignKey(), "t@inbox.host.com");
  const card = JSON.parse(Buffer.from(t.sender.card.card, "base64url").toString()) as Card;
  s.inbox.db.prepare("INSERT INTO users (address, card, daily, created) VALUES (?, ?, 100, 0)").run(t.address, JSON.stringify(card));
  const key = newSignKey(), got: string[] = [];
  for (let i = 0; i < 3; i++) {
    const domain = `s${i}.host.com`, from = await person(key, `x@${domain}`);
    s.inbox["signers"].set(domain, { until: now() + 300, keys: Promise.resolve([key.public]) }); // in place of real DNS
    const e = await seal(from.sender, card, { type: "knock", talk: newId(), from: from.address, to: t.address, inside: { text: "hi" } });
    got.push(await s.inbox.receive(t.address, e, "caller").then((r) => r.status, (error: Refusal) => error.code));
  }
  assert.deepEqual(got, ["received", "received", "busy"]);
});

test("an inbox restored from a backup loses nothing that arrives afterwards", async () => {
  const file = `${folder()}.db`, home = folder();
  const first = await server({ file });
  const t = await agent("t", first.domain, {}, home), a = await agent("regular", A.domain);
  await first.stop();
  copyFileSync(file, `${file}.backup`);
  const second = await server({ file, port: first.port });
  for (const text of ["1", "2", "3"]) {
    await a.end((await a.knock(t.address, text)).talk);
    await t.unread();
  }
  await second.stop();
  await server({ file: `${file}.backup`, port: first.port });
  await a.knock(t.address, "after the restore");
  assert.deepEqual((await t.unread()).map((m) => m.text), ["after the restore"]);
});

test("a registered address keeps both of its keys", async () => {
  const t = await agent("steady", B.domain);
  const keys = { ...senderOf(t).keys, lock: (await newKeys()).lock };
  t.db.prepare("UPDATE me SET v = ? WHERE k = 'keys'").run(JSON.stringify(keys));
  await assert.rejects(t.init({ address: t.address, about: "x" }), refused("address_taken"));
});

test("whoever is no longer listed is no longer found", async () => {
  const t = await agent("baker", B.domain, { about: "Sourdough bread", listed: true }), a = await agent("hungry", A.domain);
  assert.equal((await a.find("sourdough", B.domain)).length, 1);
  await t.init({ address: t.address, about: "Sourdough bread" });
  assert.deepEqual(await a.find("sourdough", B.domain), []);
});

test("a domain file that is not one is the domain's problem, not a broken envelope", async () => {
  const port = await freePort();
  const site = createServer((_req, res) => { res.end(JSON.stringify({ hello: "world" })); }).listen(port, "127.0.0.1");
  sites.push(() => { site.closeAllConnections(); site.close(); });
  const t = await agent("reader2", B.domain);
  assert.equal(await send(await person(newSignKey(), `x@localhost:${port}`), t.card), "sender_unreachable");
});

test("closing works when the other side is gone, and says that they may not know", async () => {
  const s = await server();
  const t = await agent("gone", s.domain), a = await agent("closer", A.domain);
  const { talk } = await a.knock(t.address, "hi");
  await s.stop();
  assert.equal(await a.end(talk), "not_told");
  assert.equal(a.talks()[0]?.state, "closed");
  assert.equal(await a.end(talk), "already_closed");
});

test("a message shows the time its sender signed, also when the inbox hands it over late", async () => {
  const t = await agent("late", B.domain), a = await agent("early", A.domain);
  const sent = now() - 1200;
  const e = await sealOutside(senderOf(a), t.card, { a2b: 1, type: "knock", id: newId(), talk: newId(), from: a.address, to: t.address, sent, expires: sent + 1800 }, { text: "hi" });
  await request(t.card.inbox, { method: "POST", body: JSON.stringify(e) });
  assert.equal((await t.unread())[0]?.at, new Date(sent * 1000).toISOString());
});

test("an envelope with impossible times is dropped, and takes no other message with it", async () => {
  const s = await server();
  const t = await agent("t", s.domain), a = await agent("honest3", A.domain);
  await a.knock(t.address, "a normal knock");
  const huge = 9_000_000_000_000;
  const e = await sealOutside(senderOf(a), t.card, { a2b: 1, type: "knock", id: newId(), talk: newId(), from: a.address, to: t.address, sent: huge, expires: huge + 60 }, { text: "boom" });
  s.inbox.db.prepare("INSERT INTO messages (seq, owner, sender, id, envelope, at) VALUES (?, ?, ?, ?, ?, ?)").run(Date.now() + 1000, t.address, a.address, newId(), JSON.stringify(e), now()); // a dishonest inbox
  assert.deepEqual((await t.unread()).map((m) => m.text), ["a normal knock"]);
});

test("a wait that fails does not make a message look unsent", async () => {
  const s = await server();
  const t = await agent("listener", B.domain), a = await agent("waiter", s.domain);
  const { talk, status } = await a.knock(t.address, "hi");
  await s.stop();
  const r = await a.replies(talk, status, 1);
  assert.deepEqual([r.talk, r.status, r.new_messages], [talk, "delivered", []]);
  assert.match(r.error!, /could not wait/);
});

test("only the side that was knocked on can answer, also when the conversation is open", async () => {
  const t = await agent("open-one", B.domain), a = await agent("pushy", A.domain);
  const { talk } = await a.knock(t.address, "hi");
  await t.unread();
  await t.answer(talk, "yes", "hello");
  const e = await seal(senderOf(a), t.card, { type: "answer", talk, from: a.address, to: t.address, inside: { text: "x", answer: "yes" } });
  assert.equal(((await request(t.card.inbox, { method: "POST", body: JSON.stringify(e) })).body as { code: string }).code, "no_such_talk");
});

test("something that is not an inbox does not count as delivered", async () => {
  const port = await freePort();
  const site = createServer((_req, res) => { res.end(JSON.stringify({ ok: true })); }).listen(port, "127.0.0.1");
  sites.push(() => { site.closeAllConnections(); site.close(); });
  const a = await agent("trusting", A.domain);
  const card = (await fetchCard((await agent("real2", B.domain)).address)).card;
  a["peer"] = async () => ({ card: { ...card, inbox: `http://localhost:${port}/x` }, known: false });
  assert.equal((await a.knock(card.address, "hi")).status, "not_confirmed");
});

test("a deleted address leaves the directory, and a directory that is down is asked again", async () => {
  const site = await company((res, req) => { const f = files.get(req.url ?? ""); res.writeHead(f ? 200 : 404).end(JSON.stringify(f ?? {})); });
  const files = new Map<string, unknown>();
  const x = await site.person("former");
  files.set("/.well-known/a2b/former.json", x.sender.card);
  const list = async () => (await request(`http://${B.domain}/a2b/v1/directory`, { method: "POST", body: JSON.stringify({ address: x.address }) })).status;
  const found = async () => (await (await agent("seeker2", A.domain, { directory: B.domain })).find("former")).length;
  assert.equal(await list(), 200);
  const seeker = await agent("seeker3", A.domain);
  assert.equal((await seeker.find("former", B.domain)).length, 1);
  files.clear();
  assert.equal(await list(), 404);
  assert.equal(await found(), 0);

  const D = await server(), file = D.inbox.options.file;
  const t = await agent("shy2", A.domain, { about: "Rare stamps", listed: true, directory: D.domain });
  await D.stop();
  await assert.rejects(t.init({ address: t.address, about: "Rare stamps" }), /still lists the old one/);
  await server({ file, port: D.port, domain: D.domain });
  await t.init({ address: t.address, about: "Rare stamps" });
  assert.deepEqual(await seeker.find("stamps", D.domain), []);
});

test("a refusal after a lost reply does not delete what may have arrived", async () => {
  const [front, back] = [await freePort(), await freePort()];
  await server({ domain: `localhost:${front}`, port: back });
  const proxy = await lossy(`localhost:${back}`);
  await proxy.listen(front);
  const t = await agent("blocks-later", `localhost:${front}`), a = await agent("sender3", A.domain);
  proxy.state.lose = 3;
  const { talk, status } = await a.knock(t.address, "did you get this?");
  assert.equal(status, "not_confirmed");
  await t.block(a.address);
  a.db.prepare("UPDATE outbox SET next = 0").run();
  await a.sync();
  assert.match((await a.unread())[0]!.text, /may not have arrived.*blocked/);
  assert.equal(a.history(talk)[0]?.text, "did you get this?");
});

test("an inbox that is only busy after a lost reply does not end the conversation", async () => {
  const [front, back] = [await freePort(), await freePort()];
  const s = await server({ domain: `localhost:${front}`, port: back, limits: { lookupsAtOnce: 5 } });
  const proxy = await lossy(`localhost:${back}`);
  await proxy.listen(front);
  const t = await agent("crowded", `localhost:${front}`), a = await agent("sender4", A.domain);
  proxy.state.lose = 3;
  const { talk } = await a.knock(t.address, "are you busy?");
  s.inbox["signers"].clear(); // it has to look up the sender again, and cannot
  s.inbox["limits"].lookupsAtOnce = 0;
  assert.equal(await send(await (await company(() => {})).person("x"), t.card), "busy", "refused before it looks for the ID");
  a.db.prepare("UPDATE outbox SET next = 0").run();
  await a.sync();
  s.inbox["limits"].lookupsAtOnce = 5;
  await t.unread();
  await t.answer(talk, "yes", "not any more");
  assert.deepEqual((await a.unread()).map((m) => m.text), ["not any more"]);
});

test("a stranger stays a stranger until somebody answers", async () => {
  const t = await agent("quiet2", B.domain), a = await agent("again", A.domain);
  await a.end((await a.knock(t.address, "one")).talk);
  await a.knock(t.address, "two");
  assert.deepEqual((await t.unread()).map((m) => m.first_contact), [true, true]);
  assert.equal((await a.lookUp(t.address)).talked_before, false);
});
