# 14: Compare two ways of retaining search state

**What to build:** Measure whether replaying conversation history and manual edits can preserve the current search as reliably as application-managed state.

**Blocked by:** [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: If time permits

Target: Day 4

## Acceptance criteria

- [ ] Keep reconstruction in the evaluation runner. Replay the same labeled turns in clean sessions under both strategies with the same model and budget.
- [ ] Include manual budget removal followed by a month change. Compare forgotten constraints, resurrected filters, token usage and latency.
- [ ] Report the results and limits of the comparison. Leave the V1 application on validated changes to the current search.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
