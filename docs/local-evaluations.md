# Local trip search evaluations

Use Node.js 24 and run `npm ci` once. The sample date is 16 October 2026. Each trial starts with a fresh session, one traveler, no dates and no budget. Availability and prices come from the sample export.

## Run and judge the three-conversation pilot

Use synthetic data only. Both commands read the untracked `.env.local` and can incur gateway charges. Choose a new run name for each live execution. For example, run the three conversations once with the name `baseline`.

```sh
LANGFUSE_CAPTURE_CONTENT=true npm run eval:pilot -- baseline
npm run eval:judge -- baseline
```

- **Execution** requires `AI_GATEWAY_API_KEY` and the [Langfuse settings](../README.md#optional-langfuse-tracing), including the project ID. It uses the actual agent with a fresh memory thread per conversation, bypassing the browser and database. It records one trace per traveler turn. Check delivery in Langfuse. A trace link alone does not confirm export.
- **Judging** needs only the gateway key and saved run. Set `EVAL_JUDGE_MODEL` to a gateway model that accepts structured JSON schema output. The default is `openai/gpt-6-luna`. Repeating the second command creates a new timestamped folder with one model call per complete conversation. It never runs the trip assistant. Interrupted attempts stay visible and judge failures are reported without automatic retries.
- **Storage** is local under `eval-results/baseline/`. The execution creates `run.json` and one raw JSON file per case. Each `judge-*/` directory contains the judge decisions, conversation reports and `summary.md`. A run name cannot overwrite an existing directory. Treat reports as private. They include travel questions, tool data and links to private traces.

The [evaluation campaign](../.scratch/trip-search/evaluation-campaign.md) scores outcomes independently of the scripted regression suite. It checks structured departures in applied updates and cards against the export. The judge considers free text, compromises, evidence quality and presentation. A verified inventory violation overrides a positive judge verdict. Inspect the conversation and tool evidence before acting on the scores.

## Check FAQ answers and citations

Run the [seven targeted conversations](../src/evals/scenarios.ts) separately from the trip benchmark. They cover eight traveler turns, including mixed requests, unsupported questions and a follow-up. Use the same credentials and capture settings as the pilot.

```sh
LANGFUSE_CAPTURE_CONTENT=true npm run eval:faq -- faq-review
npm run eval:judge -- faq-review
```

Check whether each linked article supports the claim and was retrieved during that turn. Look for an honest acknowledgment when evidence is missing. In mixed replies, compare the saved search and visible cards with the traveler’s request. The reports show complete turn latency. They do not measure time to first visible text.

## Run the full benchmark

Choose a fresh name. The benchmark repeats the three pilot conversations and adds ten cases, for up to 25 traveler turns and 13 judge calls. The last case tests whether the assistant finds a genuine cooking class across a budget change when the cheaper hits only mention a show or a dance class. Each conversation starts independently. A turn that hits an execution limit ends that conversation. The recorder saves the partial attempt and continues with the next case.

```sh
LANGFUSE_CAPTURE_CONTENT=true npm run eval:benchmark -- full-baseline
npm run eval:judge -- full-baseline
```

The [live scenarios](../src/evals/scenarios.ts) include manual edits before selected turns. The recorder applies these edits locally and records the featured departure IDs before sending the next question. A null budget means the traveler cleared the cap. The assistant sees the resulting search, while the judge also sees the edit and the catalog reference.

Check the summary and each report under `eval-results/full-baseline/judge-*/`. When the recorder exits with an interruption, check that every case listed in `run.json` has a raw file and run the judge command anyway. Skipped judgments stay visible. A total marked unknown means some usage was unavailable. Compare runs using the prompt, catalog and dataset revisions in `run.json`. Both execution paths hash the static system prompt separately from the per-turn search and activity data.

## Run offline

```sh
npm run eval
npm run --silent eval -- --json > /tmp/weroad-eval.json
npm test
```

The runner uses the in-memory catalog and FAQ indexes. Scripted gateway responses drive the streaming agent and its real tools. Manual edits and resets use the same search state functions as the page. These runs need no credentials, server or Langfuse.

The [scenarios](../src/evals/scenarios.ts) include nine BM25 probes and 31 search or conversation trials. The scripts check that chat can select a narrower set of cards than the page results. Semantic requirements travel in conversation history. The live judge assesses them against the tool evidence and actual cards. Separate trials interrupt the provider before and after a search update.

## Run a live trial

Live runs send the sample questions, search context and retrieved data to the configured model and can incur charges. Set `AI_GATEWAY_API_KEY` in an untracked `.env.local`. Set `AI_GATEWAY_MODEL` to choose the evaluation model independently of the chat header. Evaluations share the app’s `AI_GATEWAY_BASE_URL` and `CHAT_MAX_*` settings. Only live commands read this file.

```sh
npm run eval:live -- budget-snorkeling
npm run --silent eval:live -- all --json > /tmp/weroad-live.json
```

Choose one ID from the offline report's unrun list or explicitly request `all`. All 13 live conversations together contain 24 traveler messages. Default limits are 10 logical generations, 20 tool calls and 60 seconds per message. The live chat client can make two HTTP attempts per generation. The report counts logical generations. The separate state comparison keeps its one-attempt rule. The live agent sees the questions and the application session. The runner keeps scripted responses and expected outcomes out of its input.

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
| Search and retrieval | 79/79 | Passage recall, evidence, filtering, availability, ranked matches and alternatives |
| Search state management | 70/70 | Applied changes and preserved constraints across manual and chat steps, excluding the nine standalone retrieval probes |
| Presentation decisions | 17/17 | Ordered departure IDs from `trips_shown` on explicitly labeled turns. An empty expectation requires a reply without cards. |

Each valid inline selection produces a cumulative `trips_shown` snapshot. The final snapshot gives the ordered cards, and each card’s `offset` positions it within the answer in the Markdown report. The [presentation control](../src/evals/evaluations.test.ts) replays the same priced Bali list with and without an explicit reference. Omitting it fails presentation alone. Selecting the expected departure passes all three checks.

Compare `featured` (current catalog results) with `shown` (cards in this reply) and `expectedCards` (the presentation label). In `january-cheapest`, the agent explores January and February for Bali and must show January’s cheaper departure. In `hypothetical`, the traveler explores dropping kayaking before accepting the change. The January page filters stay unchanged. Scripted results check the application and grader. Live runs measure the model’s choices.

Any detected ineligible departure blocks release. The grader checks featured departures, detail rows, alternative offers, tool output and identifiable references in chat. Text checks use IDs, destination and start date, or a uniquely identifying price. Ambiguous phrasing can produce false positives or omissions. Review live answers and browser rendering separately. The tests include an export callback that fails locally. A real Langfuse integration is outside this run.

### Offline baseline

| Measurement | First query | After scripted retries |
| --- | ---: | ---: |
| BM25 probes | 12/22 | 22/22 |

The denominator counts expected trip and activity pairs per retrieval task, before applying departure filters. Cooking classes cover all three labeled trips. Snorkeling and kayaking use only the labeled cohort. The same trip may contribute to several scenarios. First-query misses remain visible even when retries recover them. An unrecovered expected passage fails the step.

The offline baseline passed 40 trials and 79 steps with zero detected release blockers. For example, each spelling of snorkeling retrieved one of the two labeled passages initially. Trying both recovered Costa Rica and Thailand. The paraphrase “learn to cook” missed all three classes until the scripted query changed to “cooking class”. Live trials are needed to measure whether a model chooses those retries.

## Conversation memory

On 13 December 2026, the ticket 21 baseline and ticket 22 used the same scripted history with native tools and two live gateway follow-ups per scenario. The first turn showed a January Bali card, recorded a preference for small cooking classes and ruled out Japan. The longer scripts added nine brief turns, either with or without a full itinerary lookup each time. The follow-up changed the search to February and asked for the original price, dates and rejected country. All twelve replies recalled €879, 20–27 January 2027 and Japan.

These are single observations of that first follow-up, measured from agent start to completion before trace export. Input counts include cached tokens from Langfuse. The final two columns cover the entire turn, including any summary. Cache hits, generated reasoning and gateway latency vary.

| Saver | Script | Main model input before → after | Summary input | Seconds before → after | USD before → after |
| --- | --- | ---: | ---: | ---: | ---: |
| Memory | One turn | 4,145 → 4,225 | 0 | 3.10 → 1.96 | 0.000206 → 0.000236 |
| Memory | Ten brief turns | 4,445 → 4,519 | 0 | 2.08 → 2.43 | 0.000213 → 0.000271 |
| Memory | Ten turns with itineraries | 12,129 → 6,077 | 6,996 | 3.10 → 6.24 | 0.001207 → 0.001731 |
| PostgreSQL | One turn | 4,153 → 4,233 | 0 | 1.74 → 2.35 | 0.000160 → 0.000220 |
| PostgreSQL | Ten brief turns | 4,441 → 4,513 | 0 | 1.91 → 2.53 | 0.000224 → 0.000255 |
| PostgreSQL | Ten turns with itineraries | 12,129 → 6,072 | 7,003 | 2.37 → 8.74 | 0.001148 → 0.001983 |

The heavy thread held about 6,200 estimated tokens of message text before counting tool arguments. A 6,000-token trigger compressed it once. The next follow-up used 6,151 and 6,150 input tokens respectively with no additional summary, down from 12,198 and 12,195. The first compression took longer and cost more. The experiment demonstrates a smaller active context, with no guarantee of lower overall cost.

The second question exposed a display issue when a correct recall answer omitted the trip marker. After handling plain replies with card or summary context, a separate production-build check used a 420-token trigger to force repeated compression. Both savers recalled cooking classes and the new February dates. The PostgreSQL run restarted the server between the compressed turn and the last request. The [route tests](../src/app/api/chat/checkpoints.test.ts) exercise cancellation, rejected or empty summaries, recovery, isolated deletion and tool pairing on both backends.
