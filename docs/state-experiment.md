# Does conversation history preserve the current search?

**Keep the page in charge of filters.** A traveler set a €900 cap for Bali, removed it manually and asked for February. Both approaches kept the cap empty. Only the application-managed search switched months and exposed the €929 departure.

## What changes between strategies

| Strategy | What the model receives | What the app validates |
| --- | --- | --- |
| A · Reconstruct | Ordered messages and manual edits, including explicit removals | Complete filters against fresh defaults |
| C · Application-managed | Current filters and earlier questions and replies | Changes merged into the current search |

The [runner](../src/evals/state.ts) alternates which strategy starts. Each gets the same [questions](../src/evals/scenarios.ts) and fixed past replies. Manual edits run locally. This isolates filter decisions from retrieval and free-form answers.

## Results on 13 December 2026

**Only two of 15 turns could be compared.** The first six calls returned usable responses. The next 24 failed at the provider boundary. The original run omitted HTTP statuses, so the cause is unknown. This sample cannot establish typical speed or accuracy.

| Conversation | A valid | C valid | Paired turns |
| --- | ---: | ---: | ---: |
| `manual-clear` | 2/2 | 2/2 | 2 |
| `bali-recovery` | 0/4 | 2/4 | 0 |
| Both snorkeling spellings and `hypothetical` | 0/9 | 0/9 | 0 |

| Paired results for `manual-clear` | A | C |
| --- | ---: | ---: |
| Exact search | 1/2 | 2/2 |
| Forgotten constraints or restored filters | 0 | 0 |
| Input / output tokens | 494 / 1,390 | 516 / 314 |
| Set €900 cap | 2,605 ms | 1,198 ms |
| Switch month after clearing the cap | 10,354 ms | 2,202 ms |

Both unpaired Bali responses from C matched their labels. Offline, each strategy passed 15 scripted decisions and 13 manual steps.

## Scoring

The paired comparison stops before either side’s first invalid response or provider failure in each conversation. Valid but incorrect decisions still count. A kept January, missing the requested change without losing an existing constraint or restoring the cleared cap.

The live run used `alibaba/qwen4-35b-a3b`, prompt `9017de5fe912` and an uncommitted runner based on `7de03ad`. Each turn allowed one call, 60 seconds and no retries. Later grading changes affected only unpaired steps.

## Run the comparison today

[Set up locally](../README.md#run-locally). Today's fixtures include revised card requests. Since [ticket 35](../.scratch/trip-search/issues/35-keyword-search.md), only standard page filters enter this comparison. The [live benchmark](local-evaluations.md#run-the-full-benchmark) covers activity preferences.

```sh
npm run --silent eval:state > /tmp/weroad-state.json
node --import tsx --test src/evals/state.test.ts
```

For a paid gateway run, choose one command. The first uses four calls, the second 30. A mismatch or failed call returns a nonzero exit after writing the report. [Cost settings](local-evaluations.md#run-a-live-trial)

```sh
npm run --silent eval:state:live -- manual-clear > /tmp/weroad-clear.json
npm run --silent eval:state:live -- all > /tmp/weroad-comparison.json
```
