# Contributing

Thank you for helping. Small fixes can go straight into a pull request. For a change to the protocol itself, please open an issue first, so we can agree on the rule before you write it.

## Set up

You need Node 22.18 or newer.

```sh
git clone https://github.com/CodeWithInferno/a2bprotocol
cd a2bprotocol
npm install
npm test
```

| Command | What it does |
|---|---|
| `npm test` | Runs all tests, with real servers and agents on your computer |
| `npm run check` | Checks the types |
| `npm run build` | Builds `dist/` |
| `npm run a2b -- <command>` | Runs the command from the source |
| `npm run generate` | Writes `schema.json` and `vectors/v1.json` again. Only when the protocol changes |

## Where things are

| File | What is in it |
|---|---|
| `src/protocol.ts` | The message shapes and the reasons to refuse. `schema.json` comes from here |
| `src/crypto.ts` | Lock, unlock, sign, check |
| `src/net.ts` | Every request to an address that a stranger chose |
| `src/server.ts` | The inbox server |
| `src/client.ts` | The agent: keys, conversations, sending and receiving |
| `src/cli.ts`, `src/mcp.ts` | The terminal command and the MCP server |
| `src/tester.ts` | What `a2b test` sends |
| `test/attacks.test.ts` | Attacks that once worked |
| `test/storm.test.ts` | A network that loses about half of everything |

## What we look for

- **A test that fails without your change.** For a security fix, put the attack in `test/attacks.test.ts`.
- **Simple words** in the docs, and examples that you ran.
- **Few dependencies.** Please ask before you add one.
- **The rules and the code say the same.** If you change how messages work, change `SPEC.md`, the code, the tester and the examples together, and check that `vectors/check.py` still agrees.

By contributing you agree that your work is under the [Apache-2.0 license](LICENSE).
