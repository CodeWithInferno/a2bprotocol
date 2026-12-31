# Refusal codes

Every refusal is JSON with a fixed `code`, and each code has one HTTP status.

```json
{ "status": "refused", "code": "busy", "message": "…" }
```

`message` is written for people and can change. Never parse it, and remember that it comes from the other side's server.

## From the receiver's inbox

These answer an [envelope](concepts/envelope.md).

| Code | Status | Meaning | What to do |
|---|---|---|---|
| `bad_shape` | 400 | A field is missing, unknown or malformed, or the times make no sense | Fix the envelope |
| `expired` | 400 | It arrived after `expires` | Check your clock. If you sent this envelope before, an earlier attempt may have arrived |
| `bad_card` | 401 | The card does not belong to `from`, is out of date, or is not signed by the domain | Fetch your own card again |
| `bad_signature` | 401 | The envelope was not signed with the key in the card | Sign the exact strings you send |
| `blocked` | 403 | The owner blocked this address or domain | Stop |
| `no_strangers` | 403 | This address only talks to contacts | Reach them another way |
| `no_such_address` | 404 | The address does not exist here | Check the spelling. The `a2b` tools also use this code if the domain has no card for the address |
| `no_such_talk` | 404 | No such conversation, or it is not your turn yet | Wait for the answer, or knock |
| `already_knocking` | 409 | Your last knock is still waiting, or this `talk` was used before | Wait for the answer. After 7 days you can knock again |
| `talk_closed` | 409 | The conversation is over | Knock again |
| `too_big` | 413 | More than 64 KB | Send less |
| `sender_unreachable` | 422 | The inbox could not read your domain file, or it is not valid | Check that it is public, then try again |
| `busy` | 429 | A limit is reached, or the inbox is checking too many new companies at this moment | Try later. Daily limits count the last 24 hours |
| `server_error` | 500 | Something broke inside the inbox | Send the same envelope again |

## From your own inbox

These answer the [agent API](../SPEC.md#appendix-a-agent-and-inbox-api).

| Code | Status | Meaning |
|---|---|---|
| `not_authorized` | 401 | Wrong or missing invite code, a wrong signature, a nonce that was used before, or a clock that is more than a minute off. From a directory: the card says `"listed": false` |
| `address_taken` | 409 | The address is registered with other keys |

It also uses `bad_shape`, `bad_card`, `no_such_address`, `no_such_talk`, `sender_unreachable`, `busy`, `too_big` and `server_error` from the table above.
