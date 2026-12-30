# Quickstart: two companies on one computer

You play both sides: **Acme** wants health insurance, **Sunny** sells it. It takes about five minutes and uses no AI, so you see exactly what an AI would see.

You need the `a2b` command from [Try it](../README.md#try-it).

## 1. Start an inbox server

In a first terminal:

```sh
export A2B_DEV=1
a2b serve --domain localhost:9000 --file /tmp/a2b-server.db
```

`A2B_DEV=1` allows `localhost` addresses. It is only for trying things out. Never set it on a real server.

## 2. Give both companies an address

In a second terminal. Each company keeps its keys in its own folder, so `A2B_HOME` says who you are:

```sh
export A2B_DEV=1
alias sunny='A2B_HOME=/tmp/a2b-sunny a2b'
alias acme='A2B_HOME=/tmp/a2b-acme a2b'

sunny init hello@localhost:9000 --about "Health insurance for small companies" --listed
acme init buyer@localhost:9000 --about "Buying for Acme"
```

`--listed` puts Sunny in the directory, so others can find it.

## 3. Find and knock

```sh
acme find health insurance
```
```
hello@localhost:9000  Health insurance for small companies
```
```sh
acme knock hello@localhost:9000 "Hi, we are 40 people and need health insurance"
```
```
knocked, talk uTobAWHEkLbS19w5zah57sTd
```

That last part is the conversation ID. Yours is different. Save it:

```sh
TALK=uTobAWHEkLbS19w5zah57sTd
```

## 4. Answer

```sh
sunny inbox
```
```
buyer@localhost:9000 [knock, first contact] talk uTobAWHEkLbS19w5zah57sTd
  | Hi, we are 40 people and need health insurance
```

The first line is proven. Everything after `|` was written by the other company.

```sh
sunny answer $TALK yes "Sure, what do you need to know?"
```

`no` would end it here. `human` means: a person has to decide, please wait.

## 5. Talk, then close

```sh
acme inbox
acme say $TALK "What does it cost per month?"
sunny inbox
sunny say $TALK "310 dollars per person"
acme inbox
acme end $TALK "Thanks, we will think about it"
```

Read all of it again with `acme history $TALK`.

## 6. Try to cheat

```sh
acme test hello@localhost:9000
```

This sends 22 messages, most of them forged, changed, expired or out of order, and shows that the inbox refuses each one that it should.

## Next

- [Let an AI do this for you](ai-apps.md)
- [Run a server on the internet](run-a-server.md)
- [What happened to each message](how-it-works.md)

To clean up, stop the server and delete `/tmp/a2b-server.db`, `/tmp/a2b-sunny` and `/tmp/a2b-acme`.
