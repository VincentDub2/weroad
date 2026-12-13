# 07: Verify mandatory activities across turns

**What to build:** Allow a traveler to require several activities, change budget or dates manually, and remove one requirement without losing the others.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [x] Search all 50 trips for each mandatory activity independently of budget, dates, party size and other activities. Return compact excerpts and let the agent reformulate or inspect trip details.
- [x] Store verified trip IDs and evidence per activity separately from the filters in the session. Publish an exact match only when the same trip supports every required activity. Reuse that evidence on manual edits.
- [x] Keep unchecked candidates distinct from reviewed candidates lacking evidence. If verification ends early, show confirmed matches with an incomplete notice. Avoid claiming no trips exist when none have been verified.

## Tests to deliver

- [x] Add repeatable cases from the [activity scenarios](../evaluation-scenarios.md). For a required cooking class and snorkeling, €1,600 yields Thailand. Raising the cap to €2,600 manually reveals Costa Rica without another model call.
- [x] Check both spellings of snorkeling, reject a cooking show as proof of a class, and preserve the other activities when one is removed. Simulate interruption, refresh, reset and fresh-session isolation. Verify exact matches and notices at each step.
- [x] Change the travel window manually while kayaking and a cooking class are required. Check the January 2027 result is Costa Rica departure `13-9`. Drop kayaking and confirm Bali also appears for January.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Verification

- `npm exec tsx -- --test src/app/api/chat/activity-turns.test.ts` passed 5 deterministic chat endpoint cases. The fixtures cover both snorkeling spellings, the three-trip cooking-class evidence cohort, India's cooking show, budget and travel-window changes, read-only exploration, interrupted verification, isolation and fabricated quote rejection.
- `npm test` passed all 53 tests. `npm run typecheck`, `npm run lint`, `npm run build` and `git diff --check` passed.
- A production-build Chromium check at 1440 px and 390 px replayed deterministic chat events. Raising the budget revealed Costa Rica, January showed Costa Rica at €2,679, removing kayaking revealed Bali, and partial results survived refresh. The incomplete notice persisted when a manual date change removed the only verified match. Reset and a fresh tab cleared activity state. Across six questions, the browser made six chat POSTs. Manual changes and refreshes made zero.
- Candidate discovery uses catalog-wide BM25. The agent can try alternate terms and inspect itinerary details. Completion covers the retrieved candidate pool, and the interface describes zero results as no verified matches. Catalog quote validation checks provenance. The agent judges whether a quote supports the exact activity. Live model behavior was untested.
