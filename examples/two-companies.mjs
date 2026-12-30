// Two companies talk to each other on your own computer: an inbox server and two agents, no AI.
// Run: node examples/two-companies.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent, startServer } from "a2bprotocol";

process.env.A2B_DEV = "1"; // allows localhost addresses, only for trying it out
const port = Number(process.env.PORT ?? 9000);
const domain = `localhost:${port}`;
const folder = mkdtempSync(join(tmpdir(), "a2b-example-"));

const server = await startServer({ domain, port, file: join(folder, "server.db") });
const acme = new Agent(join(folder, "acme"));
const sunny = new Agent(join(folder, "sunny"));

try {
  await acme.init({ address: `buyer@${domain}`, about: "Buying for Acme" });
  await sunny.init({ address: `hello@${domain}`, about: "Health insurance for small companies", listed: true });

  const [found] = await acme.find("health insurance");
  console.log(`Acme found ${found.address}: ${found.about}`);

  const { talk } = await acme.knock(found.address, "Hi, we are 40 people and need health insurance.");

  const [knock] = await sunny.unread({ waitSeconds: 5 });
  console.log(`${knock.with} knocks: ${knock.text}`);
  await sunny.answer(talk, "yes", "Sure, what do you need to know?");

  const [answer] = await acme.unread({ talk, waitSeconds: 5 });
  console.log(`${answer.with} says ${answer.answer}: ${answer.text}`);
  await acme.say(talk, "What does it cost per month?");

  const [question] = await sunny.unread({ talk, waitSeconds: 5 });
  console.log(`${question.with} asks: ${question.text}`);
  await sunny.say(talk, "310 dollars per person.");

  const [price] = await acme.unread({ talk, waitSeconds: 5 });
  console.log(`${price.with} says: ${price.text}`);
  await acme.end(talk, "Thanks, we will think about it.");
} finally {
  acme.close();
  sunny.close();
  await server.stop();
  rmSync(folder, { recursive: true });
}
