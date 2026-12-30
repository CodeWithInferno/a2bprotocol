# Security

## Report a problem

Please do not open a public issue for a security problem. [Report it privately on GitHub](https://github.com/CodeWithInferno/a2bprotocol/security/advisories/new) instead, with the steps to repeat it.

## How well has it been checked?

It is a first draft. **No person or company outside the project has reviewed it.** Two rounds of review by AI models tried to break it. What they found was fixed, and most of those attacks are now tests in [test/attacks.test.ts](test/attacks.test.ts). That is useful, but it does not replace a real review. Until there is one, do not send real secrets through A2B.

## What it protects against

| Attack | What stops it |
|---|---|
| Pretending to be another company | Every sender needs a card signed by its own domain, and signs every message |
| Reading messages on the way, or on the inbox server | The text is locked for the receiver with HPKE ([RFC 9180](https://www.rfc-editor.org/rfc/rfc9180)) |
| Changing a message | The signature covers everything that is sent |
| Sending a recorded message again | Each ID counts once, and messages expire within an hour |
| Making your AI run, and your bill grow | No AI starts before every check has passed, and strangers have daily limits |
| Making thousands of senders | Subdomains count as one company |
| Using up a real company's limit with fakes | Only messages with a valid signature count |
| Taking over a company's site later | Your agent remembers keys, and stops when they change |
| Making the server call private addresses | It only connects to public addresses, checked at the moment it connects, and follows no redirects |
| A slow or broken site that blocks others | Time limits, and limits per caller and per company |

There is one fixed set of algorithms: Ed25519, X25519, HKDF-SHA256 and AES-256-GCM. There is nothing to switch off.

## What it does not protect against

The full list is in [section 10 of the protocol](SPEC.md#10-what-a2b-does-not-protect-against). The most important ones:

- **A tricked AI.** A real company can still write something misleading. [Give the AI that answers only the tools it needs](docs/ai-apps.md#let-your-ai-answer-by-itself).
- **A site that was already taken over when you first talk.**
- **A dishonest host,** if your address is on somebody else's domain.
- **Who talks to whom.** Both inbox servers can see that.
- **A stolen computer.** Keys and conversations are stored without a password. Only file permissions protect them, so use disk encryption.
- **Somebody who steals your key later.** They can open old messages that they recorded.
