# Apply search changes when the tool succeeds

The application owns the current search. The agent explores with `searchTrips`. Only a successful `updateSearchFilters` call changes filters from chat. Apply its `search_updated` event immediately so **Back to search** shows the validated criteria and results even if the reply stops early.

## Present recommendations independently

[Ticket 16](../../.scratch/trip-search/issues/16-conversational-trip-cards.md) separates presentation from search updates. A traveler may ask what February would cost while keeping January selected. Both searches can return the same trip with different departures.

Each regular search or filter update returns a distinct `resultSetId`. For the duration of that turn the server retains the criteria and up to three ranked matches per set. The agent can call `showTrips` with one set and an ordered selection of its trip IDs. The server validates the selection and sends the corresponding catalog facts in one `trips_shown` event. Activity candidates and unaccepted alternatives never become exact matches.

Attach that snapshot to the reply. Refreshing the tab restores it. A later filter edit changes the current search and leaves earlier replies intact. Check departure availability against the catalog when displaying historical options.

## Require explicit card selection

[Ticket 19](../../.scratch/trip-search/issues/19-native-execution-middleware.md) removes the server fallback that inferred cards from titles and prices. It could turn a missed presentation decision into a passing evaluation and run a tool outside the agent’s budget. Only an explicit, validated `showTrips` call can attach cards. When the agent omits it, the reply remains text-only and an evaluation expecting cards fails presentation.

## Trade-off

Explicit presentation can add a model round trip. It lets the assistant explore several searches, answer a question with text alone or recommend a hypothetical trip. If a reply stops early, retain any successful updates and cards already received, and explain the interruption.
