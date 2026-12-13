# 09: Measure search quality and agent behavior locally

**What to build:** Give the team a reproducible way to decide whether BM25 and agent verification are sufficient for V1.

**Blocked by:** [06 Explore compromises in conversation](06-chat-alternatives.md), [07 Verify mandatory activities across turns](07-activity-evidence.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [ ] Collect the labeled cases from tickets 01–07 in a local runner and expand to 25–40 scenarios. Include paraphrases, typos, misleading passages, unsupported questions, alternatives, manual edits and incomplete verification.
- [ ] Run deterministic checks and BM25 evaluations without credentials. Make live agent runs explicit and independent of Langfuse. Reset state per trial and use the same catalog date.
- [ ] Check outcomes at each turn using the [scenario expectations](../evaluation-scenarios.md). Separate retrieval misses, evidence errors, state errors, filtering errors and provider failures.
- [ ] Report counts, denominators, first-query and cumulative recall, hard constraint violations, latency, usage and estimated cost where available. Record model, prompt revision, limits and unrun checks. Flag any ineligible departure as a release blocker.

## Tests to deliver

- [ ] Run the offline suite on known good fixtures. Introduce a missed activity, an incorrectly restored budget and an unavailable recommendation in separate negative fixtures. Verify the corresponding checks fail for the right reason.
- [ ] Replay the combined multi-turn scenarios, including the €979 Costa Rica compromise. Check the report separates a provider failure from an application failure and identifies any skipped live trial.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
