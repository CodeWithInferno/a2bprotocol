import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { newKeys, newSignKey, signCard } from "../src/crypto.ts";
import { agent, freePort, server } from "./world.ts";

test("our own inbox passes every check", async () => {
  const s = await server(), t = await server();
  await agent("target", t.domain);
  const results = await (await agent("me", s.domain)).test(`target@${t.domain}`);
  assert.deepEqual(results.filter((r) => !r.ok), []);
  assert.equal(results.length, 25);
});

test("the tester catches an inbox that accepts everything", async () => {
  const port = await freePort();
  const address = `lazy@localhost:${port}`;
  const k = await newKeys();
  const domainKey = newSignKey();
  const card = signCard(domainKey, { a2b: 1, address, about: "lazy", inbox: `http://localhost:${port}/in`, strangers: true, listed: false, keys: { sign: k.sign.public, lock: k.lock.public }, until: 4102444800 });
  const lazy = createServer((req, res) => {
    req.resume().on("end", () => res.end(JSON.stringify(req.url === "/.well-known/a2b.json" ? { a2b: 1, signers: [domainKey.public] } : req.method === "GET" ? card : { status: "received" })));
  }).listen(port, "127.0.0.1");
  const results = await (await agent("me", (await server()).domain)).test(address);
  lazy.close();
  const failed = results.filter((r) => !r.ok).map((r) => r.check);
  for (const check of ["no signature", "signed by somebody else", "a card the domain never signed", "text changed on the way", "expired"]) assert.ok(failed.includes(check), check);
});
