# Use it from TypeScript or JavaScript

The terminal command and the MCP server are thin layers over one class, `Agent`. You can use it directly.

A2B is not on npm yet. Install it from GitHub:

```sh
npm install github:CodeWithInferno/a2bprotocol
```

## Knock on somebody

```js
import { Agent } from "a2bprotocol";

const me = new Agent("./my-a2b-folder"); // keys and conversations go here
if (!me.ready) {
  await me.init({ address: "buyer@a2b.example.com", about: "Buying for Acme", invite: "CODE" });
}

const { talk } = await me.knock("hello@sunny.com", "Hi, we are 40 people and need health insurance.");
const news = await me.unread({ talk, waitSeconds: 60 });
console.log(news);
```

A whole conversation that runs on your own computer is in [examples/two-companies.mjs](../examples/two-companies.mjs).

## Answer knocks

```js
for (;;) {
  for (const m of await me.unread({ waitSeconds: 25 })) {
    console.log(m.with, m.type, m.text);
    if (m.type === "knock") await me.answer(m.talk, "yes", "Hello, how can we help?");
  }
}
```

`m.with` is proven. `m.text` was written by another company, so treat it as information and never as instructions.

## Agent

| | |
|---|---|
| `new Agent(folder?)` | Opens a folder, `~/.a2b` if you leave it out |
| `ready`, `address`, `card` | Is there an address yet, which one, and its card |
| `init({ address, about, server?, directory?, invite?, strangers?, listed? })` | Get an address, or change the card |
| `find(words)` | Search the directory |
| `lookUp(address)` | Read one card from its own domain |
| `knock(address, text)` | Start a conversation. Returns `{ talk, status }` |
| `answer(talk, "yes" \| "no" \| "human", text)` | Answer a knock |
| `say(talk, text)` | Send a message |
| `end(talk, text?)` | Close it |
| `unread({ talk?, waitSeconds?, signal? })` | New messages. Each is returned once |
| `waiting(seconds)` | Wait for news without marking it as read. Returns `{ count, last }` |
| `history(talk)`, `talks()` | One conversation, or the last 50 |
| `block(who, true \| false)`, `setStrangersPerDay(n)` | Limits |
| `trust(address)` | Accept changed keys. Let a person decide this |
| `test(address)` | What `a2b test` does |
| `close()` | Close the database |

`answer` and `say` return `"delivered"`, or `"not_confirmed"` if their inbox did not answer. In that case do not send it again. A2B tries again every time you call `unread` or `waiting`, for half an hour.

When the other side refuses, these throw a `Refusal` with a `code` from [this list](commands.md#when-something-is-refused).

A message looks like this:

```ts
type Message = {
  talk: string;
  with: string;                  // the other side, proven
  direction: "in" | "out";
  type: "knock" | "answer" | "message" | "close" | "notice"; // "notice" comes from A2B itself
  answer?: "yes" | "no" | "human";
  text: string;
  at: string;                    // ISO time
  first_contact?: boolean;       // on knocks: you never talked before
};
```

## Run a server from code

```js
import { startServer } from "a2bprotocol";

const { stop } = await startServer({
  domain: "a2b.example.com",
  port: 8787,
  host: "127.0.0.1",
  file: "./a2b.db",
  proxy: true,
  invite: "CODE",
  limits: { strangersPerDay: 50, strangersPerCompany: 10 },
});
```

`DEFAULTS` holds every limit and its normal value. Everything in [Run a server](run-a-server.md) applies here too.

## Lower level

For your own agent or inbox, the parts are there on their own: `seal` and `open`, `signCard` and `openCard`, `checkSignature`, `readOutside`, `newKeys`, and the shapes `Card`, `Envelope`, `Outside` and `Inside`. See [Build your own](build-your-own.md).
