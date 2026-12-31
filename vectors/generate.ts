// Writes schema.json. With --vectors it also makes new test vectors, with new keys: only when the protocol changes, because
// other languages test against that file.
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { newKeys, newSignKey, sealOutside, sign, signCard } from "../src/crypto.ts";
import { Card, DomainFile, Envelope, Inside, type Outside, Outside as OutsideSchema, SignedCard } from "../src/protocol.ts";

const here = (file: string) => new URL(file, import.meta.url);
const schema = (s: z.ZodType) => z.toJSONSchema(s, { io: "input" }); // what a reader has to accept, so unknown fields stay allowed where the protocol allows them
writeFileSync(here("../schema.json"), `${JSON.stringify({ title: "A2B version 1", domainFile: schema(DomainFile), signedCard: schema(SignedCard), card: schema(Card), envelope: schema(Envelope), outside: schema(OutsideSchema), inside: schema(Inside) }, null, 2)}\n`);

const [sender, receiver, thief] = await Promise.all([newKeys(), newKeys(), newKeys()]);
const pub = (k: typeof sender) => ({ sign: k.sign.public, lock: k.lock.public });
const outside: Outside = { a2b: 1, type: "knock", id: "AAAAAAAAAAAAAAAAAAAAAAAA", talk: "BBBBBBBBBBBBBBBBBBBBBBBB", from: "buyer@acme.com", to: "hello@sunny.com", sent: 1798632000, expires: 1798633800 };
const inside = { text: "Hi, we are 40 people and need health insurance. Größe: 40, 健康保険" };
const to = { keys: pub(receiver) };
const acme = newSignKey(), evil = newSignKey();
const card = { a2b: 1 as const, address: outside.from, about: "Buying for Acme", inbox: "https://acme.com/a2b/v1/inbox/buyer%40acme.com", strangers: true, listed: false, keys: pub(sender), until: 1799236800 };
const from = { keys: sender, card: signCard(acme, card) };
const good = await sealOutside(from, to, outside, inside);
const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
const renamed = Buffer.from(JSON.stringify({ ...outside, from: "x@evil.com" })).toString("base64url");
const forOther = await sealOutside(from, { keys: pub(thief) }, outside, inside);

if (process.argv.includes("--vectors")) writeFileSync(here("v1.json"), `${JSON.stringify({
  note: "Test keys. Never use them for anything else.",
  domain: { name: "acme.com", file: { a2b: 1, signers: [acme.public] }, private: acme.private },
  card,
  sender: { address: outside.from, keys: pub(sender), private: { sign: sender.sign.private } },
  receiver: { address: outside.to, keys: pub(receiver), private: { lock: receiver.lock.private } },
  valid: { envelope: good, outside, inside },
  invalid: [
    { why: "the card is signed by another domain", signature_key: sender.sign.public, fails_at: "card", envelope: { ...good, card: signCard(evil, card) } },
    { why: "text changed on the way", signature_key: sender.sign.public, fails_at: "signature", envelope: { ...good, sealed: flip(good.sealed) } },
    { why: "outside changed on the way", signature_key: sender.sign.public, fails_at: "signature", envelope: { ...good, outside: renamed } },
    { why: "signed by somebody else", signature_key: sender.sign.public, fails_at: "signature", envelope: { ...good, signature: sign(thief.sign, `a2b-message-v1.${good.outside}.${good.sealed}`) } },
    { why: "a thief signs somebody else's sealed text as their own", signature_key: thief.sign.public, fails_at: "lock", envelope: { ...good, outside: renamed, signature: sign(thief.sign, `a2b-message-v1.${renamed}.${good.sealed}`) } },
    { why: "locked for another receiver", signature_key: sender.sign.public, fails_at: "lock", envelope: forOther },
  ],
}, null, 2)}\n`);
