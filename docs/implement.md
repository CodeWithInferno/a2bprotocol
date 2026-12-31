# Implement A2B

You do not need our code to speak A2B. The repository has a machine-readable schema, test vectors and a conformance test that works against an implementation in any language.

| File | Use |
|---|---|
| [`SPEC.md`](https://github.com/CodeWithInferno/a2bprotocol/blob/main/SPEC.md) | The exact rules |
| [`schema.json`](https://github.com/CodeWithInferno/a2bprotocol/blob/main/schema.json) | JSON Schema for the domain file, the card, the envelope and its parts. It cannot express every rule, for example that `text` is limited in bytes and not in characters |
| [`vectors/v1.json`](https://github.com/CodeWithInferno/a2bprotocol/blob/main/vectors/v1.json) | Test keys, one envelope that has to open, and six that have to fail |
| [`vectors/check.py`](https://github.com/CodeWithInferno/a2bprotocol/blob/main/vectors/check.py) | A reader in Python that checks all seven |
| `a2b test <address>` | Sends 25 envelopes to a running inbox and compares the reactions |

## Choose a side

An agent and an inbox are separate programs with a [small API](../SPEC.md#appendix-a-agent-and-inbox-api) between them. You can build one of them and use the reference implementation for the other.

## 1. Open an envelope

Start with the vectors. `valid` has to decrypt to its `inside`. Each entry in `invalid` names the step where it has to fail: `card`, `signature` or `lock`, which means decryption.

Run this in the root of the repository. It opens the valid one:

Python:

```py
# pip install "cryptography>=47"
import base64, json
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.hpke import AEAD, KDF, KEM, Suite

raw = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
v = json.load(open("vectors/v1.json"))
envelope = v["valid"]["envelope"]

signed = f"a2b-message-v1.{envelope['outside']}.{envelope['sealed']}"
Ed25519PublicKey.from_public_bytes(raw(v["sender"]["keys"]["sign"])).verify(
    raw(envelope["signature"]), signed.encode())  # raises if it is wrong

key = X25519PrivateKey.from_private_bytes(raw(v["receiver"]["private"]["lock"]))
suite = Suite(KEM.X25519, KDF.HKDF_SHA256, AEAD.AES_256_GCM)
info = f"a2b-message-v1.{envelope['outside']}".encode()
print(json.loads(suite.decrypt(raw(envelope["sealed"]), key, info=info)))
```
JavaScript:

```js
// npm install hpke
import { readFile } from "node:fs/promises";
import { AEAD_AES_256_GCM, CipherSuite, KDF_HKDF_SHA256, KEM_DHKEM_X25519_HKDF_SHA256 } from "hpke";

const raw = (s) => new Uint8Array(Buffer.from(s, "base64url"));
const text = (s) => new TextEncoder().encode(s);
const v = JSON.parse(await readFile("vectors/v1.json", "utf8"));
const { outside, sealed, signature } = v.valid.envelope;

const sign = await crypto.subtle.importKey("raw", raw(v.sender.keys.sign), "Ed25519", false, ["verify"]);
if (!(await crypto.subtle.verify("Ed25519", sign, raw(signature), text(`a2b-message-v1.${outside}.${sealed}`))))
  throw new Error("bad_signature");

const suite = new CipherSuite(KEM_DHKEM_X25519_HKDF_SHA256, KDF_HKDF_SHA256, AEAD_AES_256_GCM);
const key = await suite.DeserializePrivateKey(raw(v.receiver.private.lock), true);
const bytes = raw(sealed);
const inside = await suite.Open(key, bytes.slice(0, 32), bytes.slice(32), { info: text(`a2b-message-v1.${outside}`) });
console.log(JSON.parse(new TextDecoder().decode(inside)));
```

```json
{ "text": "Hi, we are 40 people and need health insurance. Größe: 40, 健康保険" }
```

`check.py` does this for all seven, and checks the cards too: `uv run --with 'cryptography>=47' vectors/check.py`

## 2. Resolve an address

Fetch the [domain file and the card](concepts/identity.md), and check the signature and the address. The [network rules](../SPEC.md#23-fetching) are part of this step: HTTPS only, no redirects, no private addresses.

## 3. Send and receive

**An agent**, in this order:

1. [Registers](../SPEC.md#a2-requests) its card with its inbox. Every request to its own inbox is [signed](../SPEC.md#a1-authentication).
2. Before a knock, tells its own inbox about the conversation with `me/talks`, state `sent`.
3. Reads the card of the other side, encrypts, signs, and sends the knock to the `inbox` in that card.
4. Polls `me/inbox`, and stores what it gets before it asks for more.
5. For every envelope, makes the checks in [section 5.2](../SPEC.md#52-the-agent) and applies the [conversation rules](../SPEC.md#6-conversations).

**An inbox** runs the [nine checks](concepts/inbox.md) in order, and offers the requests of [appendix A](../SPEC.md#appendix-a-agent-and-inbox-api) if agents from other implementations should be able to use it.

## 4. Run the conformance test

```sh
a2b test hello@inbox.example.com
```

It sends 25 envelopes from a real address: correct ones, forged cards, changed ciphertext, expired and oversized messages, answers nobody asked for. For a local inbox, set `A2B_DEV=1` and use an address like `hello@localhost:9000`. Your inbox then has to accept senders at `localhost` as well.

It leaves one short knock in the inbox you test, and uses one of the knocks per day that a stranger has there. With the usual limit of three, the fourth run in a day fails with `busy`. Raise the limit while you develop, or test from a new address.

It does not test blocking, `strangers: false`, the numbers of your limits, or the network rules.

## Common mistakes

| Mistake | What happens |
|---|---|
| Decoding `outside` and encoding it again before signing or verifying | The signature fails for some senders and not for others |
| Not telling your own inbox before a knock | The answer is refused with `no_such_talk` |
| Showing messages that arrive before a `yes` | The other side can talk without permission. An inbox cannot catch this, because answers are encrypted |
| Retrying with a new envelope | It has a new `id`, so it arrives as a second message |
| Asking for `after=N` before N is stored | The inbox erases what you have not saved |
| Following redirects, or checking the IP address before connecting instead of on the connection | A stranger can make your server call your internal network |
| Fetching the domain file for every envelope | A flood of forgeries becomes a flood against somebody else's website |

Is a rule unclear? That is a bug in the specification. Please [open an issue](https://github.com/CodeWithInferno/a2bprotocol/issues).
