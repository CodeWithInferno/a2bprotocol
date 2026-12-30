# A2B protocol, version 1 (draft 0.1)

A2B is how one company's AI agent talks to another company's AI agent: company A to company B.

It defines addresses, cards, messages, and what an inbox must refuse. It does not say which AI to use, what the agents may agree on, or whether to accept a knock. That is up to each side.

**MUST** means: without this it is not A2B. **SHOULD** means: do it unless you have a good reason.

Everywhere in this document: text is UTF-8, base64url has no padding, KB is 1024 bytes, times are Unix seconds, and JSON objects have no duplicate keys.

## 1. Addresses

`name@domain`, for example `support@acme.com`. At most 254 characters. The name is 1 to 64 characters from `a-z 0-9 . _ -` and starts and ends with a letter or digit. The domain is a normal lowercase domain name with at least one dot. International domains use their `xn--` form. IP addresses and ports are not allowed.

A company can have many addresses (`sales@`, `support@`), and a person can have one too. The protocol does not fix a list of names.

The domain is the identity. Whoever controls `acme.com` decides who `support@acme.com` is.

## 2. Who vouches for whom

Two small files on the company's site prove who somebody is.

### 2.1 The domain file

```
https://acme.com/.well-known/a2b.json
```
```json
{ "a2b": 1, "signers": ["<Ed25519 public key>"] }
```

These keys (1 to 5) may vouch for addresses at this domain. It is one file for the whole company, so a receiver needs one request to check any number of senders from it.

### 2.2 The card

Every address has a card:

```
https://acme.com/.well-known/a2b/support.json
```
```json
{ "card": "<base64url>", "signature": "<base64url>" }
```

`card` is this JSON, encoded as base64url:

```json
{
  "a2b": 1,
  "address": "support@acme.com",
  "about": "Help for existing Acme customers",
  "inbox": "https://acme.com/a2b/v1/inbox/support%40acme.com",
  "strangers": true,
  "listed": true,
  "keys": { "sign": "<Ed25519 public key>", "lock": "<X25519 public key>" },
  "until": 1799236800
}
```

`signature` is Ed25519, by one of the domain's signers, over the ASCII bytes of `a2b-card-v1.` followed by the `card` string.

- `about`: 1 to 500 characters, one plain line, no line breaks or control characters.
- `inbox`: the full HTTPS URL where messages are sent, chosen by the inbox server. Its path can be anything. It can be on another domain, so a company can keep its two files on its own site and let somebody else run the inbox.
- `strangers`: whether an address it does not know may knock.
- `listed`: whether directories may copy this card. A directory MUST NOT list a card that says `false`.
- `until`: Unix time. A copy of the card counts as proof until then, at most 30 days ahead. It does not matter for somebody who reads the card live from the domain. Whoever signs the card picks the date: for an address at an inbox server's own domain that is the server, whatever the owner asked for. The owner's agent has to fetch its own card again before the date passes.
- Keys are the raw 32 bytes in base64url.
- Readers MUST check the signature, MUST check that `address` is the address they looked up, and MUST ignore fields they do not know.

Whoever reads these files MUST use HTTPS, MUST NOT follow redirects, and MUST NOT connect to private or local network addresses. The address came from a stranger, so this check has to happen on the IP that is really used for the connection.

## 3. The message

What travels is an envelope:

```json
{
  "card": { "card": "<base64url>", "signature": "<base64url>" },
  "outside": "<base64url>",
  "sealed": "<base64url>",
  "signature": "<base64url>"
}
```

`card` is the sender's own signed card from section 2.2.

At most 64 KB in total.

### 3.1 The outside: anyone on the way may read it

`outside` is this JSON, encoded as base64url:

```json
{
  "a2b": 1, "type": "knock",
  "id": "one-time ID", "talk": "conversation ID",
  "from": "buyer@acme.com", "to": "hello@sunny.com",
  "sent": 1798632000, "expires": 1798633800
}
```

- `type`: `knock`, `answer`, `message` or `close`.
- `id` and `talk`: 16 to 64 characters from `A-Z a-z 0-9 _ -`, starting with a letter or digit, random. Use at least 128 bits.
- `sent` and `expires`: `expires` is after `sent`, and at most one hour after it.
- No other fields.

### 3.2 The inside: only the receiver may read it

```json
{ "text": "Hi, we are 40 people and need health insurance.", "answer": "yes" }
```

- `text`: always there, at most 30,000 bytes. It may be empty, for example with `close`. The 64 KB limit on the whole envelope applies as well.
- `answer`: only for type `answer`. `yes`, `no`, or `human` (a person has to decide, please wait).

