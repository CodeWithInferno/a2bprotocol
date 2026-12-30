// Lock, unlock, sign, check. Standard parts only: HPKE (RFC 9180) and Ed25519 (RFC 8032).
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign as edSign, verify as edVerify } from "node:crypto";
import * as hpke from "hpke";
import { Card, type Envelope, Inside, LIMITS, now, Outside, parse, parseJson, Refusal, type SignedCard, VERSION } from "./protocol.ts";

const suite = new hpke.CipherSuite(hpke.KEM_DHKEM_X25519_HKDF_SHA256, hpke.KDF_HKDF_SHA256, hpke.AEAD_AES_256_GCM);
const ENC_BYTES = 32;
const MESSAGE = "a2b-message-v1.";
const CARD = "a2b-card-v1.";

export type Pair = { public: string; private: string };
export type Keys = { sign: Pair; lock: Pair };
/** Everything a sender needs: its keys, and its card signed by its domain. */
export type Sender = { keys: Keys; card: SignedCard };

const b64 = (b: Uint8Array | string): string => Buffer.from(b as Uint8Array).toString("base64url");
const unb64 = (s: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(s, "base64url"));
/** Starts with a letter or digit, because a terminal reads "-abc" as an option. */
export const newId = (): string => {
  const id = randomBytes(18).toString("base64url");
  return /^[-_]/.test(id) ? newId() : id;
};

export function newSignKey(): Pair {
  const k = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  return { public: k.x!, private: k.d! };
}

export async function newKeys(): Promise<Keys> {
  const l = await suite.GenerateKeyPair(true);
  return {
    sign: newSignKey(),
    lock: { public: b64(await suite.SerializePublicKey(l.publicKey)), private: b64(await suite.SerializePrivateKey(l.privateKey)) },
  };
}

export function sign(pair: Pair, text: string): string {
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", x: pair.public, d: pair.private }, format: "jwk" });
  return edSign(null, Buffer.from(text), key).toString("base64url");
}

export function verify(publicKey: string, text: string, signature: string): boolean {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey }, format: "jwk" });
    return edVerify(null, Buffer.from(text), key, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

export function signCard(domainKey: Pair, card: Card): SignedCard {
  const text = b64(Buffer.from(JSON.stringify(card)));
  return { card: text, signature: sign(domainKey, CARD + text) };
}

/** The card inside, if one of the domain's keys vouches for it. */
export function openCard(signed: SignedCard, signers: string[]): Card {
  if (!signers.some((s) => verify(s, CARD + signed.card, signed.signature))) {
    throw new Refusal("bad_card", "this card is not signed by its domain");
  }
  return readCard(signed);
}

/** Only reads it. It proves nothing until openCard has checked it. */
export function readCard(signed: SignedCard): Card {
  return parse(Card, parseJson(Buffer.from(signed.card, "base64url").toString("utf8"), "card"), "card");
}

export type Draft = { type: Outside["type"]; talk: string; from: string; to: string; inside: Inside };

/** Lock the text for the receiver, then sign the exact characters that will be sent. */
export async function seal(from: Sender, to: Pick<Card, "keys">, draft: Draft): Promise<Envelope> {
  const sent = now();
  const outside: Outside = {
    a2b: VERSION, type: draft.type, id: newId(), talk: draft.talk, from: draft.from, to: draft.to,
    sent, expires: sent + LIMITS.lifetimeSeconds / 2,
  };
  return sealOutside(from, to, outside, draft.inside);
}

export async function sealOutside(from: Sender, to: Pick<Card, "keys">, outside: Outside, inside: Inside): Promise<Envelope> {
  const label = b64(Buffer.from(JSON.stringify(outside)));
  const lock = await suite.DeserializePublicKey(unb64(to.keys.lock));
  const { encapsulatedSecret, ciphertext } = await suite.Seal(lock, new Uint8Array(Buffer.from(JSON.stringify(inside))), {
    info: new Uint8Array(Buffer.from(MESSAGE + label)),
  });
  const sealed = b64(Buffer.concat([encapsulatedSecret, ciphertext]));
  return { card: from.card, outside: label, sealed, signature: sign(from.keys.sign, `${MESSAGE}${label}.${sealed}`) };
}

export function readOutside(envelope: Envelope): Outside {
  return parse(Outside, parseJson(Buffer.from(envelope.outside, "base64url").toString("utf8"), "outside"), "outside");
}

export function checkSignature(card: Pick<Card, "keys">, e: Envelope): boolean {
  return verify(card.keys.sign, `${MESSAGE}${e.outside}.${e.sealed}`, e.signature);
}

export async function open(keys: Keys, e: Envelope): Promise<Inside> {
  const bytes = unb64(e.sealed);
  let text: string;
  try {
    const key = await suite.DeserializePrivateKey(unb64(keys.lock.private), true);
    const plain = await suite.Open(key, bytes.slice(0, ENC_BYTES), bytes.slice(ENC_BYTES), {
      info: new Uint8Array(Buffer.from(MESSAGE + e.outside)),
    });
    text = new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    throw new Refusal("bad_shape", "this message is not locked with your key");
  }
  return parse(Inside, parseJson(text, "message"), "message");
}
