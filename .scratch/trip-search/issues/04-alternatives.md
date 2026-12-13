# 04: Recover from zero results on the search page

**What to build:** Show travelers the closest available alternatives and the change each would require while preserving the original search.

**Blocked by:** [03 Search the catalog with text, dates and budget](03-current-search.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 2

## Acceptance criteria

- [ ] Use a shared calculation that returns alternatives separately from exact matches. On zero exact matches, offer a concrete price or date difference directly on the page.
- [ ] Preserve the current search until the traveler accepts the compromise. On acceptance change only the agreed constraint and refresh results.
- [ ] Never reduce party size or relax availability. When no eligible alternative exists, suggest a useful constraint to reconsider without fabricating a departure.

## Tests to deliver

- [ ] Add keyless tests for Bali in February 2027 at €800. Show the €929 option with a €129 gap. Dismissing preserves €800 and accepting brings that departure into the exact matches.
- [ ] Test a date compromise and a case with no departure large enough for the party. Check that unavailable options never appear and manual edits make zero model calls.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
