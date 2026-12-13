# 15: Test fuzzy matching against BM25

**What to build:** Determine whether typo correction fixes measured retrieval misses without introducing misleading activity matches.

**Blocked by:** [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: If time permits

Target: Day 4

## Acceptance criteria

- [ ] Use the same labeled queries and catalog date for BM25 alone and BM25 with typo correction. Include misspellings, both spellings of snorkeling, clean queries and misleading matches.
- [ ] Compare candidate recall, false positives and retrieval latency. Document examples of gains and regressions.
- [ ] Keep the experiment offline. Record a recommendation based on evidence before changing the application.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
