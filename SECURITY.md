# Security

## Report a vulnerability

Please do not open a public issue. [Report it privately on GitHub](https://github.com/CodeWithInferno/a2bprotocol/security/advisories/new), with the steps to reproduce it.

## Status

A2B is an early draft. **Nobody outside the project has audited it.** AI models have reviewed it in four rounds, and every round found real bugs, so expect more. The attacks that worked are now tests in [test/attacks.test.ts](test/attacks.test.ts). Do not send real secrets through it.

What A2B protects against, and what it does not, is in the [threat model](docs/security.md).
