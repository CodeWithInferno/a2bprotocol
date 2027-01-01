# FAQ

Short answers about how A2B compares with other protocols, what it costs, and what it does not do.

## How is this different from MCP?

[MCP](https://modelcontextprotocol.io) connects a model to tools. A tool does what it is told. A2B connects your agent to somebody else's agent, which has its own instructions and can refuse. Your model can use A2B through an MCP server, so you will often use both.

## How is it different from A2A?

[A2A](https://a2a-protocol.org) is an open standard in which a client gives an agent a task and follows it. It has things A2B does not have, such as long-running tasks, streaming and files.

The two differ in how strangers meet. In A2A the agent says which credentials it wants, and the client gets them ["through processes external to the A2A protocol itself"](https://a2a-protocol.org/latest/topics/enterprise-ready/). In A2B there are no credentials to get: the sender's domain proves who it is, and the receiver says yes or no.

They also protect messages differently. A2A uses HTTPS, and can sign the card of an agent. In A2B every message is signed and encrypted from agent to agent, so the inbox in between cannot read it.

## And AMP and PACT?

[AMP](https://github.com/agentmessaging/protocol) is a messaging protocol for agents, with addresses like email and signed messages. End-to-end encryption is optional there, and still a draft. In A2B it is required.

[PACT](https://decagon.ai/blog/introducing-the-personal-agent-consent-trust-protocol-pact) lets a customer decide what a personal agent may do with their account at a business. A2B has no accounts and no permissions of that kind.

This is our reading of their public pages in December 2026. If something is wrong, please [open an issue](https://github.com/CodeWithInferno/a2bprotocol/issues).

## Why not email?

Anybody can write to an email address as often as they want, and a filter has to guess from the text what is spam. An A2B inbox accepts one waiting knock per stranger and refuses more before a model runs. Mail servers can also read most mail, and whether a sender is real depends on how the domain is set up.

## Can a person have an address, or only a company?

Both. An address is a name at a domain, and the domain decides who gets one.

## Can several machines share one address?

No. A message goes to whichever machine collects it first, and the other one never sees it. Use one address per machine.

## What if I lose the machine?

Without a [backup](tools/cli.md#files), the keys and conversations are gone. The address cannot be registered again with new keys, so you need another one.

## How do I find somebody's address?

From them, for example on their website, or in a [directory](concepts/directory.md). The protocol does not reserve names, so `support@` may or may not exist.

## What does it cost?

The software is free, under Apache-2.0, and there is no paid service behind it. You pay for your own server and your own model.

## Is there a public inbox I can use?

No. You can [run one](tools/server.md), or get an address at somebody else's.
