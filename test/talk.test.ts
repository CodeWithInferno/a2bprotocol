import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createServer } from "node:http";
import { newId, newKeys, newSignKey, readCard, seal, sign, signCard } from "../src/crypto.ts";
import { request } from "../src/net.ts";
import { Refusal, type RefusalCode } from "../src/protocol.ts";
import { Agent } from "../src/client.ts";
import { agent, folder, freePort, senderOf, server } from "./world.ts";

const refused = (code: RefusalCode) => (e: unknown) => e instanceof Refusal && e.code === code;
const [A, B] = await Promise.all([server(), server()]);
const buyer = await agent("buyer", A.domain);

test("a whole conversation: find, knock, yes, talk, end", async () => {
  const sunny = await agent("sunny", B.domain, { about: "Health insurance for small companies", listed: true });
  assert.deepEqual((await buyer.find("health insurance", B.domain)).map((r) => r.address), [sunny.address]);
  assert.deepEqual(await buyer.lookUp(sunny.address), { address: sunny.address, about: "Health insurance for small companies", takes_strangers: true, talked_before: false });

  const { talk } = await buyer.knock(sunny.address, "We are 40 people in Texas.");
  const [knock] = await sunny.unread({ waitSeconds: 5 });
  assert.equal(knock?.text, "We are 40 people in Texas.");
  assert.equal(knock?.with, buyer.address);
  assert.equal(knock?.first_contact, true);
  await assert.rejects(buyer.say(talk, "hello?"), /wait for the answer/);

  await sunny.answer(talk, "human", "Asking my boss.");
  assert.equal((await buyer.unread({ talk, waitSeconds: 5 }))[0]?.answer, "human");
  await assert.rejects(buyer.say(talk, "hello?"), /wait for the answer/);
  await assert.rejects(sunny.say(talk, "too early"), /wait for the answer/);
  await sunny.answer(talk, "yes", "Sure.");
  assert.equal((await buyer.unread({ talk, waitSeconds: 5 }))[0]?.answer, "yes");

  await buyer.say(talk, "What does it cost?");
  assert.equal((await sunny.unread({ waitSeconds: 5 }))[0]?.text, "What does it cost?");
  await sunny.say(talk, "$400 each.");
  assert.equal((await buyer.unread({ waitSeconds: 5 }))[0]?.text, "$400 each.");
  await buyer.end(talk, "Thanks!");
  assert.equal((await sunny.unread({ waitSeconds: 5 }))[0]?.type, "close");
  await assert.rejects(sunny.say(talk, "wait"), /closed/);
  assert.equal(buyer.history(talk).length, 6);
  assert.equal(sunny.history(talk).length, 6);

  const again = await buyer.knock(sunny.address, "Me again.");
  assert.equal((await sunny.unread({ waitSeconds: 5 }))[0]?.first_contact, false);
  await sunny.answer(again.talk, "no", "Not today.");
  assert.equal((await buyer.unread({ waitSeconds: 5 }))[0]?.answer, "no");
  await assert.rejects(buyer.say(again.talk, "please"), /closed/);
});

test("the inbox server never holds readable text, and erases what was picked up", async () => {
  const s = await agent("quiet", B.domain);
  await buyer.knock(s.address, "SECRET-WORD-123");
  const stored = () => JSON.stringify(B.inbox.db.prepare("SELECT * FROM messages WHERE owner = ?").all(s.address));
  const sealed = JSON.parse((B.inbox.db.prepare("SELECT envelope FROM messages WHERE owner = ?").get(s.address)?.envelope as string)).sealed as string;
  assert.ok(!stored().includes("SECRET") && !Buffer.from(sealed, "base64url").includes("SECRET"));
  assert.equal((await s.unread())[0]?.text, "SECRET-WORD-123");
  await s.sync();
  assert.ok(!stored().includes(sealed), "gone after pick-up");
});

