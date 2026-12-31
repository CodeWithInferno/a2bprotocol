import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { agent, folder, server } from "./world.ts";

async function connect(home: string): Promise<{ call: (name: string, args?: object) => Promise<{ error: boolean; value: any }>; client: Client }> {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--disable-warning=ExperimentalWarning", "src/cli.ts", "mcp"],
    env: { PATH: process.env.PATH ?? "", A2B_DEV: "1", A2B_HOME: home }, stderr: "pipe",
  }));
  return { client, call: async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
    return { error: r.isError === true, value: JSON.parse((r.content as { text: string }[])[0]!.text) };
  } };
}

test("two AI apps talk through the MCP tools", async () => {
  const s = await server();
  const homes = [folder(), folder()] as const;
  const a = await agent("a", s.domain, {}, homes[0]);
  const b = await agent("b", s.domain, { about: "payroll help", listed: true }, homes[1]);
  const [A, B] = await Promise.all([connect(homes[0]), connect(homes[1])]);
  try {
    assert.match(A.client.getInstructions() ?? "", new RegExp(a.address));
    assert.deepEqual((await A.client.listTools()).tools.map((t) => t.name), ["find", "look_up", "knock", "inbox", "answer", "say", "history", "end", "block"]);
    assert.equal((await A.call("find", { words: "payroll" })).value[0].address, b.address);

    const knocking = A.call("knock", { address: b.address, text: "hi", wait_seconds: 20 });
    const got = (await B.call("inbox", { wait_seconds: 20 })).value.new_messages[0];
    assert.equal(got.text, "hi");
    const asking = B.call("answer", { talk: got.talk, answer: "yes", text: "hello", wait_seconds: 20 });
    assert.equal((await knocking).value.new_messages[0].text, "hello", "the answer comes back in the same call");
    await A.call("say", { talk: got.talk, text: "bye" });
    assert.equal((await asking).value.new_messages[0].text, "bye");
    assert.equal((await B.call("end", { talk: got.talk })).value.state, "closed");

    const no = await A.call("knock", { address: `nobody@${s.domain}`, text: "hi" });
    assert.equal(no.error, true);
    assert.equal(no.value.refused, "no_such_address");
  } finally {
    await Promise.all([A.client.close(), B.client.close()]);
  }
});

test("without an address the server starts and says what to do", async () => {
  const { client, call } = await connect(folder());
  try {
    assert.match(client.getInstructions() ?? "", /a2b init/);
    const r = await call("inbox");
    assert.equal(r.error, true);
    assert.match(r.value.error, /a2b init/);
  } finally {
    await client.close();
  }
});
