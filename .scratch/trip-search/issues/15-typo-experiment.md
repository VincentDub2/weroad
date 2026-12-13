# 15: Test fuzzy matching against BM25

**What to build:** Determine whether typo correction fixes measured retrieval misses without introducing misleading activity matches.

**Blocked by:** [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: If time permits

Target: Day 4

## Acceptance criteria

- [x] Use the same labeled queries and catalog date for BM25 alone and BM25 with typo correction. Include misspellings, both spellings of snorkeling, clean queries and misleading matches.
- [x] Compare candidate recall, false positives and retrieval latency. Document examples of gains and regressions.
- [x] Keep the experiment offline. Record a recommendation based on evidence before changing the application.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- [Experiment results and reproduction steps](../../../docs/typo-experiment.md) cover the nine labeled first queries. Candidate recall rose from 14/22 to 18/22, supporting passage recall from 12/22 to 16/22 and known false positives from 8/15 to 11/15.
- After scripted retries both methods reached 22/22 supporting matches. Three offline runs returned identical candidates. Median latency rose from 0.092 ms to 0.117 ms. No gateway or Langfuse calls were made.
- Keep production BM25 and activity verification unchanged. A spelling suggestion after an empty result merits a separate evaluation with broader labels.
