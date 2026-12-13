import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import sample from "../../../samples/trips.json" with { type: "json" };

// Resolve Playwright from NODE_PATH so running this check needs no app dependency.
const loadDependency = createRequire(import.meta.url);
const { chromium, devices } = loadDependency("playwright");
const { expect } = loadDependency("playwright/test");
const { exportedAt, travels } = sample;

const allowedStatuses = new Set(["PLANNED", "ALMOST_CONFIRMED", "CONFIRMED", "ALMOST_FULL"]);
const question = "Set my budget to €1,500";
const draft = "Which trip has the most outdoor time?";
const url = "http://localhost:3108";
const bali = travels.find((trip) => trip.destinationLabel === "Bali");

function eligible(trip, budget, from, to) {
  return trip.tours.filter((departure) =>
    departure.startingDate > exportedAt &&
    departure.seatsLeft >= 1 &&
    allowedStatuses.has(departure.salesStatus) &&
    departure.priceEur <= budget &&
    (!from || departure.startingDate >= from) &&
    (!to || departure.endingDate <= to)
  ).sort((a, b) => a.priceEur - b.priceEur || a.startingDate.localeCompare(b.startingDate));
}

function matchingTitles(budget) {
  return travels.filter((trip) => eligible(trip, budget).length).map((trip) => trip.title);
}

function fixtureGateway() {
  let calls = 0;
  let explanation = "";
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.url, "/v1/chat/completions");
      assert.equal(req.headers.authorization, "Bearer ticket08-fixture");
      calls++;
      let input = "";
      for await (const chunk of req) input += chunk;
      const { messages } = JSON.parse(input);
      const last = messages.at(-1);
      const delta = { role: "assistant" };
      if (last.role === "user") {
        assert.equal(last.content, question);
        delta.tool_calls = [{
          index: 0,
          id: "comparison-budget",
          type: "function",
          function: { name: "updateSearchFilters", arguments: JSON.stringify({ changes: { budgetEur: 1500 } }) },
        }];
      } else {
        const { results } = JSON.parse(last.content);
        assert.deepEqual(results.map(({ title }) => title), matchingTitles(1500).slice(0, 3));
        explanation = results.map(({ title, featuredDeparture }) =>
          `${title} has a €${featuredDeparture.priceEur} departure.`
        ).join(" ");
        delta.content = explanation;
      }
      const chunk = {
        id: "fixture-08",
        object: "chat.completion.chunk",
        created: 0,
        model: "fixture",
        choices: [{ index: 0, delta, finish_reason: delta.tool_calls ? "tool_calls" : "stop" }],
      };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end("Bad local fixture request");
    }
  });
  return { server, calls: () => calls, explanation: () => explanation };
}

async function assertDepartures(page, region, trip, expected) {
  await region.getByRole("button", { name: `View departures for ${trip.title}` }).click();
  const dialog = page.getByRole("dialog", { name: trip.title });
  const radios = dialog.getByRole("radio");
  assert.deepEqual(await radios.evaluateAll((elements) => elements.map((radio) => radio.value)), expected.map(({ id }) => id));
  await expect(radios.first()).toBeChecked();
  if (expected.length > 1) {
    await radios.last().check();
    await expect(radios.last()).toBeChecked();
  }
  await expect(dialog.getByRole("link", { name: "Open trip on WeRoad" })).toHaveAttribute("href", trip.url);
  await dialog.getByRole("button", { name: "Close departures" }).click();
}

