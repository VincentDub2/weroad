# How the trip finder makes recommendations

A traveler can start with a destination or a constraint and leave with an available departure to investigate. The [brief](project-requirements.md) stops at discovery. The prototype links to the original trip page and leaves booking, payments and live inventory outside the demo.

## Keep availability in the application

A trip can have a cheap departure and a different departure inside the travel window. Only a single departure meeting both conditions qualifies. [The shared filter](../src/app/catalog/browse.ts) also checks the start date, open sales status and seats for the whole party. A per-person cap applies by default. A group cap covers every traveler.

[Alternatives](../src/app/catalog/alternatives.ts) preserve party size and availability. With no matches, the app calculates the smallest budget increase and the shortest window extension separately. In February, Bali costs €929. At €800, showing a €129 gap gives the traveler a concrete decision without changing their cap.

## Give the agent a limited role

Next.js and TypeScript let the page and server reuse the same search rules. Manual edits run locally. A single LangChain agent chooses among [trip search, details, activity evidence and filter updates](../src/lib/agent/trip-tools.ts) and [FAQ lookup](../src/lib/agent/agent.ts). That lets it handle “Change to February. Are flights included?” in one turn.

Every chat POST requires the application's current search, including party size and reference date, even for a policy question. Before each main model call, the [agent](../src/lib/agent/agent.ts) appends the [effective search](../src/lib/agent/search-context.ts) to the same [system prompt](../src/lib/agent/prompt.ts). A cleared budget appears as `null` and an empty list means no activities are mandatory. Relative dates include the resolved travel window. The [FAQ index](../src/lib/faq/search.ts) supplies the articles for citations.

The [trip tools](../src/lib/agent/trip-tools.ts) count all exact matches at the start of the turn and reuse the full result count after each accepted change. Alternatives and the three-trip preview do not affect that count. With incomplete activity checks, a zero count means no matches have been verified yet. Hypothetical searches, card selections and rejected updates leave the model's view unchanged.

Search and chat share one current search. Only a validated update changes filters from chat. The [streaming decision](adr/0001-stream-search-updates.md) applies filters and results together, even if the remaining reply fails. [Session storage](../src/app/catalog/search-session-storage.ts) preserves visible turns, filters and evidence across same-tab refreshes. The [server-side thread](../README.md#conversation-memory-and-new-chat) provides model history across requests. The model can still propose a valid change that the traveler did not ask for.

The trip and FAQ tools return complete references such as `[trip:r12345678-1]` and `[faq:f1]`. The agent copies the chosen `ref` into its answer where the card or citation belongs. The [answer parser](../src/lib/agent/answer.ts) streams ordinary text, resolves trip cards against the exact search results and links only FAQ articles retrieved during that turn. Missing citations leave the answer intact. The model must acknowledge gaps in the evidence. A valid link establishes where the information came from, but the model can still make unsupported claims. The existing React hook saves compact snapshots with each reply and batches writes for typed drafts and streamed text.

## Check the evidence

At this scale, [BM25](../src/lib/bm25.ts) ranks matching words in memory without a separate search service. A mood preference changes rank. For mandatory activities, the agent searches the entire catalog before applying date or price filters. That lets a higher budget reveal previously verified trips without another model call.

The [trip tools](../src/lib/agent/trip-tools.ts) separate evidence from availability. `findActivityEvidence` returns passages with references valid for one activity and one turn. The agent decides which passages support the request. A cooking show can still fool the model.

Only `updateSearchFilters` saves changes. It adds or removes individual requirements and [resolves references](../src/lib/agent/activity-evidence.ts) to the original trip, source and quote. If the agent selects several passages for the same trip and activity, the application checks every reference and saves the first passage. A conflicting negative review rejects the update. Removing a requirement removes its reviews.

`searchTrips` explores available departures without changing the saved search. A match needs evidence for every required activity on the same trip and enough seats on an eligible departure. Incomplete checks retain confirmed matches and display a notice. An unchecked trip stays distinct from a reviewed trip that lacks support.

Across [40 offline trials](local-evaluations.md), initial queries retrieved 29 of 41 labeled passages. Scripted retries recovered all 41. For example, “snorkeling” found Thailand and “snorkelling” found Costa Rica. The sample covers a limited set of activities. Measure live reformulation and false positives before adding embeddings or fuzzy matching.

## Measure model cost and latency

The [chat header](demo-checks.md#switch-models-in-one-conversation) offers Qwen4 Max by default and Qwen4 35B A3B. The server validates the selection on each turn and uses the same gateway model for the reply and any conversation summary. Both models share the prompt, tools and conversation memory. Live evaluations select their model independently through `AI_GATEWAY_MODEL`. [Ticket 19](../.scratch/trip-search/issues/19-native-execution-middleware.md) uses LangChain’s independent per-run model and tool limits. Exceeding either interrupts the reply. A shared deadline covers the whole turn. A single client retry can recover a temporary request failure before streaming starts. The [limits](../README.md#run-locally) bound each interaction and leave aggregate spend uncapped.

The [runner](../src/evals/runner.ts) reports elapsed time and token usage when available. It estimates cost from separate input and output rates per million tokens. A scripted run measures local execution. Live latency and cost need repeated provider trials, including retries, failures and timeouts.

## Decide what to ship

Start with availability checks and explicit alternatives. Before exposing free-form recommendations widely, review live responses for unsupported claims and ineligible departures. Any ineligible recommendation blocks release. The text grader can miss ambiguous descriptions.

The proposed primary metric is the share of sessions with zero matches that later show an eligible exact match. Compare that share with and without chat. Track alternative acceptance, detail opens and departure selections separately. These are proposed measures. The prototype has no booking conversion data.
