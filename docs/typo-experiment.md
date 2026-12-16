# Does typo correction improve activity search?

**Keep BM25 without automatic correction.** Correcting two of nine queries found four more supported matches but also returned three more misleading candidates. The other seven queries were unchanged.

## Results on 13 December 2026

| First query | BM25 | With correction |
| --- | ---: | ---: |
| Labeled trips retrieved | 14/22 | 18/22 |
| Supporting passages retrieved | 12/22 | 16/22 |
| Known misleading candidates | 8/15 | 11/15 |
| Unjudged candidates | 40 | 44 |
| Median / p95 retrieval (ms) | 0.092 / 0.413 | 0.117 / 0.461 |

| Query | What changed |
| --- | --- |
| `cookng clas` | Correcting to “cooking class” recovered Bali, Thailand and Costa Rica. It also found general cooking, a cooking show and a dance class. |
| `snorkling` | “Snorkeling” recovered Thailand. Costa Rica uses “snorkelling” and remained missing. |
| `learn to cook` | Both methods found two candidate trips but no labeled supporting passages. |

### After scripted reformulation

Both methods found **22/22** supported pairs after identical retries. Both also returned all 15 known negatives and 51 unjudged pairs. The script supplied the retries. This experiment measured retrieval before availability checks or model selection.

## Method and limits

The [offline corrector](../src/evals/typos.ts) replaces an unknown token only if exactly one catalog word is one insertion, deletion or substitution away. Both words must contain at least four letters.

The [nine probes](../src/evals/scenarios.ts) count each trip once per query. Support requires matching the [labeled source and text](../src/evals/grade.ts) in the top three excerpts for that trip. Only the five cooking queries have negative labels. The results cannot establish catalog-wide precision.

## Reproduce locally

After [setup](../README.md#run-locally), run without credentials.

```sh
npm run --silent eval:typos > /tmp/weroad-typos.json
node --import tsx --test src/evals/typos.test.ts
```

Three runs on Node.js 24.22.3 and Apple M2 agreed on candidate IDs. Timings are medians of run-level percentiles, each from 900 first queries after 20 warm-up rounds. They include correction, scoring and excerpts. Base commit `f7f41c4`, runner `ca62559e0f5d`, grader `0474519cd8f5`, scenarios `63b25ae550f9`, catalog `1553c0ed5552`.
