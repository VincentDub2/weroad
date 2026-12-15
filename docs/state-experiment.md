# Does conversation history preserve the current search?

A traveler sets a €900 cap in chat, removes it on the page and then asks for February. The correct result keeps Bali, switches to 1–28 February 2027 and leaves the cap empty. Restoring €900 would hide the eligible €929 departure.

## Run the comparison today

The original figures below include the former activity filters. Since [ticket 35](../.scratch/trip-search/issues/35-keyword-search.md), this command measures standard page filters only. The [live benchmark](local-evaluations.md#run-the-full-benchmark) evaluates experiences in chat.

Use Node.js 24 and the [local setup](../README.md#run-locally). The offline command replays all five conversations with scripted filter proposals and no credentials. It checks the experiment and grading logic. Its timings measure local code only and its token counts are unknown.

```sh
npm run --silent eval:state > /tmp/weroad-state.json
node --import tsx --test src/evals/state.test.ts
```

The live command reads `.env.local` and sends sample inputs to the configured AI Gateway. It requires an explicit conversation ID or `all` and can incur charges. Choose one command. The first uses four calls, the second uses 30.

```sh
npm run --silent eval:state:live -- manual-clear > /tmp/weroad-clear.json
npm run --silent eval:state:live -- all > /tmp/weroad-comparison.json
```

Each report includes the model, prompt hash, source hashes for the runner, grader and fixtures, limits, ordered trials and per-turn filters, milliseconds, token usage and verdicts. A mismatch or failed call produces a nonzero exit after the report is written. Without a key, live mode exits before any trial. The commands do not export traces.

## What changes between strategies

| Strategy | Input on each chat turn | How the next search is formed |
| --- | --- | --- |
| A · Reconstruct | Ordered conversation with manual edits interleaved. An explicit `null` records a removal. | Validate the complete proposal against a fresh search with one traveler and the sample date. |
| C · Application-managed | The current search plus the same previous questions and replies. | Validate the proposed changes and merge them into the current search using the application's rules. |

The [runner](../src/evals/state.ts) starts each conversation and strategy in a clean session on 16 October 2026. It alternates which strategy goes first. Manual edits apply locally without a model call. Each strategy receives the same [labeled questions](../src/evals/scenarios.ts) and fixed past replies, even if an earlier prediction differed. The model never receives expected filters or future turns.

Since the original run, [ticket 16](../.scratch/trip-search/issues/16-conversational-trip-cards.md) has added explicit card requests to some shared questions. Reruns use the revised wording and current page filters.

The comparison isolates filter decisions. It excludes retrieval, activity verification, free-form reply generation and the production tool loop. The [full evaluation suite](local-evaluations.md) covers those behaviors separately.

## Scoring

- **Exact** means the resulting search matches the label after the existing grader normalizes defaults and case.
- **Forgotten** counts turns that lose or alter a previously satisfied constraint that should stay unchanged.
- **Restored** counts turns that bring back a previously present field that was absent before the turn and should remain absent. A turn can have both errors. Getting a newly requested value wrong also fails exact matching.
- **Invalid and provider failures** fail the turn and are reported separately from semantic errors. The last valid search remains in place and the next labeled action still runs.
- **Usage and time** cover chat turns only. Missing usage on any call leaves the aggregate unknown. The [evaluation cost settings](local-evaluations.md#run-a-live-trial) enable USD estimates when usage is complete. Latency measures elapsed time through receipt and validation of the response, including the network.

The report's `summary` includes every chat attempt. The `paired` comparison uses each conversation up to the first invalid response or provider failure on either side, excluding that turn and the remainder. Later turns can inherit an incomplete search. Valid but incorrect decisions stay in the comparison. The raw turn list retains every outcome, including manual edits.

## Results on 13 December 2026

**Keep C in V1.** Only one of five conversations completed on both sides. C applied the requested month change in that conversation. The run is too small to rank the strategies for general reliability, cost or speed.

The offline check passed all 15 scripted chat decisions and 13 manual steps per strategy. Both use the same scripted parser. The four-step partial evidence control also passed. Negative fixtures identified a lost destination and a restored cap on the same turn, rejected invalid changes and isolated an outage.

The live run used `alibaba/qwen4-35b-a3b`, prompt revision `9017de5fe912`, the provider's default sampling settings, and the scenarios from `7de03ad`. Each strategy ran once per conversation with one call per chat turn, a 60-second timeout and no retries. The first six calls returned usable responses. The remaining 24 failed at the provider boundary. The original run did not capture HTTP statuses, so the cause is unknown. No further live requests were made.

The experiment ran from an uncommitted runner on top of `7de03ad`. Its exact source hash was not recorded. Afterward we added numeric HTTP status capture, source hashes and optional cost estimates, computed matched totals from the saved turn records and tightened the grader to avoid counting an activity that never took effect as forgotten. The prompts and live inputs were unchanged. The grading correction affects only steps outside the matched comparison in this run.

| Conversation | A valid / attempted | C valid / attempted | Matched turns |
| --- | ---: | ---: | ---: |
| `manual-clear` | 2/2 | 2/2 | 2 |
| `bali-recovery` | 0/4 | 2/4 | 0 |
| `budget-snorkeling` | 0/3 | 0/3 | 0 |
| `budget-snorkelling` | 0/3 | 0/3 | 0 |
| `hypothetical` | 0/3 | 0/3 | 0 |
| **Total** | **2/15** | **4/15** | **2** |

The two unpaired Bali responses from C matched their labels. Missing usage makes full-run token totals unknown. The following measurements come only from the two matched chat turns in `manual-clear`.

| Measurement | A · Reconstruct | C · Application-managed |
| --- | ---: | ---: |
| Exact search | 1/2 | 2/2 |
| Turns with forgotten constraints | 0/2 | 0/2 |
| Turns with restored filters | 0/2 | 0/2 |
| Input / output tokens | 494 / 1,390 | 516 / 314 |
| Set €900 cap | 2,605 ms | 1,198 ms |
| Switch month after manual removal | 10,354 ms | 2,202 ms |
| Total elapsed | 12,959 ms | 3,400 ms |

Both kept Bali and left the budget empty. A returned January again. This missed a requested change, so it failed exact matching without counting as a lost unchanged constraint or a restored filter. C returned February. There was only one opportunity to restore the removed budget per strategy. A single slow response accounts for much of the latency gap. Repeated complete pairs would be needed to estimate variability.
