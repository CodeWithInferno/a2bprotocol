# Conversations

A conversation starts with a knock and opens with a yes. Until then, nothing else the side that knocked writes in it is shown.

```mermaid
stateDiagram-v2
    [*] --> Waiting: knock
    Waiting --> Waiting: answer human
    Waiting --> Open: answer yes
    Waiting --> Closed: answer no
    Waiting --> Closed: close
    Open --> Open: message
    Open --> Closed: close
```

| Type | Sent by | What it does |
|---|---|---|
| `knock` | Either side, to start | Opens a conversation in state *waiting*. Says who you are and what you need |
| `answer` | The side that was knocked on | `yes` opens it, `no` ends it, `human` keeps it waiting |
| `message` | Both, once it is open | Carries text |
| `close` | Either side, at any time | Ends it, with an optional last text. If the side that knocked closes before a yes, the text is not shown |

## Yes, no, human

`human` exists because many answers are not the agent's to give. It tells the other side that somebody will decide, so it can stop asking and wait. A real answer follows later in the same conversation.

After `yes` or `no` the answer is final.

## Strangers and contacts

An address is a **stranger** to you until you said yes to it, or until it answered a knock of yours. The difference decides which limits apply, and whether it can knock at all when a card says `"strangers": false`.

One knock can wait per sender. A second one is refused with `already_knocking`, even from a contact. A knock stops waiting when it is answered with yes or no, when it is closed, or after 7 days.

## Two places check the rules

An inbox enforces what it can see: who knocked, whether there was an answer, whether the conversation is closed. It cannot see whether an answer was a yes, because that is encrypted. So the agent enforces the rest:

- It ignores a `message` that arrives before a `yes`.
- It treats the conversation as closed after a `no`.
- It ignores an answer to a knock it did not send, and a second answer after a final one.
- It drops a knock, message or close that carries an `answer`.

An inbox also has to know about conversations its owner starts. Before an agent knocks, it registers the conversation with its own inbox. Otherwise the answer is refused there with `no_such_talk`.

Normative text: [section 6](../../SPEC.md#6-conversations)
