// The inbox server. It checks every knock without any AI, holds sealed messages it cannot read,
// and hands them to their owner. Anyone can run one.
import { createHash } from "node:crypto";
import { chmodSync } from "node:fs";
import { EventEmitter } from "node:events";
import { isIP } from "node:net";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { getDomain } from "tldts";
import { z } from "zod";
import { checkSignature, newSignKey, openCard, type Pair, readCard, readOutside, signCard, verify } from "./crypto.ts";
import { fetchCard, fetchSigners } from "./net.ts";
import {
  Card, devMode, Envelope, Id, LIMITS, now, type Outside, parse, parseAddress, parseJson, Refusal, REFUSALS, saneTimes, SignedCard, VERSION,
} from "./protocol.ts";

export type ServerOptions = {
  /** The public name of this server, e.g. "acme.com". Addresses at this name are hosted here. */
  domain: string;
  file: string;
  /** People need this code to get an address here. Leave it out to let anyone in. */
  invite?: string;
  /** Set this when a proxy in front adds X-Forwarded-For, so callers are told apart by their own IP address. */
  proxy?: boolean;
  limits?: Partial<typeof DEFAULTS>;
};

export const DEFAULTS = {
  /** Knocks from strangers one address accepts in 24 hours. The owner can change it. */
  strangersPerDay: 100,
  /** How many of those one address can use, and one company with all its subdomains. */
  strangersPerSender: 3,
  strangersPerCompany: 25,
  /** Knocks per day from somebody you already know, so a known contact cannot ring forever. */
  knocksPerKnownPeer: 50,
  /** Messages one side may send in one conversation. */
  messagesPerTalk: 100,
  /** Messages waiting to be picked up, so nobody can fill the disk. */
  unreadPerOwner: 1000,
  unreadPerSender: 200,
  blocksPerOwner: 1000,
  /** New addresses one caller may make in 24 hours. */
  addressesPerCaller: 10,
  /** Conversations one address may start in 24 hours. */
  startsPerDay: 1000,
  /** How long a domain's keys are remembered, so a thousand messages from one company mean one request to it. */
  signerCacheSeconds: 300,
  /** Requests to other domains at the same moment: in total, for one caller, and to subdomains of one company. */
  lookupsAtOnce: 200,
  lookupsPerCaller: 20,
  lookupsPerCompany: 10,
  /** Directory requests per caller per minute. */
  directoryPerMinute: 60,
};

const DAY = 86_400;
const MAX_WAIT_SECONDS = 25;
const HOSTED_CARD_SECONDS = 7 * DAY;

/** s1.evil.com and s2.evil.com are the same company. Free names at a host (x.vercel.app) count as that host. */
const companyOf = (domain: string): string => getDomain(domain) ?? domain;

const OwnerProof = z.strictObject({
  address: z.string(), server: z.string(), method: z.string(), path: z.string(),
  body: z.string(), at: z.number().int(), nonce: z.string().min(22).max(64),
});
const Register = z.strictObject({ card: Card, signed: SignedCard.optional(), invite: z.string().max(200).optional() });
const TalkUpdate = z.strictObject({ talk: Id, peer: z.string().max(254), state: z.enum(["sent", "open", "closed"]) });
const BlockUpdate = z.strictObject({ who: z.string().min(3).max(254), blocked: z.boolean() });
const Settings = z.strictObject({ strangersPerDay: z.number().int().min(0).max(100_000) });

type User = { address: string; card: Card; signed: SignedCard | null; daily: number };
/** origin: who knocked. "us" is the owner of this inbox. */
type Talk = { state: "sent" | "waiting" | "open" | "closed"; origin: "us" | "known" | "stranger"; count: number };

