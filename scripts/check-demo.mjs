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
const { fixtureArgs, fixtureText, simulatedGateway } = load("../src/lib/agent/gateway.fixture.ts");
const bali = scenarios.find(s => s.id === "bali-recovery").steps.slice(1);
const mixed = scenarios.find(s => s.id === "mixed-month-policy").steps[1];
const explore = scenarios.find(s => s.id === "refuse-compromise").steps[1];
const thailand = "Which departure has room for all four of us?";
const port = "3110";
const url = "http://127.0.0.1:" + port;

function gateway() {
  const mock = simulatedGateway(({ messages }, call) => {
    if (messages.length === 1 && messages[0].content.startsWith("Summarize this travel conversation")) {
      assert.match(messages[0].content, /displayed trip cards/);
      return [{ role: "assistant", content: "Private summary of the hiking cards. Peru was first." }];
    }
    const start = messages.findLastIndex(m => m.role === "user");
    const step = [...bali, mixed, explore].find(s => s.question === messages[start].content);
    const tools = messages.slice(start + 1).filter(m => m.role === "tool");
    let reply = step?.script[tools.length];
    if (messages[start].content === "Describe the walk") reply = "Trail description. ".repeat(1400);
    if (messages[start].content === "Which was first?") {
      assert.ok(messages.some(m => m.content.includes("Private summary")));
      assert.ok(!messages.some(m => m.content.includes("Trail description")));
      reply = "Peru was first.";
    }
    if (messages[start].content === "Slow reply") {
      reply = tools.length ? "This answer should be discarded" : { name: "searchTrips", args: {} };
    }
    if (messages[start].content === "Help me") reply = "Any activities you’re interested in?";
    if (messages[start].content === "maybe hiking") {
      if (!tools.length) reply = { name: "searchTrips", args: { query: "hiking" } };
      else reply = "Peru and Ecuador have longer hikes.{{0:20}}{{0:39}}Italy is a lighter option.{{0:1}}";
    }
    if (messages[start].content === thailand) {
      if (!tools.length) reply = { name: "searchTrips", args: {} };
      else if (tools.length === 1) reply = { name: "getTripDetails", args: { tripId: 19 } };
      else {
        const { departures } = JSON.parse(tools[1].content);
        assert.deepEqual(departures.map(d => d.id), ["19-3"]);
        reply = "Thailand " + departures[0].id + " costs €" + departures[0].priceEur + " per person.{{0:19}}";
      }
    }
    assert.ok(reply, "Unexpected demo turn");
    if (typeof reply === "string") return [{ role: "assistant", content: fixtureText(reply, messages) }];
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
      const stream = await response.text();
      if (stream.includes("should be discarded")) await new Promise(resolve => setTimeout(resolve, 1200));
      res.writeHead(200, { "content-type": "text/event-stream" }).end(stream);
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

async function openWithPendingCheck(page) {
  const check = Promise.withResolvers();
  await page.route("**/api/chat", route => check.resolve(route), { times: 1 });
  await Promise.all([
    page.waitForRequest(request => request.method() === "GET" && request.url().endsWith("/api/chat")),
    page.getByRole("button", { name: "Refine your search in chat" }).click(),
  ]);
  return check.promise;
}

async function chatLoading(page) {
  await page.clock.install({ time: new Date("2026-10-16T12:00:00Z") });
  await page.goto(url);
  const query = page.getByRole("searchbox");
  await query.fill("Bali");
  await page.clock.pauseAt(new Date("2026-10-16T12:01:00Z"));
  const back = page.getByRole("button", { name: "Back to search" });
  const chat = page.getByRole("textbox", { name: "Your question" });
  const welcome = page.getByRole("heading", { name: /travel wish list/ });
  const skeletons = page.locator('[data-slot="skeleton"]');
  const inputY = async () => (await chat.boundingBox()).y;

  const slow = await openWithPendingCheck(page);
  await expect(back).toBeInViewport();
  await expect(page.getByRole("status").filter({ hasText: "Checking chat availability" })).toHaveCount(1);
  await expect(chat).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send question" })).toBeDisabled();
  const initialY = await inputY();
  const suggestions = page.getByRole("group", { name: "Suggested questions" }).getByRole("button");
  await expect(suggestions.first()).toBeDisabled();
  await page.clock.runFor(149);
  await expect(skeletons).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(skeletons).toHaveCount(2);
  await expect(skeletons.first()).toBeVisible();
  await expect(skeletons.last()).toBeVisible();
  assert.equal(await inputY(), initialY);
  await slow.fulfill({ json: { enabled: true } });
  await expect(welcome).toBeVisible();
  await expect(chat).toBeEnabled();
  await expect(skeletons).toHaveCount(0);
  assert.equal(await inputY(), initialY);

  await back.click();
  const interrupted = await openWithPendingCheck(page);
  await page.clock.runFor(100);
  await back.click();
  await interrupted.abort();
  await expect(query).toHaveValue("Bali");
  const fast = await openWithPendingCheck(page);
  await page.clock.runFor(100);
  await expect(skeletons).toHaveCount(0);
  await fast.fulfill({ json: { enabled: true } });
  await expect(welcome).toBeVisible();
  await page.clock.runFor(200);
  await expect(skeletons).toHaveCount(0);

  for (const status of [200, 503]) {
    await back.click();
    const check = await openWithPendingCheck(page);
    await page.clock.runFor(150);
    await expect(skeletons.first()).toBeVisible();
    await check.fulfill({ status, json: { enabled: false, message: "Chat offline" } });
    await expect(page.getByRole("log")).toContainText(status === 200 ? "Chat offline" : "Reopen chat to try again");
    await expect(suggestions).toHaveCount(0);
    await expect(skeletons).toHaveCount(0);
    await expect(chat).toBeDisabled();
  }
}

async function chatSuggestions(page) {
  const posts = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/chat")) posts.push(request.postDataJSON().question);
  });
  await page.goto(url);
  const button = name => page.getByRole("button", { name, exact: true });
  const open = button("Refine your search in chat");
  const input = page.getByRole("textbox", { name: "Your question" });
  const badges = page.getByRole("group", { name: "Your search" });
  const suggestions = page.getByRole("group", { name: "Suggested questions" }).getByRole("button");
  await open.click();
  await expect(input).toBeEnabled();
  await expect(suggestions).toHaveCount(3);
  await expect(badges).toHaveCount(0);
  await button("Back to search").click();

  await page.getByRole("combobox", { name: "Prefer" }).selectOption("nature");
  await page.getByRole("spinbutton", { name: "Travelers" }).fill("2");
  await page.getByRole("spinbutton", { name: /Max budget/ }).fill("1000");
  await open.click();
  await expect(input).toBeEnabled();
  await expect(badges).toContainText("Prefer nature");
  await expect(badges).toContainText("2 travelers");
  await expect(badges).toContainText("Up to €1,000 per person");
  const questions = await suggestions.allTextContents();
  assert.equal(new Set(questions).size, 3);
  assert.match(questions.join(" "), /€1,000 per person/);
  await suggestions.first().click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(questions[0]);
  await input.pressSequentially(" Please.");
  await expect(suggestions).toHaveText(questions);
  await button("Back to search").click();
  await page.getByRole("combobox", { name: "Budget applies to" }).selectOption("party");
  await open.click();
  await expect(input).toHaveValue(questions[0] + " Please.");
  await expect(badges).toContainText("Up to €1,000 total");
  await expect(suggestions.first()).toBeEnabled();
  await suggestions.first().press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(await suggestions.first().textContent());
  await input.fill("Help me");
  assert.deepEqual(posts, []);
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("Any activities");
  assert.deepEqual(posts, ["Help me"]);
  await expect(suggestions).toHaveCount(0);
  await button("New chat").click();
  await button("Start new chat").click();
  await expect(suggestions).toHaveCount(3);
  await expect(badges).toContainText("Up to €1,000 total");
  assert.match((await suggestions.allTextContents()).join(" "), /€1,000 total/);
}

async function journey(page, enabled) {
  await page.clock.install();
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
      await expect(log).toContainText(step.script.at(-1).split("{{")[0]);
      await expect(button("Send question")).toBeVisible();
      await expect(budget).toHaveCount(0);
    }
    const model = page.getByRole("combobox", { name: "Chat model" });
    await expect(model).toHaveText("Qwen4 Max");
    await ask(0);
    assert.equal(posts[0].model, "alibaba/qwen4-max");
    assert.deepEqual(posts[0].currentSearch, {
      partySize: 1, referenceDate: "2026-10-16", query: "Bali", budgetEur: 1000,
      from: "2027-01-01", to: "2027-01-31",
    });
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("€879");
    await chat.fill("Keep this draft");
    await model.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option")).toHaveText(["Qwen4 Max", "Qwen4 35B A3B"]);
    await expect(page.getByRole("option", { name: "Qwen4 Max" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByRole("option", { name: "Qwen4 35B A3B" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(model).toHaveText("Qwen4 35B A3B");
    await expect(chat).toHaveValue("Keep this draft");
    await expect(cards.first()).toContainText("€879");
    assert.equal(posts.length, 1);
    await expect(button("Back to search")).toBeInViewport({ ratio: 1 });
    await expect(button("New chat")).toBeInViewport({ ratio: 1 });
    await ask(1);
    assert.equal(posts[1].model, "alibaba/qwen4-35b-a3b");
    assert.equal(posts[1].sessionId, posts[0].sessionId);
    assert.equal(posts[1].continuation, true);
    assert.ok(!("history" in posts[1]));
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
    const reopened = await openWithPendingCheck(page);
    await page.clock.fastForward(200);
    await expect(chat).toHaveValue("Keep my draft");
    await expect(model).toHaveText("Qwen4 35B A3B");
    await expect(chat).toBeDisabled();
    await expect(cards).toHaveCount(2);
    await expect(log).toContainText(bali[1].question);
    await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await reopened.continue();
    await chat.fill("A draft before refresh");
    await page.reload();
    await expect(chat).toHaveValue("A draft before refresh");
    await expect(cards).toHaveCount(2);
    await departures(page, cards.first(), ["15-9", "15-8", "15-6"]);
    await departures(page, cards.last(), ["15-10"]);
    assert.equal(posts.length, 2);
    await expect(model).toHaveText("Qwen4 35B A3B");
    await model.click();
    await page.getByRole("option", { name: "Qwen4 Max" }).click();
    await expect(chat).toHaveValue("A draft before refresh");
    await chat.fill(explore.question);
    await button("Send question").click();
    await expect(log).toContainText("€129 extra");
    await expect(cards).toHaveCount(2);
    await ask(3);
    assert.equal(posts[2].model, "alibaba/qwen4-max");
    assert.equal(posts[2].sessionId, posts[0].sessionId);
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
    await chat.fill("Discard this draft");
    await button("New chat").click();
    await button("Cancel").click();
    await expect(cards).toHaveCount(2);
    await button("New chat").click();
    const deleted = page.waitForResponse(r => r.request().method() === "DELETE");
    await button("Start new chat").click();
    assert.equal((await deleted).status(), 204);
    await expect(chat).toBeFocused();
    await expect(chat).toHaveValue("");
    await expect(cards).toHaveCount(0);
    await page.reload();
    await expect(chat).toBeEnabled();
    await expect(log).toBeEmpty();
    await button("Back to search").click();
    await expect(query).toHaveValue("Bali");
    await expect(page.getByRole("spinbutton", { name: "Travelers" })).toHaveValue("9");
  }
  assert.equal(posts.length, enabled ? 5 : 0);
  assert.deepEqual(errors, []);
}

async function markdown(page) {
  await page.goto(url);
  const button = name => page.getByRole("button", { name });
  const input = page.getByRole("textbox", { name: "Your question" });
  const log = page.getByRole("log");
  const announcement = page.locator('[aria-live="polite"][aria-atomic="true"]');
  await button("Refine your search in chat").click();
  await expect(input).toBeEnabled();

  // Hold the stream between chunks so we can inspect a reply before it finishes.
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (url, options) => {
      if (url !== "/api/chat" || options?.method !== "POST") return fetch(url, options);
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          window.emitChat = event => {
            controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
            if (event.type === "done") controller.close();
          };
          options.signal.addEventListener("abort", () => controller.close());
        },
      })));
    };
  });
  const emit = event => page.evaluate(event => window.emitChat(event), event);
  const write = text => emit({ type: "text_delta", text });
  const before = "### Bali in January\n\n- **€879** per person\n- *Eight days* in Bali\n\n";
  const source = { type: "source", title: "Flight policy", url: "https://example.com/flights" };
  const { trips, referenceDate } = load("../src/app/catalog/sample-catalog.ts");
  const featuredDeparture = trips.find(t => t.id === 15).scheduledDepartures.find(d => d.id === "15-9");
  await input.fill("Show **Bali**");
  await button("Send question").click();
  const split = before.indexOf("**") + 1;
  await write(before.slice(0, split));
  await expect(log.getByRole("heading", { name: "Bali in January" })).toBeVisible();
  await write(before.slice(split));
  await expect(log.locator("strong")).toHaveText("€879");
  await expect(announcement).toBeEmpty();
  await expect(button("Stop reply")).toBeVisible();
  await emit({ type: "trips_shown", recommendations: {
    filters: { referenceDate, partySize: 1 }, trips: [{ id: 15, offset: before.length, featuredDeparture }],
  } });
  await write("Next steps\n\n1. Review the dates.\n2. Check [flights](https://example.com/untrusted).");
  await emit(source);
  await emit({ type: "done" });

  async function checkReply() {
    await expect(log).toContainText("Show **Bali**");
    await expect(log.locator("ul > li")).toHaveText(["€879 per person", "Eight days in Bali"]);
    await expect(log.locator("ul em")).toHaveText("Eight days");
    await expect(log.locator("ol > li")).toHaveText(["Review the dates.", "Check flights."]);
    await expect(log.locator("ol")).toHaveCSS("list-style-type", "decimal");
    await expect(log.locator("ul")).toHaveCSS("list-style-type", "disc");
    await expect(log).toContainText(/Eight days in Bali[\s\S]*Bali 360[\s\S]*Next steps/);
    await expect(log.getByRole("link")).toHaveAttribute("href", source.url);
  }
  await checkReply();
  await expect(announcement).toHaveText("Bali in January €879 per person Eight days in Bali Next steps Review the dates. Check flights.");
  await input.fill("More details");
  await button("Send question").click();
  await write("**Update** for [Bali](javascript:alert(1)) ![image](/untrusted.png) <img src='/untrusted.png'>\n\n" + "x".repeat(200));
  await expect(log.locator("strong").last()).toHaveText("Update");
  await button("Stop reply").click();
  await expect(log).toContainText("The reply was interrupted");
  await expect(log.locator("img")).toHaveCount(0);
  await expect(log.getByRole("link")).toHaveCount(1);
  assert.ok(await log.evaluate(el => el.scrollWidth <= el.clientWidth));
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(button("Back to search")).toBeInViewport({ ratio: 1 });
  await page.reload();
  await checkReply();
  await expect(log.locator("strong").last()).toHaveText("Update");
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
  async function checkInlineOrder() {
    const log = page.getByRole("log");
    await expect(log).not.toContainText("[trip:");
    await expect(log).toContainText(/longer hikes\.[\s\S]*Peru 360[\s\S]*Ecuador 360[\s\S]*lighter option\.[\s\S]*Italy Express/);
  }
  await checkInlineOrder();
  await expect(cards.getByRole("heading")).toHaveText([/^Peru 360/, /^Ecuador 360/, /^Italy Express/]);
  await expect(cards).toContainText(["€2,189", "€4,429", "€719"]);
  await button("Developer panel").click();
  await expect(page.getByRole("region", { name: "Search inspection" })).toContainText("Shown");
  await button("Back to search").click();
  await expect(page.getByRole("searchbox")).toHaveValue("Nature");
  await expect(travelers).toHaveValue("2");
  await button("Refine your search in chat").click();
  for (const question of ["Describe the walk", "Which was first?"]) {
    await page.getByRole("textbox", { name: "Your question" }).fill(question);
    await button("Send question").click();
    await expect(button("Send question")).toBeVisible();
  }
  await expect(page.getByRole("log")).toContainText("Peru was first.");
  await page.reload();
  await checkInlineOrder();
  await expect(cards).toContainText(["€2,189", "€4,429", "€719"]);
  await expect(page.getByRole("log")).toContainText("Trail description");
  await expect(page.getByRole("log")).not.toContainText("Private summary");
  const deleted = page.waitForResponse(r => r.request().method() === "DELETE" && r.ok());
  if (page.viewportSize().width === 390) {
    await button("Back to search").click();
    await button("Reset").click();
    await expect(travelers).toHaveValue("1");
    await button("Refine your search in chat").click();
  } else {
    await button("New chat").click();
    await button("Start new chat").click();
  }
  await deleted;
  await expect(page.getByRole("log")).toBeEmpty();
}

