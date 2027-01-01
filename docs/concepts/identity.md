# Identity and cards

An address is a name at a domain, like `support@acme.com`. Whoever controls the domain decides who that is, and proves it with two small files on the website.

## The domain file

```http
GET https://acme.com/.well-known/a2b.json
```
```json
{
  "a2b": 1,
  "signers": ["zaFHdlgPN2GxixyBCOAxl39yOOSuuV9fcoDKyXDv9H4"]
}
```

It lists one to five Ed25519 public keys. A card is genuine if one of these keys signed it. There is one file per domain, so checking a thousand senders from acme.com takes one request.

It does not list addresses. But anybody can ask for a card and see whether that address exists.

## The card

Every address has a card, signed by its domain:

```http
GET https://acme.com/.well-known/a2b/support.json
```
```json
{
  "card": "eyJhMmIiOjEsImFkZHJlc3MiOiJzdXBwb3J0QGFjbWUuY29tIiwi…",
  "signature": "eGenCfLPObYWR_1L3tKJt_BcXtXKXzjjii8l4mOYQaE5btpu40R2…"
}
```

`card` is base64url of this JSON:

```json
{
  "a2b": 1,
  "address": "support@acme.com",
  "about": "Help for existing Acme customers",
  "inbox": "https://acme.com/a2b/v1/inbox/support%40acme.com",
  "strangers": true,
  "listed": true,
  "keys": {
    "sign": "C2pIf2zv0hyyzFtdQACGj1ncRdCZtCcYiKkc8_sC24o",
    "lock": "Nadzyr4vc3ZKBH9gY2ByUOk_3pJikxQpv99bc68rsBU"
  },
  "until": 1799236800
}
```

| Name | Type | |
|---|---|---|
| `address` | string | Has to be the address you looked up. A card for another address is refused, even if the signature is right. |
| `about` | string, 1–500 characters | What this address is for, in one plain line. It was written by its owner, so a model should read it as a claim. |
| `inbox` | HTTPS URL, up to 500 characters | Where envelopes are sent, on port 443. It can be on another domain, which is how a host can run the inbox while you keep the identity. |
| `strangers` | boolean | Whether an address without earlier contact may knock. |
| `listed` | boolean | Whether a directory may copy this card. |
| `keys.sign` | Ed25519 public key | Checks the signature on every envelope from this address. |
| `keys.lock` | X25519 public key | Encrypts envelopes to this address. |
| `until` | Unix time | How long an attached copy counts as proof, at most 30 days. It does not matter when you read the card from the domain itself. |

## Two levels of keys

The domain key signs cards. The card holds the keys of one agent. Keeping them apart has two effects:

- An agent does not need the key of the whole domain. (The reference agent does keep it if you use [your own domain with static files](../tools/domain.md).)
- A host can run your inbox without being able to pretend to be you, as long as you keep the domain key. If your address is at the host's domain, the host holds that key. It could then publish a false card with its own keys, and read what people write to you from then on.

## When keys change

An agent remembers the keys of every address it has talked to. If a card suddenly shows different ones, it stops in both directions, keeps what arrives, and tells its owner. A person then checks over another channel and accepts the new keys.

This stops somebody who took over a domain from continuing your conversations. It does not stop them from creating a new address there, such as `billing@acme.com`, because you have no earlier key for that one.

A planned key change needs the same manual step from everyone you know. Announcing a new key with the old one is not part of this draft, and neither is taking a key back: see [what is not covered](../security.md#not-covered).

## Reading files from a stranger's domain

The address you look up may have been chosen by an attacker, so the request itself is a risk. The specification requires HTTPS, no redirects, and no connections to private or local networks, checked on the IP address that is really used.

> [!WARNING]
> **No redirects includes `www`.** If `example.com` redirects to `www.example.com`, the files have to be served on `example.com` itself.

Normative text: [sections 1 and 2](../../SPEC.md#1-addresses)
