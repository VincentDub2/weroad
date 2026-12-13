# 03: Search the catalog with text, dates and budget

**What to build:** Give travelers a conventional search page where their inputs determine the visible trips. Use the approved sample date so results are repeatable.

**Blocked by:** [01 Browse available departures without a model key](01-available-departures.md)

**Status:** ready-for-agent

Priority: Core

Target: Day 1

## Acceptance criteria

- [ ] Provide free text, dates, party size, budget and reset. Recalculate immediately without calling a model. Require one available departure to satisfy all departure constraints together.
- [ ] Treat budgets as per person unless explicitly for the whole party. Distinguish an inclusive travel window from a restriction on departure dates alone. Resolve relative dates against the configured reference date.
- [ ] Use in-memory BM25 over each trip overview and itinerary day. Group by trip and retain source excerpts. Apply hard constraints for eligibility and rank with text relevance and applicable soft constraints, including mood preferences. Retrieve beyond the three-card display limit.
- [ ] Feature the cheapest eligible departure by default and honor a request for the earliest instead.

## Tests to deliver

- [ ] Add keyless tests for Bali in January 2027 at €1,000 per person. The cheapest eligible departure is 15-9 at €879 and the earliest is 15-6. For two travelers a total cap of €1,758 admits 15-9 and €1,757 excludes it.
- [ ] Verify Costa Rica departure 13-7 fits a December 2026 start but fails a December-only travel window because it ends in January. Include a case where different departures satisfy different constraints but none satisfy all of them.
- [ ] Save labeled retrieval cases for the three cooking-class trips and misleading cooking references. Record any missed evidence before changing ranking. Verify a soft preference can change order without excluding a qualifying trip.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
