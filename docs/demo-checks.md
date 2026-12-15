# Verify the hiring demo

The [browser check](../scripts/check-demo.mjs) runs the production build in Chromium with fresh sessions at 1440 × 900 and 390 × 664. It starts with an empty gateway key, then uses a local gateway that scripts model replies. The browser still calls the app’s streaming route, which executes the real tools.

## Reproduce the checks

Follow the [setup instructions](../README.md#run-locally) and stop the development server. Leave port 3110 free. From the repository root, run these commands in Bash or Zsh. Playwright installs in a temporary directory, outside the app.

```sh
npm run build
browser_dir=$(mktemp -d)
npm install --prefix "$browser_dir" playwright@1.58.2
"$browser_dir/node_modules/.bin/playwright" install chromium
NODE_PATH="$browser_dir/node_modules" node --import tsx scripts/check-demo.mjs
```

Expect nine passes at each width. The missing-key check confirms that the composer stays disabled and **Back to search** still shows Bali at €879. The other checks replay the [Bali conversation](../src/evals/scenarios.ts), test availability in Thailand, replay a hiking recommendation, inspect a mixed search and FAQ turn, and clear a chat during a reply. The last check simulates a failed deletion and verifies that a retry only deletes the old thread.

The hiking check starts with “Nature” and two travelers. “Help me” leads to a clarification with no cards. After “maybe hiking”, the scripted model searches for hiking and inserts three references in its answer. The lighter option paragraph should follow the Ecuador card and precede the Italy card, including after a refresh. Verify that Peru, Ecuador and Italy appear in that order, the panel shows **Shown** and the search stays unchanged. A separate [route test](../src/app/api/chat/route.test.ts) verifies that a priced list without a reference stays text-only.

## Switch models in one conversation

1. Set the [January Bali filters](../README.md#try-a-search). Open chat with **Qwen4 Max** and ask “Show me the cheapest available trip with its card.”
2. After the reply finishes, type “What was its price?” Select **Qwen4 35B A3B** in the header. Check that the draft and first card remain. Send the question and look for €879.
3. Switch back to **Qwen4 Max** and ask “What was its departure date?” Check the answer against 20 January 2027 on the original card.

The selector is disabled during a reply. With Langfuse enabled, open each trace from the developer panel and compare the root `model` metadata with its generations. All three turns should share one session ID.

## Inspect a search turn

Open chat and expand **Developer panel** below the composer. The current search follows manual edits. Use **Inspect turn** to review earlier tool results without changing the filters or draft.

1. Search for Bali with a €1,000 cap. Ask “Switch to February 2027. Are flights included?” Look for an applied date change and a read-only FAQ lookup.
2. Choose **Back to search**, set the budget to €800 and reopen chat and the panel. The current search shows zero trips. One February departure exceeds the budget. The panel counts each excluded departure once, under its first failed check.
3. Ask “What would fit if I spent more?” An exploratory search leaves the cap intact. Expand **Excluded departures** under a tool to see the counts from that search.

Tool timings measure execution on the server. Total time runs from submission to completion or interruption in the browser. The panel works without tracing. With [Langfuse configured](../README.md#optional-langfuse-tracing), choose **Open trace** on each turn. Look for two distinct traces with the same session ID. Refresh preserves the session and Reset starts a new one. The browser check uses a fixture for the link and disables external export.

With `LANGFUSE_CAPTURE_CONTENT=true` and synthetic data, ask “Show me Bali in February 2027.” Inspect the new trace. Compare the inline reference in the final model output with the exact result’s `ref`. Check the featured departure and text offset in the turn’s `recommendations`. The visible answer should contain only the prose. Open the final `chat-model` observation in **Raw** mode. In the input, check that `tools` contains all five schemas and that each tool result in `messages` refers to its original call ID. The **Messages** tab shows the conversation and the tools that ran.

For an offline check, run `node --import tsx --test src/app/api/chat/route.test.ts`. It compares the same search and follow-up with tracing disabled and with stalled and failed trace delivery. Each turn must apply precisely one change. Other tests compare full model messages and schemas with outbound requests and check usage, cost, the private link, content masking and error descriptions on failed generations, interrupted turns and rejected tools.

## Results on 13 December 2026

The local production build used Node.js 24.22.3. Both viewport sizes passed each [acceptance check](../.scratch/trip-search/spec.md#acceptance-checks-against-the-hiring-brief).

| Check | Observed outcome at both widths |
| --- | --- |
| Start with the visible search | The first chat request included Bali, 1–31 January 2027, one traveler and €1,000. January details listed only `15-9`, `15-8` and `15-6`. |
| Refine over several turns | February retained the cooking class, destination and cap. The card showed the source quote. The January and February cards opened their original departures after the budget change and a refresh. The draft survived. |
| Exclude unavailable departures | For four travelers, Thailand showed only `19-3` in search and chat details. The tool excluded sold-out `19-5`, closed `19-2` and three-seat `19-8`. A €1,400 cap yielded a €119 increase for the same eligible departure. |
| Recover from zero matches | At €800, Bali had no exact matches on the search page. Chat explained the €129 gap and kept both earlier cards. The next request still carried €800. |

An earlier live run of `npm run test:live` asked “Are flights included?” Qwen called the FAQ tool and streamed 33 text chunks with the matching [flight policy](https://weroadsupport-travel.zendesk.com/hc/en-gb/articles/9841189586194-Are-flights-included). Chunk counts can vary.

A scripted gateway and a production Next.js server sent two synthetic turns to Langfuse. Both private traces shared one session. Each contained a search update and two model generations with fixture token counts. No live model charges were incurred for this check.

No release blocker surfaced in these checks. The browser used mobile emulation. These local checks cover simulated devices. Physical phones and a hosted deployment require separate checks. The [deployment ticket](../.scratch/trip-search/issues/11-deploy-demo.md) covers public access and usage limits.

## Rehearse a small ranking change

The following exercise ran in an isolated copy. The app still breaks equal prices by earliest start date. To repeat the exercise, work on a disposable branch.

1. Append this test to [browse.test.ts](../src/app/catalog/browse.test.ts) using its existing helpers.

```ts
test("equal prices favor more seats in cheapest mode", () => {
  const options = [trip(1, [
    departure("early", { seatsLeft: 2 }),
    departure("roomy", { startingDate: "2026-10-18", seatsLeft: 5 }),
  ])];
  const filters = { partySize: 1, referenceDate: "2026-10-16" };
  const cheapest = browseTrips(options, filters)[0];
  const earliest = browseTrips(options, { ...filters, feature: "earliest" })[0];
  assert.equal(cheapest.featuredDeparture.id, "roomy");
  assert.equal(earliest.featuredDeparture.id, "early");
});
```

2. Run `node --import tsx --test src/app/catalog/browse.test.ts`. The first assertion reports `early` instead of `roomy`.
3. In the [departure comparator](../src/app/catalog/browse.ts), replace `price || date` with `price || b.seatsLeft - a.seatsLeft || date`. Leave the earliest option unchanged.
4. Run the same command again. All ten tests passed in rehearsal, including the independent earliest ordering check.