async function journey(browser, viewport, gateway) {
  const page = await browser.newPage(viewport === "mobile"
    ? { ...devices["iPhone SE"], viewport: { width: 320, height: 640 } }
    : { viewport: { width: 1440, height: 900 } });
  const initialCalls = gateway.calls();
  const postRequests = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/chat" && request.method() === "POST") {
      postRequests.push(request.postDataJSON());
    }
  });

  await page.goto(url);
  const inline = page.getByRole("region", { name: "Current search matches" });
  const comparison = page.getByRole("region", { name: "Trip comparison" });
  const chat = page.getByRole("region", { name: "WeRoad trip assistant" });
  const log = page.getByRole("log", { name: "Conversation" });
  const compose = page.getByRole("textbox", { name: "Your question" });
  const compare = page.getByRole("button", { name: "Compare trips" });
  const back = page.getByRole("button", { name: "Back to chat" });
  const expandMobileFilters = async () => {
    if (viewport === "mobile") {
      const edit = page.getByRole("button", { name: "Edit filters" });
      await expect(edit).toHaveAttribute("aria-expanded", "false");
      await edit.click();
      await expect(page.getByRole("button", { name: "Hide filters" })).toHaveAttribute("aria-expanded", "true");
    }
  };
  const budget = page.getByRole("spinbutton", { name: "Max budget (€)" });
  const date = page.getByRole("button", { name: /Travel window/ });
  const cards = (region) => region.getByRole("article").getByRole("heading");

  await page.getByRole("button", { name: "Refine your search in chat" }).click();
  await compose.fill(question);
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(budget).toHaveValue("1500");
  await expect.poll(gateway.explanation).not.toBe("");
  await expect(log).toContainText(gateway.explanation());
  await expect(cards(inline)).toHaveText(matchingTitles(1500).slice(0, 3));
  const checkedTrip = travels.find((trip) => trip.title === matchingTitles(1500)[1]);
  await assertDepartures(page, inline, checkedTrip, eligible(checkedTrip, 1500));
  await compose.fill(draft);
  await compare.click();
  await expect(back).toBeFocused();
  await expect(cards(comparison)).toHaveText(matchingTitles(1500));
  if (viewport === "desktop") {
    await expect(chat).toBeVisible();
    assert.ok((await chat.boundingBox()).x < (await comparison.boundingBox()).x);
    await expect(compose).toHaveValue(draft);
  } else {
    await expect(chat).toBeHidden();
    const workspace = await back.evaluate((button) => {
      const area = button.closest(".catalog-workspace");
      return { position: getComputedStyle(area).position, width: area.clientWidth, viewport: innerWidth };
    });
    assert.equal(workspace.position, "fixed");
    assert.equal(workspace.width, workspace.viewport);
  }
  await assertDepartures(page, comparison, checkedTrip, eligible(checkedTrip, 1500));
  await expandMobileFilters();
  await budget.fill("500");
  await expect(cards(comparison)).toHaveText(matchingTitles(500));
  await back.click();
  await expect(compare).toBeFocused();
  await expect(compose).toHaveValue(draft);
  await expect(log).toContainText(question);
  await expect(log).toContainText(gateway.explanation());
  await expect(cards(inline)).toHaveText(matchingTitles(500).slice(0, 3));

  await compare.click();
  await expandMobileFilters();
  await page.getByRole("searchbox", { name: "Destination or activity" }).fill("Bali");
  await budget.fill("1000");
  await date.click();
  const calendar = page.getByRole("dialog", { name: "Choose dates" });
  for (let month = 0; month < 4; month++) {
    await calendar.getByRole("button", { name: "Go to the Next Month" }).click();
  }
  await calendar.getByRole("button", { name: "Monday, February 1st, 2027" }).click();
  await calendar.getByRole("button", { name: "Sunday, February 28th, 2027" }).click();
  await calendar.getByRole("button", { name: "Close date picker" }).click();

  const baliDepartures = eligible(bali, 1000, "2027-02-01", "2027-02-28");
  assert.equal(baliDepartures.length, 1);
  await expect(cards(comparison)).toHaveText([bali.title]);
  await assertDepartures(page, comparison, bali, baliDepartures);
  await back.click();
  await expect(cards(inline)).toHaveText([bali.title]);
  await assertDepartures(page, inline, bali, baliDepartures);
  await compare.click();
  await expandMobileFilters();
  await budget.fill("800");
  await expect(cards(comparison)).toHaveCount(0);
  await expect(comparison.getByText("€129 over your budget per person.")).toBeVisible();
  await back.click();
  await expect(cards(inline)).toHaveCount(0);
  await expect(inline.getByText("€129 over your budget per person.")).toBeVisible();
  await expect(compose).toHaveValue(draft);
  await expect(budget).toHaveValue("800");
  await expect(date).toContainText("1 Feb 27 – 28 Feb 27");

  await page.reload();
  await expect(compose).toHaveValue(draft);
  await expect(log).toContainText(gateway.explanation());
  await expect(budget).toHaveValue("800");
  await expect(inline.getByText("€129 over your budget per person.")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(budget).toHaveValue("");
  await page.getByRole("button", { name: "Refine your search in chat" }).click();
  await expect(compose).toHaveValue("");
  await expect(log).not.toContainText(question);

  assert.deepEqual(postRequests.map((payload) => payload.question), [question]);
  assert.equal(gateway.calls() - initialCalls, 2);
  assert.deepEqual(pageErrors, []);
  console.log(`${viewport} passed. Ordered matches, shared filters, draft and transcript, eligible departure IDs and links, one and zero results, one chat request and two local model calls.`);
  await page.close();
}

async function main() {
  const gateway = fixtureGateway();
  await new Promise((resolve, reject) => gateway.server.listen(13108, "127.0.0.1", resolve).once("error", reject));
  try {
    const browser = await chromium.launch();
    try {
      await journey(browser, "desktop", gateway);
      await journey(browser, "mobile", gateway);
    } finally {
      await browser.close();
    }
  } finally {
    gateway.server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
