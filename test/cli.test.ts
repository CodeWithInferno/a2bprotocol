// The terminal command itself, the way docs/quickstart.md shows it.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { folder, server } from "./world.ts";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const { domain } = await server();
const person = (home = folder()) => async (...args: string[]) =>
  (await run(process.execPath, ["--disable-warning=ExperimentalWarning", cli, ...args], { env: { ...process.env, A2B_HOME: home } })).stdout.trim();
const acme = person(), sunny = person();

test("the tour in the docs works", async () => {
  await sunny("init", `hello@${domain}`, "--about", "Health insurance for small companies", "--listed");
  await acme("init", `buyer@${domain}`, "--about", "Buying for Acme");
  assert.equal(await acme("find", "health", "insurance"), `hello@${domain}  Health insurance for small companies`);

  const { talk, status, new_messages } = JSON.parse(await acme("knock", `hello@${domain}`, "Hi, we are 40 people", "--json"));
  assert.deepEqual([status, new_messages], ["delivered", []]);
  assert.equal(await sunny("inbox"), `buyer@${domain} [knock, first contact] talk ${talk}\n  | Hi, we are 40 people`);
  assert.equal(await sunny("answer", talk, "yes", "Sure, what do you need?"), "sent");
  assert.equal(await acme("inbox"), `hello@${domain} [answer yes] talk ${talk}\n  | Sure, what do you need?`);
  assert.equal(await acme("end", talk, "Thanks"), "closed");
  assert.equal(await acme("history"), `${talk}  hello@${domain}  closed`);
});

test("a wrong option gets one clear line, not a crash report", async () => {
  await assert.rejects(acme("inbox", "--nonsense"), (e: { code: number; stderr: string }) => e.code === 1 && /^error: Unknown option '--nonsense'.*\n$/.test(e.stderr));
});

test("programs get the same shape every time, also for a refusal", async () => {
  const { talk } = JSON.parse(await acme("knock", `hello@${domain}`, "Me again", "--json"));
  await sunny("inbox");
  assert.deepEqual(JSON.parse(await sunny("answer", talk, "yes", "Hello", "--json")), { talk, status: "delivered", new_messages: [] });
  await acme("inbox");
  await sunny("say", talk, "What do you need?");
  const said = JSON.parse(await acme("say", talk, "Hi", "--wait", "1", "--json"));
  assert.deepEqual([said.status, said.new_messages[0].text], ["delivered", "What do you need?"]);
  await acme("knock", `hello@${domain}`, "One more");
  await assert.rejects(acme("knock", `hello@${domain}`, "And one more", "--json"), (e: { code: number; stdout: string }) => e.code === 1 && JSON.parse(e.stdout).refused === "already_knocking");
});
