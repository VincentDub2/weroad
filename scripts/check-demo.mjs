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
const { fixtureArgs, simulatedGateway } = load("../src/lib/faq/gateway.fixture.ts");
const bali = scenarios.find(s => s.id === "bali-recovery").steps.slice(1);
const mixed = scenarios.find(s => s.id === "mixed-month-policy").steps[1];
const explore = scenarios.find(s => s.id === "refuse-compromise").steps[1];
const thailand = "Which departure has room for all four of us?";
const port = "3110";
const url = "http://127.0.0.1:" + port;

function gateway() {
  const mock = simulatedGateway(({ messages }, call) => {
    const start = messages.findLastIndex(m => m.role === "user");
    const step = [...bali, mixed, explore].find(s => s.question === messages[start].content);
    const tools = messages.slice(start + 1).filter(m => m.role === "tool");
    let reply = step?.script[tools.length];
    if (messages[start].content === "Help me") reply = "[TRIP] Any activities you’re interested in?";
    if (messages[start].content === "maybe hiking") {
      reply = !tools.length ? { name: "searchTrips", args: { query: "hiking" } } : [
        "Here are three options from your search:",
        "1. **Peru 360°: Machu Picchu, Rainbow Mountain and Lake Titicaca** – from €2,189.",
        "2. **Ecuador 360°: the Amazon, the Andes & Snorkeling the Galapagos Islands** – from €4,429.",
        "3. **Italy Express: Naples and the Amalfi Coast** – from €719.",
      ].join("\n");
    }
    if (messages[start].content === thailand) {
      if (!tools.length) reply = { name: "searchTrips", args: {} };
      else if (tools.length === 1) reply = { name: "showTrips", resultIndex: 0, args: { tripIds: [19] } };
      else if (tools.length === 2) reply = { name: "getTripDetails", args: { tripId: 19 } };
      else {
        const { departures } = JSON.parse(tools[2].content);
        assert.deepEqual(departures.map(d => d.id), ["19-3"]);
        reply = "Thailand " + departures[0].id + " costs €" + departures[0].priceEur + " per person.";
      }
    }
    assert.ok(reply, "Unexpected demo turn");
    if (typeof reply === "string") return [{ role: "assistant", content: reply }];
    return [{ role: "assistant", tool_calls: [{
      index: 0, id: "demo-" + call, type: "function",
      function: { name: reply.name, arguments: JSON.stringify(fixtureArgs(reply, messages)) },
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

  const cards = log.getByRole("article");
  await expect(query).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await expect(page.getByText("Current search matches")).toHaveCount(0);
  if (!enabled) {
    await expect(log).toContainText("AI_GATEWAY_API_KEY");
    await expect(chat).toBeDisabled();
    await button("Back to search").click();
    await expect(results.getByRole("article")).toContainText("€879");
  } else {
    async function ask(index) {
      const step = bali[index];
      await chat.fill(step.question);
      await button("Send question").click();
      await expect(log).toContainText(step.script.at(-1));
      await expect(button("Send question")).toBeVisible();
      await expect(budget).toHaveCount(0);
    }
    await ask(0);
    assert.deepEqual(posts[0].currentSearch, {
      partySize: 1, referenceDate: "2026-10-16", query: "Bali", budgetEur: 1000,
      from: "2027-01-01", to: "2027-01-31",
    });
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("€879");
    await ask(1);
    assert.deepEqual(posts[1].history[0].cards, [{ tripId: 15, departureId: "15-9" }]);
    await expect(cards).toHaveCount(2);
    await expect(log).toContainText("€879");
    assert.ok(await log.evaluate(el => el.scrollWidth <= el.clientWidth));
    await expect(cards.last()).toContainText("3–10 Feb 2027");
    await expect(cards.last()).toContainText("€929");
    await cards.last().getByText("Required activity evidence").click();
    await expect(cards.last().getByRole("listitem")).toContainText("Balinese Cooking Class");
    await departures(page, cards.last(), ["15-10"]);
    await chat.fill("Keep my draft");
    await button("Back to search").click();
    await expect(query).toHaveValue("Bali");
    await expect(budget).toHaveValue("1000");
    await departures(page, results, ["15-10"]);
    await budget.fill("800");
    await expect(results.getByRole("article")).toHaveCount(0);
    const offer = results.getByRole("list", { name: "Available alternatives" });
    await expect(offer).toContainText("€129 over your budget per person");
    await expect(offer).toContainText("3 Feb 2027 – 10 Feb 2027");
    await expect(offer).toContainText("€929 per person");
    await button("Refine your search in chat").click();
    await expect(chat).toHaveValue("Keep my draft");
    await chat.fill("A draft before refresh");
    await page.reload();
    await expect(chat).toHaveValue("A draft before refresh");
    await expect(cards).toHaveCount(2);
    await departures(page, cards.first(), ["15-9", "15-8", "15-6"]);
    await departures(page, cards.last(), ["15-10"]);
    assert.equal(posts.length, 2);
    await chat.fill(explore.question);
    await button("Send question").click();
    await expect(log).toContainText("€129 extra");
    await expect(cards).toHaveCount(2);
    await ask(3);
    assert.equal(posts[2].currentSearch.budgetEur, 800);
    assert.deepEqual(posts[2].currentSearch.requiredActivities, ["cooking class"]);
    assert.equal(posts[3].currentSearch.budgetEur, 800);
    await ask(2);
    await expect(cards).toHaveCount(2);
    await expect(log).toContainText("€129 over");
    await expect(log).not.toContainText(/15-7|€829|7–14 Jan/);
    // A click alone would let Playwright scroll an offscreen navbar back into view.
    await log.evaluate(el => el.lastElementChild.scrollIntoView({ block: "end" }));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(button("Back to search")).toBeInViewport({ ratio: 1 });
    await expect(chat).toBeInViewport({ ratio: 1 });
    await button("Back to search").click();
    await expect(budget).toHaveValue("800");
    await page.getByRole("spinbutton", { name: "Travelers" }).fill("9");
    await button("Refine your search in chat").click();
    await expect(cards.first()).toContainText("no longer available");
    await expect(cards.first().getByRole("button", { name: /View departures for/ })).toBeDisabled();
    await expect(cards.last().getByRole("button", { name: /View departures for/ })).toBeEnabled();
  }
  assert.equal(posts.length, enabled ? 5 : 0);
  assert.deepEqual(errors, []);
}

async function discovery(page) {
  await page.goto(url);
  const button = name => page.getByRole("button", { name });
  const travelers = page.getByRole("spinbutton", { name: "Travelers" });
  await page.getByRole("searchbox").fill("Nature");
  await travelers.fill("2");
  await button("Refine your search in chat").click();
  const cards = page.getByRole("log").getByRole("article");
  for (const question of ["Help me", "maybe hiking"]) {
    await page.getByRole("textbox", { name: "Your question" }).fill(question);
    await button("Send question").click();
    await expect(button("Send question")).toBeVisible();
    await expect(cards).toHaveCount(question === "Help me" ? 0 : 3);
  }
  await expect(cards.getByRole("heading")).toHaveText([/^Peru 360/, /^Ecuador 360/, /^Italy Express/]);
  await expect(cards).toContainText(["€2,189", "€4,429", "€719"]);
  await button("Developer panel").click();
  await expect(page.getByRole("region", { name: "Search inspection" })).toContainText("Recovered");
  await button("Back to search").click();
  await expect(page.getByRole("searchbox")).toHaveValue("Nature");
  await expect(travelers).toHaveValue("2");
}

async function inspection(page) {
  // Plain HTTP previews on a LAN lack the secure-context UUID helper.
  if (page.viewportSize().width === 390) {
    await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  }
  const sessions = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/chat")) {
      sessions.push(request.postDataJSON().sessionId);
    }
  });
  await page.goto(url);
  const button = name => page.getByRole("button", { name });
  const panel = page.getByRole("region", { name: "Search inspection" });
  const toggle = button("Developer panel");
  const chat = page.getByRole("textbox", { name: "Your question" });
  const budget = page.getByRole("spinbutton", { name: "Max budget (€)" });
  await page.getByRole("searchbox").fill("Bali");
  await budget.fill("1000");
  await page.getByRole("combobox", { name: "Prefer" }).selectOption("nature");
  await button("Refine your search in chat").click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await chat.fill(mixed.question);
  await button("Send question").click();
  await expect(page.getByRole("log")).toContainText("International flights");
  await chat.fill("Keep my draft");
  await toggle.click();
  await expect(chat).toHaveValue("Keep my draft");
  await expect(panel).toContainText("searchFaqs");
  await expect(panel).toContainText("updateSearchFilters");
  await expect(panel).toContainText("Applied");
  await expect(panel).toContainText("1 trip");
  await expect(panel).toContainText("Nature");
  await expect(panel).toContainText(/(?:ms|s) total/);
  await expect(panel).not.toContainText(/local-fixture|Are flights included|Bearer/);
  await expect(page.getByRole("log").getByRole("article")).toHaveCount(0);
  await button("Back to search").click();
  await budget.fill("800");
  await button("Refine your search in chat").click();
  await toggle.click();
  await expect(panel).toContainText("0 trips");
  await expect(panel).toContainText("Over budget");
  await chat.fill(explore.question);
  await button("Send question").click();
  await expect(page.getByRole("log")).toContainText("€129 extra");
  await expect(panel).toContainText("Explored");
  await expect(panel).toContainText("1 alternative");
  await expect(panel).not.toContainText("updateSearchFilters");
  await expect(panel).toContainText("€800");
  await expect(panel.getByRole("link")).toHaveCount(0);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(panel).toContainText("Explored");
  await panel.getByRole("combobox", { name: "Inspect turn" }).selectOption("0");
  await expect(panel).toContainText("Applied");
  await expect(panel).toContainText("searchFaqs");
  await expect(panel).toContainText("€800");

  // A trace provider can attach a link before the stream ends. Never follow it here.
  const link = "https://trace.example/project/demo/traces/123";
  await page.route("**/api/chat", route => route.fulfill({
    contentType: "application/x-ndjson",
    body: [
      { type: "tool_result", tool: "updateSearchFilters", fields: [], count: 0, durationMs: 1, reasoning: "private" },
      { type: "trace", url: link },
      { type: "trace", url: "https://user:password@trace.example/" },
      { type: "trace", url: link + "?token=private" },
      { type: "trace", url: "javascript:alert(1)" },
      { type: "interrupted", reason: "provider" },
    ].map(event => JSON.stringify(event)).join("\n") + "\n",
  }), { times: 1 });
  await chat.fill("Test trace");
  await button("Send question").click();
  await expect(panel.getByRole("link", { name: "Open trace" })).toHaveAttribute("href", link);
  await expect(panel).toContainText("Interrupted");
  await expect(panel).toContainText("Unchanged");
  await expect(panel).not.toContainText(/private|password/);
  assert.match(sessions[0], /^[a-f0-9-]{36}$/);
  assert.deepEqual(sessions, Array(3).fill(sessions[0]));
  await button("Back to search").click();
  await button("Reset").click();
  await page.getByRole("searchbox").fill("Bearer fake-credential");
  await button("Refine your search in chat").click();
  await toggle.click();
  await expect(panel).toContainText("Query hidden");
  await expect(panel).not.toContainText(/Bearer|fake-credential/);
  await expect(panel).not.toContainText("searchTrips");
  await expect(panel.getByRole("link")).toHaveCount(0);
  await chat.fill(mixed.question);
  await button("Send question").click();
  await expect(page.getByRole("log")).toContainText("International flights");
  assert.match(sessions[3], /^[a-f0-9-]{36}$/);
  assert.notEqual(sessions[3], sessions[0]);
}

async function availability(page) {
  await page.goto(url);
  await page.getByRole("searchbox").fill("Thailand");
  await page.getByRole("spinbutton", { name: "Travelers" }).fill("4");
  const region = name => page.getByRole("region", { name });
  async function checkThailand(view) {
    const card = view.getByRole("article");
    await expect(card).toContainText("14–26 Nov 2026");
    await expect(card).toContainText("€1,519");
    await expect(card).not.toContainText(/€1,789|€1,299|€1,999/);
    await departures(page, view, ["19-3"]);
  }
  await checkThailand(region("Available trips"));
  await page.getByRole("button", { name: "Refine your search in chat" }).click();
  await page.getByRole("textbox", { name: "Your question" }).fill(thailand);
  await page.getByRole("button", { name: "Send question" }).click();
  const log = page.getByRole("log");
  await expect(log).toContainText("Thailand 19-3 costs €1519 per person.");
  await expect(log).not.toContainText(/19-[258]|€1,?(789|299|999)/);
  await checkThailand(log);
  await page.getByRole("button", { name: "Developer panel" }).click();
  const panel = page.getByRole("region", { name: "Search inspection" });
  await expect(panel).toContainText("showTrips");
  await expect(panel).toContainText("Shown");
  await page.getByRole("button", { name: "Back to search" }).click();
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
      LANGFUSE_SECRET_KEY: "",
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
      for (const run of enabled ? [journey, availability, discovery, inspection] : [journey]) {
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
