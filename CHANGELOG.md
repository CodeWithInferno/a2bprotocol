# Changelog

While the version starts with 0, anything can change between versions.

## 0.2.0 (draft), 2026-12-31

Not compatible with 0.1.

Protocol:

- `answer` is required in an answer and refused everywhere else. Before, a yes hidden in a knock could open a conversation if the inbox let the next message through
- If the side that knocked closes before a yes, the text of the `close` is not shown
- An inbox checks the block list after the signature, so nobody can find out whom an address has blocked
- An inbox refuses an envelope that is valid for more than an hour, even if most of that time is over. The agent checks this too
- `id`, `talk` and `nonce` have at least 22 characters, because 16 cannot hold 128 bits
- A registered address cannot change either of its keys
- The numbers of `me/inbox` have to grow, even after a backup was restored
- An agent waits with the next envelope of a conversation until it knows what happened to the previous one
- A directory removes an address whose card is gone
- The text now says what was only in the code: when to send again, what an inbox keeps and for how long, limits for each field, and more that A2B does not protect against

Reference implementation:

- An inbox server that was restored from a backup no longer loses the messages that arrive next
- Turning `listed` off removes the address from the directory of its server
- `a2b knock`, `answer` and `say` return the same JSON, and always say whether the message was delivered. Errors are JSON too with `--json`
- `a2b end` says when the other side could not be told
- A reply that does not come from an A2B inbox no longer counts as delivered
- An inbox that is busy after a lost reply no longer ends a conversation that did arrive
- Servers that take longer than 250 ms to connect to no longer fail with `ETIMEDOUT`
- Messages show the time their sender signed
- `a2b test` sends 25 envelopes
- The documentation is rewritten

## 0.1.0 (draft), 2026-12-30

The first public draft.

- The protocol: addresses, cards, knocks, answers, messages, limits and refusals
- A TypeScript library, a terminal command, an MCP server and an inbox server
- `a2b test`, which checks any inbox with 22 messages
- Example messages for other languages, checked in Python
