# Apply search changes when the tool succeeds

Stream validated filters and results together. A traveler can explore February while keeping January selected. If they accept February, **Back to search** must show it even when the reply stops early.

```mermaid
sequenceDiagram
    participant Page as Search page
    participant Agent as Chat agent
    participant Tools as Trip tools
    Page->>Agent: What would February cost?
    Agent->>Tools: searchTrips (February)
    Tools-->>Agent: Bali at €929 + reference
    Agent-->>Page: Preview only
    Note over Page: Still January
    Page->>Agent: Switch to February
    Agent->>Tools: updateSearchFilters (February)
    Tools-->>Page: search_updated (filters + results)
    Tools-->>Agent: Updated search + new reference
    Agent-->>Page: Reply with optional card
```

## Present recommendations independently

[Ticket 16](../../.scratch/trip-search/issues/16-conversational-trip-cards.md) separated cards from saved filters. [Inline references](../../.scratch/trip-search/issues/31-inline-trip-references.md) now replace a separate display call.

| Stage | Rule |
| --- | --- |
| Search | Return up to six [keyword candidates](../../.scratch/trip-search/issues/35-keyword-search.md) or three standard results. Each reference binds a trip, departure and filters. An alternative needs its own search. |
| Select | Accept up to three distinct references from one search in this turn. Recheck seats for the party. |
| Stream | Each `trips_shown` event contains all accepted cards and their text positions. The browser saves the latest snapshot. |
| Restore | Recheck availability when displaying earlier cards. The server keeps ordered IDs for follow-ups. |

## Require explicit card selection

[Ticket 19](../../.scratch/trip-search/issues/19-native-execution-middleware.md) removed guesses based on names or prices. Missing or invalid references leave the text intact without a card or retry. An interruption preserves updates and cards already received.

## Trade-off

Inline placement saves a tool call. A correct answer can still fail the [presentation check](../local-evaluations.md#final-model-comparison) if the model omits the reference.
