# Does typo correction improve activity search?

**Keep BM25 and check the meaning of hits against itinerary evidence.** Correcting two misspelled queries recovered four additional labeled matches with supporting passages across three distinct trips. It also returned three more known misleading candidates and four more trips without labels. The other seven queries produced identical results. These nine examples support testing a suggested spelling after an empty search. They give us too little evidence to silently rewrite traveler queries.

## Results on 13 December 2026

| First query, before any retries | BM25 | BM25 with correction |
| --- | ---: | ---: |
| Candidate recall | 14/22 (64%) | 18/22 (82%) |
| Supporting passage recall | 12/22 (55%) | 16/22 (73%) |
| Known negative trips returned | 8/15 | 11/15 |
| Unjudged candidates | 40 | 44 |
| Median retrieval time | 0.092 ms | 0.117 ms |
| 95th percentile retrieval time | 0.413 ms | 0.461 ms |

The denominator counts query and trip pairs. A candidate counts once per query, even when several passages mention the activity. A supporting passage must also match the labeled source and text in the three excerpts returned for that trip. A retrieval false positive means the candidate needs to be ruled out by the assistant. The experiment makes no traveler-facing recommendations.

| First query | Candidate hits, BM25 → corrected | Supported hits, BM25 → corrected | Known negatives returned, BM25 → corrected |
| --- | ---: | ---: | ---: |
| `cooking class` | 3 → 3 | 3 → 3 | 3 → 3 |
| `learn to cook` | 2 → 2 | 0 → 0 | 1 → 1 |
| `cooking lesson` | 3 → 3 | 3 → 3 | 2 → 2 |
| `cookng clas` | 0 → 3 | 0 → 3 | 0 → 3 |
| `cooking show` | 3 → 3 | 3 → 3 | 2 → 2 |
| `snorkeling` | 1 → 1 | 1 → 1 | — |
| `snorkelling` | 1 → 1 | 1 → 1 | — |
| `snorkling` | 0 → 1 | 0 → 1 | — |
| `paddle through mangroves` | 1 → 1 | 1 → 1 | — |

- **Cooking classes.** `cookng clas` became `cooking class`. Bali, Thailand and Costa Rica each returned supporting evidence. Madagascar describes cooking, India mentions a cooking show and the Dominican Republic offers a dance class. None of those three passages confirms a cooking class.
- **Spelling variants.** `snorkling` became `snorkeling`, recovering Thailand. Costa Rica uses `snorkelling` and remained missing. Both valid spellings stayed unchanged.
- **Paraphrases.** `learn to cook` retrieved Bali and Costa Rica but missed their labeled passages. Spelling correction cannot supply the missing context.

### After scripted reformulation

Both methods found **22/22** labeled candidates with supporting evidence after replaying the same follow-up queries. Both also returned all 15 known negative pairs and 51 unjudged pairs. Each trip counts once per probe across its queries. For example, trying both spellings recovered Thailand and Costa Rica. The benefit of correction was finding more evidence sooner. Whether a live agent would choose those retries remains untested.

## Method and limits

Both methods use the [same nine probes](../src/evals/scenarios.ts), the same 50 trips on 16 October 2026 and the [catalog index](../src/app/catalog/retrieval.ts) before departure filtering. Each query inherits its probe's target activity. For example, `cooking show` tests misleading matches when seeking a cooking class.

The [offline corrector](../src/evals/typos.ts) builds its vocabulary from trip overviews and itinerary days without using labels. It replaces an unknown alphabetic token only when exactly one catalog word is one insertion, deletion or substitution away. Both words must have at least four letters. Ambiguous words stay unchanged. For example, `clash` is one substitution from both `class` and `crash`.

The [positive labels](../src/evals/grade.ts) cover three cooking-class trips, two snorkeling trips and one kayaking trip. The five cooking queries each have three known negatives, trips 24 and 40 from the [class labels](../src/app/catalog/cooking-class-cases.ts) and trip 50 from the [catalog](../samples/trips.json). Trips without a label for that activity are unjudged. A dash means no negative labels exist for that activity. These counts cannot establish catalog-wide precision or booking impact.

## Reproduce locally

After [local setup](../README.md#run-locally), run these commands without credentials. The JSON includes the original and corrected queries, ranked candidate IDs, labeled outcomes and per-query timings.

```sh
npm run --silent eval:typos > /tmp/weroad-typos.json
node --import tsx --test src/evals/typos.test.ts
```

Three independent runs used Node.js 24.22.3 on an Apple M2. Each warmed both methods for 20 rounds, then timed 100 rounds per first query, alternating which method ran first. Each method supplied 900 measurements per run. Timings include correction where enabled, scoring passages and building excerpts. Index construction, scripted retries, grading and output are excluded. The summary uses the median of the three run-level percentiles. The sample is too small to extrapolate to a larger catalog.

| Run | BM25 median / p95 (ms) | With correction median / p95 (ms) |
| --- | ---: | ---: |
| 1 | 0.092 / 0.428 | 0.117 / 0.475 |
| 2 | 0.092 / 0.413 | 0.117 / 0.460 |
| 3 | 0.092 / 0.413 | 0.115 / 0.461 |

All three runs agreed on the candidate IDs and scores against the labels. The benchmark used base commit `f7f41c4` and SHA-256 prefixes `ca62559e0f5d` for the runner, `0474519cd8f5` for the grader, `63b25ae550f9` for the scenarios and `1553c0ed5552` for the catalog. No model or tracing service was used.
