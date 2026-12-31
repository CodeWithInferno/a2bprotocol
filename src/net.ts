// Every request that goes to an address a stranger chose passes through here.
import type { LookupAddress, LookupOptions } from "node:dns";
import { Resolver } from "node:dns/promises";
import { type ClientRequest, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { openCard } from "./crypto.ts";
import { type Card, devMode, DomainFile, LIMITS, parse, parseAddress, Refusal, type RefusalCode, SignedCard } from "./protocol.ts";

const privateRanges = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) privateRanges.addSubnet(net, bits, "ipv4");

/** IPv6: only 2000::/3 is the public internet, minus its special ranges and those that can carry an IPv4 address inside. */
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const specialV6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) specialV6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) return !privateRanges.check(ip, "ipv4");
  return isIP(ip) === 6 && publicV6.check(ip, "ipv6") && !specialV6.check(ip, "ipv6");
}

type LookupDone = (err: Error | null, address?: string | LookupAddress[], family?: number) => void;
/**
 * Checked at connection time, so a name cannot change to a private address after the check.
 * Not the system lookup: that one has four threads for the whole program, and slow names would block everybody else.
 */
function publicLookup(host: string, options: LookupOptions, done: LookupDone): void {
  const resolver = new Resolver({ timeout: 2000, tries: 2 });
  void Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]).then(([v4, v6]) => {
    const found = [
      ...(v4.status === "fulfilled" ? v4.value.map((address) => ({ address, family: 4 })) : []),
      ...(v6.status === "fulfilled" ? v6.value.map((address) => ({ address, family: 6 })) : []),
    ];
    if (!found[0]) return done(new Error(`${host} was not found`));
    const ok = found.filter((a) => isPublicAddress(a.address));
    if (!ok[0]) return done(new Error(`${host} does not point to a public address`));
    if (options.all) done(null, ok);
    else done(null, ok[0].address, ok[0].family);
  });
}

export type Reply = { status: number; body: unknown };
type RequestOptions = {
  method?: "GET" | "POST"; body?: string; headers?: Record<string, string>; maxBytes?: number; timeoutMs?: number;
  /** Only for the user's own server, which may be on a private network. */
  trusted?: boolean;
};

/** Throws a Refusal if the address itself can never work, and any other error if it may work later. */
export async function request(address: string, options: RequestOptions = {}): Promise<Reply> {
  const url = new URL(address);
  const local = devMode() && url.hostname === "localhost";
  if (!options.trusted && !local) {
    if (url.protocol !== "https:" || url.port !== "" || url.username || url.password || isIP(url.hostname.replace(/[[\]]/g, ""))) {
      throw new Refusal("bad_card", `refusing to connect to ${url.origin}: only https:// names on the normal port`);
    }
  }
  const maxBytes = options.maxBytes ?? LIMITS.envelopeBytes;
  const timeoutMs = options.timeoutMs ?? 8000;
  return new Promise((resolve, reject) => {
    // One deadline for everything. It ends the promise itself, so no strange answer can leave it hanging.
    let req: ClientRequest | undefined;
    const fail = (message: string) => { clearTimeout(deadline); reject(new Error(message)); req?.destroy(); };
    const deadline = setTimeout(() => fail(`${url.host} did not answer in time`), timeoutMs);
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    req = send(url, {
      method: options.method ?? "GET",
      agent: false, // a new connection every time: an old one may just have been closed by the other side
      ...({ autoSelectFamilyAttemptTimeout: 1000 } as object), // Node gives an IP address 250 ms, too short for a server on another continent
      headers: {
        accept: "application/json",
        ...(options.body === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(options.body) }),
        ...options.headers,
      },
      ...(options.trusted || local ? {} : { lookup: publicLookup as never }),
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > maxBytes) fail(`the answer of ${url.host} is too big`);
        else chunks.push(c);
      });
      res.on("error", (error) => fail(error.message));
      res.on("end", () => {
        clearTimeout(deadline);
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        } catch {
          reject(new Error(`${url.host} answered ${res.statusCode} without JSON`));
        }
      });
    });
    req.on("upgrade", (_res, socket) => { socket.destroy(); fail(`${url.host} gave an answer that is not HTTP`); });
    req.on("error", (error: NodeJS.ErrnoException) => fail(error.message || `cannot reach ${url.host} (${error.code})`));
    req.end(options.body);
  });
}

export const originOf = (domain: string): string => (devMode() && domain.startsWith("localhost:") ? `http://${domain}` : `https://${domain}`);

async function fetchFile(domain: string, path: string, missing: RefusalCode = "sender_unreachable"): Promise<unknown> {
  let reply: Reply;
  try {
    reply = await request(`${originOf(domain)}/.well-known/${path}`, { maxBytes: LIMITS.cardBytes, timeoutMs: 5000 });
  } catch (error) {
    throw new Refusal("sender_unreachable", `could not read ${domain}: ${(error as Error).message}`);
  }
  if (reply.status !== 200) throw new Refusal(reply.status === 404 || reply.status === 410 ? missing : "sender_unreachable", `${domain} has no /.well-known/${path} (${reply.status})`);
  return reply.body;
}

/** The keys that may vouch for addresses at this domain. */
export async function fetchSigners(domain: string): Promise<string[]> {
  return parse(DomainFile, await fetchFile(domain, "a2b.json"), `a2b.json of ${domain}`, "sender_unreachable").signers;
}

/** Read a card live from the domain in the address. That domain is what proves who somebody is. */
export async function fetchCard(address: string): Promise<{ card: Card; signed: SignedCard }> {
  const parsed = parseAddress(address);
  if (!parsed) throw new Refusal("bad_shape", `"${address}" is not an A2B address, it should look like name@company.com`);
  const [signers, file] = await Promise.all([fetchSigners(parsed.domain), fetchFile(parsed.domain, `a2b/${parsed.name}.json`, "no_such_address")]);
  const signed = parse(SignedCard, file, `card of ${address}`, "sender_unreachable");
  const card = openCard(signed, signers);
  if (card.address !== address) throw new Refusal("bad_card", `the card at ${address} says it belongs to ${card.address}`);
  return { card, signed };
}
