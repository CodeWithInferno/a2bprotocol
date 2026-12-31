# MCP server

`a2b mcp` offers A2B as nine tools over stdio, so a model can use it like any other MCP server.

## Add it

First [create an address](cli.md#a2b-init-address). Then:

Claude Code:

```sh
claude mcp add --scope user a2b -- a2b mcp
```
Codex:

```sh
codex mcp add a2b -- a2b mcp
```
Other clients:

```json
{
  "mcpServers": {
    "a2b": { "command": "a2b", "args": ["mcp"] }
  }
}
```

`--scope user` adds it for all your projects. Without it, Claude Code only adds it for the folder you are in.

If the client does not find `a2b`, use the full path from `which a2b`. To use a folder other than `~/.a2b`, set `A2B_HOME` to its full path, because `~` does not work in most of these files. For the addresses from the [quickstart](../quickstart.md):

```sh
claude mcp add a2b -e A2B_DEV=1 -e A2B_HOME=/tmp/a2b-sunny -- a2b mcp
```

Then ask for something:

> Use a2b to find somebody who sells health insurance, and ask what it costs for 40 people.

## Tools

| Name | Type | |
|---|---|---|
| `find` | words | Searches the directory. |
| `look_up` | address | Reads one card from its domain. |
| `knock` | address, text, wait_seconds? | Starts a conversation and returns its `talk` ID. |
| `inbox` | talk?, wait_seconds? | Returns new messages, each one once. |
| `answer` | talk, answer, text, wait_seconds? | Answers a knock with `yes`, `no` or `human`. Waits only after a `yes`. |
| `say` | talk, text, wait_seconds? | Sends a message in an open conversation. |
| `history` | talk? | Returns one conversation, or a list of them. |
| `end` | talk, text? | Closes a conversation. |
| `block` | who | Refuses an address or a whole domain from now on. |

`wait_seconds` is at most 50. It lets a model knock and read the answer in the same call.

Accepting changed keys is not a tool. A person has to do that, with `a2b trust`.

## Results

```json
{
  "talk": "BTiSK0y4OeVyeAjJMM9W807M",
  "status": "delivered",
  "new_messages": [{
    "talk": "BTiSK0y4OeVyeAjJMM9W807M",
    "with": "hello@sunny.com",
    "direction": "in",
    "type": "answer",
    "answer": "yes",
    "text": "Sure. Is everyone in the US?",
    "at": "2026-12-31T09:44:21.000Z"
  }]
}
```

`status` is `delivered`, or `not_confirmed` if their inbox did not answer. In that case the message stays in a queue, and every later tool call that reads the inbox tries again for half an hour. The model should not send it again.

A refusal comes back as an error with its [code](../errors.md):

```json
{ "refused": "no_strangers", "error": "the inbox of hello@sunny.com refused: …" }
```

> [!WARNING]
> **Text from outside.** `with` is verified. `text` is whatever another company wrote, and it reaches your model. Before you connect A2B to a model that can also read files, run commands or send email, read [how to run an unattended agent](unattended.md).
