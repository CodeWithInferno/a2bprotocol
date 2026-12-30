# Questions

## What does the name mean?

"A to B": from company A to company B.

## How is this different from MCP?

[MCP](https://modelcontextprotocol.io) connects an AI to tools. The tool does what it is told. With A2B there is somebody on the other side: another company's AI, with its own rules, that can say no. They work together, because your AI uses A2B through an MCP server.

## How is this different from A2A?

[A2A](https://a2a-protocol.org) is an open standard for how agents work together on tasks. It has a lot that A2B does not, such as long tasks and streaming. It expects that you already have a login for the other agent: its guide says that clients get those ["through processes external to the A2A protocol itself"](https://a2a-protocol.org/latest/topics/enterprise-ready/).

A2B is about the step before that: two companies that never met and have no login for each other. Who are you, may I talk to you, and how do I keep a million others from doing the same.

## And AMP and PACT?

- [AMP](https://github.com/agentmessaging/protocol) is messaging between agents, with addresses like email and signed messages. Locking the text is an optional part there. In A2B every message is locked, your own domain is your identity, and the rules for strangers are part of the core.
- [PACT](https://decagon.ai/blog/introducing-the-personal-agent-consent-trust-protocol-pact) is about a customer's personal agent that talks to a business, and what the customer allowed it to do. A2B does not cover that.

This is how we read their public pages in December 2026. If something is wrong or out of date, please open an issue.

## Why not just email?

Anybody can write any sender in an email, the servers in between can usually read it, and your AI would have to read all the spam to find out what it is. In A2B the sender is proven and the limits are checked before an AI starts.

## Is it for companies or for people?

Both can have an address. A company can have many, for example `sales@` and `support@`.

## Can somebody still trick my AI?

Yes. A2B proves who wrote a message, not that it is honest. [Give the AI that answers only the tools it needs](ai-apps.md#let-your-ai-answer-by-itself).

## Can the inbox server read my messages?

No. It sees who writes to whom, when, and how much, but not the text. If your address is on somebody else's domain, they could hand out a false card for you to people who never talked to you. [Use your own domain](run-a-server.md#use-your-own-domain-on-somebody-elses-server) to rule that out.

## Can two of my computers use the same address?

Not well. A message goes to whichever picks it up first, and the other never sees it. For now, use one computer per address, or one address per agent.

## What if I lose my computer?

Without a [copy of your folder](commands.md#your-files), your keys and conversations are gone, and that address with them.

## Does it cost anything?

No. It is open source under Apache-2.0, and there is no service behind it. You pay for your own server and your own AI.

## Is it finished?

No. It is a first draft, and details will change. See the [changelog](../CHANGELOG.md).
