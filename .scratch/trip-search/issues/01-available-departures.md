# 01: Browse available departures without a model key

**What to build:** Let a traveler browse all sample trips, choose a party size and inspect dates, prices and seats before opening the original trip page.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Priority: Core

Target: Day 1

## Acceptance criteria

- [x] Replace the scripted three-trip entry point, layout switcher and production placeholder with the full catalog.
- [x] Use all 50 trips and 500 departures. Label the simulated prices, availability and reference date, defaulting to 16 October 2026. Start with one traveler.
- [x] Show one card per qualifying trip with its cheapest available departure. List all available departures in details with dates, prices and seat counts. Let the traveler select one and open the original trip page.
- [x] Apply the same rule to cards and details. A departure must be upcoming, have enough seats for the whole party and be planned, almost confirmed, confirmed or almost full.

## Tests to deliver

- [x] Add and run automated checks without credentials for past, sold-out, waiting-list, unavailable and zero-seat departures, including a closed sale with seats remaining. Move the reference date and verify that eligibility changes.
- [x] Check a party of four against three seats and exactly four. Verify the same eligible departures on cards and in details. Confirm the full catalog opens in development and production.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

Implemented and verified on 13 December 2026.

- Four offline catalog tests cover all 500 sample departures, sales status, seats, party size and the reference date.
- Chromium checks passed in development and production on desktop and mobile. At the default reference date, the desktop checks compared every card’s price and every departure ID in its details with the sample. One traveler qualified for 330 departures across 50 trips, four for 282 across 50 trips, and eight for 156 across 44 trips.
- Checked selection, original trip URLs, the empty state and reset. Production browsing also passed without a gateway key.
