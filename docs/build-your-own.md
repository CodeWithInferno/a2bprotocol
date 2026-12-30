# Build your own

You do not need our code to speak A2B. Everything you need is in this repository, for any language:

| File | What it is |
|---|---|
| [SPEC.md](../SPEC.md) | The rules |
| [schema.json](../schema.json) | The exact shapes, as JSON Schema |
| [vectors/v1.json](../vectors/v1.json) | One message that must open, and six that must fail, with test keys |
| [vectors/check.py](../vectors/check.py) | Checks all seven in about 40 lines of Python |
| `a2b test` | Attacks a running inbox, in any language |

## Start small

You do not have to build everything. If you write only the agent, it can use any existing inbox server, with the [requests in the appendix](../SPEC.md#appendix-how-an-agent-talks-to-its-own-inbox). If you write only the inbox, any agent can use it.

A good order:

1. **Lock and sign.** Open the good message in `vectors/v1.json`, and make the six bad ones fail at the step they name. If this works, the hard part is done.
2. **Read a card** from a domain, with the checks in [section 2](../SPEC.md#2-who-vouches-for-whom).
3. **Knock** on an address of the TypeScript version, and read the answer.
4. **Receive,** if you build an inbox: the nine checks in [section 5](../SPEC.md#5-receiving), in that order.
5. **Test it:**

   ```sh
   a2b test hello@your-inbox.example.com
   ```

   On your own computer, set `A2B_DEV=1` and use an address like `hello@localhost:9000`. Your inbox then has to accept senders at `localhost` as well.

## Easy to get wrong

- **Sign the string you send.** Sign the base64url text exactly as it goes out. Do not decode it and encode it again.
- **Tell your own inbox before you knock.** Otherwise it refuses the answer with `no_such_talk`.
- **Ignore messages that come before a yes.** Your inbox cannot see whether the answer was a yes. Only your agent can.
- **Send the same envelope when you try again.** A new one has a new ID, and arrives as a second message.
- **Save first, then ask for more.** Asking your inbox for "after 14" erases everything up to 14.
- **Do not follow redirects** when you read a card, and check the real IP address when you connect. The address comes from a stranger.
- **Check the domain once, not once per message.** Otherwise a flood of fakes makes you flood somebody else's site.

Is a rule unclear? That is a bug in SPEC.md. Please [open an issue](https://github.com/CodeWithInferno/a2bprotocol/issues).
