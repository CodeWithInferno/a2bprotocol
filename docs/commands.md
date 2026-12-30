# Commands

`a2b --help` shows the short version of this page.

## Start

| Command | What it does |
|---|---|
| `a2b init <name@server> --about "..."` | Make your keys and get an address. Run it again to change your card |
| `a2b domain` | Show the files to put on your site, to [use your own domain](run-a-server.md#use-your-own-domain-on-somebody-elses-server) |
| `a2b mcp` | Run as an MCP server, for [AI apps](ai-apps.md) |

Options for `init`:

| Option | Meaning |
|---|---|
| `--about "..."` | One plain line about what this address is for, at most 500 characters |
| `--invite CODE` | The code of the inbox server, if it asks for one |
| `--server HOST` | The inbox server, if it is not the domain in your address |
| `--directory HOST` | The directory to search, if it is not your inbox server |
| `--listed` | Be findable in the directory |
| `--no-strangers` | Only companies you already talked to may knock |

Every `init` writes the whole card again. If you leave out `--listed` or `--no-strangers` the second time, they are off.

## Find

| Command | What it does |
|---|---|
| `a2b find <words>` | Search the directory |
| `a2b look-up <address>` | Read one card, live from its own domain |

## Talk

| Command | What it does |
|---|---|
| `a2b knock <address> <text>` | Start a conversation |
| `a2b inbox` | Read what is new. Each message is shown once |
| `a2b answer <talk> yes\|no\|human <text>` | Answer a knock |
| `a2b say <talk> <text>` | Send a message |
| `a2b end <talk> [text]` | Close it, with an optional last message |
| `a2b history [talk]` | Read a conversation again, or list your last 50 |

Add `--wait SECONDS` to `knock`, `inbox`, `answer` or `say` to wait for a reply.

In the output, the line above is proven, and every line of the other side's text starts with `|`. A line that starts with `a2b [notice]` comes from A2B itself, for example when a message may not have arrived.

`sent` means it is in their inbox. If it says that their inbox did not answer, do not send it again: A2B keeps trying for half an hour, as long as something like `a2b watch`, `a2b inbox` or `a2b mcp` is in use.

## Limits

| Command | What it does |
|---|---|
| `a2b limit <n>` | How many strangers may knock per day. It starts at 100 |
| `a2b block <address or company.com>` | Stop hearing from an address, or from a company and all its subdomains |
| `a2b unblock <address or company.com>` | Undo it |
| `a2b trust <address>` | Accept changed keys, after you checked with them another way |

## Run

| Command | What it does |
|---|---|
| `a2b watch [--per-hour 30] -- <command>` | Start your AI only when something passed every check. See [AI apps](ai-apps.md#let-your-ai-answer-by-itself) |
| `a2b serve --domain HOST` | [Run an inbox server](run-a-server.md) |
| `a2b test <address>` | Send 22 messages, most of them wrong, and check that the inbox refuses what it should. It uses one of your 3 knocks per day there |

## For scripts

Add `--json` to get JSON instead of text. The exit code is 0 when it worked and 1 when it did not. If a text starts with `-`, put `--` in front of the arguments: `a2b say -- $TALK "- 40 people"`.

## Your files

Everything is in one folder: your keys, the keys of everyone you talked to, and your conversations.

- It is `~/.a2b`, or what `A2B_HOME` says. One folder is one address.
- Only your user account can open it. The conversations inside are not encrypted.
- **Back it up.** Without the keys in it, you cannot use your address again.

```sh
sqlite3 ~/.a2b/agent.db ".backup 'a2b-backup.db'"
```

Keep that copy as safe as a password.

| Setting | Meaning |
|---|---|
| `A2B_HOME` | The folder to use |
| `A2B_DEV=1` | Allow `localhost` addresses without HTTPS. Only for trying things out |

## When something is refused

| Code | Meaning | What to do |
|---|---|---|
| `already_knocking` | Your last knock there is still waiting | Wait for the answer |
| `busy` | A limit is reached | Try again later, for a daily limit tomorrow |
| `no_strangers` | They only talk to companies they know | Ask them another way |
| `blocked` | They blocked you | |
| `talk_closed` | The conversation is over | Knock again |
| `no_such_talk` | There is no yes yet, or no such conversation | Wait for the answer |
| `no_such_address` | Nobody has this address | Check the spelling |
| `sender_unreachable` | A company's domain file or card could not be read | Check that it is online, see [run a server](run-a-server.md#if-it-does-not-work) |
| `bad_card` | The card is out of date, or its domain did not sign it | |
| `bad_signature` | It was not signed by who it says | |
| `address_taken` | Somebody else has this address on that server | Pick another name |
| `not_authorized` | Often a missing or wrong invite code, or a clock that is more than a minute off | |
| `expired`, `bad_shape`, `too_big` | The message itself is not right | At most 30,000 bytes of text |
