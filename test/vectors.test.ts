import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkSignature, type Keys, open, openCard, readOutside } from "../src/crypto.ts";

const v = JSON.parse(readFileSync(new URL("../vectors/v1.json", import.meta.url), "utf8"));
const receiver: Keys = { sign: { public: "", private: "" }, lock: { public: v.receiver.keys.lock, private: v.receiver.private.lock } };

test("the published examples still open", async () => {
  assert.deepEqual(openCard(v.valid.envelope.card, v.domain.file.signers), v.card);
  assert.equal(checkSignature(v.sender, v.valid.envelope), true);
  assert.deepEqual(readOutside(v.valid.envelope), v.valid.outside);
  assert.deepEqual(await open(receiver, v.valid.envelope), v.valid.inside);
});
for (const bad of v.invalid) {
  test(`refused: ${bad.why}`, async () => {
    if (bad.fails_at === "card") return assert.throws(() => openCard(bad.envelope.card, v.domain.file.signers));
    openCard(bad.envelope.card, v.domain.file.signers);
    const signed = checkSignature({ keys: { sign: bad.signature_key, lock: "" } }, bad.envelope);
    assert.equal(signed, bad.fails_at === "lock");
    if (signed) await assert.rejects(open(receiver, bad.envelope));
  });
}