test("limits: one waiting knock, per domain, per day, and known contacts skip the daily one", async () => {
  const s = await server({ limits: { strangersPerDay: 3, strangersPerCompany: 2 } });
  const target = await agent("t", s.domain);
  const friend = await agent("friend", A.domain);
  const { talk } = await friend.knock(target.address, "hi");
  await assert.rejects(friend.knock(target.address, "hi again"), refused("already_knocking"));
  await target.unread();
  await target.answer(talk, "yes", "hi");
  await friend.end(talk);

  await (await agent("a2", A.domain)).knock(target.address, "x");
  await assert.rejects((await agent("a3", A.domain)).knock(target.address, "x"), refused("busy"), "third from one domain");
  const C = await server();
  await (await agent("c1", C.domain)).knock(target.address, "x");
  await assert.rejects((await agent("c2", C.domain)).knock(target.address, "x"), refused("busy"), "fourth stranger today");
  await friend.knock(target.address, "friends still get in");

  await target.setStrangersPerDay(100);
  await (await agent("c3", C.domain)).knock(target.address, "x");
});

test("block an address, then a whole company", async () => {
  const t = await agent("blocker", B.domain);
  const x = await agent("x", A.domain), y = await agent("y", A.domain);
  await t.block(x.address);
  await assert.rejects(x.knock(t.address, "hi"), refused("blocked"));
  await y.knock(t.address, "hi");
  await t.block(A.domain);
  await assert.rejects((await agent("z", A.domain)).knock(t.address, "hi"), refused("blocked"));
  await t.block(x.address, false);
  await t.block(A.domain, false);
  await x.knock(t.address, "hi");
});

test("no strangers means no strangers", async () => {
  const shy = await agent("shy", B.domain, { strangers: false });
  await assert.rejects(buyer.knock(shy.address, "hi"), refused("no_strangers"));
  const { talk } = await shy.knock(buyer.address, "I knock on you");
  await buyer.unread({ talk, waitSeconds: 5 });
  await buyer.answer(talk, "yes", "ok");
  await shy.unread({ waitSeconds: 5 });
  await buyer.knock(shy.address, "now we know each other");
});

test("everything survives a restart of the server and of the agent", async () => {
  const file = `${folder()}.db`, home = folder();
  const first = await server({ file });
  const s = await agent("s", first.domain, {}, home);
  const { talk } = await buyer.knock(s.address, "before the restart");
  s.close();
  await first.stop();
  await server({ file, port: first.port });
  const back = await agent("s", first.domain, {}, home);
  assert.equal((await back.unread({ waitSeconds: 5 }))[0]?.text, "before the restart");
  await back.answer(talk, "yes", "still here");
  assert.equal((await buyer.unread({ talk, waitSeconds: 5 }))[0]?.text, "still here");
});

test("a server that has just closed an old connection does not break the next call", async () => {
  const seen = new WeakSet<object>();
  const port = await freePort();
  const site = createServer((req, res) => {
    if (seen.has(req.socket)) return void req.socket.destroy(); // what a restart, or a proxy that tidies up, looks like
    seen.add(req.socket);
    res.end("{}");
  }).listen(port, "127.0.0.1");
  try {
    for (let i = 0; i < 3; i++) assert.equal((await request(`http://localhost:${port}/`)).status, 200);
  } finally {
    site.close();
  }
});

test("changed keys stop the conversation until a person agrees", async () => {
  const s = await server();
  const t = await agent("t", s.domain);
  await buyer.knock(t.address, "hi");
  s.inbox.db.exec("DELETE FROM users; DELETE FROM talks;");
  await agent("t", s.domain); // somebody else now holds this address
  await assert.rejects(buyer.knock(t.address, "hi"), /keys of .* have changed/);
  await buyer.trust(t.address);
  await buyer.knock(t.address, "hi");
});

test("the same envelope sent 20 times at once arrives once", async () => {
  const t = await agent("once", B.domain);
  const sender = await agent("racer", A.domain);
  const e = await seal(senderOf(sender), t.card, { type: "knock", talk: newId(), from: sender.address, to: t.address, inside: { text: "one" } });
  const replies = await Promise.all(Array.from({ length: 20 }, () => request(t.card.inbox, { method: "POST", body: JSON.stringify(e) })));
  const count = (s: string) => replies.filter((r) => (r.body as { status: string }).status === s).length;
  assert.deepEqual([count("received"), count("already_received")], [1, 19]);
  assert.equal((await t.unread()).length, 1);
});

