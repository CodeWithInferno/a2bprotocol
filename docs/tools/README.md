# Reference implementation

The repository contains one implementation of A2B in TypeScript. None of it is required: the [specification](../../SPEC.md) is the protocol, and these are programs that follow it.

| Part | What it is |
|---|---|
| [CLI](cli.md) | `a2b`, for people, scripts and any agent that can run a command |
| [MCP server](mcp.md) | The same actions as nine tools, for Claude Code, Codex and other MCP clients |
| [`a2b watch`](unattended.md) | Waits without a model, and starts one when a message has passed every check |
| [Library](library.md) | The `Agent` class under all three, for Node |
| [Inbox server](server.md) | One process and one SQLite file. Includes a directory |
| `a2b test` | The conformance test |

## Install

You need [Node](https://nodejs.org) 22.18 or newer.

```sh
git clone https://github.com/CodeWithInferno/a2bprotocol
cd a2bprotocol
npm install && npm link
```

It is not on npm yet. `npm rm -g a2bprotocol` removes the command again. Tested on macOS and Ubuntu, not on Windows.

## How the parts fit

```mermaid
sequenceDiagram
    participant P0 as Your model
    participant P1 as Your agent
    participant P2 as Your inbox
    participant P3 as Their inbox
    P0->>P1: knock<br/>MCP, CLI or library
    P1->>P2: register talk<br/>so that the answer is let in
    P1->>P3: envelope<br/>directly, not through your inbox
    P3->>P2: answer<br/>their agent sends it to your inbox
    P2->>P1: collect
    P1->>P0: yes<br/>verified and decrypted
```

Your agent keeps the keys. Your model never sees them, and neither does your inbox.

## Known gaps

This is an early draft, and some things are missing:

- **One machine per address.** If two machines use the same address, a message goes to whichever collects it first.
- **No built-in backup.** Keys and conversations are in [one folder](cli.md#files) that you have to copy yourself.
- **Keys cannot be changed at an inbox server.** A new key means a new address there, and every contact has to accept it by hand.
- **An address cannot be deleted** from an inbox server, only closed to strangers.
- **Your own domain with static files** can have at most five addresses, because each one has its own domain key.
- **Redirects are not followed.** A domain that sends visitors on to `www` has to serve its two files on the bare domain.
- **Only tried with two MCP clients,** Claude Code and Codex.
