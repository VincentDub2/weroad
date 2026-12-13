import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";

// Keep the optional browser installation outside the app's dependency tree.
const load = createRequire(import.meta.url);
const { chromium, devices } = load("playwright");
const { expect } = load("playwright/test");
const { scenarios } = load("../src/evals/scenarios.ts");
const { simulatedGateway } = load("../src/lib/faq/gateway.fixture.ts");
const bali = scenarios.find(s => s.id === "bali-recovery").steps.slice(1);
const thailand = "Which departure has room for all four of us?";
const port = "3110";
const url = "http://127.0.0.1:" + port;

function gateway() {
  const mock = simulatedGateway(({ messages }, call) => {
    const start = messages.findLastIndex(m => m.role === "user");
    const step = bali.find(s => s.question === messages[start].content);
    const tools = messages.slice(start + 1).filter(m => m.role === "tool");
    let reply = step?.script[tools.length];
    if (messages[start].content === thailand) {
      if (!tools.length) reply = { name: "getTripDetails", args: { tripId: 19 } };
      else {
        const { departures } = JSON.parse(tools[0].content);
        assert.deepEqual(departures.map(d => d.id), ["19-3"]);
        reply = "Thailand " + departures[0].id + " costs €" + departures[0].priceEur + " per person.";
      }
    }
    assert.ok(reply, "Unexpected demo turn");
    if (typeof reply === "string") return [{ role: "assistant", content: reply }];
    return [{ role: "assistant", tool_calls: [{
      index: 0, id: "demo-" + call, type: "function",
      function: { name: reply.name, arguments: JSON.stringify(reply.args) },
    }] }];
  });
  return createServer(async (req, res) => {
    try {
      if (req.headers.authorization !== "Bearer local-fixture") {
        res.writeHead(401).end();
        return;
      }
      let body = "";
      for await (const chunk of req) body += chunk;
      const response = await mock.fetch("", { body });
      res.writeHead(200, { "content-type": "text/event-stream" }).end(await response.text());
    } catch (error) {
      console.error(error.message);
      res.writeHead(500).end();
    }
  });
}

