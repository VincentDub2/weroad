# Apply search changes when the tool succeeds

The application owns the current search. The agent can explore freely with `searchTrips`, but only a successful `updateSearchFilters` call changes the traveler’s filters from chat. We stream the validated filters and matching trips together so the traveler can inspect results while the assistant is still writing.

## Trade-off

A single structured final response would let the frontend apply everything at the end of the turn. We chose earlier updates, so the search and the conversational reply can succeed independently. If the reply fails after a successful update, keep the filters and cards and explain the interruption.
