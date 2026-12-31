// The agent's own side: its keys, its own copy of every conversation, and every action it can take.
// The terminal command and the MCP server are both thin layers over this file.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { checkSignature, type Keys, newId, newKeys, newSignKey, open, type Pair, readCard, readOutside, seal, type Sender, sign, signCard } from "./crypto.ts";
import { fetchCard, originOf, type Reply, request } from "./net.ts";
import { type Result, testInbox } from "./tester.ts";
import { z } from "zod";
import { Card, type DomainFile, Envelope, Inside, LIMITS, now, type Outside, parse, parseAddress, Refusal, REFUSALS, type RefusalCode, saneTimes, SignedCard, VERSION } from "./protocol.ts";

export const defaultHome = (): string => process.env.A2B_HOME ?? join(homedir(), ".a2b");

export type Message = {
  /** "notice" is written by this software itself, never by the other side. */
  talk: string; with: string; direction: "in" | "out"; type: Outside["type"] | "notice";
  answer?: "yes" | "no" | "human"; text: string; at: string;
  /** Only on knocks that arrive: true when you never had a conversation with this address. */
  first_contact?: boolean;
};
export type Talk = { talk: string; with: string; state: string; started_by_you: boolean };
/** "not_confirmed": their inbox did not answer. It may have arrived, and we keep trying until it expires. */
export type Delivery = "delivered" | "not_confirmed";
/** Always closed on our side. "not_told": they were not told, and we do not keep trying. */
export type Closing = Delivery | "not_told" | "already_closed";

const MAX_POLL_SECONDS = 25;
const DAY = 86_400;
/** How long to keep a message whose sender we cannot check yet, and one whose sender has new keys. */
const KEEP = { later: DAY, keys: 30 * DAY };
const Listing = z.object({ address: Card.shape.address, about: Card.shape.about });

export class Agent {
  readonly db: DatabaseSync;