async function clearDuringReply(page) {
  const posts = [];
  const deletions = [];
  let failOnce = true;
  await page.route("**/api/chat", route => {
    const req = route.request();
    if (req.method() === "POST") posts.push(req.postDataJSON());
    if (req.method() === "DELETE") {
      deletions.push(req.postDataJSON().sessionId);
      if (failOnce) {
        failOnce = false;
        return route.fulfill({ status: 503 });
      }
    }
    return route.continue();
  });
  await page.goto(url);
  const button = name => page.getByRole("button", { name, exact: true });
  const chat = page.getByRole("textbox", { name: "Your question" });
  const log = page.getByRole("log");
  await button("Refine your search in chat").click();
  await chat.fill("Slow reply");
  await button("Send question").click();
  await expect(button("Stop reply")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Chat model" })).toBeDisabled();
  await button("New chat").click();
  await button("Start new chat").click();
  await expect(button("Retry cleanup")).toBeVisible();
  await expect(log).toBeEmpty();
  await chat.fill("Help me");
  await button("Send question").click();
  await expect(log).toContainText("Any activities");
  assert.notEqual(posts[0].sessionId, posts[1].sessionId);
  assert.equal(posts[1].continuation, false);
  const cleaned = page.waitForResponse(r => r.request().method() === "DELETE" && r.ok());
  await button("Retry cleanup").click();
  await cleaned;
  assert.ok(deletions.every(id => id === posts[0].sessionId));
  await page.reload();
  await expect(log).toContainText("Any activities");
  await expect(log).not.toContainText(/Slow reply|discarded/);
  await expect(button("Retry cleanup")).toHaveCount(0);
  await button("Back to search").click();
  const reset = page.waitForResponse(r => r.request().method() === "DELETE" && r.ok());
  await button("Reset").click();
  await reset;
  assert.equal(deletions.at(-1), posts[1].sessionId);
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
  await page.getByRole("combobox", { name: "Chat model" }).click();
  await page.getByRole("option", { name: "Qwen4 35B A3B" }).click();
  await expect(page.getByRole("log").getByRole("link", { name: "Are flights included?" })).toHaveAttribute("href", /9841189586194/);
  await expect(page.getByRole("log")).not.toContainText("[faq:");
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
      CHAT_CHECKPOINTER: "memory",
      CHAT_SUMMARY_TOKENS: "6000",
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
      for (const run of enabled ? [markdown, chatLoading, chatSuggestions, journey, availability, discovery, inspection, clearDuringReply] : [journey]) {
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
