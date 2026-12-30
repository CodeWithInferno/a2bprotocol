// Two real inbox servers and real agents, talking over real HTTP on this computer.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { Agent } from "../src/client.ts";
import type { Sender } from "../src/crypto.ts";
import { type ServerOptions, startServer } from "../src/server.ts";

process.env.A2B_DEV = "1";
const root = mkdtempSync(join(tmpdir(), "a2b-test-"));
const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
  rmSync(root, { recursive: true, force: true });
});
let n = 0;
export const folder = (): string => join(root, `f${++n}`);

export const freePort = (): Promise<number> => new Promise((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
});

export async function server(options: Partial<ServerOptions> & { port?: number } = {}) {
  const port = options.port ?? await freePort();
  const domain = options.domain ?? `localhost:${port}`;
  const s = await startServer({ domain, port, file: options.file ?? `${folder()}.db`, ...options, limits: { addressesPerCaller: 1000, ...options.limits } } as ServerOptions & { port: number });
  let stopped = false;
  const stop = async () => { if (!stopped) { stopped = true; await s.stop(); } };
  cleanups.push(stop);
  return { ...s, stop, domain, port };
}

/** What an agent needs to seal a message by hand. */
export function senderOf(a: Agent): Sender {
  const get = (k: string) => JSON.parse(a.db.prepare("SELECT v FROM me WHERE k = ?").get(k)?.v as string);
  return { keys: get("keys"), card: get("signed") };
}

export async function agent(name: string, domain: string, extra: Partial<Parameters<Agent["init"]>[0]> = {}, home = folder()) {
  const a = new Agent(home);
  cleanups.push(() => { try { a.close(); } catch { /* already closed */ } });
  await a.init({ address: `${name}@${domain}`, about: `${name} test agent`, ...extra });
  return a;
}
