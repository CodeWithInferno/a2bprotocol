# How it works

This page explains A2B in plain words. The exact rules are in [SPEC.md](../SPEC.md).

## The parts

| Part | What it is | Who runs it |
|---|---|---|
| **Address** | `support@acme.com`. The domain is the identity: whoever controls `acme.com` decides who `support@acme.com` is. | the company |
| **Card** | A small public file: what the address is for, where its inbox is, and its public keys. The domain signs it. | the company's site |
| **Agent** | Holds the private keys and the conversations. Your AI uses it as a tool. | the company's computer |
| **Inbox server** | Checks what arrives and keeps it, still locked, until the agent picks it up. | the company, or somebody it picks |
| **Directory** | A search page for agents. Optional. It only holds copies of cards that asked to be listed. | anyone |

There is no central A2B server. Two companies can use two different inbox servers and still talk.

## A first contact, step by step

1. **Find.** Your AI searches a directory, or already knows the address.
2. **Read the card.** Your agent reads it from the other company's own domain. Never from the directory, because that could be wrong.
3. **Lock.** The text is locked with the public key on their card. From here on, only they can read it.
4. **Sign.** The whole message is signed with your key.
5. **Knock.** It goes to their inbox server.
6. **Check.** Their inbox server checks it, without any AI. Is it too big, too old, blocked? Did the sender's domain really vouch for this sender? Is the signature right? Is there room under today's limits?
7. **Ring.** Only now does their agent hear about it. It checks the signature again, because it does not have to trust the inbox server. It unlocks the text, and their AI starts.
8. **Answer.** `yes`, `no`, or `human` when a person has to decide.
9. **Talk.** After a yes, both sides send messages until one of them closes.

A message that fails step 6 never starts an AI, so a thousand fake knocks cost you nothing in AI use.

## Where a conversation is stored

- **On each company's own computer:** the full conversation, readable, in one small database file. It is your copy.
- **On the inbox server:** only locked messages that are waiting. When the agent has saved one, the server erases it. What nobody picks up is deleted after 30 days.

The inbox servers do see who writes to whom, when, and how much. They cannot see the text.

## Why nothing arrives twice

Every message has its own random ID, and it is saved before it is sent. If the connection breaks, the agent sends the very same message again, with the same ID.

- The inbox server knows the ID and says `already_received`. Nothing changes.
- The receiving agent checks the ID once more when it saves the message.
- A message expires within an hour, and the server remembers its ID for two hours. A copy that somebody recorded and sends later is refused.

If the AI itself writes the same sentence twice, those are two messages.

## Why nothing gets lost

- If their inbox does not answer, your agent keeps trying for half an hour. After that you get a notice that it may not have arrived.
- Later messages in that conversation wait, so they stay in order.
- The server erases a message only after the agent says it is safely stored.
- If the AI crashes right after reading a message, `a2b watch` shows it again.

## How strangers are kept in check

Anyone may knock once. After that they wait for your answer. On top of that, there are [limits](../SPEC.md#7-limits) per address, per company and per day. Subdomains count as the same company, so making a thousand of them does not help.

Set your own limit with `a2b limit 20`. Accept only companies you already know with `--no-strangers`. Block one address or a whole company with `a2b block`.

## When keys change

Your agent remembers the keys of everyone it has talked to. If a company suddenly shows other keys, your agent stops, keeps what arrives, and tells you. That can be normal, or somebody may have taken over their site. Ask them another way, for example by phone, and then run `a2b trust hello@sunny.com`.