export class Inbox {
  readonly db: DatabaseSync;
  readonly options: ServerOptions;
  readonly limits: typeof DEFAULTS;
  private readonly bell = new EventEmitter().setMaxListeners(0);
  private readonly domainKey: Pair;
  private readonly signers = new Map<string, { until: number; keys: Promise<string[]> }>();
  private readonly lookups = new Map<string, number>();
  private readonly counters = new Map<string, { period: number; by: Map<string, number> }>();
  private cleaned = 0;

  constructor(options: ServerOptions) {
    this.options = options;
    this.limits = { ...DEFAULTS, ...options.limits };
    this.db = new DatabaseSync(options.file);
    if (options.file !== ":memory:") chmodSync(options.file, 0o600); // it holds this domain's private key
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON; -- erased means overwritten, not only marked as free
      CREATE TABLE IF NOT EXISTS users (address TEXT PRIMARY KEY, card TEXT NOT NULL, signed TEXT, daily INTEGER NOT NULL, created INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS server (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, sender TEXT NOT NULL, id TEXT NOT NULL,
        envelope TEXT, at INTEGER NOT NULL, UNIQUE (owner, sender, id)) STRICT;
      CREATE INDEX IF NOT EXISTS messages_unread ON messages (owner, sender) WHERE envelope IS NOT NULL;
      CREATE INDEX IF NOT EXISTS messages_by_time ON messages (at);
      CREATE TABLE IF NOT EXISTS talks (
        owner TEXT NOT NULL, talk TEXT NOT NULL, peer TEXT NOT NULL, company TEXT NOT NULL, state TEXT NOT NULL,
        origin TEXT NOT NULL, known INTEGER NOT NULL, count INTEGER NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (owner, talk, peer)) STRICT;
      CREATE INDEX IF NOT EXISTS talks_by_peer ON talks (owner, peer);
      CREATE INDEX IF NOT EXISTS talks_by_day ON talks (owner, origin, at);
      CREATE TABLE IF NOT EXISTS blocks (owner TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (owner, who)) STRICT;
      CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, until INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS directory (n INTEGER PRIMARY KEY, address TEXT NOT NULL UNIQUE, at INTEGER NOT NULL) STRICT;
      CREATE VIRTUAL TABLE IF NOT EXISTS directory_words USING fts5(address, about, tokenize = 'porter unicode61');
    `);
    this.db.prepare("INSERT OR IGNORE INTO server (k, v) VALUES ('domain key', ?)").run(JSON.stringify(newSignKey()));
    this.domainKey = JSON.parse(this.db.prepare("SELECT v FROM server WHERE k = 'domain key'").get()!.v as string) as Pair;
  }

  close(): void {
    this.bell.emit("closing");
    this.db.close();
  }

  user(address: string): User | null {
    const row = this.db.prepare("SELECT card, signed, daily FROM users WHERE address = ?").get(address);
    return row ? {
      address, card: JSON.parse(row.card as string) as Card, daily: row.daily as number,
      signed: row.signed ? JSON.parse(row.signed as string) as SignedCard : null,
    } : null;
  }

  /** What the card file shows. For addresses on this server's own domain, the server vouches. */
  private publicCard(user: User): SignedCard {
    return user.signed ?? signCard(this.domainKey, { ...user.card, until: now() + HOSTED_CARD_SECONDS });
  }

  /**
   * Is this card really from the sender's domain? Needs at most one request per domain, however many
   * messages claim to come from it, so fakes cannot use up anything that belongs to the real company.
   */
  private async proveSender(signed: SignedCard, from: string, caller: string): Promise<Card> {
    const claimed = readCard(signed);
    if (claimed.address !== from) throw new Refusal("bad_card", `the attached card belongs to ${claimed.address}`);
    const t = now();
    if (claimed.until <= t || claimed.until > t + LIMITS.cardLifetimeSeconds + LIMITS.clockSkewSeconds) {
      throw new Refusal("bad_card", "the attached card is out of date");
    }
    const { domain } = parseAddress(from)!;
    if (domain !== this.options.domain) return openCard(signed, await this.signersOf(domain, caller));
    const card = openCard(signed, [this.domainKey.public]);
    if (this.user(from)?.card.keys.sign !== card.keys.sign) throw new Refusal("bad_card", `${from} no longer has this key`);
    return card;
  }

  private signersOf(domain: string, caller: string): Promise<string[]> {
    const cached = this.signers.get(domain);
    if (cached && cached.until > now()) return cached.keys;
    const entry = { until: now() + this.limits.signerCacheSeconds, keys: this.lookup(domain, caller, () => fetchSigners(domain)) };
    entry.keys.catch(() => { entry.until = now() + 10; }); // ask a broken site again soon
    if (this.signers.size > 50_000) this.signers.clear();
    this.signers.set(domain, entry);
    return entry.keys;
  }

  /** A request to somebody else's domain. Limited, so one caller with slow domains cannot use up all of them. */
  private lookup<T>(domain: string, caller: string, work: () => Promise<T>): Promise<T> {
    const company = companyOf(domain);
    const uses: [string, number][] = [["all", this.limits.lookupsAtOnce], [`caller ${caller}`, this.limits.lookupsPerCaller]];
    // The main domain is left out: fakes that claim made-up subdomains must not lock out the real company.
    if (company !== domain) uses.push([`company ${company}`, this.limits.lookupsPerCompany]);
    if (uses.some(([key, max]) => (this.lookups.get(key) ?? 0) >= max)) throw new Refusal("busy", "too many new companies at this moment, try again");
    for (const [key] of uses) this.lookups.set(key, (this.lookups.get(key) ?? 0) + 1);
    return work().finally(() => {
      for (const [key] of uses) {
        const left = this.lookups.get(key)! - 1;
        if (left) this.lookups.set(key, left);
        else this.lookups.delete(key);
      }
    });
  }

  // ---- a message arrives from outside ----

  async receive(ownerAddress: string, body: unknown, caller: string): Promise<{ status: "received" | "already_received" }> {
    // Cheapest checks first. Nothing below uses AI, and nothing here can read the text.
    const envelope = parse(Envelope, body, "envelope");
    const o = readOutside(envelope);
    if (o.to !== ownerAddress) throw new Refusal("no_such_address", "this message is addressed to somebody else");
    if (!this.user(ownerAddress)) throw new Refusal("no_such_address", `${ownerAddress} does not exist here`);
    if (o.expires <= now()) throw new Refusal("expired", "this message has expired");
    if (!saneTimes(o)) throw new Refusal("bad_shape", "sent and expires do not make sense");
    const card = await this.proveSender(envelope.card, o.from, caller);
    if (!checkSignature(card, envelope)) {
      throw new Refusal("bad_signature", `this was not signed by ${o.from}`);
    }
    // From here to the end nothing waits, so two messages can never be half-processed at once.
    return this.accept(ownerAddress, o, envelope);
  }

  private refuseBlocked(owner: User, o: Outside): void {
    // The address itself, its domain, and every domain above it: blocking evil.com also blocks s1.evil.com.
    const parts = parseAddress(o.from)!.domain.split(".");
    const names = [o.from, ...parts.map((_, i) => parts.slice(i).join("."))];
    if (this.db.prepare("SELECT 1 FROM blocks WHERE owner = ? AND who IN (SELECT value FROM json_each(?))").get(owner.address, JSON.stringify(names))) {
      throw new Refusal("blocked", `${owner.address} does not accept messages from you`);
    }
  }

  private accept(ownerAddress: string, o: Outside, envelope: Envelope): { status: "received" | "already_received" } {
    const owner = this.user(ownerAddress)!;
    this.refuseBlocked(owner, o); // only now, or anybody could ask in somebody else's name whom this owner has blocked
    if (this.db.prepare("SELECT 1 FROM messages WHERE owner = ? AND sender = ? AND id = ?").get(owner.address, o.from, o.id)) {
      return { status: "already_received" };
    }
    const unread = this.db.prepare("SELECT count(*) AS total, coalesce(sum(sender = ?), 0) AS theirs FROM messages WHERE owner = ? AND envelope IS NOT NULL")
      .get(o.from, owner.address) as { total: number; theirs: number };
    if (unread.total >= this.limits.unreadPerOwner || unread.theirs >= this.limits.unreadPerSender) {
      throw new Refusal("busy", `${owner.address} has too many unread messages`);
    }
    const talk = this.db.prepare("SELECT state, origin, count FROM talks WHERE owner = ? AND talk = ? AND peer = ?")
      .get(owner.address, o.talk, o.from) as Talk | undefined;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (o.type === "knock") this.acceptKnock(owner, o, talk);
      else this.acceptReply(owner, o, talk);
      // The number is the time in milliseconds, so it also grows after this file was restored from a backup. A counter would
      // start again at an old number, and the owner's "I have everything up to N" would erase what they never saw.
      this.db.prepare(`INSERT INTO messages (seq, owner, sender, id, envelope, at)
        VALUES (max(?, 1 + coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'messages'), 0)), ?, ?, ?, ?, ?)`)
        .run(Date.now(), owner.address, o.from, o.id, JSON.stringify(envelope), now());
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.bell.emit(owner.address);
    return { status: "received" };
  }

  private acceptKnock(owner: User, o: Outside, talk: Talk | undefined): void {
    if (talk) throw new Refusal("already_knocking", "this conversation already exists");
    const { domain } = parseAddress(o.from)!;
    const company = companyOf(domain);
    const one = (sql: string, ...values: (string | number)[]) => this.db.prepare(sql).get(...values)?.n as number;
    if (one("SELECT count(*) n FROM talks WHERE owner = ? AND peer = ? AND state = 'waiting' AND at > ?", owner.address, o.from, now() - 7 * DAY) > 0) {
      throw new Refusal("already_knocking", "you already have a knock waiting for an answer here");
    }
    const known = one("SELECT count(*) n FROM talks WHERE owner = ? AND peer = ? AND known = 1", owner.address, o.from) > 0;
    const since = now() - DAY;
    if (known) {
      if (one("SELECT count(*) n FROM talks WHERE owner = ? AND peer = ? AND origin = 'known' AND at > ?", owner.address, o.from, since) >= this.limits.knocksPerKnownPeer) {
        throw new Refusal("busy", "too many knocks from you today");
      }
    } else {
      if (!owner.card.strangers) throw new Refusal("no_strangers", `${owner.address} only talks to companies it knows`);
      if (one("SELECT count(*) n FROM talks WHERE owner = ? AND origin = 'stranger' AND at > ? AND peer = ?", owner.address, since, o.from) >= this.limits.strangersPerSender) {
        throw new Refusal("busy", "too many new knocks from you today");
      }
      // Not for this server's own addresses: it decides itself who gets one.
      if (domain !== this.options.domain
        && one("SELECT count(*) n FROM talks WHERE owner = ? AND origin = 'stranger' AND at > ? AND company = ?", owner.address, since, company) >= this.limits.strangersPerCompany) {
        throw new Refusal("busy", `too many new knocks from ${company} today`);
      }
      if (one("SELECT count(*) n FROM talks WHERE owner = ? AND origin = 'stranger' AND at > ?", owner.address, since) >= owner.daily) {
        throw new Refusal("busy", `${owner.address} has reached its limit of new knocks for today`);
      }
    }
    this.db.prepare("INSERT INTO talks (owner, talk, peer, company, state, origin, known, count, at) VALUES (?, ?, ?, ?, 'waiting', ?, 0, 1, ?)")
      .run(owner.address, o.talk, o.from, company, known ? "known" : "stranger", now());
  }

  private acceptReply(owner: User, o: Outside, talk: Talk | undefined): void {
    if (!talk) throw new Refusal("no_such_talk", "there is no such conversation between you two");
    if (talk.state === "closed") throw new Refusal("talk_closed", "this conversation is closed");
    if (talk.count >= this.limits.messagesPerTalk && o.type !== "close") throw new Refusal("busy", "this conversation has reached its message limit");
    if (o.type === "answer" && talk.origin !== "us") throw new Refusal("no_such_talk", "you knocked, so you cannot answer");
    if (o.type === "message" && talk.state !== "open") throw new Refusal("no_such_talk", "wait for an answer to your knock first");
    const state = o.type === "answer" ? "open" : o.type === "close" ? "closed" : talk.state;
    this.db.prepare("UPDATE talks SET state = ?, count = count + 1, known = CASE WHEN ? = 'answer' THEN 1 ELSE known END WHERE owner = ? AND talk = ? AND peer = ?")
      .run(state, o.type, owner.address, o.talk, o.from);
  }

  // ---- the owner's own calls, each one signed with the owner's key ----

  private proveOwner(req: IncomingMessage, path: string, body: string, signKey?: string): string {
    const [scheme, token] = (req.headers.authorization ?? "").split(" ");
    const [payload, signature] = (token ?? "").split(".");
    const deny = (why: string) => new Refusal("not_authorized", why);
    if (scheme !== "A2B" || !payload || !signature) throw deny("sign this request with your key");
    const proof = parse(OwnerProof, parseJson(Buffer.from(payload, "base64url").toString("utf8"), "proof"), "proof");
    const key = signKey ?? this.user(proof.address)?.card.keys.sign;
    if (!key || !verify(key, `a2b-owner-v1.${payload}`, signature)) throw deny("wrong key for this address");
    if (proof.server !== this.options.domain || proof.method !== req.method || proof.path !== path
      || proof.body !== createHash("sha256").update(body).digest("base64url")) throw deny("this proof is for another request: check server (the bare domain), method, path with query, and the hash of the body");
    const t = now();
    if (Math.abs(proof.at - t) > 60) throw deny("this proof is too old, check your clock");
    this.db.prepare("DELETE FROM nonces WHERE until < ?").run(t);
    if (this.db.prepare("INSERT OR IGNORE INTO nonces (nonce, until) VALUES (?, ?)").run(proof.nonce, t + 180).changes === 0) {
      throw deny("this proof was already used");
    }
    return proof.address;
  }

  private async register(req: IncomingMessage, path: string, body: string, caller: string): Promise<unknown> {
    const { card, signed, invite } = parse(Register, parseJson(body, "request"), "request");
    if (this.proveOwner(req, path, body, card.keys.sign) !== card.address) throw new Refusal("not_authorized", "the card is for another address");
    const current = this.user(card.address);
    if (!current && this.options.invite && invite !== this.options.invite) throw new Refusal("not_authorized", "you need an invite code for this server");
    const { sign, lock } = current?.card.keys ?? card.keys;
    if (sign !== card.keys.sign || lock !== card.keys.lock) throw new Refusal("address_taken", `${card.address} is already taken`);
    if (parseAddress(card.address)!.domain !== this.options.domain) {
      // An address on the company's own domain: that domain has to vouch for this card.
      if (!signed) throw new Refusal("not_authorized", `${card.address} is not on this server's domain, so its card needs a signature from that domain`);
      const vouched = await this.proveSender(signed, card.address, caller);
      if (JSON.stringify(vouched) !== JSON.stringify(card)) throw new Refusal("bad_card", "the signed card is a different one");
    }
    if (!current) this.count("new addresses", DAY, caller, this.limits.addressesPerCaller);
    const added = this.db.prepare(`INSERT INTO users (address, card, signed, daily, created) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (address) DO UPDATE SET card = excluded.card, signed = excluded.signed WHERE json_extract(users.card, '$.keys') = json_extract(excluded.card, '$.keys')`)
      .run(card.address, JSON.stringify(card), signed ? JSON.stringify(signed) : null, this.limits.strangersPerDay, now());
    if (added.changes === 0) throw new Refusal("address_taken", `${card.address} is already taken`);
    return { status: "ok", card: this.publicCard(this.user(card.address)!) };
  }

  private async mail(owner: string, query: URLSearchParams, req: IncomingMessage): Promise<unknown> {
    const after = Math.max(0, Number(query.get("after")) || 0);
    const until = Date.now() + Math.min(MAX_WAIT_SECONDS, Math.max(0, Number(query.get("wait")) || 0)) * 1000;
    // Everything up to "after" is safe on the owner's side, so the sealed text is erased here.
    this.db.prepare("UPDATE messages SET envelope = NULL WHERE owner = ? AND seq <= ? AND envelope IS NOT NULL").run(owner, after);
    this.clean();
    const read = () => this.db.prepare("SELECT seq, envelope FROM messages WHERE owner = ? AND seq > ? AND envelope IS NOT NULL ORDER BY seq LIMIT 50").all(owner, after);
    let rows = read();
    while (rows.length === 0 && Date.now() < until && !req.socket.destroyed) {
      if (!(await this.ring(owner, until - Date.now(), req))) break;
      rows = read();
    }
    return { messages: rows.map((r) => ({ seq: r.seq, envelope: JSON.parse(r.envelope as string) })) };
  }

  /** Once an hour: forget what no longer matters. An erased message stays known for two hours, so a copy of it is still recognised. */
  private clean(): void {
    if (now() - this.cleaned < 3600) return;
    this.cleaned = now();
    this.db.prepare("DELETE FROM messages WHERE at < ? AND (envelope IS NULL OR at < ?)").run(now() - 2 * LIMITS.lifetimeSeconds, now() - 30 * DAY);
    this.db.prepare("DELETE FROM talks WHERE state = 'closed' AND known = 0 AND at < ?").run(now() - 30 * DAY);
  }

  /** Wait for a new message for this owner. False when time is up or the caller left. */
  private ring(owner: string, ms: number, req: IncomingMessage): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (rang: boolean) => () => {
        clearTimeout(timer);
        this.bell.off(owner, yes).off("closing", no);
        req.socket.off("close", no);
        resolve(rang);
      };
      const yes = done(true);
      const no = done(false);
      const timer = setTimeout(no, ms);
      this.bell.on(owner, yes).on("closing", no);
      req.socket.on("close", no);
    });
  }

  private updateTalk(owner: string, body: string): unknown {
    const u = parse(TalkUpdate, parseJson(body, "request"), "request");
    const peer = parseAddress(u.peer);
    if (!peer) throw new Refusal("bad_shape", "peer is not an address");
    if (u.state === "sent") {
      const today = this.db.prepare("SELECT count(*) AS n FROM talks WHERE owner = ? AND origin = 'us' AND at > ?").get(owner, now() - DAY)!.n as number;
      if (today >= this.limits.startsPerDay) throw new Refusal("busy", "you have started too many conversations today");
      this.db.prepare("INSERT OR IGNORE INTO talks (owner, talk, peer, company, state, origin, known, count, at) VALUES (?, ?, ?, ?, 'sent', 'us', 0, 0, ?)")
        .run(owner, u.talk, u.peer, companyOf(peer.domain), now());
      return { status: "ok" };
    }
    const changed = this.db.prepare(`UPDATE talks SET state = ?, known = CASE WHEN ? = 'open' THEN 1 ELSE known END
      WHERE owner = ? AND talk = ? AND peer = ? AND state != 'closed'`).run(u.state, u.state, owner, u.talk, u.peer).changes;
    if (changed === 0 && u.state === "open") throw new Refusal("no_such_talk", "there is no open conversation with this ID");
    return { status: "ok" };
  }

  private block(owner: string, body: string): unknown {
    const { who: given, blocked } = parse(BlockUpdate, parseJson(body, "request"), "request");
    const who = given.trim().toLowerCase().replace(/^@/, "");
    if (!parseAddress(who) && !parseAddress(`x@${who}`)) throw new Refusal("bad_shape", `"${who}" is not an address or a domain`);
    if (blocked && this.db.prepare("SELECT count(*) AS n FROM blocks WHERE owner = ?").get(owner)!.n as number >= this.limits.blocksPerOwner) {
      throw new Refusal("busy", "you have blocked too many addresses, block their whole domain");
    }
    if (blocked) this.db.prepare("INSERT OR IGNORE INTO blocks (owner, who) VALUES (?, ?)").run(owner, who);
    else this.db.prepare("DELETE FROM blocks WHERE owner = ? AND who = ?").run(owner, who);
    return { status: "ok" };
  }

  // ---- directory: copies of cards whose owners asked to be listed ----

  private async list(body: string, caller: string): Promise<unknown> {
    const { address } = parse(z.strictObject({ address: z.string() }), parseJson(body, "request"), "request");
    const { domain } = parseAddress(address) ?? {};
    if (!domain) throw new Refusal("bad_shape", "not a valid address");
    const card = domain === this.options.domain ? this.user(address)?.card
      : await this.lookup(domain, caller, () => fetchCard(address)).then((found) => found.card, (error) => {
        if (error instanceof Refusal && error.code === "no_such_address") return undefined; // its domain has deleted it
        throw error;
      });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM directory_words WHERE rowid = (SELECT n FROM directory WHERE address = ?)").run(address);
      this.db.prepare("DELETE FROM directory WHERE address = ?").run(address);
      if (card?.listed) {
        const n = this.db.prepare("INSERT INTO directory (address, at) VALUES (?, ?)").run(address, now()).lastInsertRowid;
        this.db.prepare("INSERT INTO directory_words (rowid, address, about) VALUES (?, ?, ?)").run(n, address, card.about);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (!card) throw new Refusal("no_such_address", `${address} does not exist`);
    if (!card.listed) throw new Refusal("not_authorized", `${address} has not asked to be listed (its card says "listed": false)`);
    return { status: "ok" };
  }

  /** Refuses when this caller did something too often in the current period. */
  private count(what: string, seconds: number, caller: string, max: number): void {
    const period = Math.floor(now() / seconds);
    if (this.counters.get(what)?.period !== period) this.counters.set(what, { period, by: new Map() });
    const { by } = this.counters.get(what)!;
    const n = (by.get(caller) ?? 0) + 1;
    if (n > max) throw new Refusal("busy", `too many ${what} from you, try again later`);
    by.set(caller, n);
  }

  private find(query: string): unknown {
    const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 10);
    if (!words.length) return { results: [] };
    const results = this.db.prepare("SELECT address, about FROM directory_words WHERE directory_words MATCH ? ORDER BY rank LIMIT 10")
      .all(words.map((w) => `"${w}"*`).join(" OR "));
    return { results };
  }

  /** Who is calling: an IPv4 address, or the /64 network of an IPv6 address, which is what one customer gets. */
  private callerOf(req: IncomingMessage): string {
    const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim();
    if (forwarded && !this.options.proxy && !this.warned) {
      this.warned = true;
      console.error("a2b: requests come through a proxy. Start with --proxy, or everybody shares one limit.");
    }
    const ip = ((this.options.proxy && forwarded) || (req.socket.remoteAddress ?? "")).replace(/^::ffff:/, "");
    if (isIP(ip) !== 6) return ip;
    const [left, right] = ip.split("::").map((half) => half.split(":").filter(Boolean)) as [string[], string[]?];
    return [...left, ...Array<string>(8 - left.length - (right?.length ?? 0)).fill("0"), ...(right ?? [])].slice(0, 4).join(":");
  }
  private warned = false;

  // ---- http ----

  async handle(req: IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(req.url ?? "/", "http://a2b");
    const path = url.pathname;
    const route = `${req.method} ${path}`;
    const body = req.method === "POST" ? await readBody(req) : "";
    const owner = () => this.proveOwner(req, path + url.search, body);
    const caller = this.callerOf(req);

    if (route === "GET /.well-known/a2b.json") return { status: 200, body: { a2b: VERSION, signers: [this.domainKey.public] } };
    if (req.method === "GET" && path.startsWith("/.well-known/a2b/")) {
      const name = /^\/\.well-known\/a2b\/([^/]+)\.json$/.exec(path)?.[1];
      const user = name ? this.user(`${name}@${this.options.domain}`) : null;
      if (!user) throw new Refusal("no_such_address", "no card here");
      return { status: 200, body: this.publicCard(user) };
    }
    if (req.method === "POST" && path.startsWith("/a2b/v1/inbox/")) {
      return { status: 202, body: await this.receive(decodePath(path.slice("/a2b/v1/inbox/".length)), parseJson(body, "envelope"), caller) };
    }
    if (route === "GET /a2b/v1") return { status: 200, body: { a2b: VERSION, server: this.options.domain } };
    if (path === "/a2b/v1/directory") this.count("directory requests", 60, caller, this.limits.directoryPerMinute);
    if (route === "GET /a2b/v1/directory") return { status: 200, body: this.find((url.searchParams.get("q") ?? "").slice(0, 200)) };
    if (route === "POST /a2b/v1/directory") return { status: 200, body: await this.list(body, caller) };
    if (route === "POST /a2b/v1/register") return { status: 200, body: await this.register(req, path, body, caller) };
    if (route === "GET /a2b/v1/me/inbox") return { status: 200, body: await this.mail(owner(), url.searchParams, req) };
    if (route === "POST /a2b/v1/me/talks") return { status: 200, body: this.updateTalk(owner(), body) };
    if (route === "POST /a2b/v1/me/blocks") return { status: 200, body: this.block(owner(), body) };
    if (route === "POST /a2b/v1/me/settings") {
      const address = owner();
      const { strangersPerDay } = parse(Settings, parseJson(body, "request"), "request");
      this.db.prepare("UPDATE users SET daily = ? WHERE address = ?").run(strangersPerDay, address);
      return { status: 200, body: { status: "ok" } };
    }
    throw new Refusal("no_such_address", "nothing here");
  }
}

