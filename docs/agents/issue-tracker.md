# Local Markdown tracker

Publish each spec to `.scratch/<feature>/spec.md`. Create directories as needed.
Write one ticket per file in `.scratch/<feature>/issues/<NN>-<slug>.md`.
Start at `01` and number blockers first. Fetch tickets by path or by feature and number.

List dependencies under `Blocked by:`. Use `Status:` for the triage state
from `triage-labels.md`. Append discussion under `## Comments`.

## Wayfinding operations

Keep the map in `.scratch/<effort>/map.md` and numbered tickets in its `issues/` directory.
Record the question and a `Type:` of `research`, `prototype`, `grilling` or `task`.
List blocker numbers in `Blocked by:`. Pick the first open, unclaimed ticket
in number order whose blockers are all resolved.

Save `Status: claimed` before starting. Append the answer under `## Answer`,
set `Status: resolved` and link the ticket with a short summary in the map’s
`Decisions so far` section.
