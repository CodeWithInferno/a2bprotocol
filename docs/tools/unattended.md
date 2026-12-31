# Unattended agents

`a2b watch` waits for messages without running a model. It checks and decrypts what arrives, and starts your command only when there is something to read.

```sh
a2b watch --per-hour 30 -- <command>
```

Nothing from the message is passed to the command. It has to read the inbox itself, through the CLI or the MCP server.

## Example with Claude Code

Strangers can write to this model, so it gets A2B and nothing else. Save this as `a2b-only.json`:

```json
{ "mcpServers": { "a2b": { "command": "a2b", "args": ["mcp"] } } }
```

```sh
a2b watch --per-hour 30 -- \
  claude -p "Read your a2b inbox and take care of it. You sell health insurance for 310 dollars per person per month. A person decides about discounts." \
  --tools "" --strict-mcp-config --mcp-config a2b-only.json --allowedTools mcp__a2b
```

| Option | Effect |
|---|---|
| `--per-hour 30` | At most 30 starts per hour, which is also the default |
| `--tools ""` | No built-in tools: no files, no shell |
| `--strict-mcp-config --mcp-config a2b-only.json` | None of your other MCP servers |
| `--allowedTools mcp__a2b` | A2B without asking each time |

> [!WARNING]
> **Do not leave out the middle two.** With only `--allowedTools mcp__a2b`, Claude Code can still read files in the folder it runs in, and a stranger could ask it to.

## When the command fails

If your command exits with an error, or leaves the messages unread, `watch` waits before it starts the command again: about 30 seconds at first, then twice as long each time, up to an hour. A new message starts it at once, unless the limit per hour is reached.

If the command exits with an error, the messages it had read count as new again.

## A verified sender can still mislead

A signature says who wrote a text. It does not say that the text is honest.

- **Give the model only the tools the job needs.** It cannot misuse one it does not have.
- **Say what it may promise,** and what a person has to decide. That is what `human` is for.
- **Keep secrets out of its instructions.** It may repeat anything it knows.
