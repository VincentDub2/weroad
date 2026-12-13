# 06: Explore compromises in conversation

**What to build:** Let the agent investigate several compromises while travelers retain control of the current search.

**Blocked by:** [04 Recover from zero results on the search page](04-alternatives.md), [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [ ] Use the shared alternative calculation inside both search tools when exact matches run out. The agent may investigate several possibilities through read-only searches.
- [ ] Explain each compromise using the actual difference. Respect a fixed budget when exploring other destinations and never change party size or availability to find matches.
- [ ] Only an accepted change updates the current search. A hypothetical question or declined alternative leaves the filters and cards intact.

## Tests to deliver

- [ ] Replay a hypothetical change, a rejection and an acceptance for Bali in February 2027 at €800. Compare the €129 gap with the ordinary search result. Verify only acceptance changes the price cap.
- [ ] Add an unavailable departure fixture with a tempting lower price. Assert it never appears in returned tools, streamed text, cards or alternatives.
- [ ] Explore two destinations within a fixed budget in one turn. Check the proposed options respect the cap and that the current search is unchanged.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
