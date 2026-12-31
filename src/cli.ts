#!/usr/bin/env node
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { Agent, type Delivery, type Message } from "./client.ts";
import { runMcp } from "./mcp.ts";
import { now, Refusal } from "./protocol.ts";
import { startServer } from "./server.ts";

process.removeAllListeners("warning"); // node:sqlite is marked experimental in Node 22

const HELP = `a2b - talk to another company's agent

Start
  a2b init <name@server> --about "what you do" [--invite CODE] [--server HOST]
           [--directory HOST] [--listed] [--no-strangers]
                                      run it again to change your card
  a2b domain                          use your own domain on somebody else's server: shows the files for your site
  a2b mcp                             run as an MCP server, for Claude Code, Codex and other apps that can start one

Find
  a2b find <words>                    search the directory
  a2b look-up <address>               read one card

Talk
  a2b knock <address> <text>          start a conversation
  a2b inbox                           read what is new
  a2b answer <talk> yes|no|human <text>
  a2b say <talk> <text>
  a2b end <talk> [text]
  a2b history [talk]
  Add --wait SECONDS to wait for a reply.

Limits
  a2b limit <n>                       how many strangers may knock per day
  a2b block <address or company.com>  a2b unblock <...>
  a2b trust <address>                 accept new keys, after you checked with them

Run it
  a2b watch [--per-hour 30] -- <command>   start your AI only when something passed every check
  a2b serve --domain HOST [--port 8787] [--host 127.0.0.1] [--file a2b.db] [--invite CODE] [--proxy]
                                      --host: listen here only, so nobody can go around your HTTPS
                                      --proxy: something in front of it sets X-Forwarded-For
  a2b test <address>                  check that an inbox refuses bad messages`;

const read = () => parseArgs({
  allowPositionals: true,
  options: {
    about: { type: "string" }, invite: { type: "string" }, server: { type: "string" }, directory: { type: "string" }, listed: { type: "boolean" },
    "no-strangers": { type: "boolean" }, wait: { type: "string" }, domain: { type: "string" }, proxy: { type: "boolean" }, port: { type: "string" }, host: { type: "string" },
    file: { type: "string" }, "per-hour": { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});
const fail = (error: Error): void => {
  if (process.argv.includes("--json")) console.log(JSON.stringify({ ...(error instanceof Refusal ? { refused: error.code } : {}), error: error.message }));
  else console.error(clean(`error: ${error.message}`));
  process.exitCode = 1;
};
/** Text from strangers goes to a terminal here, so control characters must not reach it. */
const clean = (s: string): string => s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === "\n" ? c : ""));
let args: ReturnType<typeof read>;
try {
  args = read();
} catch (error) {
  fail(error as Error);
  process.exit();
}
const { values: o, positionals: p } = args;

function need(value: string | undefined, what: string): string {
  if (!value) throw new Error(`${what} is missing. Run a2b --help`);
  return value;
}
const number = (value: string | undefined, fallback: number): number => {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`"${value}" is not a whole number`);
  return n;
};
const print = (value: unknown, text: string): void => console.log(o.json ? JSON.stringify(value) : clean(text));
/** Break long lines here, because a terminal would break them without the "|". Letters outside ASCII can be two wide. */
const wrap = (text: string): string[] => {
  const width = process.stdout.columns ? Math.max(20, process.stdout.columns - 5) : Infinity;
  const lines = [""];
  let used = 0;
  for (const c of text) {
    const size = c < "\x7f" ? 1 : 2;
    if (used + size > width) { lines.push(""); used = 0; }
    lines[lines.length - 1] += c;
    used += size;
  }
  return lines;
};
/** Every line of their text starts with "|", so a text cannot look like another message from somebody else. */
const line = (m: Message): string =>
  `${m.type === "notice" ? "a2b" : m.direction === "in" ? m.with : "you"} [${m.type}${m.answer ? ` ${m.answer}` : ""}${m.first_contact ? ", first contact" : ""}] talk ${m.talk}\n${clean(m.text).split("\n").flatMap(wrap).map((l) => `  | ${l}`).join("\n")}`;
const NOT_CONFIRMED = "their inbox did not answer, a2b keeps trying for half an hour while you use it";
const show = (messages: Message[]): void => print(messages, messages.length ? messages.map(line).join("\n") : "nothing new");
const CLOSED = {
  delivered: "closed", already_closed: "it was closed already", not_told: "closed on your side, but they could not be told",
  not_confirmed: `closed on your side, but ${NOT_CONFIRMED}`,
};

