# 09: Measure search quality and agent behavior locally

**What to build:** Give the team a reproducible way to decide whether BM25 and agent verification are sufficient for V1.

**Blocked by:** [06 Explore compromises in conversation](06-chat-alternatives.md), [07 Verify mandatory activities across turns](07-activity-evidence.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [x] Collect the labeled cases from tickets 01–07 in a local runner and expand to 25–40 scenarios. Include paraphrases, typos, misleading passages, unsupported questions, alternatives, manual edits and incomplete verification.
- [x] Run deterministic checks and BM25 evaluations without credentials. Make live agent runs explicit and independent of Langfuse. Reset state per trial and use the same catalog date.
- [x] Check outcomes at each turn using the [scenario expectations](../evaluation-scenarios.md). Separate retrieval misses, evidence errors, state errors, filtering errors and provider failures.
- [x] Report counts, denominators, first-query and cumulative recall, hard constraint violations, latency, usage and estimated cost where available. Record model, prompt revision, limits and unrun checks. Flag any ineligible departure as a release blocker.

## Tests to deliver

- [x] Run the offline suite on known good fixtures. Introduce a missed activity, an incorrectly restored budget and an unavailable recommendation in separate negative fixtures. Verify the corresponding checks fail for the right reason.
- [x] Replay the combined multi-turn scenarios, including the €979 Costa Rica compromise. Check the report separates a provider failure from an application failure and identifies any skipped live trial.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification

- [Local evaluation instructions and baseline](../../../docs/local-evaluations.md) cover the offline and opt-in live commands, grader limitations and reporting fields.
- Node.js 24.22.3 passed all 68 tests, type checking, lint and the production build. The offline runner passed 40 trials across 79 steps with zero release blockers. First-query recall was 29/41 and cumulative recall was 41/41 under scripted retries.
- Both spelling variants replayed the €979 Costa Rica compromise. Negative fixtures caught missed evidence, a restored budget and ineligible recommendations. A local gateway fixture supplied token usage for the cost check. A simulated trace export failure preserved search updates.
- No paid model calls were made. All 11 live scenarios remain unrun. Browser verification and real tracing are separate checks.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Grade search and retrieval, search state management and presentation decisions separately.
