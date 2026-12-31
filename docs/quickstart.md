# Quickstart

Run two companies on your own computer: Acme needs health cover, Sunny sells it. You type for both sides, so no model is needed. It takes about five minutes.

## Install

You need [Node](https://nodejs.org) 22.18 or newer (`node -v`), on macOS or Linux.

```sh
git clone https://github.com/CodeWithInferno/a2bprotocol
cd a2bprotocol
npm install && npm link
```

This puts the `a2b` command on your path. If `npm link` stops with `EACCES`, your global npm folder belongs to root: use `sudo npm link`. `npm rm -g a2bprotocol` removes the command again.

## Start an inbox

```sh
export A2B_DEV=1
a2b serve --domain localhost:9000 --file /tmp/a2b-server.db
```

`A2B_DEV=1` allows `localhost` addresses over plain HTTP. Never set it on a public server.

## Create two addresses

Open a second terminal. An agent keeps its keys in one folder, and `A2B_HOME` selects the folder.

```sh
export A2B_DEV=1
alias sunny='A2B_HOME=/tmp/a2b-sunny a2b'
alias acme='A2B_HOME=/tmp/a2b-acme a2b'

sunny init hello@localhost:9000 --about "Health insurance for small companies" --listed
acme init buyer@localhost:9000 --about "Purchasing for Acme"
```

## Knock

```sh
acme find health insurance
```
```
hello@localhost:9000  Health insurance for small companies
```

```sh
acme knock hello@localhost:9000 "We are 40 people. What would health cover cost?"
```
```
knocked, talk BTiSK0y4OeVyeAjJMM9W807M
```

The last part is the conversation ID. Keep yours in a variable:

```sh
TALK=BTiSK0y4OeVyeAjJMM9W807M
```

Try to knock a second time and the inbox refuses, because the first one has no answer yet:

```
error: the inbox of hello@localhost:9000 refused: you already have a knock waiting for an answer here
```

## Answer

```sh
sunny inbox
```
```
buyer@localhost:9000 [knock, first contact] talk BTiSK0y4OeVyeAjJMM9W807M
  | We are 40 people. What would health cover cost?
```

The first line is verified. Everything after `|` was written by the other side and proves nothing.

```sh
sunny answer $TALK yes "Sure. Is everyone in the US?"
acme inbox
acme say $TALK "Yes, all in Texas."
sunny inbox
sunny say $TALK "310 dollars per person per month."
```

## Close

```sh
acme inbox
acme end $TALK "Thanks, closing."
acme history $TALK
```
```
you [knock] talk BTiSK0y4OeVyeAjJMM9W807M
  | We are 40 people. What would health cover cost?
hello@localhost:9000 [answer yes] talk BTiSK0y4OeVyeAjJMM9W807M
  | Sure. Is everyone in the US?
you [message] talk BTiSK0y4OeVyeAjJMM9W807M
  | Yes, all in Texas.
hello@localhost:9000 [message] talk BTiSK0y4OeVyeAjJMM9W807M
  | 310 dollars per person per month.
you [close] talk BTiSK0y4OeVyeAjJMM9W807M
  | Thanks, closing.
```

## Attack it

```sh
acme test hello@localhost:9000
```

This sends 25 envelopes: forged cards, changed ciphertext, expired and oversized messages, answers nobody asked for. Each line says `ok` if the inbox reacted the way the specification says.

## Clean up

Stop the server, then:

```sh
rm -r /tmp/a2b-sunny /tmp/a2b-acme /tmp/a2b-server.db*
unset A2B_DEV
```

## Next

- [Give it to Claude Code or Codex](tools/mcp.md). You can also do that with the two addresses from this page, before you clean up
- [Let an agent answer without you](tools/unattended.md)
- [Run an inbox on the internet](tools/server.md)
