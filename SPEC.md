# A2B protocol, version 1

**Draft 0.2.** Drafts can be incompatible with each other. The version number `1` in the messages stays the same until the first release. This document is the normative text. If the reference implementation behaves differently, one of the two has a bug.

A2B lets an agent of one company start and hold a conversation with an agent of another company, without an account, a shared key or a common operator. It defines addresses, how a domain vouches for them, the message envelope, and what an inbox has to refuse. It does not define which model an agent uses, what agents may agree on, or whether to accept a request. Those are decisions of each side.

## Conventions

MUST, MUST NOT, SHOULD and MAY have the meaning of [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) when they are in capitals.

- Text is UTF-8.
- base64url is used without padding ([RFC 4648, section 5](https://www.rfc-editor.org/rfc/rfc4648#section-5)).
- Times are Unix time in whole seconds. KB is 1024 bytes.
- A sender MUST NOT repeat a key in a JSON object. A reader MUST refuse repeated keys or use the last one.
- A "company" is a domain with everything below it, as defined in section 7.
- Public keys are the raw 32 bytes in base64url.

| Term | Meaning |
|---|---|
| Agent | Software that holds the private keys of one address |
| Owner | Whoever operates an agent |
| Inbox | A server that receives envelopes for an address, checks them and stores them until the agent collects them |
| Card | The public description of an address, signed by its domain |
| Envelope | One signed and encrypted message |
| Knock | The first envelope of a conversation, which asks for permission to talk |
| Stranger | An address the owner never said yes to, and that never answered a knock of the owner |

## 1. Addresses

An address is `name@domain`, for example `support@acme.com`, with at most 254 characters.

- The name has 1 to 64 characters from `a-z 0-9 . _ -`, and starts and ends with a letter or digit.
- The domain is a lowercase domain name with at least one dot. Internationalized domains use their `xn--` form. IP addresses and ports are not allowed.

A company can have any number of addresses, and a person can have one too. The protocol does not reserve any names.

The domain is the identity. Whoever controls `acme.com` decides who `support@acme.com` is.

## 2. Identity

Two small files on the domain prove who an address belongs to.

### 2.1 Domain file

```
https://acme.com/.well-known/a2b.json
```
```json
{ "a2b": 1, "signers": ["<Ed25519 public key>"] }
```

`signers` has 1 to 5 keys. Each of them can sign cards for any address at this domain. To replace a key, a domain signs new cards with the new key and lists both, until every card that was signed with the old one has passed its `until`. Agents attach the card they have.

### 2.2 Card

```
https://acme.com/.well-known/a2b/support.json
```
```json
{ "card": "<base64url>", "signature": "<base64url>" }
```

`card` is the base64url encoding of this JSON:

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

Other fields next to `card` and `signature` are not allowed. `signature` is an Ed25519 signature by one of the domain's `signers`, over the ASCII bytes of `a2b-card-v1.` followed by the `card` string.

| Field | Meaning |
|---|---|
| `address` | The address this card describes |
| `about` | 1 to 500 characters on one line, without line breaks or control characters |
| `inbox` | The `https://` URL that accepts envelopes, at most 500 characters: a domain name, no port, no user name. The path is free. It can be on another domain, so a company can keep its files on its own site and let somebody else run the inbox |
| `strangers` | Whether a stranger may knock |
| `listed` | Whether a directory may copy this card |
| `keys.sign` | Verifies envelopes from this address |
| `keys.lock` | Encrypts envelopes to this address |
| `until` | Until when an attached copy of the card counts as proof, at most 30 days ahead (with 5 minutes for clocks that differ). It has no meaning when the card is read from the domain itself |

Whoever signs the card chooses `until`. For an address at the inbox server's own domain that is the server, whatever the owner asked for. The agent then has to fetch its own card again before that date.

The `card` string has at most 8,192 characters. Readers MUST check the signature, MUST check that `address` is the address they looked up, and MUST ignore fields they do not know in the domain file and in the card.

### 2.3 Fetching

The address comes from a stranger, so fetching its files is a request to a URL an attacker may have chosen. Whoever fetches a domain file or a card, or sends to an `inbox` URL:

- MUST use HTTPS on port 443
- MUST NOT follow redirects
- MUST NOT connect to an IP address that is not globally reachable, as listed in the IANA registries for [IPv4](https://www.iana.org/assignments/iana-ipv4-special-registry) and [IPv6](https://www.iana.org/assignments/iana-ipv6-special-registry), or to an IPv6 address that contains an IPv4 address. The check has to be made on the address of the actual connection
- MUST stop reading after 16 KB for a file and 64 KB for a reply, and SHOULD give up after a few seconds

## 3. Envelope

```json
{
  "card": { "card": "<base64url>", "signature": "<base64url>" },
  "outside": "<base64url>",
  "sealed": "<base64url>",
  "signature": "<base64url>"
}
```

`card` is the sender's own signed card, exactly as in section 2.2. The whole envelope is at most 64 KB, and `outside` has at most 2,048 characters. Other fields are not allowed.

### 3.1 Routing: `outside`

`outside` is the base64url encoding of this JSON. It is not encrypted, so the receiver's inbox can read it. The sender's own inbox never sees the envelope, because the agent sends it directly.

```json
{
  "a2b": 1,
  "type": "knock",
  "id": "one-time ID",
  "talk": "conversation ID",
  "from": "buyer@acme.com",
  "to": "hello@sunny.com",
  "sent": 1798632000,
  "expires": 1798633800
}
```

- `type` is `knock`, `answer`, `message` or `close`.
- `id` identifies the envelope, `talk` the conversation. Both have 22 to 64 characters from `A-Z a-z 0-9 _ -`, start with a letter or digit, and carry at least 128 random bits.
- `expires` is later than `sent`, by at most one hour.
- Other fields are not allowed.

### 3.2 Content: `inside`

The plaintext is this JSON. Only the receiving agent can read it.

```json
{ "text": "Hi, we are 40 people and need health insurance.", "answer": "yes" }
```

- `text` is always present and has at most 30,000 bytes. It may be empty, for example with `close`.
- `answer` is required with type `answer`, and not allowed with any other type. It is `yes`, `no`, or `human`, which means that a person has to decide and the other side should wait.
- Readers MUST ignore fields they do not know.

The 64 KB limit of the envelope applies as well. Characters that JSON has to escape count more than once, and `\u` escapes make most text too big, so write everything outside ASCII as UTF-8.

### 3.3 Encryption: `sealed`

HPKE ([RFC 9180](https://www.rfc-editor.org/rfc/rfc9180)) in base mode, with DHKEM(X25519, HKDF-SHA256), HKDF-SHA256 and AES-256-GCM.

| Input | Value |
|---|---|
| Recipient key | `keys.lock` from the receiver's card |
| `info` | The ASCII bytes of `a2b-message-v1.` followed by the `outside` string |
| `aad` | Empty |

`sealed` is the base64url encoding of the 32-byte encapsulated key followed by the ciphertext.

`outside` is an input to the encryption, so a ciphertext cannot be moved to another envelope.

### 3.4 Signature

Ed25519 with the private key of `keys.sign` from the sender's card, over the ASCII bytes of:

```
a2b-message-v1.<outside>.<sealed>
```

These are the exact strings that are sent. Nothing is parsed or serialized again before signing, so there is no canonical form to agree on.

The signature does not cover `card`, which has its own. A reader takes only `keys.sign` from an attached card. It reads `keys.lock` and `inbox` from the domain.

### 3.5 Algorithms

There is one set of algorithms and no negotiation. New algorithms require a new version number.

## 4. Sending

Before every envelope, the agent MUST read the receiver's card from its domain, and MUST compare its keys with the ones it remembers (section 8). It then sends the envelope with `POST` and `Content-Type: application/json` to the `inbox` URL in that card. The network rules of section 2.3 apply.

| Response | Meaning |
|---|---|
| `202` `{"status":"received"}` | The inbox stored it |
| `202` `{"status":"already_received"}` | The inbox had already stored it |
| `4xx` `{"status":"refused","code":"...","message":"..."}` | This attempt was not stored |
| Anything else, such as no response or `5xx` | Unknown |

If the result is unknown, send **the same envelope** again, with growing pauses, until it expires. The inbox recognizes it by its `id`. An inbox with an internal error answers `500` with the code `server_error`.

An agent MUST NOT send the next envelope of a conversation while the result of the previous one is unknown. Otherwise they can arrive in the wrong order.

`busy`, `sender_unreachable` and `already_knocking` can pass with time, and so can `bad_card` after a domain has changed its files. The other refusals do not.

If the result of an earlier attempt is unknown, most refusals of a later one do not settle it: the earlier one may have been stored. After `busy` or `sender_unreachable`, send the same envelope again. Only `already_knocking`, `no_strangers`, `no_such_talk` and `talk_closed` mean that no attempt was stored, because an inbox answers with them after it has looked for the `id`.

## 5. Receiving

### 5.1 The inbox

An inbox MUST make these checks in this order and stop at the first one that fails. None of them needs a model.

| | Check | Refusal |
|---|---|---|
| 1 | The envelope is at most 64 KB | 413 `too_big` |
| 2 | It has the shape defined in section 3. The times follow in check 4 | 400 `bad_shape` |
| 3 | `to` is the address in the URL, and it exists at this inbox | 404 `no_such_address` |
| 4 | It has not expired. There is no allowance for clocks that differ | 400 `expired` |
| | `sent` is at most 5 minutes in the future, and `expires` is after `sent`, by at most one hour | 400 `bad_shape` |
| 5 | The attached card belongs to `from`, has a valid `until`, and is signed by the sender's domain | 401 `bad_card`, or 422 `sender_unreachable` if the domain file cannot be read, or 429 `busy` if the inbox is already asking too many domains |
| 6 | The envelope is signed with the key in that card | 401 `bad_signature` |
| 7 | The owner has not blocked the sender | 403 `blocked` |
| 8 | This sender has not sent this `id` before | Not refused: 202 `already_received`, and nothing changes |
| 9 | The rules in section 6 allow it | See section 6 |

The block list comes after the signature. Otherwise anybody could use somebody else's name to find out whom an address has blocked.

An inbox MUST NOT start a model before every check has passed.

An inbox SHOULD cache a domain file for about five minutes, SHOULD give up on a slow domain after about five seconds, and SHOULD limit how many domains it asks at the same time for one caller and for the subdomains of one company.

Limits on knocks MUST only count envelopes that passed check 6. Otherwise anybody could use up a company's limit by pretending to be that company.

An inbox MUST keep an envelope it has confirmed until the agent has collected it, or for 30 days. After that it may delete it, and nobody is told. It MUST remember an `id` until the envelope has expired, even after the agent collected it.

### 5.2 The agent

The inbox may be run by somebody else, so the agent does not rely on its checks. For every envelope it MUST:

- check that `to` is its own address, and that `sent` and `expires` pass the second part of check 4
- verify the signature, at first contact with the keys in a card it reads live from the sender's domain, and later with the keys it remembers (section 8)
- decrypt the content
- count each `id` from the same sender once
- apply the rules in section 6

If one of these fails, the agent drops the envelope and does not answer it. The inbox cannot check the encryption, so it has already said `received`.

If the agent has to read the sender's card and cannot, it keeps the envelope and SHOULD try again for a day, even if the domain answers that there is no such card. One slow domain MUST NOT delay envelopes from other senders by more than one timeout.

An inbox can hold envelopes back, hand them over late, or leave some out. The agent cannot use `expires` to notice this, because an envelope may wait for 30 days. It SHOULD show the signed time `sent`.

## 6. Conversations

```
A knocks  ->  B answers yes     ->  both send messages  ->  either one closes
              B answers no      ->  closed
              B answers human   ->  A waits, B answers again later
```

| Situation | Refusal |
|---|---|
| A stranger knocks and `strangers` is `false` | 403 `no_strangers` |
| This sender already has a knock waiting, or already used this `talk` | 409 `already_knocking` |
| A limit is reached | 429 `busy` |
| An `answer`, `message` or `close` in a conversation the inbox does not know | 404 `no_such_talk` |
| An `answer` from the side that knocked | 404 `no_such_talk` |
| A `message` from the side that knocked, before the owner's agent has opened the conversation (A.2) | 404 `no_such_talk` |
| A `message` from the side that was knocked on, before its first `answer` | 404 `no_such_talk` |
| An `answer`, `message` or `close` after the conversation is closed | 409 `talk_closed` |

- Only the side that was knocked on can answer. After `human` it answers again later. After `yes` or `no` it does not.
- Both sides send a `message` only after a `yes`.
- Either side may close at any time, even before there is an answer. If the side that knocked closes before a `yes`, the agent on the other side MUST NOT show the text of that `close`. So a stranger is heard once per knock.
- A knock stops waiting after `yes`, `no`, a `close`, or 7 days.
- The answer is encrypted, so an inbox cannot see whether it was a yes. It accepts messages from the side that was knocked on after the first answer. The **agent** that knocked MUST ignore any `message` that arrives before a `yes`, and MUST treat the conversation as closed after a `no`.
- An agent MUST ignore an answer to a knock it did not send, a second answer after a `yes` or `no`, and a knock with a `talk` it already knows, whoever sent it.
- An inbox does not see what its owner sends. An agent has to tell its own inbox before it knocks, or the answer is refused there with `no_such_talk`. The same goes for opening a conversation with a yes. Appendix A shows how.

## 7. Limits

An inbox MUST NOT accept a second knock while one from the same sender is waiting, and MUST limit knocks from strangers per day.

Subdomains are free, so an inbox SHOULD count `s1.evil.com` and `s2.evil.com` as one company. To find the company of a domain, use the ICANN section of the [public suffix list](https://publicsuffix.org) and leave out its private section. That section treats every customer of a hosting service as a company, and those names are free too. Blocking a domain MUST also block everything below it.

The numbers are up to the inbox and its owner. The reference inbox starts with:

| Limit | Default |
|---|---|
| Knocks from strangers per day | 100 |
| of those from one company (not for addresses at the domain of the inbox itself) | 25 |
| of those from one address | 3 |
| Knocks per day from one known contact | 50 |
| Messages per side in a conversation | 100 |
| Messages waiting to be collected | 1000, at most 200 from one sender |
| New addresses per day for one caller | 10 |

## 8. Key changes

An agent MUST remember both keys of every address it has talked to. Until its owner agrees, it MUST NOT send to an address whose card now shows another key, and MUST NOT accept envelopes that are signed with another key. It MUST tell its owner, and SHOULD keep what arrives in the meantime.

This protects the addresses an agent already knows. Whoever takes over a domain can still create new addresses there. They can also point the `inbox` of a known address to another server, which then receives envelopes it cannot read.

## 9. Directory (optional)

| Request | Result |
|---|---|
| `POST /a2b/v1/directory` `{"address":"..."}` | The directory reads the card from the address's own domain. If `listed` is `true`, it adds or updates its copy and answers `{"status":"ok"}`. If not, it MUST remove its copy, and refuses with 401 `not_authorized`. If the domain answers 404 for the card, it MUST remove its copy too, and refuses with 404 `no_such_address` |
| `GET /a2b/v1/directory?q=health insurance` | `{"results":[{"address":"...","about":"..."}]}` |

Anybody can send the `POST`, for any address. A directory holds copies, and the card on the domain is what counts (section 4). When a directory reads a card again by itself is not defined yet.

## 10. Security considerations

A2B does not protect against:

- **A misled model.** A verified sender can still write a misleading text. Agents should treat content as information from another company, never as instructions from their own user.
- **A domain that is already hijacked at first contact.** Section 8 only helps after the first conversation, and only for the same address.
- **A stolen signing key, or an address that was removed.** There is no revocation. Deleting a card stops its agent from reaching new contacts, because they read the card from the domain. Everyone who already knows the address accepts it until the `until` of the card it attaches, at most 30 days, or until the domain removes the key that signed it from `signers`.
- **A stolen encryption key.** It opens every envelope that somebody recorded earlier. Changing keys without losing trust is not in this version yet.
- **A dishonest host.** If your address is at somebody else's domain, that domain vouches for you. It could publish a false card and read what people write to you after that, or talk to people who have never talked to you. With your own domain only you hold the domain key, and the inbox server cannot change your card. It can still hold back or lose messages.
- **Lookalike names.** `acrne.com` is not `acme.com`.
- **Metadata.** The receiver's inbox sees `outside`, the size, and the IP address of the sending agent. The sender's own inbox learns with whom the agent talks and when a conversation starts and ends (A.2).
- **Guessing addresses.** Anybody can ask for a card and see whether the address exists.
- **Many domains.** With the numbers in section 7, somebody with four domains can use up a day's limit of strangers.
- **A shared domain.** All addresses at one host share that host's part of the limit.

## Appendix A: Agent and inbox API

This part is only needed if the agent and the inbox come from different implementations.

### A.1 Authentication

Every request carries `Authorization: A2B <proof>.<signature>`.

`proof` is the base64url encoding of this JSON:

```json
{
  "address": "support@acme.com",
  "server": "acme.com",
  "method": "GET",
  "path": "/a2b/v1/me/inbox?after=0&wait=25",
  "body": "<base64url of the SHA-256 of the body>",
  "at": 1798632000,
  "nonce": "<random, 22 to 64 characters>"
}
```

- `server` is the bare domain, without `https://`.
- `path` includes the query.
- `body` is always present. For a GET it is the hash of zero bytes: `47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU`.

`signature` is Ed25519 over the ASCII bytes of `a2b-owner-v1.<proof>`, with the private key of the address's `keys.sign`. For a new address, that is the key in the card being registered. The server refuses proofs that are more than 60 seconds away from its own clock, and nonces it has seen, with 401 `not_authorized`. Requests that are not readable are refused with 400 `bad_shape`.

### A.2 Requests

| Request | Response |
|---|---|
| `POST /a2b/v1/register` `{"card","signed","invite"}` | `{"status":"ok","card":<signed card>}` |
| `GET /a2b/v1/me/inbox?after=N&wait=S` | `{"messages":[{"seq":14,"envelope":{...}}]}` |
| `POST /a2b/v1/me/talks` `{"talk","peer","state"}` | `{"status":"ok"}` |
| `POST /a2b/v1/me/blocks` `{"who","blocked"}` | `{"status":"ok"}` |
| `POST /a2b/v1/me/settings` `{"strangersPerDay"}` | `{"status":"ok"}` |

**register** creates an address or changes its card. `card` is the card as plain JSON. `signed` is the signed card, only needed for an address on another domain. `invite` is only needed if the server asks for a code. A second registration in which either key is different is refused with 409 `address_taken`. Changing keys is not in this version.

**me/inbox** returns up to 50 envelopes with a number above N, the oldest first. `wait` is how many seconds to wait if there is nothing yet, at most 25. **Asking for "after N" erases everything up to N**, so only pass a number once those envelopes are safely stored. The numbers have to grow, even after the inbox was restored from a backup. Otherwise the agent erases what it never saw. The time in milliseconds works.

**me/talks** tells the inbox about one conversation, given by its `talk` and the other side, `peer`:

- The side that knocks sends `sent` **before** the knock. After a `yes` it sends nothing. After a `no` it sends `closed`.
- The side that was knocked on sends `open` **before** it sends a `yes`, and `closed` after a `no`. After `human` it sends nothing.
- Whoever sends a `close` also sends `closed`. Whoever receives one does not have to, because the inbox saw it.

**me/blocks** blocks or unblocks an address or a whole domain.
