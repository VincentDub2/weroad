# Local trip search evaluations

Use Node.js 24 and run `npm ci` once. The sample date is 16 October 2026. Each trial starts with a fresh session, one traveler, no dates and no budget. Availability and prices come from the sample export.

## Run offline

```sh
npm run eval
npm run --silent eval -- --json > /tmp/weroad-eval.json
npm test
```

The runner uses the in-memory catalog and FAQ indexes. Scripted gateway responses drive the streaming agent and its real tools. Manual edits and resets use the same search state functions as the page. These runs need no credentials, server or Langfuse.

The [scenarios](../src/evals/scenarios.ts) include nine BM25 probes and 31 search or conversation trials. The [activity expectations](../.scratch/trip-search/evaluation-scenarios.md) define the multi-turn cases. An isolated fixture seeds the interrupted cooking-class checks independently of retrieval. Separate trials interrupt the provider before and after a search update.

## Run a live trial

Live runs send the sample questions, search context and retrieved data to the configured model and can incur charges. Set `AI_GATEWAY_API_KEY` in an untracked `.env.local`. The app's optional `AI_GATEWAY_MODEL`, `AI_GATEWAY_BASE_URL` and `CHAT_MAX_*` settings apply. Only live commands read this file.

```sh
npm run eval:live -- budget-snorkeling
npm run --silent eval:live -- all --json > /tmp/weroad-live.json
```

Choose one ID from the offline report's unrun list or explicitly request `all`. All 12 live conversations together contain 23 traveler messages. Default limits are 10 logical generations, 20 tool calls and 60 seconds per message. The live chat client can make two HTTP attempts per generation. The report counts logical generations. The separate state comparison keeps its one-attempt rule. The live agent sees the questions and the application session. The runner keeps scripted responses and expected outcomes out of its input.

The report records the configured model, prompt hash, limits, elapsed milliseconds, model calls and token usage. Set both `EVAL_INPUT_USD_PER_MILLION` and `EVAL_OUTPUT_USD_PER_MILLION` to estimate USD from input and output tokens. Missing rates or incomplete usage leave the cost unknown. The estimate excludes any separate fees or discounts.

## Compare typo correction with BM25

Run `npm run --silent eval:typos` to compare nine first queries and their scripted retries with and without spelling correction. The [offline experiment](typo-experiment.md) separates candidate recall, supporting passages, known false positives and retrieval time.

## Compare search state strategies

The [state experiment](state-experiment.md) replays five conversations with application-managed changes and reconstruction from history. Run `npm run --silent eval:state` for the offline comparison. The separate live command requires an explicit selection.

## Read the results

The JSON contains one record per trial and an ordered list of steps. Check the first issue on a step for the earliest observed failure. Stage counts cover affected steps and can overlap. A failed trial or an empty run exits nonzero. An unexpected interruption skips the rest of that trial. Provider outages are reported separately from application failures. Expected interruptions pass only when the expected state survives.

The CLI and JSON `summary.checks` report three outcomes. Each row counts steps that passed the checks for that area. Unplanned provider and application failures appear separately.

| Area | Offline baseline | What the runner checks |
| --- | ---: | --- |
| Search and retrieval | 80/80 | Passage recall, evidence, filtering, availability, ranked matches and alternatives |
| Search state management | 71/71 | Applied changes and preserved constraints across manual and chat steps, excluding the nine standalone retrieval probes |
| Presentation decisions | 10/10 | Ordered departure IDs from `trips_shown` on explicitly labeled turns. An empty expectation requires a reply without cards. |

Only a successful agent call to `showTrips` can produce `trips_shown`. The [presentation control](../src/evals/evaluations.test.ts) replays the same priced Bali list with and without that call. Omitting it fails presentation alone. Selecting the expected departure passes all three checks.

Compare `featured` (current catalog results) with `shown` (cards in this reply) and `expectedCards` (the presentation label). In `january-cheapest`, the agent explores January and February for Bali and must show January’s cheaper departure. In `hypothetical`, it can show Bali while the current search still requires kayaking. Scripted results check the application and grader. Live runs measure the model’s choices.

Any detected ineligible departure blocks release. The grader checks featured departures, detail rows, alternative offers, tool output and identifiable references in chat. Text checks use IDs, destination and start date, or a uniquely identifying price. Ambiguous phrasing can produce false positives or omissions. Review live answers and browser rendering separately. The tests include an export callback that fails locally. A real Langfuse integration is outside this run.

### Offline baseline

| Measurement | First query | After scripted retries |
| --- | ---: | ---: |
| BM25 probes | 12/22 | 22/22 |
| Passages delivered during scripted conversations | 17/19 | 19/19 |
| Combined | 29/41 | 41/41 |

Each denominator counts expected trip and activity pairs per retrieval task, before applying departure filters. Cooking classes cover all three labeled trips. Snorkeling and kayaking use only the labeled cohort. The same trip may contribute to several scenarios. First-query misses remain visible even when retries recover them. An unrecovered expected passage fails the step.

The offline baseline passed 40 trials and 80 steps with zero detected release blockers. For example, each spelling of snorkeling retrieved one of the two labeled passages initially. Trying both recovered Costa Rica and Thailand. The paraphrase “learn to cook” missed all three classes until the scripted query changed to “cooking class”. Live trials are needed to measure whether a model chooses those retries.
