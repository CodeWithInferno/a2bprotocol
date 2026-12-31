// The message shapes. This file is the source of truth; schema.json is generated from it.
import { z } from "zod";

export const VERSION = 1;
export const LIMITS = {
  envelopeBytes: 64 * 1024,
  cardBytes: 16 * 1024,
  textBytes: 30_000,
  /** An envelope may be delivered for at most this long after it was sent. */
  lifetimeSeconds: 3600,
  /** A signed card may be used as proof for at most this long. */
  cardLifetimeSeconds: 30 * 86_400,
  clockSkewSeconds: 300,
} as const;

const NAME = "[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?";
const DOMAIN = "(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})";
const ADDRESS = new RegExp(`^(${NAME})@(${DOMAIN})$`);
const DEV_ADDRESS = new RegExp(`^(${NAME})@(localhost:[0-9]{2,5})$`);

/** Local testing only: allows http://localhost addresses. Never set this on a public server. */
export const devMode = (): boolean => process.env.A2B_DEV === "1";

export function parseAddress(address: string): { name: string; domain: string } | null {
  const m = ADDRESS.exec(address) ?? (devMode() ? DEV_ADDRESS.exec(address) : null);
  return m && address.length <= 254 ? { name: m[1]!, domain: m[2]! } : null;
}

const Address = z.string().max(254).refine((a) => parseAddress(a) !== null, "not an A2B address (name@domain)").meta({ pattern: ADDRESS.source });
const Key = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "a 32-byte key in base64url");
/** 22 characters are 128 bits. */
export const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{21,63}$/);
const Seconds = z.number().int().positive();

export const Card = z.object({
  a2b: z.literal(VERSION),
  address: Address,
  about: z.string().min(1).max(500).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u, "has to be one plain line"),
  inbox: z.url().max(500),
  strangers: z.boolean(),
  listed: z.boolean(),
  keys: z.object({ sign: Key, lock: Key }),
  /** Until when a copy of this card counts as proof. */
  until: Seconds,
});
export type Card = z.infer<typeof Card>;

export const Outside = z.strictObject({
  a2b: z.literal(VERSION),
  type: z.enum(["knock", "answer", "message", "close"]),
  id: Id,
  talk: Id,
  from: Address,
  to: Address,
  sent: Seconds,
  expires: Seconds,
});
export type Outside = z.infer<typeof Outside>;

export const Inside = z.object({
  text: z.string().max(LIMITS.textBytes).refine((t) => Buffer.byteLength(t) <= LIMITS.textBytes, `at most ${LIMITS.textBytes} bytes`),
  /** Only on type "answer". "human" means: a person has to decide, please wait. */
  answer: z.enum(["yes", "no", "human"]).optional(),
});
export type Inside = z.infer<typeof Inside>;

const Base64Url = z.string().regex(/^[A-Za-z0-9_-]+$/);
const Signature = z.string().regex(/^[A-Za-z0-9_-]{86}$/);

/** https://<domain>/.well-known/a2b.json: the keys that may vouch for addresses at this domain. */
export const DomainFile = z.object({ a2b: z.literal(VERSION), signers: z.array(Key).min(1).max(5) });
export type DomainFile = z.infer<typeof DomainFile>;

/** A card, signed by its domain. This is what a card file contains, and what a sender attaches as proof. */
export const SignedCard = z.strictObject({ card: Base64Url.max(8192), signature: Signature });
export type SignedCard = z.infer<typeof SignedCard>;

export const Envelope = z.strictObject({
  card: SignedCard,
  outside: Base64Url.max(2048),
  sealed: Base64Url.min(64),
  signature: Signature,
});
export type Envelope = z.infer<typeof Envelope>;

/** Every reason an inbox can refuse. The HTTP status is part of the protocol. */
export const REFUSALS = {
  bad_shape: 400,
  expired: 400,
  not_authorized: 401,
  bad_card: 401,
  bad_signature: 401,
  blocked: 403,
  no_strangers: 403,
  no_such_address: 404,
  no_such_talk: 404,
  already_knocking: 409,
  talk_closed: 409,
  address_taken: 409,
  too_big: 413,
  sender_unreachable: 422,
  busy: 429,
  server_error: 500,
} as const;
export type RefusalCode = keyof typeof REFUSALS;

export class Refusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const now = (): number => Math.floor(Date.now() / 1000);

/** The times of an envelope, apart from whether it has expired: the inbox and the agent both check them. */
export const saneTimes = (o: Outside): boolean =>
  o.sent <= now() + LIMITS.clockSkewSeconds && o.expires > o.sent && o.expires - o.sent <= LIMITS.lifetimeSeconds;

export function parse<T>(schema: z.ZodType<T>, value: unknown, what: string, code: RefusalCode = "bad_shape"): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Refusal(code, `${what}: ${issue?.path.join(".") || "value"} ${issue?.message ?? "is wrong"}`);
}

export function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Refusal("bad_shape", `${what} is not JSON`);
  }
}
