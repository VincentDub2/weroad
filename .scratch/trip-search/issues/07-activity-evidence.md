# 07: Verify mandatory activities across turns

**What to build:** Allow a traveler to require several activities, change budget or dates manually, and remove one requirement without losing the others.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 3

## Acceptance criteria

- [ ] Search all 50 trips for each mandatory activity independently of budget, dates, party size and other activities. Return compact excerpts and let the agent reformulate or inspect trip details.
- [ ] Store verified trip IDs and evidence per activity separately from the filters in the session. Publish an exact match only when the same trip supports every required activity. Reuse that evidence on manual edits.
- [ ] Keep unchecked candidates distinct from reviewed candidates lacking evidence. If verification ends early, show confirmed matches with an incomplete notice. Avoid claiming no trips exist when none have been verified.

## Tests to deliver

- [ ] Add repeatable cases from the [activity scenarios](../evaluation-scenarios.md). For a required cooking class and snorkeling, €1,600 yields Thailand. Raising the cap to €2,600 manually reveals Costa Rica without another model call.
- [ ] Check both spellings of snorkeling, reject a cooking show as proof of a class, and preserve the other activities when one is removed. Simulate interruption, refresh, reset and fresh-session isolation. Verify exact matches and notices at each step.
- [ ] Change the travel window manually while kayaking and a cooking class are required. Check the January 2027 result is Costa Rica departure `13-9`. Drop kayaking and confirm Bali also appears for January.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
