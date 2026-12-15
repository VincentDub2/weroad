# 21 — Give each conversation an isolated thread and a New chat action

**What to build:** Keep a traveler's conversation across HTTP requests using a native LangGraph checkpointer. Let reviewers run chat locally with a model key alone. Let travelers clear the conversation without losing their current search.

**Blocked by:** [16 Conversational cards](16-conversational-trip-cards.md), [18 Chat navigation](18-chat-navbar.md), ticket 19 (native execution limits) and ticket 20 (official Langfuse integration). The latter two are on the [PR #21 branch](https://github.com/VincentDub2/weroad/pull/21). Ticket numbers and GitHub PR numbers differ.

**Status:** ready-for-agent

Priority: High

## Implementation plan

### 1. Select one native saver on the server

| Proposed configuration | Local development | Vercel Preview and Production |
|---|---|---|
| `CHAT_CHECKPOINTER=auto` or unset | Use PostgreSQL when `DATABASE_URL` is set, otherwise use memory | Require PostgreSQL |
| `CHAT_CHECKPOINTER=memory` | Use memory even if a database URL exists | Report a configuration error for chat |
| `CHAT_CHECKPOINTER=postgres` | Require PostgreSQL | Require PostgreSQL |

- Keep selection in one server-only module. Use a lazy, shared initialization promise per Node.js runtime. Reuse it for streaming and deletion, including concurrent first requests. Allow a retry after failed initialization and release any partially created pool. Fail clearly on invalid configuration or an unreachable configured database. Never silently change backends or replay a turn. Keep browsing and the build independent of database availability.
- Reuse a single `MemorySaver` per local server process. A refresh can reuse the thread while the process lives. After restart or lost state, clearly offer a fresh conversation with the current filters. Do not silently resume from the displayed transcript.
- Use `PostgresSaver` with a shared `pg.Pool` in the Node.js runtime. Check the installed LangGraph 1.8.0 and checkpoint 1.2.3 against the reviewed PostgreSQL adapter 1.2.0. Declare direct imports explicitly. Keep agent creation, tools, abort signals and Langfuse handlers request-scoped.
- Use Neon's pooled `DATABASE_URL` for traffic. Bound pool size, connection wait and idle time. Attach the pool once with `attachDatabasePool` on Vercel. Budget for multiple instances and avoid holding a client while waiting for the model. Never call `end()` on the shared saver after a request.
- Provide an explicit, repeatable setup command that runs `PostgresSaver.setup()` once per database before traffic and on relevant upgrades. Use `DATABASE_URL_UNPOOLED` for Neon setup, or the direct local PostgreSQL URL. Close the setup pool. Keep migrations out of builds and request handling. Use separate test, preview and production databases or Neon branches.

### 2. Establish one owner for each kind of state

- In [the chat route](../../../src/app/api/chat/route.ts), scope the conversation UUID to a server-issued, random, HttpOnly, SameSite browser cookie, secure on HTTPS. Derive a stable opaque `thread_id` from both values on the server, scoped to the environment. Apply the same ownership check to creation, continuation and deletion. Check same-origin mutations. Never accept a raw checkpoint ID, expose an owner secret to tracing, or treat a Langfuse session ID as authorization. This prototype isolates anonymous browser sessions, without introducing accounts.
- In [the agent](../../../src/lib/agent/agent.ts), pass the saver to `createAgent` and `configurable.thread_id` to each run. Append only the new human message. Rebuild the system prompt from the current validated search, resolved dates and activity evidence on every request. Keep result sets scoped to the turn. Never reuse an earlier `resultSetId` to show cards.
- Remove the eight-turn replay from the browser request, route, agent and evaluation path. Keep [the existing session hook](../../../src/app/catalog/use-search-session.ts) for draft, display, filters and request ownership. The display snapshot survives refresh and preserves original cards. Never send it back as model history, mirror raw tool transcripts into browser storage or persist a second summary. Start pre-migration sessions without a usable thread as fresh chats with their filters intact.
- Preserve the meaning of displayed recommendations. Today `chatHistory()` adds ordered card references and `showTrips` returns only trip IDs. Record the actual trip and departure IDs in display order in the native tool result. Check that the checkpointed exchange reflects what the traveler saw, including FAQ citation handling and fallback text. Verify a later question about an earlier departure after a filter change.

### 3. Clear one conversation safely

- Add **New chat** to the [sticky chat header](../../../src/components/trip-assistant.tsx). Confirm when clearing a nonempty conversation. Stay in chat, focus the composer and keep filters, current results, exclusions and matching activity checks. Clear turns, sources, cards, draft, developer-panel details and memory. Keep the existing search-page **Reset** as a full reset. Back to search and manual edits preserve the thread.
- Both actions cancel active work, invalidate stale events and queued storage writes, retire the old conversation ID and start a fresh Langfuse session on the next turn. Save the cleared UI immediately. Historical Langfuse traces have their own retention policy.
- Implement an idempotent, owner-scoped delete operation using the selected saver's `deleteThread`. Ensure an in-flight checkpoint write cannot recreate the cleared thread. Test cancellation during a tool call and concurrent requests across separate runtimes. If deletion fails, isolate the new chat immediately, report incomplete cleanup and allow safe retry against only the retired thread. Document retention for abandoned threads. Closing a tab is not a reliable deletion signal.

## Acceptance criteria

- [x] A clean checkout needs no database for local chat. An explicit PostgreSQL configuration survives server restart. One saver and at most one runtime pool initialize per warm process under concurrent requests. Missing configuration on Vercel disables chat with a useful diagnostic and leaves search operational.
- [x] Two browser sessions using the same supplied UUID cannot read, append to or delete each other's checkpoints. Separate conversations stay independent. A follow-up adds one user message, and a stopped turn never replays an earlier search mutation or card event. Native call limits reset each turn.
- [x] Verify refresh, lost local memory, New chat while streaming, full Reset and deletion failure on both savers where applicable. Check the old thread is absent with the native saver after cleanup, including after delayed work finishes. Verify earlier cards, manual edits and activity evidence before and after clearing.
- [x] Update the evaluation runner to use fresh isolated threads per trial. Default tests and offline evaluations use memory even when a developer has a Neon URL. Run PostgreSQL checks explicitly in an isolated test schema.
- [ ] Verify cross-instance continuity on a Vercel preview without relying on process reuse.
- [x] Update `README.md` and add a placeholder-only `.env.example`. The current `.gitignore` excludes `.env*`, so allow only the example. Explain model keys, the configuration table, local quick start, setup command, Neon URLs, Vercel environments, cleanup, checkpoint contents and process lifetime. Keep credentials server-side. Detailed Langfuse capture is independent of database persistence.

[Back to the plan](../spec.md#conversation-memory-follow-up)

## Comments

Use the [LangGraph memory guide](https://docs.langchain.com/oss/javascript/langgraph/add-memory), [Neon connection guidance](https://neon.com/docs/connect/connection-pooling) and [Vercel pooling guidance](https://vercel.com/kb/guide/connection-pooling-with-functions). Leave compression to [ticket 22](22-native-summarization.md) so this ticket establishes a measurable baseline.

### Local verification on 13 December 2026

- Ran the production build against the gateway with MemorySaver and Neon PostgresSaver. Both recalled the January Bali departure at €879 after the search changed to February. Restarted the server between the PostgreSQL requests. Both deleted threads returned HTTP 410 on attempted continuation.
- Inspected nine generations across four live Langfuse traces. Each generation contained one current system prompt, the five tool schemas, each expected question once and one result per tool call. Both follow-ups contained the previous public reply and original departure reference exactly once.
- Passed 121 default tests, nine PostgreSQL checks, 40 offline trials with 80 steps, the search state experiment, lint, type checking and the production build. Verified desktop and mobile clearing, retry after failed cleanup and Reset on both backends. The test schema contained zero checkpoints, writes, blobs or active turns after cleanup.
- A delayed-save test caught an abort race. Cancellation now reaches the model and tools while LangGraph finishes checkpoint writes before the route releases the thread. A rejected tool batch also has a regression test for the next turn.
- The Vercel configuration guard was tested locally. A deployed preview still needs verification after publication approval.
