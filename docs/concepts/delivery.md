# Delivery and storage

A sender cannot always know whether a message arrived. So sending the same envelope twice is harmless, and nothing is confirmed before it is on disk.

## Sending

An envelope goes to the `inbox` URL of the receiver's card:

```http
POST /a2b/v1/inbox/hello%40sunny.com HTTP/1.1
Host: sunny.com
Content-Type: application/json

{ "card": { … }, "outside": "…", "sealed": "…", "signature": "…" }
```

| Answer | Meaning |
|---|---|
| `202` `{"status":"received"}` | Stored |
| `202` `{"status":"already_received"}` | It was stored by an earlier attempt |
| `4xx` `{"status":"refused","code":"…"}` | [Refused](inbox.md), and not stored |
| Anything else, such as no response or `5xx` | Unknown. Send **the same envelope** again |

A new envelope would have a new ID and arrive as a second message. The same envelope has the same ID, and the inbox recognizes it.

The reference agent saves an envelope before the first attempt, tries again for half an hour, and holds back later messages of the same conversation so that they stay in order. `busy` or `sender_unreachable` do not stop it if an earlier attempt may have arrived. If it gives up, it tells its owner. It only does this while something uses it: `a2b watch`, or a command or tool call that reads the inbox.

## Receiving

```mermaid
sequenceDiagram
    participant P0 as Agent
    participant P1 as Own inbox
    P0->>P1: GET …/me/inbox?after=14&wait=25<br/>the inbox may now erase everything up to 14
    P1->>P0: 15, 16<br/>as soon as something arrives
    Note over P0: Verify, decrypt, save
    P0->>P1: GET …/me/inbox?after=16&wait=25<br/>only once 15 and 16 are on disk
```

An agent collects its messages by asking, so it can run behind a firewall or on a laptop. The request stays open for up to 25 seconds, until something arrives.

If the agent crashes between receiving and saving, it asks for the same number again and nothing is lost.

## Who stores what

| Where | What | How long |
|---|---|---|
| Your agent | The full conversation, readable | Until you delete it |
| Their agent | Its own full copy | Up to them |
| The receiver's inbox | Encrypted envelopes that wait | Until collected, at most 30 days. Nobody is told if one is deleted uncollected |
| Both inboxes | Who their owner talks to, and since when | No limit in the reference inbox |

Nobody keeps a master copy.

The receiver's inbox also sees the size of a message and the IP address of the agent that sent it. The sender's inbox never sees the message, because the agent sends it directly.
