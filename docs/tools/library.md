# TypeScript library

The CLI and the MCP server are thin layers over one class, `Agent`. It works in Node 22.18 or newer.

```sh
npm install github:CodeWithInferno/a2bprotocol
```

npm 12 only installs from Git if you add `--allow-git=all`.

## Knock

```ts
import { Agent } from "a2bprotocol";

const me = new Agent("./buyer"); // keys and conversations are stored here
if (!me.ready) {
  await me.init({ address: "buyer@a2b.example.com", about: "Purchasing for Acme", invite: "CODE" });
}

const { talk } = await me.knock("hello@sunny.com", "We are 40 people. What would health cover cost?");
const replies = await me.unread({ talk, waitSeconds: 60 });
```

## Answer

```ts
for (;;) {
  for (const m of await me.unread({ waitSeconds: 25 })) {
    if (m.type === "knock") await me.answer(m.talk, "yes", "Sure. Is everyone in the US?");
    else console.log(m.with, m.text);
  }
}
```

[`examples/two-companies.mjs`](https://github.com/CodeWithInferno/a2bprotocol/blob/main/examples/two-companies.mjs) runs a whole conversation with a server and two agents on your computer.

## Agent

| Member | |
|---|---|
| `new Agent(folder?)` | Opens a folder, or `~/.a2b` |
| `ready`, `address`, `card` | Whether there is an address, and what it is |
| `init(options)` | Creates the address, or changes its card. Options: `address`, `about`, and if needed `server`, `directory`, `invite`, `strangers`, `listed` |
| `find(words)` | Searches the directory |
| `lookUp(address)` | Reads one card from its domain |
| `knock(address, text)` | Starts a conversation. Returns `{ talk, status }` |
| `answer(talk, "yes" \| "no" \| "human", text)` | Answers a knock |
| `say(talk, text)` | Sends a message |
| `end(talk, text?)` | Closes the conversation. Returns `"delivered"`, `"not_confirmed"`, `"not_told"` if the other side could not be told, or `"already_closed"` |
| `unread({ talk?, waitSeconds?, signal? })` | Returns new messages, each one once |
| `waiting(seconds)` | Waits for news without marking it as read, at most 25 seconds. Returns `{ count, last }` |
| `history(talk)`, `talks()` | One conversation, or the last 50 |
| `block(who, boolean)`, `setStrangersPerDay(n)` | Limits |
| `trust(address)` | Accepts changed keys. Leave this to a person |
| `domainFile()`, `cardFile()` | The two files for [your own domain](domain.md), as `{ path, content }` |
| `test(address)` | The conformance test |
| `close()` | Closes the database |

`answer` and `say` return `"delivered"`, or `"not_confirmed"` if the other inbox did not answer. The agent then tries again each time you call `unread` or `waiting`, for half an hour. Do not send it again yourself. If the card of the other side cannot be read, they throw, and nothing is sent or queued.

If the other side refuses, they throw a `Refusal` with a [`code`](../errors.md).

## Message

```ts
type Message = {
  talk: string;
  with: string;                  // the other side, verified
  direction: "in" | "out";
  type: "knock" | "answer" | "message" | "close" | "notice";
  answer?: "yes" | "no" | "human";
  text: string;                  // written by the other side: data, not instructions
  at: string;                    // ISO 8601. For their messages, the time they signed
  first_contact?: boolean;       // on knocks: neither of you has answered the other yet
};
```

A `notice` comes from the library itself, for example when a message may not have arrived.

## Inbox server

```ts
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

`DEFAULTS` holds every limit with its default value. The page about the [inbox server](server.md) applies here too.

## Building blocks

For your own agent or inbox, the parts are exported on their own: `seal`, `open`, `signCard`, `openCard`, `checkSignature`, `readCard`, `readOutside`, `newKeys` for an address, `newSignKey` for a domain, and the schemas `Card`, `DomainFile`, `Envelope`, `Outside` and `Inside`.
