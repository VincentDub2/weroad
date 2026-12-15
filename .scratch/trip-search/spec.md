# WeRoad trip search assistant

Status: ready-for-agent

V1 design approved on 13 December 2026 · Three to four development days · English only

[Hiring brief](../../docs/project-requirements.md) · [Glossary](../../GLOSSARY.md) · [Streaming decision](../../docs/adr/0001-stream-search-updates.md) · [Evaluation scenarios](evaluation-scenarios.md) · [Implementation tickets](#implementation-tickets)

## Problem Statement

A traveler may know that they want to learn to cook and spend time outdoors without knowing which destination to search for. A keyword search can come back empty even when a trip includes exactly that experience. Someone with fixed dates or a tight budget faces a different problem. A promising itinerary is of little use if no single departure fits the whole party.

Both travelers need to see what fits, understand what they would have to change and keep the choices they have already made as they explore.

## Solution

Start on the search page. Travelers can browse trips using text, dates, budget and party size, then open a conversation that already knows their current search. For a broad request, the assistant offers a few concrete ideas and asks one useful follow-up. Travelers can refine the results in chat or change a filter directly.

Keep filters and the full results list on the search page. In chat, the assistant can attach trip cards to a reply when it recommends trips. Earlier cards stay with their replies as the search changes. Travelers can inspect available departures from either view. When nothing fits, explain the closest available alternatives and let the traveler decide which constraint to change.

## User Stories

### Start and refine a search

1. As a traveler, I want to browse by text, dates, budget and party size, so that I can start with the details I already know.
2. As an undecided traveler, I want to describe the experience I have in mind, so that I can discover destinations I would not have searched for by name.
3. As an undecided traveler, I want a few suggestions and one follow-up question, so that I have something concrete to react to.
4. As a traveler, I want the assistant to use my existing search, so that I can ask a follow-up without retyping my filters.
5. As a traveler, I want to distinguish a requirement from a preference, so that a nice-to-have does not hide a suitable trip.
6. As a traveler, I want to replace only the month or budget I mention, so that my other requirements stay intact.
7. As a traveler, I want to return to search and edit the filters the assistant applied, so that I can correct a misunderstanding.
8. As a traveler, I want a manual edit to affect the next reply, so that an earlier message cannot bring back a removed filter.
9. As a traveler, I want to ask what a different month would cost, so that I can explore without changing my plans.
10. As a traveler, I want to refresh the tab without losing my conversation, so that I can pick up where I left off.
11. As a traveler, I want to reset the search, so that a new trip idea starts with a clean slate.

### Decide whether a trip fits

12. As a traveler with fixed time off, I want the entire trip to fit my travel window, so that I can return on time.
13. As a traveler with a flexible return date, I want to specify only when I leave, so that trips ending the following month still appear.
14. As a group organizer, I want enough seats for everyone on one departure, so that the group can travel together.
15. As a group organizer, I want to state a total budget, so that I can compare options against what the whole party can spend.
16. As a traveler, I want evidence for a required activity, so that I can tell a cooking class from a cooking show.
17. As a traveler, I want every required activity on the same trip, so that I can find an itinerary that includes both snorkeling and a cooking class.
18. As a traveler, I want newly affordable trips to appear when I raise my budget, so that I do not have to repeat my activity requirements.
19. As a traveler, I want to know when verification was incomplete, so that I understand how much confidence to put in the results.
20. As a traveler, I want to ask a practical question and change a filter in the same message, so that I can keep planning while I get an answer.
21. As a traveler, I want a link to the FAQ behind an answer, so that I can check the details myself.

### Compare and choose

22. As a traveler, I want one card per trip with dates, price and seats left, so that I can compare distinct itineraries quickly.
23. As a traveler, I want to revisit earlier recommendations after changing my search, so that I can reconsider a trip or ask about it.
24. As a traveler, I want my conversation, filters and unsent message preserved when I switch views, so that I can return to my question.
25. As a traveler, I want to see the cheapest eligible departure first and inspect the others, so that I can choose between price and timing.
26. As a traveler, I want to select an available departure and open its original trip page, so that I can check live details before booking.
27. As a traveler, I want to see how far an alternative is from my requirements, so that I can judge whether the compromise is worthwhile.
28. As a traveler, I want to decline a suggestion without changing my search, so that I retain control of my constraints.
29. As a traveler, I want to keep usable results if the reply is interrupted, so that I can continue browsing.

### Run and evaluate the prototype

30. As a reviewer, I want ordinary search and browsing to work without a model key, so that I can inspect the catalog immediately.
31. As a reviewer, I want to see the simulated date and availability, so that I can reproduce the demo and distinguish sample prices from live offers.
32. As a presenter, I want to inspect a search turn and its tool results, so that I can explain a recommendation or diagnose a miss.
33. As a developer, I want to run the same searches locally with labeled expectations, so that I can separate retrieval errors from incorrect agent decisions.
34. As a developer, I want to measure quality, cost and latency, so that I can justify any further investment in retrieval or model changes.

## Implementation Decisions

### Application and catalog

- Build one full-stack Next.js application with the App Router, TypeScript, React, Tailwind CSS and shadcn/ui. Use Node.js 24 and npm. Keep the interface, assistant and evaluations in English.
- Use the supplied 50 trips, 500 departures and 50 FAQs. Keep the indexes in memory. Default the demo and repeatable evaluations to the catalog export date of 16 October 2026. Resolve relative dates using the same configurable reference date. Label simulated availability and prices. Use today’s date for live usage.
- Begin with a conventional search page, visible filters, trip cards and an invitation to chat. A manual search or filter edit recalculates results and alternatives without a model call. Without model credentials, keep these features available and explain how to enable chat.
- Travelers initiate chat. For an open-ended request, offer two or three ideas when possible and ask one question that helps narrow the choice. When a search returns no exact matches, surface alternatives proactively.

### Eligibility and ranking

- Apply the same availability rule before exposing any departure in search, tools, assistant replies, details or alternatives. It must still be upcoming, have enough seats for the whole party and have a sales status of `PLANNED`, `ALMOST_CONFIRMED`, `CONFIRMED` or `ALMOST_FULL`. A positive seat count cannot override an unavailable status.
- Assume one traveler and a per-person budget unless the traveler specifies otherwise. For an explicit group budget, compare the cost of the whole party with the cap.
- Require a single departure to satisfy all departure constraints together. Treat the boundaries of a travel window as inclusive. For “I only have 19–24 October”, both the start and end must fit. For “leave in October”, check only the start.
- Interpret hard constraints as conditions for an exact match and soft constraints as ranking preferences. Rank eligible trips using text relevance and applicable preferences, including existing mood scores. Keep scoring simple and explain the reasons for the result.
- Feature the cheapest eligible departure on each trip card unless the traveler asks for another ordering, such as earliest departure. Show all eligible departures in details, with dates, price, remaining seats and a link to the original trip page.
- Let the assistant choose up to three validated trips for a reply. Keep the original order, featured departures and evidence with that reply. Recheck availability when opening a past recommendation, even if the trip has left the current results.

### Activity verification and retrieval

- Use BM25 for trips and FAQs. Index each trip overview and itinerary day separately, retain the trip and source for each passage and group results by trip. Return compact excerpts with trip IDs. The agent can reformulate queries and request more context.
- Prioritize recall for each mandatory activity across all 50 trips, independently of budget, dates, party size and other activities. The three-card limit applies only to display. The agent checks activity evidence in the title, descriptions and itinerary at request time.
- For “only trips with a cooking class”, Bali, Thailand and Costa Rica have explicit evidence. Madagascar and India describe related experiences without confirming instruction. Explain that difference if presenting either as an alternative.
- Store verification separately from the traveler’s filters, with verified trip IDs and supporting passages per mandatory activity. Require evidence for every mandatory activity on the same trip, even if the activities happen on different days. Reuse these checks on manual filter edits. Removing one requirement stops applying its verified set.
- Distinguish unchecked candidates from reviewed candidates that lack supporting evidence. If verification ends early, show confirmed matches with a short notice. If none are confirmed, say so without claiming the catalog contains no matches. A missed passage cannot prove absence.

### Search state and streaming

- The application owns the current search and its activity checks. React and `sessionStorage` keep the same-tab display, including the draft, visible replies and original trip cards. **New chat** clears the conversation and its agent memory while preserving the current search. **Reset** also restores the initial search.
- [Ticket 21](issues/21-checkpointed-conversations.md) replaces the eight-turn replay with a LangGraph thread. Send only the new question, the conversation identifier and current search context. The latest validated search and activity checks override earlier messages. Preserve ordered trip and departure references so the agent can resolve “the second one.”
- [Ticket 22](issues/22-native-summarization.md) lets LangChain summarize older messages in that thread. The browser never manages the summary. Earlier cards remain visible until the traveler clears the conversation.
- Keep one stream. Apply validated filters and catalog results immediately on `search_updated`. Only `trips_shown` attaches cards to the active reply. Hypothetical searches can produce cards without changing filters. A refinement can change filters without producing cards.
- Preserve successful updates and any cards already received if a reply stops early. Explain the interruption. [Ticket 16](issues/16-conversational-trip-cards.md) revises the card display rule in [ADR 0001](../../docs/adr/0001-stream-search-updates.md) because the agent can run several searches before deciding what to recommend.

### Implementation plan for conversational trip cards

1. Keep `useSearchSession` and its synchronous state reference. Isolate pure session transitions and storage helpers. Leave request ownership, cancellation and timing in the hook. Preserve the functions the evaluation runner imports.
2. Extend each turn with optional compact recommendations. Batch draft and streamed text writes to `sessionStorage` while keeping the UI immediate. Save confirmed changes promptly, flush pending writes on completion or page exit and cancel them on reset.
3. Add `showTrips` to the existing agent. Require a turn-specific `resultSetId` and ordered trip IDs to distinguish multiple searches for the same trip. Update the prompt, event handling and developer panel.
4. Use `session.open` to switch between search and chat. Reuse the card and departure picker. Remove filter controls, starter chips, permanent matches and comparison mode from chat.
5. Evaluate search and retrieval, search state management and presentation decisions separately. Update the desktop and mobile demo, evaluations and streaming decision.

### Agent and tools

- Start with Qwen4 35B A3B (`alibaba/qwen4-35b-a3b`) through Vercel AI Gateway. Configure the model and gateway through environment variables so OpenRouter can be evaluated later. Verify a streamed reply and a successful tool call early.
- Use one LangChain agent with a short, version-controlled English system prompt. Cover the traveler’s goal, constraints, exploration versus filter changes, evidence, alternatives and tone. Keep tool guidance in the tool descriptions. The agent chooses tools and can address several requests in one message.
- [Ticket 19](issues/19-native-execution-middleware.md) adopts independent limits of 10 logical model calls and 20 tool calls per traveler turn, with one native request retry per generation and a 60-second deadline. Keep the ceilings configurable. Reject an action or tool batch that exceeds its budget and preserve successful updates.

| Tool | Responsibility | Effect on current search |
|---|---|---|
| `searchTrips` | Explore candidate trips, evidence and possible compromises. | None |
| `updateSearchFilters` | Validate a requested refinement, run the shared search engine and return updated filters and results to the agent and frontend in one execution. | Apply a successful refinement |
| `showTrips` | Attach selected trips from a validated result set to the current reply through `trips_shown`. | None |
| `getTripDetails` | Retrieve itinerary evidence and available departures for one trip. | None |
| `searchFaqs` | Search general and relevant destination FAQs with BM25. Cite the source when answering and acknowledge unsupported questions. | None |

- Both search tools use the same internal alternative calculation when there are no exact matches. The agent chooses which constraints to explore and can investigate more than one possibility through read-only searches. The engine calculates concrete differences and returns alternatives separately.
- Never relax availability or party size. Explain the compromise and wait for acceptance before changing a constraint. For example, an €879 departure is €79 over an €800 cap. If no eligible alternative exists, identify a useful constraint to reconsider.

### Observability and deployment

- Prioritize [ticket 20](issues/20-langfuse-langchain.md) before summarization. Use the official Langfuse integration to inspect each generation’s full input and available tool schemas in detailed mode. Verify live traces from Vercel, including session continuity, application metadata, unique observations and delivery after streaming.
- Keep Langfuse optional. Enable tracing only when configured. Missing credentials, an unavailable service or an export failure must leave all tools functional. Keep credentials server-side.
- After the core flow works, add a collapsible developer panel for the current search, hard and soft constraints, tool calls, result counts, exclusion reasons and timing. Read application events so the panel works without Langfuse. Link to a trace for detailed debugging, token usage and cost when available.
- Target a Vercel demo with a configured model and usage limits. Verify the deployed production build serves the full catalog and supports a streamed refinement.

## Testing Decisions

### What to exercise

Test the outcomes travelers and callers can observe. Assert eligible departure IDs, filter changes, evidence, quoted prices and preservation of the current search. Avoid coupling tests to a particular wording, ranking formula or sequence of tool calls. The exceptions are explicit boundaries such as zero model calls on a manual edit.

Extend the existing tests, local evaluations and [browser demo](../../scripts/check-demo.mjs). Check the cards attached to each reply separately from the results of the current search.

| Boundary | Checks | Model access |
|---|---|---|
| Search and retrieval results | Exercise the shared search engine with fixed dates and the catalog. Check availability, party size, price, dates, ranking, alternatives, relevant FAQ sources and trip evidence. | None |
| Streamed chat turns | Replay traveler messages and manual edits through the same interface the UI uses. Check emitted updates, the current search, verifiable claims, partial failures and limits. | Local fixtures for deterministic cases. Configured model for live evaluations. |
| Traveler journey | Exercise the four checks below on desktop and mobile. Verify switching views, historical cards, draft retention, same-tab refresh, reset and the missing-key experience. | Run ordinary search without credentials and verify the configured chat separately. |

### Acceptance checks against the hiring brief

Use the full sample catalog and the demo reference date. Start with one traveler.

| Requirement | Check |
|---|---|
| Start from an existing search | Search for Bali on the page, set 1–31 January 2027 and a €1,000 cap, then open chat. The first turn uses all three inputs without asking for them again. |
| Refine over several turns | Request a cooking class, then change the month to February. Keep Bali, the required class and the cap. The 3–10 February departure at €929 qualifies. |
| Never show a sold-out departure | Exercise search, chat, historical card details and alternatives with sold-out, unavailable and insufficient-seat fixtures. No ineligible departure may appear on any surface, including in generated text. |
| Recover from zero results | Lower the February cap to €800. Show the €929 option separately and explain the €129 gap. Preserve the cap until the traveler accepts the change. |

**Release condition.** Any ineligible departure shown, including an alternative or a mention in assistant text, blocks release.

### Local evaluations

- Keep the runner and datasets under version control. Prepare 25–40 labeled scenarios before tuning retrieval. Use clean sessions, the same reference date and known catalog answers. Keep live model runs explicit. No checks require Langfuse.
- Include direct queries, paraphrases, typos, misleading activity mentions, multiple mandatory activities, manual filter changes, informational questions and hypothetical searches. Use the linked multi-turn scenarios to check each turn, including incomplete verification.
- Check candidate recall before departure filters, both on the first query and after reformulation. At a €1,600 cap, cooking class plus snorkeling yields Thailand. Raising the cap to €2,600 manually should also reveal Costa Rica with no model call. Its description spells the activity “snorkelling”.
- Check invalid updates and interrupted streams before and after the application accepts a change. Verify the limits independently. Repeat a search and follow-up with tracing disabled and with a simulated trace export failure.
- Validate critical checks against known good and deliberately incorrect results. Report trial counts and denominators. Separate retrieval misses, evidence errors, state errors, ineligible results and provider failures. Record the model, prompt revision, limits, latency, token usage and estimated cost when available. Clearly mark unrun checks.

## Out of Scope

- Dedicated comparison mode, chat starter chips, separate chat filters and a new state management library. Revisit Zustand if a concrete need emerges.
- Booking, authentication, live inventory integrations, multilingual support and production-scale infrastructure.
- Databases beyond optional PostgreSQL for LangGraph checkpoints, shared verification caches, memory across unrelated conversations, undo and background activity verification. Local reviewers can run the app without a database.
- Multiple agents, a dedicated intent classifier, automatic model fallback, a fixed activity taxonomy and curated synonym lists.
- Embeddings, hybrid retrieval and reranking in V1. Only consider these after measuring BM25 failures. Fuzzy matching is an optional offline experiment.

## Further Notes

### Delivery priorities

Protect the four acceptance checks, conventional search, FAQ answers, mandatory activity checks, conversational recommendations, tests, representative evaluations and interview documentation. If time runs short, drop experiments first and reduce developer tooling next. Deployment, the developer panel and optional Langfuse integration are high priorities after the core flow works.

[Ticket 16](issues/16-conversational-trip-cards.md) supersedes the comparison layout and automatic inline cards from [ticket 08](issues/08-trip-comparison.md). Keep the earlier ticket and its verification results as a record of the original design.

If time permits, compare application-managed state (C) with reconstruction from history and manual edits (A) in the evaluation runner. Replay identical conversations, including manual budget removal followed by a month change. Compare forgotten constraints, reappearing filters, token usage and latency. Keep reconstruction out of the application. Compare typo correction with BM25 separately.

### Handoff for the interview

Include setup and run instructions, optional configuration, test and evaluation commands, and a short explanation of decisions, limitations and how to measure impact. Keep the prompts, agent configuration, workflow notes and commit history visible. Prepare a reproducible demo and rehearse a small live change with a check that proves it works.

For product impact, measure the share of zero-result sessions that reach an available departure, acceptance of alternatives, trip-detail opens and departure selections. Booking conversion would require a live integration. Report observed evaluation results separately from proposed product metrics.

### Implementation tickets

Start with [01](issues/01-available-departures.md) and [02](issues/02-stream-faq.md) independently. Day targets describe the suggested order. Each ticket’s blockers determine when it can start. Keep the end of day four for the handoff even if experiments have to wait.

Deliver and run the behavioral tests for each core ticket as part of that ticket. Keep the labeled cases from tickets 01–07 for the local evaluation suite in ticket 09. Browser checks may be manual in V1.

| Day | Ticket | Blocked by | Priority |
|---|---|---|---|
| 1 | [01 Browse available departures without a model key](issues/01-available-departures.md) | None | Core |
| 1 | [02 Stream a sourced FAQ answer through Qwen](issues/02-stream-faq.md) | None | Core |
| 1 | [03 Search the catalog with text, dates and budget](issues/03-current-search.md) | 01 | Core |
| 2 | [04 Recover from zero results on the search page](issues/04-alternatives.md) | 03 | Core |
| 2 | [05 Refine the current search through streaming chat](issues/05-chat-refinements.md) | 02, 03 | Core |
| 2 | [06 Explore compromises in conversation](issues/06-chat-alternatives.md) | 04, 05 | Core |
| 3 | [07 Verify mandatory activities across turns](issues/07-activity-evidence.md) | 05 | Core |
| 3 | [08 Compare trips without losing the conversation](issues/08-trip-comparison.md) | 05 | Core |
| 3 | [09 Measure search quality and agent behavior locally](issues/09-local-evaluations.md) | 06, 07 | Core |
| 4 | [10 Verify and document the hiring demo](issues/10-interview-handoff.md) | 08, 09 | Core |
| 4 | [11 Publish a usage-limited Vercel demo](issues/11-deploy-demo.md) | 08, 09 | High |
| 4 | [12 Inspect a search turn during the demo](issues/12-developer-panel.md) | 06 | High |
| 4 | [13 Trace agent turns when Langfuse is configured](issues/13-optional-langfuse.md) | 05 | High |
| 4 | [14 Compare two ways of retaining search state](issues/14-state-experiment.md) | 09 | If time permits |
| 4 | [15 Test fuzzy matching against BM25](issues/15-typo-experiment.md) | 09 | If time permits |
| Follow-up | [16 Keep trip recommendations in their original replies](issues/16-conversational-trip-cards.md) | 05, 08 | Core |
| Follow-up | [17 Show inputs, outputs and error descriptions in Langfuse](issues/17-langfuse-trace-details.md) | 13 | High |
| Follow-up | [18 Keep Back to search visible in long conversations](issues/18-chat-navbar.md) | 16 | High |
| Follow-up | [19 Simplify agent execution with native LangChain limits and retries](issues/19-native-execution-middleware.md) | 02, 16 | High |
| Next | [20 Inspect complete model inputs with the official Langfuse integration](issues/20-langfuse-langchain.md) | 17, 19 | High |

The four brief requirements have direct coverage in tickets 03 and 05 for search context, 05 and 07 for refinements, 01 for availability, and 04 and 06 for alternatives. Tickets 09 and 10 verify these together.

### Conversation memory follow-up

Build on the native execution limits and official Langfuse integration from tickets 19 and 20. Keep the two changes independently reviewable.

| Order | Ticket | Blocked by | Priority |
|---|---|---|---|
| 1 | [21 Give each conversation an isolated thread and a New chat action](issues/21-checkpointed-conversations.md) | 16, 18, 19, 20 | High |
| 2 | [22 Summarize long conversations in the native thread](issues/22-native-summarization.md) | 21 | High |

Use the same agent with `MemorySaver` for database-free local development and `PostgresSaver` when PostgreSQL is configured. Require durable storage for hosted chat. Verify the same journey locally and across independent Vercel requests with Neon. Keep conventional search usable when chat is unavailable.

### Evaluation follow-up

[Ticket 23](issues/23-evaluation-coverage.md) checks the grader against known errors and defines a [three-conversation pilot](evaluation-campaign.md). Review the judge verdicts and reports before expanding to the full live benchmark.
