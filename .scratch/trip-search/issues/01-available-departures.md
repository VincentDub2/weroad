# 01: Browse available departures without a model key

**What to build:** Let a traveler browse all sample trips, choose a party size and inspect dates, prices and seats before opening the original trip page.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Priority: Core

Target: Day 1

## Acceptance criteria

- [ ] Replace the scripted three-trip entry point, layout switcher and production placeholder with the full catalog.
- [ ] Use all 50 trips and 500 departures. Label the simulated prices, availability and reference date, defaulting to 16 October 2026. Start with one traveler.
- [ ] Show one card per qualifying trip with its cheapest available departure. List all available departures in details with dates, prices and seat counts. Let the traveler select one and open the original trip page.
- [ ] Apply the same rule to cards and details. A departure must be upcoming, have enough seats for the whole party and be planned, almost confirmed, confirmed or almost full.

## Tests to deliver

- [ ] Add and run automated checks without credentials for past, sold-out, waiting-list, unavailable and zero-seat departures, including a closed sale with seats remaining. Move the reference date and verify that eligibility changes.
- [ ] Check a party of four against three seats and exactly four. Verify the same eligible departures on cards and in details. Confirm the full catalog opens in development and production.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
