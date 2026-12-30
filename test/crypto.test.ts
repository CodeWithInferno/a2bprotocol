import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSignature, newId, newKeys, newSignKey, open, openCard, readOutside, seal, sign, signCard } from "../src/crypto.ts";
import { isPublicAddress, request } from "../src/net.ts";
import { parseAddress } from "../src/protocol.ts";

const pub = (k: Awaited<ReturnType<typeof newKeys>>) => ({ keys: { sign: k.sign.public, lock: k.lock.public } });
const acme = await newKeys(), sunny = await newKeys(), evil = await newKeys();
const acmeDomain = newSignKey();
const card = { a2b: 1 as const, address: "buyer@acme.com", about: "x", inbox: "https://acme.com/in", strangers: true, listed: false, ...pub(acme), until: 4102444800 };
const signed = signCard(acmeDomain, card);
const draft = { type: "knock" as const, talk: newId(), from: "buyer@acme.com", to: "hello@sunny.com", inside: { text: "need health insurance é 健康" } };
const good = await seal({ keys: acme, card: signed }, pub(sunny), draft);

test("the receiver opens it and the sender is proven", async () => {
  assert.equal(checkSignature(pub(acme), good), true);
  assert.deepEqual(await open(sunny, good), draft.inside);
  assert.equal(readOutside(good).from, "buyer@acme.com");
});
test("nobody else can open it, and the text is not visible", async () => {
  await assert.rejects(open(evil, good), /not locked with your key/);
  assert.ok(!Buffer.from(good.sealed, "base64url").includes("insurance"));
});
test("any change breaks it", async () => {
  const flipped = { ...good, sealed: (good.sealed[0] === "A" ? "B" : "A") + good.sealed.slice(1) };
  assert.equal(checkSignature(pub(acme), flipped), false);
  await assert.rejects(open(sunny, flipped));
});
test("a thief cannot put their own name on it", async () => {
  const outside = Buffer.from(JSON.stringify({ ...readOutside(good), from: "x@evil.com" })).toString("base64url");
  const stolen = { ...good, outside, signature: sign(evil.sign, `a2b-message-v1.${outside}.${good.sealed}`) };
  assert.equal(checkSignature(pub(evil), stolen), true, "the thief's own signature is fine");
  await assert.rejects(open(sunny, stolen), /not locked with your key/, "but the lock includes the real sender");
});
test("a login signature cannot be used as a message", () => {
  assert.equal(checkSignature(pub(acme), { ...good, signature: sign(acme.sign, `a2b-owner-v1.${good.outside}.${good.sealed}`) }), false);
});

test("only the domain can vouch for a card", () => {
  assert.deepEqual(openCard(signed, [newSignKey().public, acmeDomain.public]), card);
  assert.throws(() => openCard(signCard(newSignKey(), card), [acmeDomain.public]), /not signed by its domain/);
  assert.throws(() => openCard({ ...signed, card: signCard(evil.sign, { ...card, address: "boss@acme.com" }).card }, [acmeDomain.public]), /not signed/);
});

test("addresses", () => {
  for (const ok of ["a@acme.com", "support.eu@my-company.co.uk", "x_1@xn--bcher-kva.com"]) assert.ok(parseAddress(ok), ok);
  for (const bad of ["acme.com", "a@b", "A@acme.com", "a@127.0.0.1", "a@acme.com/x", "a@acme.com:80", "a b@acme.com", "a@-x.com", "@acme.com", "a@аcme.com", "a@acme.com\n", "../a@acme.com", "a@localhost:8787"]) {
    assert.equal(parseAddress(bad), null, bad);
  }
});
test("private networks are never contacted", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.20.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "2002:7f00:1::", "64:ff9b::7f00:1"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(ip), true, ip);
  for (const url of ["http://example.com/", "https://127.0.0.1/", "https://0x7f.1/", "https://2130706433/", "https://[::1]/", "https://example.com:8443/", "https://u:p@example.com/"]) {
    await assert.rejects(request(url), /refusing to connect/, url);
  }
  await assert.rejects(request("https://localhost/"), /does not point to a public address/);
});

test("an ID never starts with a dash, because a terminal would read it as an option", () => {
  for (let i = 0; i < 3000; i++) assert.match(newId(), /^[A-Za-z0-9][A-Za-z0-9_-]{23}$/);
});
