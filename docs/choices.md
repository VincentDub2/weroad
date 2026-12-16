# How the trip finder evolved

**The page owns the search.** The assistant interprets requests and explains compromises. A shared TypeScript filter decides which departures the page and chat can show. The [prototype](project-requirements.md) hands off to WeRoad for live inventory and booking.

## Architecture evolution

```mermaid
flowchart LR
  A["Local catalog<br/>+ FAQ chat"] --> B["Shared filters<br/>+ trip tools"]
  B --> C["One agent<br/>+ saved history"]
  C --> D["Keyword evidence<br/>+ inline cards"]
```

| Decision | Why it changed | Trade-off |
| --- | --- | --- |
| [Give chat the current filters](../.scratch/trip-search/issues/05-chat-refinements.md) | A manually cleared budget must stay cleared. The server validates changes against the page state. | Each request needs the full search. [Only two turns](state-experiment.md) supported a direct comparison with reconstruction from history. |
| [Save threads](../.scratch/trip-search/issues/21-checkpointed-conversations.md) and [unify the agent](../.scratch/trip-search/issues/25-trip-assistant.md) | “Change to February. Are flights included?” needs both trip and FAQ tools in one conversation. | Checkpoints require storage. [Summarization](local-evaluations.md#conversation-memory) shrinks long histories but adds a paid call and can lose preferences. |
| [Replace the display tool with inline references](adr/0001-stream-search-updates.md) | The model can place a card beside its explanation without another tool call. | Missing references leave text only. Max fulfilled 3 of 6 explicit card requests. |
| [Move activity requirements into chat](../.scratch/trip-search/issues/35-keyword-search.md) | One keyword index replaced separate activity checks and saved activity filters. The agent can try new wording. | The model must distinguish a cooking show from a class. [Automatic typo correction](typo-experiment.md) also retrieved more misleading candidates. |

## One turn today

```mermaid
flowchart TD
  Page["Next.js search page"] -->|Question + filters + model| Agent["LangChain agent · /api/chat"]
  Agent <--> Thread["LangGraph thread"]
  Agent <--> Model["Qwen4 via Vercel AI Gateway"]
  Agent --> Read["searchTrips<br/>Temporary filters"]
  Agent --> Write["updateSearchFilters<br/>Validated changes"]
  Agent --> Evidence["getTripDetails · searchFaqs<br/>Itineraries and policies"]
  Read --> Catalog["Shared catalog search"]
  Write --> Catalog
  Catalog --> Reply["Eligible trip references"]
  Evidence --> ReplyText["Streamed answer"]
  Reply --> ReplyText
```

The [agent](../src/lib/agent/agent.ts) adds the [latest search](../src/lib/agent/search-context.ts) to the [prompt](../src/lib/agent/prompt.ts) before each model call. A successful update immediately streams the filters and results together. They survive an interrupted reply. [Switching models](demo-checks.md#switch-models-in-one-conversation) keeps the thread.

## What qualifies as a recommendation?

| Check | Rule |
| --- | --- |
| [Availability](../src/app/catalog/browse.ts) | **One departure** must start after the reference date, be open for sale, seat the whole group and satisfy the date and budget filters. A group budget covers everyone. |
| [No exact match](../src/app/catalog/alternatives.ts) | Try the smallest budget increase and shortest date extension separately. Preserve availability and party size. Neither change alone may suffice. |
| [Activity evidence](../src/app/catalog/retrieval.ts) | BM25 ranks eligible trips by keyword coverage, then normalized passage scores. Explicit cheapest or earliest ordering takes priority. The agent can inspect full itineraries. |
| [Display](../src/lib/agent/answer.ts) | Resolve only references from this turn. Cards use catalog data. FAQ links require retrieved articles. Free text can still contain unsupported claims. |

## What to ship first

Start with eligible departures and explicit alternatives. [Max won more benchmark cases](local-evaluations.md#final-model-comparison), but missed cards and misstated availability in prose. An ineligible recommendation would block release.

Measure how often a session with zero results reaches an eligible exact match, with and without chat. Departure selections are a secondary signal. The prototype has no booking data.