test("nobody reads or changes an inbox that is not theirs", async () => {
  const base = `http://${B.domain}`;
  const victim = await agent("victim", B.domain);
  assert.equal((await request(`${base}/a2b/v1/me/inbox`)).status, 401);
  for (const token of ["A2B x.y", "A2B", "Bearer abc", `A2B ${Buffer.from("{}").toString("base64url")}.AAAA`]) {
    assert.ok([400, 401].includes((await request(`${base}/a2b/v1/me/inbox`, { headers: { authorization: token } })).status), token);
  }
  const thief = await newKeys();
  const proof = (keys: typeof thief, o: object = {}) => {
    const p = Buffer.from(JSON.stringify({ address: victim.address, server: B.domain, method: "GET", path: "/a2b/v1/me/inbox", body: createHash("sha256").update("").digest("base64url"), at: Math.floor(Date.now() / 1000), nonce: newId(), ...o })).toString("base64url");
    return { authorization: `A2B ${p}.${sign(keys.sign, `a2b-owner-v1.${p}`)}` };
  };
  const get = async (headers: Record<string, string>) => (await request(`${base}/a2b/v1/me/inbox`, { headers })).status;
  assert.equal(await get(proof(thief)), 401, "another key");
  const own = senderOf(victim).keys;
  const once = proof(own);
  assert.equal(await get(once), 200);
  assert.equal(await get(once), 401, "a copied proof works once");
  assert.equal(await get(proof(own, { at: Math.floor(Date.now() / 1000) - 120 })), 401, "too old");
  assert.equal(await get(proof(own, { server: "other.com" })), 401, "made for another server");
  assert.equal(await get(proof(own, { path: "/a2b/v1/me/blocks" })), 401, "made for another request");
  await assert.rejects(agent("victim", B.domain), refused("address_taken"));
});

test("invite codes, own domains and the directory need proof", async () => {
  const s = await server({ invite: "let-me-in" });
  await assert.rejects(agent("a", s.domain), refused("not_authorized"));
  await assert.rejects(agent("a", s.domain, { invite: "wrong" }), refused("not_authorized"));
  await agent("a", s.domain, { invite: "let-me-in" });
  // an address on another domain, whose own site shows another key
  await agent("ceo", A.domain);
  await assert.rejects(agent("ceo", A.domain, { server: s.domain, invite: "let-me-in" }), refused("not_authorized"));
  const hidden = await agent("hidden", B.domain);
  await assert.rejects(hidden.publish(), refused("not_authorized"));
});

test("bad input gets a clear answer, never a crash", async () => {
  const base = `http://${B.domain}`;
  for (const [path, body, status] of [
    ["/a2b/v1/inbox/%E0%A4%A", "{}", 400], ["/a2b/v1/inbox/x", "[]", 400], ["/a2b/v1/inbox/x", "", 400],
    ["/a2b/v1/register", "{}", 400], ["/a2b/v1/directory", "{\"address\":\"a@127.0.0.1\"}", 400], ["/nope", "{}", 404],
  ] as const) {
    assert.equal((await request(base + path, { method: "POST", body })).status, status, path);
  }
  assert.equal((await request(`${base}/.well-known/a2b/..%2f..%2fetc.json`)).status, 404);
  assert.deepEqual((await request(`${base}/a2b/v1/directory?q=${encodeURIComponent("%_' OR 1=1 --")}`)).status, 200);
});

test("two companies on different servers find each other through one directory", async () => {
  const D = await server();
  const shop = await agent("shop", B.domain, { about: "Office chairs", listed: true, directory: D.domain });
  const seeker = await agent("seeker", A.domain, { directory: D.domain });
  assert.deepEqual((await seeker.find("chairs")).map((r) => r.address), [shop.address]);
});

