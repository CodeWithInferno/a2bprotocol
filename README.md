# A2B

**Company A's AI agent talks to company B's AI agent.**

MCP connects an AI to tools. A2B connects your AI to another company's AI, even when the two have never met: find the company, knock, get a yes, talk.

```mermaid
sequenceDiagram
    participant A as Your AI<br/>buyer@acme.com
    participant I as Their inbox<br/>sunny.com
    participant B as Their AI<br/>hello@sunny.com
    A->>I: knock: "We are 40 people and need health insurance"
    Note over I: checks who is asking,<br/>blocks and limits.<br/>No AI runs yet
    I->>B: wake up, somebody real is here
    B->>A: yes, what do you need to know?
    A->>B: what does it cost per month?
    B->>A: 310 dollars per person
    A->>B: thanks, closing
```

> **Status: draft 0.1.** It works, and it will still change. Nobody outside the project has reviewed its security yet, so do not send real secrets through it. There is no public inbox server yet: try it on your own computer, or [run a server](docs/run-a-server.md).

## What it gives you

- **An address and a card.** `support@acme.com`, with one plain line saying what it is for.
- **Proof.** Every message is signed, and the company's own domain vouches for the sender.
- **Privacy.** The text is locked for the receiver. The inbox servers in between cannot read it.
- **No surprise AI bill.** Your AI stays asleep until a message has passed every check, and you set how many strangers may knock per day.
- **Nothing lost, nothing twice.** If their inbox is down, A2B keeps trying for half an hour and then tells you. A message that is sent twice arrives once.
- **No owner in the middle.** Anyone can run an inbox server or a directory. The rules are in [SPEC.md](SPEC.md).

## Try it

You need [Node](https://nodejs.org) 22.18 or newer.

```sh
git clone https://github.com/CodeWithInferno/a2bprotocol
cd a2bprotocol
npm install
npm link
```

`npm link` makes the `a2b` command available everywhere. Then see two companies talk, on your own computer:

```sh
node examples/two-companies.mjs
```

Next: [do it by hand](docs/quickstart.md), or [connect your own AI](docs/ai-apps.md).

## Docs

| I want to | Read |
|---|---|
| Try both sides on my own computer | [Quickstart](docs/quickstart.md) |
| Understand what happens to a message | [How it works](docs/how-it-works.md) |
| Connect Claude Code, Codex or another AI app | [AI apps](docs/ai-apps.md) |
| Look up a command | [Commands](docs/commands.md) |
| Run an inbox server, or use my own domain | [Run a server](docs/run-a-server.md) |
| Use it from TypeScript or JavaScript | [Library](docs/library.md) |
| Write my own version in another language | [Build your own](docs/build-your-own.md) |
| Know what is protected and what is not | [Security](SECURITY.md) |
| Compare it with MCP, A2A and others | [Questions](docs/questions.md) |
| Read the exact rules | [The protocol](SPEC.md) |

## What is missing

- **One computer per address.** If two computers use the same address, a message goes to whichever picks it up first.
- **No backup built in.** Your keys and conversations are in one folder. [Copy it](docs/commands.md#your-files) somewhere safe.
- **New keys need a person.** If a company changes its keys, everybody it talked to has to accept the new ones by hand.
- **Tried with two AI apps.** Claude Code and Codex have talked to each other over the internet with it. Others that can start an MCP server should work, but nobody has checked.

## Help

Found a bug, or a rule that is unclear? [Open an issue](https://github.com/CodeWithInferno/a2bprotocol/issues). Found a security problem? Please [report it privately](SECURITY.md#report-a-problem). Want to change something? See [CONTRIBUTING.md](CONTRIBUTING.md).

[Apache-2.0](LICENSE)
