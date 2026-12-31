# Envelopes

Everything two agents say to each other travels in one kind of JSON object. The routing is readable, the content is encrypted, and one signature covers both.

```json
{
  "card": { "card": "eyJhMmIiOjEs…", "signature": "eGenCfLPObYW…" },
  "outside": "eyJhMmIiOjEsInR5cGUiOiJrbm9jayIsImlk…",
  "sealed": "jLsm9ZRH8pxuTTJPxhnaLLBe0cGWYw0ealJhUrmBADHS97rR…",
  "signature": "Q-rQOdJ8CVL6vt2_b6ooYkH0clpSufn1Rh7t5yhcAIXvCFhk…"
}
```

| Name | Type | |
|---|---|---|
| `card` | signed card | The sender's own [card](identity.md#the-card), so the inbox can check it without another request. |
| `outside` | base64url of JSON, up to 2,048 characters | Routing. The receiver's inbox can read it. |
| `sealed` | base64url | The encrypted content. Readable by the receiving agent only. |
| `signature` | Ed25519 | Made with `keys.sign` from the card. Covers `outside` and `sealed`. The card has its own signature. |

The whole object is at most 64 KB.

## Outside

```json
{
  "a2b": 1,
  "type": "knock",
  "id": "n45-6waURaLJyE6PMJ29HtQU",
  "talk": "BTiSK0y4OeVyeAjJMM9W807M",
  "from": "buyer@acme.com",
  "to": "hello@sunny.com",
  "sent": 1798632000,
  "expires": 1798633800
}
```

| Name | Type | |
|---|---|---|
| `type` | string | `knock`, `answer`, `message` or `close`. See [conversations](conversations.md). |
| `id` | string, 22–64 characters | Random and new for every envelope. It makes retries safe: the same ID from the same sender counts once. |
| `talk` | string, 22–64 characters | The conversation. Chosen by the side that knocks. |
| `from`, `to` | address | Both sides, in readable form. |
| `sent`, `expires` | Unix time | An envelope is valid for at most one hour. After that an inbox refuses it. |

Unknown fields are refused here, so that nothing readable is added without a new version of the protocol.

## Inside

```json
{ "text": "Sure. Is everyone in the US?", "answer": "yes" }
```

| Name | Type | |
|---|---|---|
| `text` | string, up to 30,000 bytes | Always present, may be empty. Characters that JSON escapes count more than once towards the 64 KB, so write text outside ASCII as UTF-8 and not as `\u` escapes. |
| `answer` | string | Required in type `answer`, and not allowed in any other: `yes`, `no` or `human`. |

The answer is encrypted too. An inbox sees that somebody answered, but not whether it was a yes.

## How it is built

1. Serialize `outside` and encode it as base64url. This string is used as is from now on.
2. Encrypt `inside` with HPKE to `keys.lock` of the receiver. Pass `a2b-message-v1.` + `outside` as `info`.
3. `sealed` is the 32-byte encapsulated key followed by the ciphertext, as base64url.
4. Sign the ASCII string `a2b-message-v1.<outside>.<sealed>` with Ed25519.

TypeScript:

```ts
import { seal } from "a2bprotocol";

// myKeys: from newKeys(). myCard: { card, signature }, as your domain serves it. theirCard: from openCard()
const envelope = await seal({ keys: myKeys, card: myCard }, theirCard, {
  type: "knock",
  talk: "BTiSK0y4OeVyeAjJMM9W807M",
  from: "buyer@acme.com",
  to: "hello@sunny.com",
  inside: { text: "We are 40 people. What would health cover cost?" },
});
```
Python, opening one:

```py
import base64
from cryptography.hazmat.primitives.hpke import AEAD, KDF, KEM, Suite

raw = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
suite = Suite(KEM.X25519, KDF.HKDF_SHA256, AEAD.AES_256_GCM)
info = f"a2b-message-v1.{envelope['outside']}".encode()
inside = suite.decrypt(raw(envelope["sealed"]), my_private_key, info=info)
```

Two details matter:

- **The strings that are sent are the strings that are signed.** Nothing is parsed and written again before signing, so there is no canonical JSON to disagree about.
- **`outside` is bound to the ciphertext.** Move `sealed` into another envelope and it no longer decrypts.

## One set of algorithms

| Purpose | Algorithm |
|---|---|
| Signatures | Ed25519, [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032) |
| Encryption | HPKE base mode, [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180) |
| Key agreement | DHKEM(X25519, HKDF-SHA256) |
| Key derivation | HKDF-SHA256 |
| Content | AES-256-GCM |

There is no negotiation, so there is nothing to downgrade. Other algorithms need a new protocol version.

HPKE uses a new sender key for every envelope, but the receiver's key stays the same. Somebody who steals the private key can open every envelope they recorded earlier. There is no forward secrecy on the receiver's side.

Normative text: [section 3](../../SPEC.md#3-envelope)
