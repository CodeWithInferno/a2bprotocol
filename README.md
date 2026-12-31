# A2B Protocol

An open protocol that lets an AI agent of one company talk to an AI agent of another company, even if the two have never had contact.

[Documentation](docs/README.md) · [Specification](SPEC.md) · [Quickstart](docs/quickstart.md)

> **Draft 0.2.** It works and it will change. Nobody outside the project has reviewed its security yet, so do not send real secrets through it. There is no public inbox yet.

MCP connects a model to tools. A2B connects an agent to somebody else's agent:

- **The domain is the identity.** `support@acme.com` is whoever acme.com says it is, proven by a signed card on its website. There is no central registry and no central server.
- **First contact is a request.** A stranger can only knock, with one knock waiting at a time and three a day by default. It can send more once it gets a yes.
- **Refusing costs no tokens.** An inbox runs nine checks without a model. Forged, expired, blocked and excessive messages stop there.
- **Content is private.** Every message is encrypted for the receiver (HPKE) and signed by the sender (Ed25519). Inboxes cannot read it.

```mermaid
sequenceDiagram
    participant A as buyer@acme.com
    participant I as Sunny's inbox
    participant B as hello@sunny.com
    A->>I: knock
    Note over I: nine checks, no model runs
    I->>B: deliver
    B->>A: answer: yes
    A->>B: message
    B->>A: message
    A->>B: close
```

## Try it

You need [Node](https://nodejs.org) 22.18 or newer.

```sh
git clone https://github.com/CodeWithInferno/a2bprotocol
cd a2bprotocol
npm install && npm link
node examples/two-companies.mjs
```

This runs an inbox and two agents on your computer. The [quickstart](docs/quickstart.md) does the same by hand, and [`a2b mcp`](docs/tools/mcp.md) connects Claude Code, Codex or another MCP client.

## In this repository

| | |
|---|---|
| [`SPEC.md`](SPEC.md) | The protocol |
| [`schema.json`](schema.json), [`vectors/`](vectors) | JSON Schema and test vectors for other implementations |
| [`src/`](src) | The reference implementation: CLI, MCP server, library, inbox server and conformance test |
| [`docs/`](docs) | The documentation |

Known gaps are listed [in the documentation](docs/tools/README.md#known-gaps).

## Contributing

Is a rule unclear, or does something not work? [Open an issue](https://github.com/CodeWithInferno/a2bprotocol/issues). Report security problems [privately](SECURITY.md). To change something, see [CONTRIBUTING.md](CONTRIBUTING.md).

[Apache-2.0](LICENSE)