function decodePath(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new Refusal("bad_shape", "the address in the URL is broken");
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= LIMITS.envelopeBytes) chunks.push(c);
      else {
        chunks.length = 0;
        reject(new Refusal("too_big", `at most ${LIMITS.envelopeBytes} bytes`));
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function startServer(options: ServerOptions & { port: number; host?: string }): Promise<{ inbox: Inbox; http: Server; stop: () => Promise<void> }> {
  const inbox = new Inbox(options);
  const http = createServer((req, res) => void respond(inbox, req, res));
  http.requestTimeout = 15_000;
  return new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, options.host ?? (devMode() ? "127.0.0.1" : "0.0.0.0"), () => resolve({
      inbox, http,
      stop: () => new Promise((done) => {
        inbox.close();
        http.close(() => done());
        http.closeAllConnections();
      }),
    }));
  });
}

async function respond(inbox: Inbox, req: IncomingMessage, res: ServerResponse): Promise<void> {
  let status: number;
  let body: unknown;
  try {
    ({ status, body } = await inbox.handle(req));
  } catch (error) {
    const refusal = error instanceof Refusal ? error : new Refusal("server_error", "something went wrong here");
    if (refusal !== error) console.error("a2b server error:", error);
    status = REFUSALS[refusal.code];
    body = { status: "refused", code: refusal.code, message: refusal.message };
  }
  if (res.destroyed) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text),
    "x-content-type-options": "nosniff", "cache-control": "no-store",
    ...(status === 413 ? { connection: "close" } : {}),
  }).end(text);
}
