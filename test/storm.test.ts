// Two agents talk while the network loses half of everything. In the end both sides must have the same conversation.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import type { Agent, Message } from "../src/client.ts";
import { agent, freePort, server } from "./world.ts";

const closers: (() => void)[] = [];
after(() => { for (const close of closers) close(); });

let seed = Number(process.env.SEED ?? Date.now() % 1_000_000);
console.log(`# SEED=${seed}`);
const random = (): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };

/** An inbox server behind a bad network: a message can get lost, or its reply, or both arrive. */
async function badServer(net: { bad: boolean }) {
  const [front, back] = [await freePort(), await freePort()];
  const s = await server({ domain: `localhost:${front}`, port: back });
  const proxy = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const luck = net.bad && req.url!.startsWith("/a2b/v1/inbox/") ? random() : 1;
    if (luck < 0.25) return void req.socket.destroy();
    const reply = await fetch(`http://localhost:${back}${req.url}`, { method: req.method!, headers: { authorization: req.headers.authorization ?? "" }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    const text = await reply.text();
    if (luck < 0.5) return void req.socket.destroy();
    if (luck < 0.6) return void res.writeHead(502).end("bad gateway");
    res.writeHead(reply.status).end(text);
  }).listen(front, "127.0.0.1");
  closers.push(() => { proxy.closeAllConnections(); proxy.close(); });
  return s;
}

const heard = (list: Message[], direction: "in" | "out") => list.filter((m) => m.direction === direction && m.type !== "notice").map((m) => `${m.type}:${m.text}`);

test("with half of the network lost, nothing is lost, doubled or out of order", async () => {
  const net = { bad: true };
  const [S, T] = await Promise.all([badServer(net), badServer(net)]);
  const pairs = await Promise.all(Array.from({ length: 12 }, async (_, i) => [await agent(`a${i}`, S.domain), await agent(`b${i}`, T.domain)] as const));
  await Promise.all(pairs.map(async ([a, b], i) => {
    const now = (x: Agent) => { x.db.exec("UPDATE outbox SET next = 0; UPDATE held SET next = 0"); return x.sync(); };
    const { talk } = await a.knock(b.address, "knock");
    while (!b.talks().length) { await now(a); await now(b); }
    if (i % 3 === 0) await b.answer(talk, "human", "wait");
    await b.answer(talk, "yes", "yes");
    for (let n = 0; n < 4; n++) {
      await b.say(talk, `b${n}`);
      while (a.talks()[0]!.state !== "open") { await now(b); await now(a); }
      await a.say(talk, `a${n}`);
      if (random() < 0.5) await now(b);
    }
    if (i % 2) await a.end(talk, "bye");
    net.bad = i < 11 && net.bad;
    for (let n = 0; n < 60 && [a, b].some((x) => x.db.prepare("SELECT 1 FROM outbox").get()); n++) { await now(a); await now(b); }
    await now(a); await now(b);
    assert.deepEqual([a, b].map((x) => x.db.prepare("SELECT count(*) n FROM outbox").get()?.n), [0, 0]);
    const [ha, hb] = [a.history(talk), b.history(talk)];
    assert.deepEqual(heard(hb, "in"), heard(ha, "out"), `pair ${i}: b has everything a said`);
    const notices = [...ha, ...hb].filter((m) => m.type === "notice");
    const [got, said] = [heard(ha, "in"), heard(hb, "out")];
    assert.deepEqual(got, said.slice(0, said.length - notices.length), `pair ${i}: a has everything b said`);
    // only a message that came after the end may be refused, and then b is told
    assert.ok(notices.length === 0 || (i % 2 && notices.length === 1), `pair ${i}: ${JSON.stringify(notices)}`);
    assert.equal(a.talks()[0]!.state, b.talks()[0]!.state);
  }));
});
