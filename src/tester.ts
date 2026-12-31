// "a2b test": knocks on a real address the wrong way, and expects to be refused every time.
// It speaks the wire format directly, so it can test an inbox written in any language.
import { randomBytes } from "node:crypto";
import { type Keys, newId, newKeys, newSignKey, readCard, sealOutside, type Sender, signCard } from "./crypto.ts";
import { fetchCard, request } from "./net.ts";
import { type Card, type Envelope, LIMITS, now, type Outside, VERSION } from "./protocol.ts";

export type Result = { check: string; ok: boolean; got: string };

export async function testInbox(target: string, me: Sender & { address: string }): Promise<Result[]> {
  const card: Card = (await fetchCard(target)).card;
  const stranger = await newKeys();
  const outside = (o: Partial<Outside> = {}): Outside => ({
    a2b: VERSION, type: "knock", id: newId(), talk: newId(), from: me.address, to: target, sent: now(), expires: now() + 600, ...o,
  });
  const make = (o: Outside, from: Sender = me) => sealOutside(from, card, o, { text: "A2B test. Please ignore." });
  const post = async (body: unknown): Promise<string> => {
    const r = await request(card.inbox, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
    const b = r.body as { status?: string; code?: string };
    return b.status === "refused" ? String(b.code) : String(b.status);
  };
  const flip = (s: string) => (s.startsWith("A") ? "B" : "A") + s.slice(1);

  const good = await make(outside());
  const results: Result[] = [];
  const check = async (name: string, want: string[], body: unknown) => {
    let got: string;
    try { got = await post(body); } catch (error) { got = (error as Error).message; }
    results.push({ check: name, ok: want.includes(got), got });
  };
  const other = `not-${target}`;
  const fakeCard = (address: string, keys: Keys): Sender => ({
    keys, card: signCard(newSignKey(), { ...readCard(me.card), address, keys: { sign: keys.sign.public, lock: keys.lock.public } }),
  });
  const ghost = `nobody-${randomBytes(4).toString("hex")}@${me.address.split("@")[1]}`;

  await check("not JSON", ["bad_shape"], "hello");
  await check("no signature", ["bad_shape", "bad_signature"], { card: good.card, outside: good.outside, sealed: good.sealed });
  await check("no card", ["bad_shape"], { outside: good.outside, sealed: good.sealed, signature: good.signature });
  await check("signed by somebody else", ["bad_signature"], await make(outside(), { keys: stranger, card: me.card }));
  await check("a card the domain never signed", ["bad_card"], await make(outside(), fakeCard(me.address, stranger)));
  await check("the card of another address", ["bad_card"], await make(outside({ from: ghost })));
  await check("text changed on the way", ["bad_signature"], { ...good, sealed: flip(good.sealed) } satisfies Envelope);
  await check("outside changed on the way", ["bad_signature"], { ...good, outside: Buffer.from(JSON.stringify(outside())).toString("base64url") });
  await check("addressed to somebody else", ["no_such_address"], await make(outside({ to: other })));
  await check("expired", ["expired"], await make(outside({ sent: now() - 7200, expires: now() - 3600 })));
  await check("valid for a year", ["bad_shape"], await make(outside({ expires: now() + 31_536_000 })));
  await check("valid for more than an hour, most of it over", ["bad_shape"], await make(outside({ sent: now() - 7200, expires: now() + 600 })));
  await check("sent tomorrow", ["bad_shape"], await make(outside({ sent: now() + 86_400, expires: now() + 86_700 })));
  await check("expired, to an address that does not exist", ["no_such_address"], await make(outside({ to: other, sent: now() - 7200, expires: now() - 3600 })));
  await check("sender does not exist", ["bad_card"], await make(outside({ from: ghost }), fakeCard(ghost, stranger)));
  await check("message without a knock", ["no_such_talk"], await make(outside({ type: "message" })));
  await check("answer without a knock", ["no_such_talk"], await make(outside({ type: "answer" })));
  await check("too big", ["too_big"], { ...good, sealed: "A".repeat(LIMITS.envelopeBytes + 1) });
  await check("a correct knock", ["received"], good);
  await check("the same knock again changes nothing", ["already_received"], good);
  await check("a second knock while one waits", ["already_knocking"], await make(outside()));
  await check("a message before the answer", ["no_such_talk"], await make({ ...outside({ type: "message" }), talk: talkOf(good) }));
  await check("answering your own knock", ["no_such_talk"], await make({ ...outside({ type: "answer" }), talk: talkOf(good) }));
  await check("closing it", ["received"], await make({ ...outside({ type: "close" }), talk: talkOf(good) }));
  await check("talking after it is closed", ["talk_closed"], await make({ ...outside({ type: "message" }), talk: talkOf(good) }));
  return results;
}

const talkOf = (e: Envelope): string => (JSON.parse(Buffer.from(e.outside, "base64url").toString("utf8")) as Outside).talk;
