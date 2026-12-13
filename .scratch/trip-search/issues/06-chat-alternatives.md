# 06: Explore compromises in conversation

**What to build:** Let the agent investigate several compromises while travelers retain control of the current search.

**Blocked by:** [04 Recover from zero results on the search page](04-alternatives.md), [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [x] Use the shared alternative calculation inside both search tools when exact matches run out. The agent may investigate several possibilities through read-only searches.
- [x] Explain each compromise using the actual difference. Respect a fixed budget when exploring other destinations and never change party size or availability to find matches.
- [x] Only an accepted change updates the current search. A hypothetical question or declined alternative leaves the filters and cards intact.

## Tests to deliver

- [x] Replay a hypothetical change, a rejection and an acceptance for Bali in February 2027 at €800. Compare the €129 gap with the ordinary search result. Verify only acceptance changes the price cap.
- [x] Add an unavailable departure fixture with a tempting lower price. Assert it never appears in returned tools, streamed text, cards or alternatives.
- [x] Explore two destinations within a fixed budget in one turn. Check the proposed options respect the cap and that the current search is unchanged.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

### Implementation and verification

- Both trip search tools return the shared engine's alternatives with the required changes and differences. The search update event carries the validated filters and exact cards. A read-only tool call cannot reduce the current party size.
- Four deterministic tests replayed the actual chat endpoint. They compared Bali's €129 budget gap with ordinary search, excluded an unavailable €813 departure from tool output, alternatives, streamed text and updated cards, and explored Morocco (€1,198) and Romania (€1,078) under a €1,200 total cap for two. They also confirmed that read-only exploration cannot shrink a party and an explicit update can change party size.
- Chromium at 1440 × 900 and 390 × 844 used the production server and a local gateway fixture. The catalog and chat reported the same €129 gap. A hypothetical question and a refusal preserved the €800 cap and empty exact results. Accepting €929 updated the cap and displayed the February Bali card.
- Node.js 24.22.3 passed all 52 tests, type checking, ESLint and the production build. Live Qwen tool choices and replies were outside this fixture run.