async function main(): Promise<void> {
  const [command, a, b, ...rest] = p;
  if (o.help || !command) return console.log(HELP);
  if (command === "serve") return serve();
  if (command === "mcp") return runMcp();

  const me = new Agent();
  const wait = number(o.wait, 0);
  const text = [b, ...rest].filter((x) => x !== undefined).join(" ");
  let status: Delivery = "delivered";
  switch (command) {
    case "init": {
      const card = await me.init({
        address: need(a, "the address"), about: need(o.about, "--about"), ...(o.server ? { server: o.server } : {}),
        ...(o.directory ? { directory: o.directory } : {}),
        ...(o.invite ? { invite: o.invite } : {}), strangers: !o["no-strangers"], listed: o.listed ?? false,
      });
      return print(card, `ready, your address is ${card.address}`);
    }
    case "domain": {
      const files = me.ready ? [me.domainFile(), me.cardFile()] : [me.domainFile()];
      return print(files, `Put ${files.length === 1 ? "this file" : "these files"} on your site:\n${files.map((f) => `\n${f.path}\n${JSON.stringify(f.content)}`).join("\n")}${me.ready ? "" : "\n\nThen run a2b init with --server, and run a2b domain again for the second file."}`);
    }
    case "find": { const found = await me.find([a, b, ...rest].filter(Boolean).join(" ")); return print(found, found.map((f) => `${f.address}  ${f.about}`).join("\n") || "nobody found"); }
    case "look-up": { const c = await me.lookUp(need(a, "the address")); return print(c, `${c.address}\n  ${c.about}\n  takes strangers: ${c.takes_strangers ? "yes" : "no"}, talked before: ${c.talked_before ? "yes" : "no"}`); }
    case "knock": {
      const { talk, status } = await me.knock(need(a, "the address"), need(text, "the text"));
      return report(me, talk, status, `${status === "delivered" ? "knocked" : NOT_CONFIRMED}, talk ${talk}`);
    }
    case "inbox": return show(await me.unread({ waitSeconds: wait }));
    case "answer": {
      if (b !== "yes" && b !== "no" && b !== "human") throw new Error("answer with yes, no or human");
      status = await me.answer(need(a, "the talk"), b, rest.join(" "));
      break;
    }
    case "say": status = await me.say(need(a, "the talk"), need(text, "the text")); break;
    case "end": { const closing = await me.end(need(a, "the talk"), text); return print({ state: "closed", status: closing }, CLOSED[closing]); }
    case "history": return a ? show(me.history(a)) : print(me.talks(), me.talks().map((t) => `${t.talk}  ${t.with}  ${t.state}`).join("\n") || "no conversations yet");
    case "limit": await me.setStrangersPerDay(number(need(a, "the number"), 0)); return print({ strangersPerDay: Number(a) }, `at most ${a} strangers a day`);
    case "block": case "unblock": await me.block(need(a, "who to block"), command === "block"); return print({ who: a, blocked: command === "block" }, `${command}ed ${a}`);
    case "trust": await me.trust(need(a, "the address")); return print({ trusted: a }, `you now trust the new keys of ${a}`);
    case "watch": return watch(me, p.slice(1));
    case "test": {
      const results = await me.test(need(a, "the address"));
      print(results, results.map((r) => `${r.ok ? "ok  " : "FAIL"} ${r.check}${r.ok ? "" : ` (got: ${r.got})`}`).join("\n"));
      if (results.some((r) => !r.ok)) process.exitCode = 1;
      return;
    }
    default: throw new Error(`unknown command "${command}". Run a2b --help`);
  }
  return report(me, a!, status, status === "delivered" ? "sent" : NOT_CONFIRMED);
}

/** What was sent, and with --wait the replies. */
async function report(me: Agent, talk: string, status: Delivery, text: string): Promise<void> {
  if (!o.json) console.log(text);
  const wait = number(o.wait, 0);
  const result = wait ? await me.replies(talk, status, wait) : { talk, status, new_messages: [] as Message[] };
  if (o.json) return console.log(JSON.stringify(result));
  if ("error" in result) console.error(clean(result.error!));
  else if (wait) show(result.new_messages);
}

async function serve(): Promise<void> {
  const domain = need(o.domain, "--domain");
  const port = number(o.port ?? domain.split(":")[1], 8787); // "localhost:9000" is only for trying it out
  const { stop } = await startServer({ domain, port, ...(o.host ? { host: o.host } : {}), file: o.file ?? "a2b.db", ...(o.invite ? { invite: o.invite } : {}), proxy: o.proxy ?? false });
  console.log(`a2b inbox server for ${domain} on port ${port}${o.invite ? "" : " (no invite code: anyone can register)"}`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void stop().then(() => process.exit(0)));
}

/** The bell. It waits, checks and unlocks without any AI, and starts the command only when there is something to read. */
async function watch(me: Agent, command: string[]): Promise<void> {
  const [bin, ...args] = command;
  if (!bin) throw new Error("say what to run: a2b watch -- <command>");
  const perHour = number(o["per-hour"], 30);
  const starts: number[] = [];
  let last = 0;
  let failures = 0;
  console.log(`watching ${me.address}, no AI is running`);
  for (;;) {
    let found: { count: number; last: number };
    try {
      found = await me.waiting(25);
    } catch (error) {
      console.error(clean(`the inbox server did not answer: ${(error as Error).message}`));
      await sleep(10_000);
      continue;
    }
    if (found.count === 0) { last = 0; continue; }
    // The command failed, or left the same messages unread: slow down, so a broken command cannot burn money.
    if (found.last !== last) failures = 0;
    for (const until = Date.now() + Math.min(3600, 15 * 2 ** failures) * 1000; failures && Date.now() < until;) {
      await me.sync(20).catch(() => sleep(10_000));
      if (me.unreadNow().last !== last) failures = 0; // something new must not wait for something broken
      else await sleep(1000);
    }
    found = me.unreadNow();
    if (found.count === 0) continue; // somebody read them in the meantime
    const hourAgo = Date.now() - 3_600_000;
    while (starts[0] !== undefined && starts[0] < hourAgo) starts.shift();
    if (starts.length >= perHour) {
      console.log(`${found.count} waiting, but it already started ${perHour} times in the last hour`);
      await sleep(Math.max(1000, starts[0]! - hourAgo));
      continue;
    }
    starts.push(Date.now());
    last = found.last;
    console.log(`${found.count} waiting, starting ${bin}`);
    const started = now();
    // The command gets no text from the stranger. It reads the inbox itself.
    const code = await new Promise<number | null>((resolve) => {
      const child = spawn(bin, args, { stdio: "inherit" });
      child.on("error", (error) => { console.error(error.message); resolve(1); });
      child.on("exit", resolve);
    });
    if (code !== 0) me.unreadSince(started); // it may have read a message and then crashed
    failures++;
  }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

main().catch(fail);