async function departures(page, region, ids) {
  await region.getByRole("button", { name: /View departures for/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  assert.deepEqual(await dialog.getByRole("radio").evaluateAll(rows => rows.map(row => row.value)), ids);
  await dialog.getByRole("button", { name: "Close departures" }).click();
}

async function journey(page, enabled) {
  const errors = [];
  const posts = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {
    if (r.method() === "POST" && r.url().endsWith("/api/chat")) posts.push(r.postDataJSON());
  });
  await page.goto(url);
  const button = name => page.getByRole("button", { name });
  const region = name => page.getByRole("region", { name });
  const results = region("Available trips");
  const inline = region("Current search matches");
  const comparison = region("Trip comparison");
  const query = page.getByRole("searchbox", { name: "Destination or activity" });
  const budget = page.getByRole("spinbutton", { name: "Max budget (€)" });
  const chat = page.getByRole("textbox", { name: "Your question" });
  const log = page.getByRole("log");
  await query.fill("Bali");
  await budget.fill("1000");
  await button(/Travel window/).click();
  for (let i = 0; i < 3; i++) await button("Go to the Next Month").click();
  await button("Friday, January 1st, 2027").click();
  await button("Sunday, January 31st, 2027").click();
  await button("Close date picker").click();
  await departures(page, results, ["15-9", "15-8", "15-6"]);
  await button("Refine your search in chat").click();

  if (!enabled) {
    await expect(log).toContainText("AI_GATEWAY_API_KEY");
    await expect(chat).toBeDisabled();
    await expect(inline.getByRole("article")).toContainText("€879");
  } else {
    async function ask(index) {
      const step = bali[index];
      await chat.fill(step.question);
      await button("Send question").click();
      await expect(log).toContainText(step.script.at(-1));
      await expect(button("Send question")).toBeVisible();
      await expect(budget).toHaveValue(String(step.expected.budgetEur));
      await expect(query).toHaveValue("Bali");
    }
    await ask(0);
    assert.deepEqual(posts[0].currentSearch, {
      partySize: 1, referenceDate: "2026-10-16", query: "Bali", budgetEur: 1000,
      from: "2027-01-01", to: "2027-01-31",
    });
    await expect(inline.getByRole("article")).toContainText("€879");
    await ask(1);
    await expect(inline.getByRole("article")).toContainText("3–10 Feb 2027");
    await expect(inline.getByRole("article")).toContainText("€929");
    await inline.getByText("Required activity evidence").click();
    await expect(inline.getByRole("listitem")).toContainText("Balinese Cooking Class");
    await departures(page, inline, ["15-10"]);
    await button("Compare trips").click();
    await departures(page, comparison, ["15-10"]);
    await button("Back to chat").click();
    await ask(2);
    assert.deepEqual(posts[2].currentSearch.requiredActivities, ["cooking class"]);
    for (const view of [inline, comparison]) {
      if (view === comparison) await button("Compare trips").click();
      await expect(view.getByRole("article")).toHaveCount(0);
      const offer = view.getByRole("list", { name: "Available alternatives" });
      await expect(offer).toContainText("€129 over your budget per person");
      await expect(offer).toContainText("3 Feb 2027 – 10 Feb 2027");
      await expect(offer).toContainText("€929 per person");
    }
    await button("Back to chat").click();
    await ask(3);
    assert.equal(posts[3].currentSearch.budgetEur, 800);
    await departures(page, inline, ["15-10"]);
    await expect(log).not.toContainText(/15-7|€829|7–14 Jan/);
  }
  assert.equal(posts.length, enabled ? 4 : 0);
  assert.deepEqual(errors, []);
}

async function availability(page) {
  await page.goto(url);
  await page.getByRole("searchbox").fill("Thailand");
  await page.getByRole("spinbutton", { name: "Travelers" }).fill("4");
  const region = name => page.getByRole("region", { name });
  async function checkThailand(view) {
    const card = region(view).getByRole("article");
    await expect(card).toContainText("14–26 Nov 2026");
    await expect(card).toContainText("€1,519");
    await expect(card).not.toContainText(/€1,789|€1,299|€1,999/);
    await departures(page, region(view), ["19-3"]);
  }
  await checkThailand("Available trips");
  await page.getByRole("button", { name: "Refine your search in chat" }).click();
  await page.getByRole("textbox", { name: "Your question" }).fill(thailand);
  await page.getByRole("button", { name: "Send question" }).click();
  const log = page.getByRole("log");
  await expect(log).toContainText("Thailand 19-3 costs €1519 per person.");
  await expect(log).not.toContainText(/19-[258]|€1,?(789|299|999)/);
  await checkThailand("Current search matches");
  await page.getByRole("button", { name: "Compare trips" }).click();
  await checkThailand("Trip comparison");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("spinbutton", { name: "Max budget (€)" }).fill("1400");
  const offer = page.getByRole("list", { name: "Available alternatives" });
  await expect(offer).toContainText("14 Nov 2026 – 26 Nov 2026");
  await expect(offer).toContainText("€119 over your budget");
  await expect(offer).not.toContainText(/€1,789|€1,299|€1,999/);
}

async function check(browser, baseURL, enabled) {
  const server = spawn(process.execPath, [load.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port], {
    env: {
      ...process.env,
      AI_GATEWAY_API_KEY: enabled ? "local-fixture" : "",
      AI_GATEWAY_BASE_URL: baseURL,
      AI_GATEWAY_MODEL: "fixture",
      CHAT_MAX_MODEL_CALLS: "", CHAT_MAX_TOOL_CALLS: "", CHAT_MAX_ELAPSED_MS: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((resolve, reject) => {
      const failure = () => reject(new Error("Could not start the production server on port " + port));
      const timer = setTimeout(failure, 15000);
      let output = "";
      server.once("exit", () => { clearTimeout(timer); failure(); });
      server.stdout.on("data", chunk => {
        output = (output + chunk).slice(-4096);
        if (output.includes("Ready in")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    for (const options of [{ viewport: { width: 1440, height: 900 } }, devices["iPhone 13"]]) {
      for (const run of enabled ? [journey, availability] : [journey]) {
        const page = await browser.newPage(options);
        page.setDefaultTimeout(8000);
        await run(page, enabled);
        console.log(options.viewport.width, enabled ? run.name : "missing key", "passed");
        await page.close();
      }
    }
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill();
      await once(server, "exit");
    }
  }
}

const browser = await chromium.launch();
const mock = gateway();
try {
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const baseURL = "http://127.0.0.1:" + mock.address().port + "/v1";
  await check(browser, baseURL, false);
  await check(browser, baseURL, true);
} finally {
  mock.close();
  await browser.close();
}