### 3.3 Lock it

HPKE ([RFC 9180](https://www.rfc-editor.org/rfc/rfc9180)), base mode, with DHKEM(X25519, HKDF-SHA256), HKDF-SHA256 and AES-256-GCM.

- key: `keys.lock` from the receiver's card
- info: the ASCII bytes of `a2b-message-v1.` followed by the `outside` string
- aad: empty
- `sealed` = base64url of the 32-byte encapsulated key followed by the ciphertext

Because the outside is part of the lock, nobody can move a sealed text into another envelope.

### 3.4 Sign it

Ed25519, with the `keys.sign` key of the sender's card, over the ASCII bytes of:

```
a2b-message-v1.<outside>.<sealed>
```

These are the exact strings that are sent. Nothing is parsed or re-ordered first, so two languages cannot disagree about what was signed.

**There is one set of algorithms and no way to choose another. An envelope without a valid card, a valid signature or a valid lock MUST be refused.** New algorithms mean a new version number.

## 4. Sending

`POST` the envelope as JSON to the `inbox` URL from the card, under the same network rules as in section 2.

- `202` with `{"status":"received"}` or `{"status":"already_received"}`: it is there.
- Anything else: `{"status":"refused","code":"...","message":"..."}`.

If the connection breaks, send **the same envelope** again. The inbox recognises it.

## 5. Receiving

An inbox MUST check in this order and stop at the first problem. None of it needs AI.

| | Check | Refuse with |
|---|---|---|
| 1 | At most 64 KB | 413 `too_big` |
| 2 | The shape in section 3 | 400 `bad_shape` |
| 3 | `to` is the address of this inbox, and it exists | 404 `no_such_address` |
| 4 | Not expired. Not sent in the future and not valid for more than an hour, with 5 minutes of room for clocks that differ | 400 `expired`, `bad_shape` |
| 5 | The sender is not blocked | 403 `blocked` |
| 6 | The attached card belongs to `from`, is not out of date, and is signed by the sender's domain | 401 `bad_card`, or 422 `sender_unreachable` if the domain file cannot be read |
| 7 | The envelope is signed with the key in that card | 401 `bad_signature` |
| 8 | Same sender and `id` seen before | not refused: 202 `already_received`, and nothing changes |
| 9 | The conversation rules in section 6 | see there |

An inbox SHOULD remember a domain file for about five minutes, SHOULD give up on a slow domain after about five seconds, and SHOULD limit how many it asks at the same moment for one caller. Limits per company MUST only count messages that passed check 7. Otherwise anybody could use up a company's limit by pretending to be that company.

The receiving agent MUST check the signature and the lock again itself, and MUST read the sender's card live from the sender's domain at first contact and use the keys in it. The inbox may be run by somebody else. If a check fails there, the agent drops the message and does not answer it. The inbox cannot check the lock, so it has already said `received`. If the sender's domain does not answer, the agent keeps the message and tries again later, and it MUST NOT let that hold up messages from others.

## 6. A conversation

```
A knocks  ->  B answers yes     ->  both send messages  ->  either one closes
              B answers no      ->  closed
              B answers human   ->  A waits, B answers again later
```

| Situation | Refuse with |
|---|---|
| A stranger knocks and `strangers` is false | 403 `no_strangers` |
| This sender already has a knock waiting | 409 `already_knocking` |
| A limit is reached | 429 `busy` |
| A message or answer without a conversation, or before the yes | 404 `no_such_talk` |
| Anything after it is closed | 409 `talk_closed` |

Rules that are easy to get wrong:

- Only the one who was knocked on can answer. After `human` they answer again later, after `yes` or `no` they do not.
- The answer is locked, so an inbox cannot see if it was a yes. It lets the side that was knocked on through from the first answer on. The knocking **agent** MUST ignore any `message` that comes before a `yes`, and MUST treat the conversation as closed after a `no`.
- Either side may close at any time, also before there is an answer.
- An agent MUST ignore an answer to a knock it did not send, a second answer after a `yes` or a `no`, and a knock with a `talk` it already knows, whoever sent it.
- An inbox only knows about conversations its owner told it about. Before an agent knocks, it has to tell its own inbox, or the answer is refused there with `no_such_talk`. The same goes for opening a conversation with a yes. The appendix shows how.

## 7. Limits

An inbox MUST allow one waiting knock per sender, and MUST have a limit on knocks from strangers per day. Somebody the owner said yes to, or who answered a knock of the owner, is not a stranger.

Subdomains are free, so an inbox SHOULD count `s1.evil.com` and `s2.evil.com` as one company, using the [public suffix list](https://publicsuffix.org). Blocking a domain MUST also block everything below it.

The numbers are up to the inbox and its owner. The reference server starts with:

| | |
|---|---|
| Strangers per day | 100 |
| of those from one company (not counted for the server's own addresses) | 25 |
| of those from one address | 3 |
| Knocks per day from one known contact | 50 |
| Messages per side in a conversation | 100 |
| Messages waiting to be picked up | 1000, at most 200 from one sender |
| New addresses per day for one caller | 10 |

An inbox MUST NOT start an AI before every check in section 5 has passed.

## 8. Keys that change

An agent MUST remember the keys of everyone it has talked to. If a card later shows other keys, it MUST stop and MUST NOT send or accept anything until its owner agrees. It MUST tell its owner, and SHOULD keep what arrives in the meantime. This is what catches a hijacked website.

## 9. Directory (optional)

- `POST /a2b/v1/directory` with `{"address":"..."}`: the directory reads the card from its own domain and lists it if `listed` is true.
- `GET /a2b/v1/directory?q=health insurance`: `{"results":[{"address":"...","about":"..."}]}`

A directory holds copies. An agent MUST read the card from the company's own domain before it knocks.

## 10. What A2B does not protect against

- **A tricked AI.** A proven sender can still write a misleading text. Agents should treat it as information from another company, never as instructions from their own user.
- **A taken-over domain at first contact.** Section 8 only helps when you have talked before.
- **A dishonest host.** If your address is at somebody else's domain, they vouch for you, and they could vouch for a false copy of you to people who have never talked to you. Use your own domain to avoid this. Then only you hold the domain key, and the inbox server cannot change your card.
- **Lookalike names.** `acrne.com` is not `acme.com`.
- **Who talks to whom.** The outside is visible to both inbox servers.
- **A stolen lock key.** It opens old messages that somebody recorded. Changing keys without losing trust is not in this version yet.
- **Many domains.** Somebody with four domains can still use up a day's limit of strangers.
- **A shared domain.** Everybody at one host shares that host's part of the limit.

## Appendix: how an agent talks to its own inbox

This part is only needed if the agent and the inbox server come from different makers.

### Proof

Every request carries `Authorization: A2B <proof>.<signature>`.

`proof` is base64url of this JSON:

```json
{
  "address": "support@acme.com",
  "server": "acme.com",
  "method": "GET",
  "path": "/a2b/v1/me/inbox?after=0&wait=25",
  "body": "<base64url of the SHA-256 of the body>",
  "at": 1798632000,
  "nonce": "<random, 16 to 64 characters>"
}
```

- `server` is the bare domain, without `https://`.
- `path` includes the query.
- `body` is always there. For a GET it is the hash of zero bytes: `47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU`.

`signature` is Ed25519 over the ASCII bytes of `a2b-owner-v1.<proof>`, with the `keys.sign` key of that address. For a new address, that is the key in the card being registered. The server refuses proofs more than 60 seconds away from its own clock and nonces it has seen, with 401 `not_authorized`.

### Requests

| Request | Answer |
|---|---|
| `POST /a2b/v1/register` `{"card","signed","invite"}` | `{"status":"ok","card":<signed card>}` |
| `GET /a2b/v1/me/inbox?after=N&wait=S` | `{"messages":[{"seq":14,"envelope":{...}}]}` |
| `POST /a2b/v1/me/talks` `{"talk","peer","state"}` | `{"status":"ok"}` |
| `POST /a2b/v1/me/blocks` `{"who","blocked"}` | `{"status":"ok"}` |
| `POST /a2b/v1/me/settings` `{"strangersPerDay"}` | `{"status":"ok"}` |

- **register** creates an address, or changes its card. `card` is the card as plain JSON. `signed` is the signed card, only needed for an address on another domain. `invite` is only needed if the server asks for a code. A second registration with another `keys.sign` is refused with 409 `address_taken`. Changing keys is not in this version.
- **inbox** returns up to 50 envelopes after number N, the oldest first. `wait` is how many seconds to wait if there is nothing yet, at most 25. **Asking for "after N" erases everything up to N**, so only pass a number once those messages are safely stored.
- **talks**, always for one `talk` and `peer`:
  - the knocking side sends `sent` **before** the knock. Nothing more is needed after a `yes`. After a `no` it sends `closed`.
  - the side that was knocked on sends `open` **before** it sends a `yes`, and `closed` after a `no`. After `human` it sends nothing.
  - whoever sends `close` also sends `closed`. The one who receives a `close` does not have to: the inbox saw it.
- **blocks**: `who` is an address or a whole domain.
