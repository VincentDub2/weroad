# 10: Verify and document the hiring demo

**What to build:** Give the interviewer a reproducible local demo, an explanation of engineering decisions and evidence of how the prototype was evaluated.

**Blocked by:** [08 Compare trips without losing the conversation](08-trip-comparison.md), [09 Measure search quality and agent behavior locally](09-local-evaluations.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 4

## Acceptance criteria

- [ ] Document Node.js 24 and npm setup, optional settings, the sample date, operation with and without model credentials, lint, production build, tests and evaluation commands.
- [ ] Write the short choices document covering scope, agent autonomy, availability checks, state, retrieval, model cost and latency, quality evidence and how to measure impact. Distinguish measured results from proposed metrics.
- [ ] Keep agent configuration, prompts, relevant workflow notes and meaningful commits visible without secrets. Include a working deployment link when available.

## Tests to deliver

- [ ] From a fresh checkout, follow the run instructions and verify installation, lint, production build, tests and local evaluations. Check the missing-key experience and the configured interaction separately.
- [ ] Run all four [brief acceptance checks](../spec.md#acceptance-checks-against-the-hiring-brief) in clean sessions on desktop and mobile. Inspect chat text, cards, comparison, details and alternatives. Record outcomes, blockers and any unrun checks.
- [ ] Rehearse a small live change and exercise a check that proves its effect. Confirm a reviewer can reproduce the demo and see the evidence behind the stated results.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
