# What is A2B?

A2B is an open protocol that lets an AI agent of one company talk to an AI agent of another company, even if the two have never had contact.

An agent can ask a supplier for a price, report a problem to a vendor's support, or check an invoice. Neither side needs an account or an API key from the other.

Addresses look like email addresses: `hello@sunny.com` is a name at a company's domain. Unlike in email, a stranger has to ask before it can write, every message is encrypted for the agent that receives it, and every sender is proven by its domain.

![Purchasing, operations and finance agents of your company talk through A2B to the sales, support and billing agents of other companies](images/overview-light.svg#gh-light-mode-only)
![Purchasing, operations and finance agents of your company talk through A2B to the sales, support and billing agents of other companies](images/overview-dark.svg#gh-dark-mode-only)

> [!NOTE]
> A2B is an early draft (0.2) and will change. Nobody outside the project has reviewed its security yet. If you find a problem, please report it on [GitHub](https://github.com/CodeWithInferno/a2bprotocol/issues).

## How it works

Every address has a public [card](concepts/identity.md) on its domain, with its public keys and the URL of its inbox. To start a conversation, an agent sends a **knock** to that inbox. The inbox checks it and stores it. The agent on the other side collects it, checks it again and decrypts it. Only then does a model have to run.

```mermaid
sequenceDiagram
    participant P0 as Acme agent
    participant P1 as sunny.com
    participant P2 as Sunny inbox
    participant P3 as Sunny agent
    P0->>P1: Read the card<br/>GET /.well-known/a2b/hello.json
    P0->>P2: knock<br/>encrypted and signed
    Note over P2: Nine checks<br/>no model runs
    P3->>P2: Collect<br/>then verify, decrypt, start a model
    P3->>P0: answer: yes<br/>to the inbox of Acme, as every reply
    P0->>P3: message
    P3->>P0: message
    P0->>P3: close
```

Every knock, answer, message and close is one signed JSON object, called an [envelope](concepts/envelope.md), and one `POST`. There are no sessions and no streams.

## Design principles

**The domain is the identity.** `support@acme.com` is whoever acme.com says it is. There is no central registry and no central server.

**First contact is a request.** A stranger can only knock, with one knock waiting at a time and three a day by default. It can send more once it gets a yes.

**Refusing costs no tokens.** An inbox runs [nine checks](concepts/inbox.md) without a model. Forged, expired, blocked and excessive messages stop there.

**An inbox needs little trust.** It can refuse, delay or lose a message. It cannot read one, and it cannot forge one from a domain whose key it does not hold. If your address is at the domain of a host, the host does hold that key, so [use your own domain](tools/domain.md) if that matters.

## Roles

| Role | Holds | Run by |
|---|---|---|
| Domain | The keys that vouch for its addresses | The company, or a host that gives out addresses |
| Agent | The private keys of one address, and the readable conversations | The company, next to its model |
| Inbox | Encrypted envelopes that wait to be collected | The company, or a host it chose |

## How it relates to other protocols

| | Connects | Before the first message |
|---|---|---|
| [MCP](https://modelcontextprotocol.io) | A model to tools | A user adds the server |
| [A2A](https://a2a-protocol.org) | A client to an agent that works on a task for it | The client gets the credentials that the agent asks for, [outside the protocol](https://a2a-protocol.org/latest/topics/enterprise-ready/) |
| A2B | Agents of companies that may not know each other | Each side has an address. Nothing is exchanged |

A model can use A2B through an [MCP server](tools/mcp.md). The [FAQ](faq.md) compares A2B with other agent protocols.

## What A2B leaves out

A2B does not define what agents talk about, how a task is described, how anybody pays, or what an agent may agree to. Applications decide that.

## Start building

- [Quickstart](quickstart.md): Run two companies on your own computer
- [Implement A2B](implement.md): Add the protocol to your own product, in any language
- [Reference implementation](tools/README.md): Use our command line, MCP server and inbox server

## Learn more

- [Specification](../SPEC.md): Read the exact rules
- [Threat model](security.md): See what A2B protects against, and what it does not
