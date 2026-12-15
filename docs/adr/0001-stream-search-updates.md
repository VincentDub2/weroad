# Apply search changes when the tool succeeds

The application owns the current search. The agent explores with `searchTrips`. Only a successful `updateSearchFilters` call changes filters from chat. Apply its `search_updated` event immediately so **Back to search** shows the validated criteria and results even if the reply stops early.

## Present recommendations independently

[Ticket 16](../../.scratch/trip-search/issues/16-conversational-trip-cards.md) separates presentation from search updates. A traveler may ask what February would cost while keeping January selected. Both searches can return the same trip with different departures.

[Ticket 31](../../.scratch/trip-search/issues/31-inline-trip-references.md) introduced turn-scoped card references. With [ticket 35](../../.scratch/trip-search/issues/35-keyword-search.md), both search tools return references for up to six eligible keyword candidates or three standard results. Each entry binds a trip and featured departure to the filters used for that search. The assistant assesses the evidence for requested experiences. An alternative needs its own search before the assistant can display its card.

The assistant copies the complete `ref` from the selected result into its answer. The server accepts up to three distinct selections from one search and rechecks seats for the current party. Each `trips_shown` event contains the cards accepted so far and their positions in the visible text. The browser saves the latest snapshot with the reply, restores it after refresh and checks availability against the catalog when displaying historical options. The saved search tool message records the trip and departure IDs in display order for follow-ups. This history leaves the active filters unchanged.

## Require explicit card selection

[Ticket 19](../../.scratch/trip-search/issues/19-native-execution-middleware.md) removed the fallback that inferred cards from titles and prices. Keep that decision. Missing or invalid references never trigger a card or a retry. If the reply stops early, retain successful updates and cards already received, and explain the interruption.

## Trade-off

Inline selection removes a presentation tool call and lets the assistant explain each choice next to its card. The model can still omit or mistype a reference. The benchmark records the cards actually shown, so a good text answer can still fail a presentation check.
