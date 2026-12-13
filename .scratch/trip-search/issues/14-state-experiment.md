# 14: Compare two ways of retaining search state

**What to build:** Measure whether replaying conversation history and manual edits can preserve the current search as reliably as application-managed state.

**Blocked by:** [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: If time permits

Target: Day 4

## Acceptance criteria

- [x] Keep reconstruction in the evaluation runner. Replay the same labeled turns in clean sessions under both strategies with the same model and budget.
- [x] Include manual budget removal followed by a month change. Compare forgotten constraints, resurrected filters, token usage and latency.
- [x] Report the results and limits of the comparison. Leave the V1 application on validated changes to the current search.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- [Experiment design, commands and measurements](../../../docs/state-experiment.md) cover five paired conversations. Offline runs passed 15 chat decisions and 13 manual edits per strategy, plus the shared partial evidence control.
- The live run attempted 30 calls with no retries. The provider failed on 24. Only the two chat turns in `manual-clear` had valid results on both sides. Both preserved the budget removal. A retained January, while C correctly switched to February.
- The comparison is inconclusive across the full set. V1 continues to validate proposed changes against the application-managed search.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

The state experiment reuses the questions in `manual-clear`, `bali-recovery` and `hypothetical`. Those questions now specify when to show cards. The expected filters and scoring stay the same. Treat previous live measurements as historical because the inputs changed.
