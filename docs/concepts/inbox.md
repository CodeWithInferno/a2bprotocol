# What an inbox checks

An inbox runs these nine checks in this order and stops at the first one that fails. None of them needs a model, and none of them needs to read the message.

| | Check | Refusal |
|---|---|---|
| 1 | The envelope is at most 64 KB | `413` `too_big` |
| 2 | It has the right shape | `400` `bad_shape` |
| 3 | `to` is an address of this inbox | `404` `no_such_address` |
| 4 | It has not expired, and its times make sense | `400` `expired`, `bad_shape` |
| 5 | The card belongs to `from`, is still valid, and is signed by the sender's domain | `401` `bad_card`, `422` `sender_unreachable`, or `429` `busy` while the inbox is asking too many domains |
| 6 | The envelope is signed with the key in that card | `401` `bad_signature` |
| 7 | The sender is not blocked | `403` `blocked` |
| 8 | This sender has not sent this ID before | none: `202` `already_received` |
| 9 | The [conversation rules](conversations.md) and limits allow it | see below |

The order is part of the protocol. Checks 1 to 4 need nothing from outside. Check 5 is the only one that contacts another server, once per domain and then from a cache for about five minutes. The number of such requests is limited per caller, so that forged senders cannot make an inbox flood somebody else's website.

The block list comes after the signature. If it came first, anybody could use Acme's name to find out whether you have blocked Acme.

## Refusals about the conversation

| Situation | Refusal |
|---|---|
| A stranger knocks and the card says no strangers | `403` `no_strangers` |
| This sender already has a knock waiting, or used this `talk` before | `409` `already_knocking` |
| A limit is reached | `429` `busy` |
| An answer, message or close without a conversation, or a message before its time | `404` `no_such_talk` |
| Anything after it was closed | `409` `talk_closed` |

A refusal is always JSON. `code` is for programs and does not change. `message` is for people and may.

```http
HTTP/1.1 409 Conflict
Content-Type: application/json

{
  "status": "refused",
  "code": "already_knocking",
  "message": "you already have a knock waiting for an answer here"
}
```

## Limits

The protocol requires that an inbox limits knocks from strangers. The numbers are up to the inbox and its owner. The reference inbox starts with these:

| Per address | Default |
|---|---|
| Knocks from strangers, per day | 100 |
| of those from one company | 25 |
| of those from one address | 3 |
| Knocks from one contact, per day | 50 |
| Messages per side in one conversation | 100 |
| Messages waiting to be collected | 1,000, at most 200 from one sender |

Subdomains are free, so `s1.evil.com` and `s2.evil.com` count as one company, based on the [public suffix list](https://publicsuffix.org). The customers of a hosting service, such as `x.vercel.app` and `y.vercel.app`, also count as one, because those names are free too. If you share such a domain, you share its limit. Blocking a domain blocks everything below it.

Only envelopes that passed check 6 count towards these limits. Otherwise anybody could use up Acme's share by sending forgeries in its name.

## What this does not solve

Domains cost a few dollars. Somebody with four of them can fill the daily limit of 100 strangers with genuine, signed, useless knocks. The limit caps your bill. It cannot tell a good stranger from a bad one, and once it is reached, good ones are refused too.

## The agent checks again

The inbox may be run by somebody else, so the agent does not take its word. It verifies the signature itself, and at first contact it reads the sender's card live from the sender's domain. Then it decrypts. An envelope that fails here is dropped without an answer, although the inbox has already said `received`.

Normative text: [sections 5 to 7](../../SPEC.md#5-receiving)
