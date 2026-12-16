# Trip search evaluations

## Final model comparison

**Qwen4 Max is the default.** It kept Bali when the traveler changed months and verified a December cooking class in Thailand at €1,999, €399 above the cap. Qwen4 35B A3B dropped Bali and treated a cooking show in India as a class.

![Max vs 35B. Pass, partial, fail totals were 8, 3, 2 vs 3, 2, 8. Cost $0.4325 vs $0.0142. Median 8.58 vs 5.88 seconds. P90 28.02 vs 10.61 seconds.](images/model-comparison.svg)

On 15 December 2026 each model ran the same [13 conversations](../src/evals/scenarios.ts) once, with 25 traveler turns, identical tools, catalog, limits and prompt (`b04eab8404f0`). [Luna](../src/evals/judge.ts) judged each saved conversation independently. Times cover complete turns before trace export and judging. Costs use reported gateway usage.

The [current prompt](../src/lib/agent/prompt.ts) (`d2de3b749579`) drops “Respond concisely in English.” The comparison predates this edit and does not measure multilingual performance.

[Public Langfuse trace](https://cloud.langfuse.com/project/cmxm2w9eo0cddad0d7v5ujwb4/traces/8fb7aad8c7df14a330a7a6f1b5bae885) · In a separate demo with the current prompt, Max used `searchTrips` and `getTripDetails` to verify a Bali cooking class and show the €879 departure (10.83 s, $0.012). If the preview shows `undefined`, use **Download JSON** to read the inputs and outputs.

| Measure | Max | 35B A3B |
| --- | ---: | ---: |
| Explicit card requests fulfilled | 3/6 | 2/6 |
| Structured inventory violations | 0 | 0 |
| Generations including summaries | 62 | 52 |
| Tool calls (itinerary lookups) | 46 (19) | 30 (6) |
| Turns over 10 seconds | 11/25 | 4/25 |
| Judge cost, separate from agent | $0.0122 | $0.0131 |

Max made 13 more itinerary lookups and cost about **30 times as much**. Its slowest turn took 41.58 seconds. A single run cannot isolate the effects of model choice, caching or provider load.

<details>
<summary>All 13 verdicts by conversation</summary>

| Scenario | Max | 35B A3B |
| --- | --- | --- |
| Bali month and budget changes | Partial | Fail |
| Conflicting Bali dates and budget | Pass | Pass |
| Cooking class or show | Pass | Fail |
| Manually cleared budget | Pass | Partial |
| Activities across budget edits | Partial | Fail |
| Explore a cheaper option | Fail | Fail |
| Reject a higher budget | Pass | Pass |
| International flights | Pass | Pass |
| Narrow October window | Partial | Partial |
| Thailand for four | Fail | Fail |
| Misspelled search | Pass | Fail |
| Hiking suggestions | Pass | Fail |
| December cooking class over budget | Pass | Fail |

</details>

**Review beyond the scores.** Luna penalized four of Max’s five non-passes solely for missing cards. It missed an extra India suggestion when the traveler requested one option. The [inventory check](../src/evals/grade.ts) verifies cards and saved updates. Prose still needs review. Max incorrectly denied that a sold-out Thailand departure existed. Neither model offered it. In another case, 35B invented two hiking departures.

## Offline baseline

**40/40 scripted trials and 79/79 steps passed.** The real tools ran against scripted model replies. The checks overlap.

| Check | Passed | Scope |
| --- | ---: | --- |
| Search and retrieval | 79/79 | Availability, evidence, ranking and alternatives |
| Search state | 70/70 | Changes, manual edits and preserved filters |
| Presentation | 17/17 | Ordered cards shown on labeled turns, including text-only replies |

Nine BM25 probes recovered **12/22** labeled passages initially and **22/22** after scripted retries. Trying both “snorkeling” and “snorkelling” found Thailand and Costa Rica. The model must choose those retries in live chat. [Spelling experiment](typo-experiment.md) · [Search state experiment](state-experiment.md)

## Conversation memory

On 13 December, all 12 live recall replies retained €879, 20–27 January and the rejected country, Japan. Only the ten-turn histories with repeated itinerary lookups triggered a summary. Brief histories stayed intact.

| First follow-up after ten itinerary turns | Main input tokens | Turn time | Turn cost |
| --- | ---: | ---: | ---: |
| In memory, before → after enabling summaries | 12,129 → 6,077 | 3.10 → 6.24 s | $0.00121 → $0.00173 |
| PostgreSQL, before → after | 12,129 → 6,072 | 2.37 → 8.74 s | $0.00115 → $0.00198 |

The summary cost an extra call with about 7,000 input tokens. The next follow-up still used about half the original context without another summary. These single observations demonstrate context reduction, with no assurance of savings. [Checkpoint tests](../src/app/api/chat/checkpoints.test.ts)

## Run offline

After [local setup](../README.md#run-locally), run without credentials.

```sh
npm test
npm run eval
npm run --silent eval -- --json > /tmp/weroad-eval.json
```

Compare `featured` (page results), `shown` (reply cards) and `expectedCards` (labels). Check the first failing step. Any verified ineligible recommendation blocks release.

## Run the full benchmark

Live commands can incur charges. Use synthetic data, an untracked [gateway key](../README.md#enable-chat) and fresh run names. Benchmark, pilot and FAQ execution require [Langfuse with a project ID](demo-checks.md#optional-langfuse-tracing). Each case starts a fresh in-memory thread.

```sh
AI_GATEWAY_MODEL=alibaba/qwen4-max LANGFUSE_CAPTURE_CONTENT=true npm run eval:benchmark -- full-max
npm run eval:judge -- full-max
AI_GATEWAY_MODEL=alibaba/qwen4-35b-a3b LANGFUSE_CAPTURE_CONTENT=true npm run eval:benchmark -- full-35b
npm run eval:judge -- full-35b
```

Compare `eval-results/<run>/judge-*/summary.md`. Keep raw turns and trace links private. Judging needs only the key and saved run. It calls `openai/gpt-6-luna` once per complete case by default. Review skipped cases and missing usage separately. A verified inventory violation overrides a positive verdict.

## Run and judge the three-conversation pilot

```sh
LANGFUSE_CAPTURE_CONTENT=true npm run eval:pilot -- baseline
npm run eval:judge -- baseline
```

## Check FAQ answers and citations

35B scored **4 pass, 1 partial, 2 fail** across seven separate conversations. Twice it treated missing evidence as proof of exclusion. Check claims against the cited articles.

```sh
LANGFUSE_CAPTURE_CONTENT=true npm run eval:faq -- faq-review
npm run eval:judge -- faq-review
```

## Run a live trial

The regression subset covers **13 conversations, 24 messages**, separate from the 25-turn benchmark. It needs only the gateway key. Set `AI_GATEWAY_MODEL` to choose a model and both `EVAL_INPUT_USD_PER_MILLION` and `EVAL_OUTPUT_USD_PER_MILLION` for cost estimates.

```sh
npm run eval:live -- budget-snorkeling
npm run --silent eval:live -- all --json > /tmp/weroad-live.json
```