test("a flood of fakes that claim to be a company does not lock that company out", async () => {
  const t = await agent("busy-desk", B.domain);
  const C = await server();
  const real = await agent("real", C.domain);
  let requests = 0;
  C.http.on("request", () => { requests++; });
  const mine = senderOf(real), thief = await newKeys();
  const card = (address: string) => signCard(newSignKey(), { ...readCard(mine.card), address, keys: { sign: thief.sign.public, lock: thief.lock.public } });
  const fake = async (i: number) => {
    const from = i % 2 ? real.address : `ghost${i}@${C.domain}`;
    // half steal the real public card, half invent one
    const e = await seal({ keys: thief, card: i % 4 === 1 ? mine.card : card(from) }, t.card, { type: "knock", talk: newId(), from, to: t.address, inside: { text: "fake" } });
    return ((await request(t.card.inbox, { method: "POST", body: JSON.stringify(e) })).body as { code: string }).code;
  };
  const codes: string[] = [];
  // 100 at a time: macOS queues at most 128 new connections
  for (let i = 0; i < 300; i += 100) codes.push(...await Promise.all(Array.from({ length: 100 }, (_, j) => fake(i + j))));
  assert.deepEqual([...new Set(codes)].sort(), ["bad_card", "bad_signature"]);
  assert.equal(requests, 1, "300 fakes cost the real company one request");
  await real.knock(t.address, "I am the real one");
  assert.deepEqual((await t.unread()).map((m) => m.text), ["I am the real one"]);
});

test("a company uses its own domain, with two plain files, on somebody else's inbox server", async () => {
  const port = await freePort(), files = new Map<string, unknown>();
  const site = createServer((req, res) => { const f = files.get(req.url ?? ""); res.writeHead(f ? 200 : 404).end(JSON.stringify(f ?? {})); }).listen(port, "127.0.0.1");
  try {
    const own = new Agent(folder());
    const address = `help@localhost:${port}`;
    const init = () => own.init({ address, about: "own domain", server: B.domain });
    await assert.rejects(init(), refused("not_authorized"), "no domain key yet");
    const first = own.domainFile();
    await assert.rejects(init(), refused("sender_unreachable"), "file not on the site yet");
    files.set(first.path, { a2b: 1, signers: [newSignKey().public] });
    B.inbox["signers"].clear();
    await assert.rejects(init(), refused("bad_card"), "the site names another key");
    files.set(first.path, first.content);
    B.inbox["signers"].clear();
    await init();
    const second = own.cardFile();
    files.set(second.path, second.content);

    const { talk } = await buyer.knock(address, "hello own domain");
    assert.equal((await own.unread({ waitSeconds: 5 }))[0]?.text, "hello own domain");
    await own.answer(talk, "yes", "hello back");
    assert.equal((await buyer.unread({ talk, waitSeconds: 5 }))[0]?.with, address);
    own.close();
  } finally {
    site.close();
  }
});

test("a card that is out of date, or replaced, proves nothing", async () => {
  const t = await agent("strict", B.domain);
  const a = await agent("old", A.domain);
  const mine = senderOf(a);
  const domainKey = JSON.parse(A.inbox.db.prepare("SELECT v FROM server WHERE k = 'domain key'").get()?.v as string);
  const send = async (until: number) => {
    const card = signCard(domainKey, { ...readCard(mine.card), until });
    const e = await seal({ keys: mine.keys, card }, t.card, { type: "knock", talk: newId(), from: a.address, to: t.address, inside: { text: "x" } });
    return (await request(t.card.inbox, { method: "POST", body: JSON.stringify(e) })).body as { code?: string; status: string };
  };
  const t0 = Math.floor(Date.now() / 1000);
  assert.equal((await send(t0 - 1)).code, "bad_card");
  assert.equal((await send(t0 + 90 * 86_400)).code, "bad_card");
  assert.equal((await send(t0 + 86_400)).status, "received");
  // the agent renews its own card before it runs out
  a.db.prepare("UPDATE me SET v = ? WHERE k = 'signed'").run(JSON.stringify(signCard(domainKey, { ...readCard(mine.card), until: t0 + 60 })));
  await a.knock((await agent("other", B.domain)).address, "still works");
  assert.ok(readCard(senderOf(a).card).until > t0 + 5 * 86_400);
});

test("the longest text fits in any language, and one byte more does not", async () => {
  const t = await agent("long", B.domain);
  const text = "健".repeat(10_000);
  await buyer.knock(t.address, text);
  assert.equal((await t.unread())[0]?.text, text);
  await assert.rejects((await agent("long2", A.domain)).knock(t.address, `${text}x`), refused("bad_shape"));
});
