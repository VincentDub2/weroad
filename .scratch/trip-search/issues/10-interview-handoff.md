# 10: Verify and document the hiring demo

**What to build:** Give the interviewer a reproducible local demo, an explanation of engineering decisions and evidence of how the prototype was evaluated.

**Blocked by:** [08 Compare trips without losing the conversation](08-trip-comparison.md), [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 4

## Acceptance criteria

- [x] Document Node.js 24 and npm setup, optional settings, the sample date, operation with and without model credentials, lint, production build, tests and evaluation commands.
- [x] Write the short choices document covering scope, agent autonomy, availability checks, state, retrieval, model cost and latency, quality evidence and how to measure impact. Distinguish measured results from proposed metrics.
- [x] Keep agent configuration, prompts, relevant workflow notes and meaningful commits visible without secrets. Include a working deployment link when available.

## Tests to deliver

- [x] From a fresh checkout, follow the run instructions and verify installation, lint, production build, tests and local evaluations. Check the missing-key experience and the configured interaction separately.
- [x] Run all four [brief acceptance checks](../spec.md#acceptance-checks-against-the-hiring-brief) in clean sessions on desktop and mobile. Inspect chat text, cards, comparison, details and alternatives. Record outcomes, blockers and any unrun checks.
- [x] Rehearse a small live change and exercise a check that proves its effect. Confirm a reviewer can reproduce the demo and see the evidence behind the stated results.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification on 13 December 2026

- [Run instructions](../../../README.md), [design choices](../../../docs/choices.md) and [workflow notes](../../../ai-logs/README.md) link the configuration, prompts and implementation history. No hosted URL was available. [Ticket 11](11-deploy-demo.md) covers deployment.
- A clean worktree from `cb48b3d` passed installation on Node.js 24.22.3 and npm 11.19.1, lint, type checking, all 68 tests, all 40 offline trials and the production build. Development and production both served the trip finder.
- The [browser replay and interview exercise](../../../docs/demo-checks.md) record all four checks at 1440 px and 390 px, missing-key behavior, the isolated ranking change and remaining limits. The browser used scripted replies. A separate live FAQ smoke test passed with Qwen and a matching source.

### [Ticket 16](16-conversational-trip-cards.md) follow-up

Use the revised browser demo to check inline recommendations, historical departures and returning to search.