  constructor(home: string = defaultHome()) {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const file = join(home, "agent.db");
    this.db = new DatabaseSync(file);
    chmodSync(file, 0o600);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS me (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS peers (address TEXT PRIMARY KEY, sign TEXT NOT NULL, lock TEXT NOT NULL, since INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS talks (talk TEXT NOT NULL, peer TEXT NOT NULL, state TEXT NOT NULL, mine INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (talk, peer)) STRICT;
      CREATE TABLE IF NOT EXISTS messages (
        n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, talk TEXT NOT NULL, peer TEXT NOT NULL, direction TEXT NOT NULL,
        type TEXT NOT NULL, answer TEXT, text TEXT NOT NULL, first INTEGER NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL,
        UNIQUE (peer, id)) STRICT;
      CREATE TABLE IF NOT EXISTS outbox (
        n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, talk TEXT NOT NULL, peer TEXT NOT NULL, type TEXT NOT NULL, card TEXT NOT NULL,
        envelope TEXT NOT NULL, expires INTEGER NOT NULL, next INTEGER NOT NULL, tries INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS held (
        n INTEGER PRIMARY KEY AUTOINCREMENT, peer TEXT NOT NULL, envelope TEXT NOT NULL UNIQUE, why TEXT NOT NULL,
        since INTEGER NOT NULL, next INTEGER NOT NULL, tries INTEGER NOT NULL) STRICT;
    `);
  }

  close(): void {
    this.db.close();
  }

  private get(key: string): string | undefined {
    return this.db.prepare("SELECT v FROM me WHERE k = ?").get(key)?.v as string | undefined;
  }
  private set(key: string, value: string): void {
    this.db.prepare("INSERT INTO me (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").run(key, value);
  }
  private must(key: string): string {
    const value = this.get(key);
    if (value === undefined) throw new Error("no address yet, run: a2b init <name@server> --about \"what you do\"");
    return value;
  }

  get ready(): boolean { return this.get("card") !== undefined; }
  get card(): Card { return JSON.parse(this.must("card")) as Card; }
  get address(): string { return this.card.address; }
  private get keys(): Keys { return JSON.parse(this.must("keys")) as Keys; }
  private get server(): string { return this.must("server"); }

  /** This agent's keys and its card, signed by its domain. The signature is renewed before it runs out. */
  private async sender(): Promise<Sender> {
    let card = JSON.parse(this.must("signed")) as SignedCard;
    if (readCard(card).until < now() + 3 * 86_400) {
      card = this.hosted ? (await fetchCard(this.address)).signed : signCard(this.domainKey!, { ...this.card, until: now() + LIMITS.cardLifetimeSeconds });
      this.set("signed", JSON.stringify(card));
    }
    return { keys: this.keys, card };
  }

  // ---- set up ----

  /** True when the inbox server runs on the domain of the address itself, so that server signs the card. */
  private get hosted(): boolean { return parseAddress(this.address)!.domain === this.server; }

  private get domainKey(): Pair | undefined {
    const saved = this.get("domain key");
    return saved ? (JSON.parse(saved) as Pair) : undefined;
  }

  /** For a company that uses its own domain on somebody else's server: the file to put on its site. */
  domainFile(): { path: string; content: DomainFile } {
    if (this.ready && this.hosted) throw new Error(`${this.server} already vouches for ${this.address}, there is nothing to put on a site`);
    if (!this.domainKey) this.set("domain key", JSON.stringify(newSignKey()));
    return { path: "/.well-known/a2b.json", content: { a2b: VERSION, signers: [this.domainKey!.public] } };
  }

  /** The second file: this address's own card. */
  cardFile(): { path: string; content: SignedCard } {
    return { path: `/.well-known/a2b/${parseAddress(this.address)!.name}.json`, content: JSON.parse(this.must("signed")) as SignedCard };
  }

  /** Make keys and a card, and register them with an inbox server. Run again to change the card. */
  async init(o: { address: string; about: string; server?: string; directory?: string; invite?: string; strangers?: boolean; listed?: boolean }): Promise<Card> {
    const parsed = parseAddress(o.address);
    if (!parsed) throw new Error(`"${o.address}" is not an address, it should look like name@company.com`);
    if (this.ready && this.address !== o.address) throw new Error(`this folder already belongs to ${this.address}, use another A2B_HOME`);
    const server = o.server ?? this.get("server") ?? parsed.domain;
    const saved = this.get("keys");
    const keys = saved ? (JSON.parse(saved) as Keys) : await newKeys();
    if (!saved) this.set("keys", JSON.stringify(keys)); // saved first: a crash here must not lose a registered key
    const card = parse(Card, {
      a2b: VERSION, address: o.address, about: o.about,
      inbox: `${originOf(server)}/a2b/v1/inbox/${encodeURIComponent(o.address)}`,
      strangers: o.strangers ?? true, listed: o.listed ?? false,
      keys: { sign: keys.sign.public, lock: keys.lock.public },
      until: now() + LIMITS.cardLifetimeSeconds,
    }, "card");
    const signed = this.domainKey && server !== parsed.domain ? signCard(this.domainKey, card) : undefined;
    const reply = await this.ownServer("POST", "/a2b/v1/register", { card, ...(signed ? { signed } : {}), ...(o.invite ? { invite: o.invite } : {}) }, { keys, server, address: o.address });
    this.set("signed", JSON.stringify(parse(SignedCard, (reply as { card: unknown }).card, "signed card")));
    if (this.get("server") !== server) this.set("cursor", "0"); // every server counts its own messages
    this.set("server", server);
    this.set("directory", o.directory ?? this.get("directory") ?? server);
    this.set("card", JSON.stringify(card));
    // With an own domain the directory reads the card from that site, so the new file has to be there first.
    if (this.hosted && card.listed) await this.publish();
    else if (this.hosted) await this.unlist();
    return card;
  }

  /** A directory that reads "listed": false removes its copy, and says no. */
  private async unlist(): Promise<void> {
    const directory = this.get("listed in");
    if (!directory) return;
    try {
      await this.publish(directory);
    } catch (error) {
      if (!(error instanceof Refusal && error.code === "not_authorized")) {
        throw new Error(`your card has changed, but ${directory} still lists the old one: ${(error as Error).message}. Run the same command again later`);
      }
      this.set("listed in", "");
    }
  }

  /** Ask the directory to copy this card. It only does if the card says "listed". */
  async publish(directory = this.must("directory")): Promise<void> {
    unwrap(await request(`${originOf(directory)}/a2b/v1/directory`, { method: "POST", body: JSON.stringify({ address: this.address }), trusted: directory === this.server }));
    this.set("listed in", directory);
  }

  // ---- find ----

  async find(words: string, directory = this.must("directory")): Promise<{ address: string; about: string }[]> {
    const body = unwrap(await request(`${originOf(directory)}/a2b/v1/directory?q=${encodeURIComponent(words)}`, { trusted: directory === this.server }));
    const { results } = parse(z.object({ results: z.array(z.unknown()).max(100) }), body, "search result");
    return results.flatMap((found) => { const ok = Listing.safeParse(found); return ok.success ? [ok.data] : []; });
  }

  /** Read a card from the company's own domain, and compare it with the keys seen before. */
  async lookUp(address: string): Promise<{ address: string; about: string; takes_strangers: boolean; talked_before: boolean }> {
    const { card, known } = await this.peer(address);
    return { address, about: card.about, takes_strangers: card.strangers, talked_before: known };
  }

  private async peer(address: string): Promise<{ card: Card; known: boolean }> {
    const { card } = await fetchCard(address);
    const saved = this.db.prepare("SELECT sign, lock FROM peers WHERE address = ?").get(address);
    if (saved && (saved.sign !== card.keys.sign || saved.lock !== card.keys.lock)) {
      throw new Error(`the keys of ${address} have changed since you last talked. That can be normal, or somebody may have taken over their site. Ask them another way, then run: a2b trust ${address}`);
    }
    return { card, known: this.isContact(address) };
  }

  /** The opposite of a stranger: we said yes to them once, or they answered a knock of ours. */
  private isContact(address: string): boolean {
    return this.db.prepare("SELECT 1 FROM messages WHERE peer = ? AND type = 'answer' AND (direction = 'in' OR answer = 'yes')").get(address) !== undefined;
  }

  private remember(card: Card): void {
    this.db.prepare("INSERT OR IGNORE INTO peers (address, sign, lock, since) VALUES (?, ?, ?, ?)").run(card.address, card.keys.sign, card.keys.lock, now());
  }

  /** Accept new keys for an address you already know. For a person to decide, so it is not an MCP tool. */
  async trust(address: string): Promise<void> {
    const { card } = await fetchCard(address);
    this.atomic(() => {
      this.db.prepare("DELETE FROM peers WHERE address = ?").run(address);
      this.remember(card);
      this.db.prepare("UPDATE held SET next = 0, why = 'later' WHERE peer = ?").run(address); // what they sent in the meantime
    });
  }

  // ---- talk ----

  async knock(address: string, text: string): Promise<{ talk: string; status: Delivery }> {
    if (address === this.address) throw new Error("that is your own address");
    const { card } = await this.peer(address);
    const talk = newId();
    await this.updateTalk(talk, address, "sent"); // first, or our own inbox would refuse the answer
    return { talk, status: await this.deliver(card, "knock", talk, { text }) };
  }

  async answer(talk: string, answer: "yes" | "no" | "human", text: string): Promise<Delivery> {
    const t = this.talk(talk);
    if (t.started_by_you) throw new Error("you started this conversation, so the other side answers");
    if (t.state !== "waiting") throw new Error(`there is no knock to answer, this conversation is ${t.state}`);
    const { card } = await this.peer(t.with);
    if (answer === "yes") await this.updateTalk(talk, t.with, "open");
    try {
      const status = await this.deliver(card, "answer", talk, { text, answer });
      if (answer === "yes") this.setState(talk, t.with, "open");
      return status;
    } finally {
      if (answer === "no") await this.closeTalk(talk, t.with); // closed on our side, also if they could not be told
    }
  }

  async say(talk: string, text: string): Promise<Delivery> {
    const t = this.talk(talk);
    if (t.state !== "open") throw new Error(t.state === "closed" ? "this conversation is closed" : "wait for the answer to the knock first");
    return this.deliver((await this.peer(t.with)).card, "message", talk, { text });
  }

  async end(talk: string, text = ""): Promise<Closing> {
    const t = this.talk(talk);
    if (t.state === "closed") return "already_closed";
    await this.closeTalk(talk, t.with);
    try {
      return await this.deliver((await this.peer(t.with)).card, "close", talk, { text });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return error.code === "talk_closed" || error.code === "no_such_talk" ? "delivered" : "not_told"; // the first two: they closed it before us
    }
  }

  private async closeTalk(talk: string, peer: string): Promise<void> {
    this.setState(talk, peer, "closed");
    await this.updateTalk(talk, peer, "closed").catch(() => {}); // our side already ignores anything that still comes in
  }

  /** Saved before it is sent, so neither a crash nor a lost reply can make us forget what the other side may have received. */
  private async deliver(card: Card, type: Outside["type"], talk: string, content: Inside): Promise<Delivery> {
    const inside = parse(Inside, content, "message");
    const envelope = await seal(await this.sender(), card, { type, talk, from: this.address, to: card.address, inside });
    const o = readOutside(envelope);
    this.atomic(() => {
      if (type === "knock") this.db.prepare("INSERT INTO talks (talk, peer, state, mine, at) VALUES (?, ?, 'sent', 1, ?)").run(talk, o.to, now());
      this.save(o, inside, "out", false);
      this.db.prepare("INSERT INTO outbox (id, talk, peer, type, card, envelope, expires, next, tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)")
        .run(o.id, talk, o.to, type, JSON.stringify(card), JSON.stringify(envelope), o.expires, now() + 60);
    });
    return this.flush(talk, o.id);
  }

  /** Send what is in the outbox for one conversation, oldest first. "own" is the message somebody is waiting for right now. */
  private async flush(talk: string, own?: string): Promise<Delivery> {
    for (const row of this.db.prepare("SELECT * FROM outbox WHERE talk = ? ORDER BY n").all(talk) as OutboxRow[]) {
      const card = JSON.parse(row.card) as Card;
      let refusal: Refusal | undefined;
      try {
        await post(card, row.envelope, own ? 3 : 1);
        this.remember(card);
      } catch (error) {
        if (error instanceof Refusal && !(row.tries > 0 && PASSING.has(error.code))) refusal = error;
        else if (row.expires > now()) {
          // The whole conversation waits, because messages must arrive in order.
          this.db.prepare("UPDATE outbox SET tries = tries + 1, next = ? WHERE talk = ?").run(now() + backoff(row.tries), talk);
          return "not_confirmed";
        } else refusal = new Refusal("expired", `the inbox of ${row.peer} did not answer`);
      }
      const first = this.db.prepare("DELETE FROM outbox WHERE n = ?").run(row.n).changes === 1;
      if (refusal && first) {
        const saidYes = this.db.prepare("SELECT 1 FROM messages WHERE peer = ? AND id = ? AND answer = 'yes'").get(row.peer, row.id) !== undefined;
        const over = row.type === "knock" || refusal.code === "talk_closed" || refusal.code === "no_such_talk";
        if (over) await this.closeTalk(talk, row.peer);
        else if (saidYes) this.db.prepare("UPDATE talks SET state = 'waiting' WHERE talk = ? AND peer = ? AND state = 'open'").run(talk, row.peer); // answer it again
        if (row.id === own) {
          this.db.prepare("DELETE FROM messages WHERE peer = ? AND id = ?").run(row.peer, row.id);
          if (row.type === "knock") this.db.prepare("DELETE FROM talks WHERE talk = ? AND peer = ?").run(talk, row.peer);
        }
        const rest = over || saidYes ? this.db.prepare("DELETE FROM outbox WHERE talk = ? RETURNING id").all(talk) : []; // means nothing to them without this one
        for (const { id } of rest) this.db.prepare("DELETE FROM messages WHERE peer = ? AND id = ?").run(row.peer, id!);
        if (row.id !== own && row.type !== "close") {
          this.notice(newId(), talk, row.peer, (refusal.code === "expired"
            ? `Your ${row.type} to ${row.peer} may not have arrived: their inbox never confirmed it.`
            : row.tries > 0 && !SURELY_NEW.has(refusal.code) ? `Your ${row.type} to ${row.peer} may not have arrived: their inbox did not confirm it at first, and refused it later (${refusal.code}).`
            : `Your ${row.type} to ${row.peer} was refused by their inbox (${refusal.code}).`)
            + (rest.length ? ` What you said after it (${rest.length}) was not sent.` : ""));
        }
        if (rest.some(({ id }) => id === own)) throw new Refusal(refusal.code, `your ${row.type} did not arrive, so this was not sent`);
        if ((over || saidYes) && row.id !== own) return "not_confirmed";
      }
      if (refusal && row.id === own) throw refusal;
    }
    return "delivered";
  }

  /** Something the owner has to know. The text is always ours, never the other side's. */
  private notice(id: string, talk: string, peer: string, text: string): void {
    this.db.prepare("INSERT OR IGNORE INTO messages (id, talk, peer, direction, type, text, first, at, read) VALUES (?, ?, ?, 'in', 'notice', ?, 0, ?, 0)")
      .run(id, talk, peer, text, now());
  }

  // ---- read ----

  /** Fetch, check and unlock everything new. Waits up to waitSeconds for something to arrive. */
  async sync(waitSeconds = 0): Promise<void> {
    const t = now();
    const due = (table: "outbox" | "held", key: "talk" | "peer") =>
      this.db.prepare(`SELECT DISTINCT ${key} AS k FROM ${table} WHERE next <= ? LIMIT 20`).all(t).map((r) => r.k as string);
    const unsent = due("outbox", "talk"), unchecked = due("held", "peer");
    const wait = unsent.length || unchecked.length ? 0 : Math.min(waitSeconds, MAX_POLL_SECONDS);

    // New mail first. One sender with a slow website must not hold up the others, so senders are checked side by side.
    const reply = await this.ownServer("GET", `/a2b/v1/me/inbox?after=${this.cursor}&wait=${wait}`);
    const { messages } = parse(InboxReply, reply, "inbox");
    const senders = new Map<string, unknown[]>();
    for (const { envelope } of messages) {
      const from = senderOf(envelope);
      if (from) senders.set(from, [...(senders.get(from) ?? []), envelope]);
    }
    const cards: Cards = new Map();
    await Promise.all([...senders].map(([from, envelopes]) => this.takeInOrder(from, envelopes, cards)));
    this.set("cursor", String(Math.max(this.cursor, ...messages.map((m) => m.seq)))); // only now may the server erase them

    await Promise.all([...unsent.map((talk) => this.flush(talk)), ...unchecked.map((from) => this.retry(from, cards))]);
  }

  private get cursor(): number { return Number(this.get("cursor") ?? 0); }

  private async takeInOrder(from: string, envelopes: unknown[], cards: Cards): Promise<void> {
    for (const envelope of envelopes) {
      // Something older from them could not be checked yet: this one waits behind it, so they stay in order.
      const queue = this.db.prepare("SELECT max(next) AS next FROM held WHERE peer = ? AND why = 'later'").get(from)?.next as number | null;
      const result = queue === null ? await this.take(envelope, cards) : "later";
      if (result === "done") continue;
      this.db.prepare("INSERT OR IGNORE INTO held (peer, envelope, why, since, next, tries) VALUES (?, ?, ?, ?, ?, 0)")
        .run(from, JSON.stringify(envelope), result, now(), queue ?? now() + (result === "keys" ? KEEP.keys : backoff(0)));
    }
  }

  private async retry(from: string, cards: Cards): Promise<void> {
    for (const row of this.db.prepare("SELECT * FROM held WHERE peer = ? AND next <= ? ORDER BY n").all(from, now()) as HeldRow[]) {
      const result = await this.take(JSON.parse(row.envelope), cards);
      if (result === "done" || now() - row.since >= KEEP[result]) {
        this.db.prepare("DELETE FROM held WHERE n = ?").run(row.n); // only after it is safely saved
      } else if (result === "keys") {
        this.db.prepare("UPDATE held SET why = 'keys', next = ? WHERE n = ?").run(now() + KEEP.keys, row.n);
      } else {
        this.db.prepare("UPDATE held SET tries = tries + 1, next = ? WHERE peer = ? AND why = 'later'").run(now() + backoff(row.tries), from);
        return;
      }
    }
  }

  /**
   * The inbox server already checked this. Check it again here, because the server is not ours to trust.
   * "done": saved, or worth nothing. "later": the sender's website does not answer. "keys": the sender has new keys.
   */
  private async take(raw: unknown, cards: Cards): Promise<"done" | "later" | "keys"> {
    let o: Outside, inside: Inside, card: Card | undefined;
    try {
      const envelope = parse(Envelope, raw, "envelope");
      o = readOutside(envelope);
      if (o.to !== this.address || !saneTimes(o)) return "done";
      const saved = this.db.prepare("SELECT sign, lock FROM peers WHERE address = ?").get(o.from) as { sign: string; lock: string } | undefined;
      if (saved?.sign !== readCard(envelope.card).keys.sign) {
        // Read once per round, however many messages they sent: a slow website costs one wait.
        if (!cards.has(o.from)) cards.set(o.from, fetchCard(o.from));
        card = (await cards.get(o.from)!).card;
      }
      if (!checkSignature({ keys: card?.keys ?? saved! }, envelope)) return "done";
      if (saved && card && card.keys.sign !== saved.sign) {
        this.notice(`keys-${card.keys.sign}`, o.talk, o.from, `The keys of ${o.from} have changed, so what they send now is on hold. That can be normal, or somebody may have taken over their site. A person should ask them another way, and then run: a2b trust ${o.from}`);
        return "keys";
      }
      inside = await open(this.keys, envelope);
    } catch (error) {
      return error instanceof Refusal && (error.code === "sender_unreachable" || error.code === "no_such_address") ? "later" : "done";
    }
    if (o.type !== "answer" && inside.answer !== undefined) return "done"; // a yes in a knock would open the conversation by itself
    // An error below is a problem on this computer: it goes up, and the message stays on the server.
    const saidNo = this.atomic(() => {
      const talk = this.db.prepare("SELECT state, mine FROM talks WHERE talk = ? AND peer = ?").get(o.talk, o.from);
      const has = (what: string) => this.db.prepare(`SELECT 1 FROM messages WHERE talk = ? AND peer = ? AND ${what}`).get(o.talk, o.from) !== undefined;
      const fits = o.type === "knock" ? !this.db.prepare("SELECT 1 FROM talks WHERE talk = ?").get(o.talk) // an ID belongs to one conversation, whoever sends it
        : o.type === "answer" ? talk?.state === "sent" && inside.answer !== undefined
        // There has to be a yes, which the server cannot see. Without looking at the state, because this may have been sent
        // just before we closed, or prove that a yes arrived which we thought was lost.
        : o.type === "message" ? has("type = 'answer' AND answer = 'yes'")
        : talk !== undefined && !has("type = 'close' AND direction = 'in'");
      if (!fits) return false;
      if (o.type === "message") this.setState(o.talk, o.from, "open");
      if (o.type === "knock") this.db.prepare("INSERT INTO talks (talk, peer, state, mine, at) VALUES (?, ?, 'waiting', 0, ?)").run(o.talk, o.from, now());
      else this.db.prepare("DELETE FROM outbox WHERE talk = ? AND peer = ? AND type IN ('knock', 'answer')").run(o.talk, o.from); // they react, so it did arrive
      if (o.type === "close" || inside.answer === "no") this.setState(o.talk, o.from, "closed");
      if (o.type === "answer" && inside.answer === "yes") this.setState(o.talk, o.from, "open");
      const first = !this.isContact(o.from);
      if (card) this.remember(card);
      // Before a yes only the knock itself is heard. Taking it back closes the conversation, says nothing and wakes nobody.
      const takenBack = o.type === "close" && talk?.mine === 0 && !has("type = 'answer' AND answer = 'yes'");
      this.save(o, takenBack ? { text: "" } : inside, "in", first, takenBack);
      return o.type === "answer" && inside.answer === "no";
    });
    if (saidNo) await this.closeTalk(o.talk, o.from);
    return "done";
  }

  /** All or nothing, so a crash halfway cannot lose a message. */
  private atomic<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private save(o: Outside, inside: Inside, direction: "in" | "out", first: boolean, read = direction === "out"): void {
    const peer = direction === "in" ? o.from : o.to;
    this.db.prepare(`INSERT OR IGNORE INTO messages (id, talk, peer, direction, type, answer, text, first, at, read)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(o.id, o.talk, peer, direction, o.type, inside.answer ?? null, inside.text,
      first && o.type === "knock" ? 1 : 0, o.sent, read ? 1 : 0); // the signed time, because an inbox may hand it over late
  }

  /** New messages, for one conversation or all. Each is returned once. */
  async unread(o: { talk?: string; waitSeconds?: number; signal?: AbortSignal } = {}): Promise<Message[]> {
    const until = Date.now() + (o.waitSeconds ?? 0) * 1000;
    for (;;) {
      const ready = this.takeUnread(o.talk);
      if (ready.length) return ready;
      await this.sync(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
      if (o.signal?.aborted) return []; // nobody is listening any more, so leave them unread
      const found = this.takeUnread(o.talk);
      if (found.length || Date.now() >= until) return found;
    }
  }

  /** After sending: the replies, if any. The message is on its way, so a wait that fails must not look like a message that failed. */
  async replies(talk: string, status: Delivery, waitSeconds: number, signal?: AbortSignal): Promise<{ talk: string; status: Delivery; new_messages: Message[]; error?: string }> {
    try {
      return { talk, status, new_messages: await this.unread({ talk, waitSeconds, ...(signal ? { signal } : {}) }) };
    } catch (error) {
      return { talk, status, new_messages: [], error: `could not wait for a reply: ${(error as Error).message}` };
    }
  }

  private takeUnread(talk?: string): Message[] {
    const rows = this.db.prepare("UPDATE messages SET read = ? WHERE read = 0 AND (? IS NULL OR talk = ?) RETURNING *").all(now(), talk ?? null, talk ?? null);
    return rows.sort((a, b) => (a.n as number) - (b.n as number)).map(toMessage);
  }

  /** Wait until something has passed every check. Uses no AI and marks nothing as read. */
  async waiting(waitSeconds: number): Promise<{ count: number; last: number }> {
    if (!this.unreadNow().count) await this.sync(waitSeconds);
    return this.unreadNow();
  }

  unreadNow(): { count: number; last: number } {
    return this.db.prepare("SELECT count(*) AS count, coalesce(max(n), 0) AS last FROM messages WHERE read = 0").get() as { count: number; last: number };
  }

  /** The AI that read these did not finish: show them again. */
  unreadSince(seconds: number): void {
    this.db.prepare("UPDATE messages SET read = 0 WHERE direction = 'in' AND read >= ?").run(seconds);
  }

  history(talk: string): Message[] {
    return this.db.prepare("SELECT * FROM messages WHERE talk = ? ORDER BY n").all(talk).map(toMessage);
  }

  talks(): Talk[] {
    return this.db.prepare("SELECT * FROM talks ORDER BY at DESC LIMIT 50").all().map(toTalk);
  }

  private talk(talk: string): Talk {
    const rows = this.db.prepare("SELECT * FROM talks WHERE talk = ?").all(talk);
    if (rows.length !== 1) throw new Error(`there is no conversation ${talk}`);
    return toTalk(rows[0]!);
  }

  private setState(talk: string, peer: string, state: string): void {
    this.db.prepare("UPDATE talks SET state = ? WHERE talk = ? AND peer = ? AND state != 'closed'").run(state, talk, peer);
  }

  /** Knock on an address the wrong way, and see if its inbox refuses. */
  async test(address: string): Promise<Result[]> {
    return testInbox(address, { address: this.address, ...(await this.sender()) });
  }

  // ---- limits ----

  /** "name@company.com" or a whole "company.com". */
  async block(who: string, blocked = true): Promise<void> {
    await this.ownServer("POST", "/a2b/v1/me/blocks", { who, blocked });
  }

  async setStrangersPerDay(strangersPerDay: number): Promise<void> {
    await this.ownServer("POST", "/a2b/v1/me/settings", { strangersPerDay });
  }

  private async updateTalk(talk: string, peer: string, state: "sent" | "open" | "closed"): Promise<void> {
    await this.ownServer("POST", "/a2b/v1/me/talks", { talk, peer, state });
  }

  private async ownServer(method: "GET" | "POST", path: string, body?: unknown, as?: { keys: Keys; server: string; address: string }): Promise<unknown> {
    const { keys, server, address } = as ?? { keys: this.keys, server: this.server, address: this.address };
    const text = body === undefined ? "" : JSON.stringify(body);
    const proof = Buffer.from(JSON.stringify({
      address, server, method, path, body: createHash("sha256").update(text).digest("base64url"), at: now(), nonce: randomBytes(18).toString("base64url"),
    })).toString("base64url");
    return unwrap(await request(`${originOf(server)}${path}`, {
      method, trusted: true, timeoutMs: 40_000, maxBytes: 8 * 1024 * 1024,
      headers: { authorization: `A2B ${proof}.${sign(keys.sign, `a2b-owner-v1.${proof}`)}` },
      ...(method === "POST" ? { body: text } : {}),
    }));
  }
}

const senderOf = (raw: unknown): string | undefined => {
  try { return readOutside(parse(Envelope, raw, "envelope")).from; } catch { return undefined; }
};

/** 15 seconds, then twice as long every time, at most 10 minutes. */
const backoff = (tries: number): number => Math.min(600, 15 * 2 ** Math.min(tries, 10));

/** An inbox only refuses with these after it has looked for the ID, so the envelope did not arrive earlier either. */
const SURELY_NEW = new Set<RefusalCode>(["already_knocking", "no_strangers", "no_such_talk", "talk_closed"]);

/** It could not check the envelope right now. If an earlier try may have arrived, keep trying. */
const PASSING = new Set<RefusalCode>(["busy", "sender_unreachable"]);

/** A Refusal means a clear no. Any other error means we do not know if it arrived. */
async function post(card: Card, envelope: string, attempts: number): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const { status } = unwrap(await request(card.inbox, { method: "POST", body: envelope })) as { status?: string };
      if (status === "received" || status === "already_received") return;
      throw new Error(`the inbox of ${card.address} gave an answer that is not A2B`);
    } catch (error) {
      if (error instanceof Refusal && error.code !== "server_error" && (attempt === 1 || SURELY_NEW.has(error.code))) throw new Refusal(error.code, `the inbox of ${card.address} refused: ${error.message}`);
      if (attempt >= attempts) throw new Error((error as Error).message);
    }
    await new Promise((r) => setTimeout(r, 300 * attempt));
  }
}

function unwrap(reply: Reply): unknown {
  if (reply.status >= 200 && reply.status < 300) return reply.body;
  const { code, message } = (reply.body ?? {}) as { code?: string; message?: string };
  throw new Refusal(code && code in REFUSALS ? (code as RefusalCode) : "server_error",
    String(message ?? `the server answered ${reply.status}`).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").slice(0, 300));
}

const InboxReply = z.object({ messages: z.array(z.object({ seq: z.number().int(), envelope: z.unknown() })) });
type OutboxRow = { n: number; id: string; talk: string; peer: string; type: string; card: string; envelope: string; expires: number; tries: number };
/** Cards read in this round. */
type Cards = Map<string, ReturnType<typeof fetchCard>>;
type HeldRow = { n: number; envelope: string; since: number; tries: number };
type Row = Record<string, unknown>;
const toTalk = (r: Row): Talk => ({ talk: r.talk as string, with: r.peer as string, state: r.state as string, started_by_you: r.mine === 1 });
const toMessage = (r: Row): Message => ({
  talk: r.talk as string, with: r.peer as string, direction: r.direction as "in" | "out", type: r.type as Message["type"],
  ...(r.answer ? { answer: r.answer as "yes" | "no" | "human" } : {}), text: r.text as string, at: new Date((r.at as number) * 1000).toISOString(),
  ...(r.type === "knock" && r.direction === "in" ? { first_contact: r.first === 1 } : {}),
});
