# WeRoad trip finder

Search 50 sample trips, compare departures and use chat to refine the same search. Prices and seats are simulated. The catalog starts on **16 October 2026** so you can reproduce the examples below.

## Run locally

Use Node.js 24 and npm. From the repository root, install the locked dependencies and start Next.js.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The app searches 500 sample departures without a key and shows only eligible options. Chat shows setup instructions until you configure a gateway. Keep **Reference date** at the sample date for the demo.

### Enable chat

Create an untracked `.env.local` at the repository root. Replace the placeholder with your Vercel AI Gateway key and restart the server.

```dotenv
AI_GATEWAY_API_KEY=your_gateway_key_here
```

Chat starts with **Qwen4 Max**. Choose **Qwen4 35B A3B** in the chat header to use it for the next message in the same conversation. You can switch back between replies. The selection survives a return to search and a same-tab refresh. **New chat** and **Reset** start with Max.

Chat sends questions, conversation history and search context to the configured provider and can incur charges. Keep credentials server-side. The [gateway configuration](src/lib/agent/gateway.ts) accepts these optional overrides.

| Setting | Default |
| --- | --- |
| `AI_GATEWAY_MODEL` (live evaluations only) | `alibaba/qwen4-35b-a3b` |
| `AI_GATEWAY_BASE_URL` | `https://ai-gateway.vercel.sh/v1` |
| `CHAT_MAX_MODEL_CALLS` | 10 logical generations per message |
| `CHAT_MAX_TOOL_CALLS` | 20 per message |
| `CHAT_MAX_ELAPSED_MS` | 60000 per message |
| `CHAT_SUMMARY_TOKENS` | 6000 estimated history tokens, with one third retained |

LangChain limits model generations and tool calls independently. The final permitted generation can request tools, and the model can answer after the last permitted tool. A tool batch that exceeds the remaining budget is rejected in full. Earlier changes and cards remain visible.

`ChatOpenAI` can retry a failed request once while opening the stream. Ten main generations can therefore make up to 20 HTTP attempts, plus any summary calls, all within the same turn deadline. The agent never replays partial replies or retries tool execution automatically.

### Conversation memory and New chat

For local chat, copy [`.env.example`](.env.example) to `.env.local` if you do not have one yet. Set the gateway key and leave both database URLs empty. [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/add-memory) keeps each conversation in a separate thread. Choose the [checkpointer](src/lib/agent/checkpoints.ts) with `CHAT_CHECKPOINTER`.

| Value | Local development | Vercel Preview and Production |
| --- | --- | --- |
| `auto` or unset | PostgresSaver with `DATABASE_URL`, otherwise MemorySaver | Requires PostgreSQL |
| `memory` | MemorySaver even with a database URL | Chat disabled |
| `postgres` | Requires PostgreSQL | Requires PostgreSQL |

MemorySaver lasts for the current server process. If the process restarts or the browser loses its owner cookie, choose **New chat** to continue with the same search. A configured database failure leaves search available and reports an error in chat.

**New chat** cancels the reply, clears the draft, messages, cards, sources and turn details, and deletes the old thread. It keeps the page filters and results. Experiences discussed only in chat belong to the old conversation. **Reset** on the search page also resets the search. If cleanup fails, the new conversation is isolated immediately. Choose **Retry cleanup** to retry only the retired IDs. Closing a tab does not delete database records. Abandoned PostgreSQL threads remain until explicitly removed. Set a retention policy before using real traveler data.

The assistant can place trip cards inline by referencing eligible departures from the current turn. The server supplies the card data and checks eligibility. A missing or invalid reference leaves the surrounding text in place. See [how card selection works](docs/adr/0001-stream-search-updates.md).

The browser keeps display snapshots in same-tab session storage. Each request sends the new question, a conversation UUID, a continuation flag and the current page filters. The server combines the UUID with a random HttpOnly browser cookie and the deployment environment. This isolates anonymous browsers. Anyone sharing the same browser session can use the same chat. The checkpoint holds model messages, including tool calls, results and displayed departure IDs. Each main model call receives the latest saved filters and available trip count, including changes made earlier in the same turn. Detailed tracing is independent of checkpoint storage and has its own retention policy.

### Long conversations

[LangChain’s summarization middleware](https://docs.langchain.com/oss/javascript/langchain/middleware/built-in#summarization) estimates the size of the thread before each reply generation, including between tool calls. At **6,000 estimated history tokens**, it summarizes older exchanges and keeps about **2,000 recent tokens** together with their tool calls and results. The application adds the current page filters and tool schemas separately. This threshold leaves short chats and ten brief turns alone while catching large itinerary results. It is an estimate, so tool pairs and large messages can exceed the target.

The same gateway model makes a separate billable call without tools. Each summary shares the turn deadline and retry policy. It does not consume a main model or tool call in LangChain 1.6.11. The [guard around the native update](src/lib/agent/summarization.ts) stops the turn if summarization fails or returns empty text. The next request can retry with the previous history intact. The summary can omit details. It is asked to preserve required experiences, preferences and hypothetical changes. Current page filters take priority over historical filters. The assistant must recheck availability.

LangGraph saves the summary with the recent messages in the same thread. The browser keeps the full visible conversation and original cards. Compression shortens the active model context. Older PostgreSQL checkpoints can still contain full exchanges until **New chat** or **Reset** deletes the thread. See the [measured comparison](docs/local-evaluations.md#conversation-memory) for latency and cost.

To verify locally, run `npm test` and optionally `npm run test:postgres`. For a live test with synthetic data, temporarily set `CHAT_SUMMARY_TOKENS=420`, restart and request a Bali card with a preference. Change the dates manually and ask several follow-ups about the original departure. With detailed tracing enabled, a compressed turn shows **chat-summary** and **chat-model** under the same trace. Check the latter’s input for one summary and the updated search. Refresh to check the original cards, then choose **New chat**. Remove the override after testing.

### Optional PostgreSQL setup

1. Set `DATABASE_URL` to a direct local PostgreSQL connection or a [pooled Neon connection](https://neon.com/docs/connect/connection-pooling). For Neon, set `DATABASE_URL_UNPOOLED` to the direct connection to the same database for setup. Use `sslmode=verify-full` with Neon. Keep all URLs server-side.
2. Run `npm run chat:setup` once per database before traffic and again after checkpoint schema upgrades. This repeatable command creates the `weroad_chat` schema, native checkpoint tables and a table that prevents simultaneous writes or deletion during a turn. It closes the setup pool. Requests and builds never run migrations.
3. Restart the server. On Vercel, configure the gateway key and pooled URL separately for Preview and Production, using separate databases or Neon branches. Run setup against each direct URL from a trusted environment. Each warm Node.js runtime shares one [Vercel-managed pool](https://vercel.com/kb/guide/connection-pooling-with-functions) with up to four clients, an eight-second connection timeout and a five-second idle timeout. Budget for multiple instances.
4. To verify both backends, run `npm test` for memory and `npm run test:postgres` with the URLs pointing at a test database. The latter sets up a separate `weroad_chat_test` schema, uses scripted model replies and removes its test threads. Offline evaluations use fresh in-memory threads.

### Optional Langfuse tracing

For [one trace per chat turn](https://langfuse.com/docs/observability/best-practices), add your project’s server-side settings to `.env.local` and restart Next.js. Chat and the developer panel work with all four variables omitted.

```dotenv
LANGFUSE_BASE_URL=https://cloud.langfuse.com
LANGFUSE_PUBLIC_KEY=your_project_public_key
LANGFUSE_SECRET_KEY=your_project_secret_key
LANGFUSE_PROJECT_ID=your_project_id
```

Use the base URL for your region or self-hosted instance. Tracing requires both keys and the base URL. Use HTTPS except for local testing on loopback. The optional project ID is the segment after `/project/` in your Langfuse URL. With HTTPS and this ID, **Developer panel → Open trace** links to the [private trace](https://langfuse.com/docs/observability/features/url). A link can appear before delivery succeeds. If the service is unavailable, the link may have no data.

Each conversation has a random session ID that survives refresh and changes on New chat or Reset. The [Langfuse integration for LangChain](https://langfuse.com/integrations/frameworks/langchain) records one trace per turn. For chat, the root metadata field `model` identifies the selected gateway model even when content capture is off. By default the server sends timing, outcome, tool names, result counts, error summaries, model identity and available usage and cost data.

For **test conversations**, set `LANGFUSE_CAPTURE_CONTENT=true` on the server and restart Next.js. In a new trace, select any **chat-model** generation and open **Raw → Input**. Inspect `messages` for the system prompt, search context, history and earlier tool exchanges. Expand `tools` for every available description and parameter schema, including unused tools. The **Messages** tab shows the conversation and executed tools. The **trip-search** root shows the original search, answer and displayed departures.

Detailed capture includes prior turns and tool results. The server masks common credentials, emails and phone numbers, but free text can still contain personal information. Leave this setting unset for real traveler conversations.

Next.js [`after`](https://nextjs.org/docs/app/api-reference/functions/after) keeps trace delivery alive after the response. The chat stream does not wait for the export or replay the turn if delivery fails. [Replay the checks](docs/demo-checks.md#inspect-a-search-turn) without external services.

## Try a search

1. Search for **Bali** for one traveler. Set **Travel window** to 1–31 January 2027, close the picker and enter **1000** under **Max budget (€)**. The cheapest departure costs €879.
2. With chat enabled, choose **Refine your search in chat** and ask “I need a cooking class. Show me a trip.” Check the class in the Bali trip title. The page keeps the standard filters while chat carries the cooking requirement.
3. Ask “Change to February 2027 and show me a trip.” Open **View departures** on the €929 card for 3–10 February. Scroll up to revisit January’s €879 card.
4. Ask “Lower my cap to €800.” Look for zero exact matches and an alternative €129 over budget. Choose **Back to search** to check the €800 cap. You can raise it on the page or accept the alternative in chat.

Without credentials, use the date picker and budget field for steps 3 and 4. You can also [replay the full chat journey offline](docs/demo-checks.md).

## Verify the app

Stop the development server before building. Run the following checks without a gateway key.

```sh
npm run lint
npm run typecheck
npm test
npm run eval
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000) to inspect the production build. With credentials, `npm run test:live` asks one question about flights. Run `npm run eval:live -- bali-recovery` for the four-message conversation. Both live commands can consume gateway credits. See [evaluation instructions](docs/local-evaluations.md) for JSON reports, scoring and optional cost rates.

Run the [three-conversation pilot](docs/local-evaluations.md#run-and-judge-the-three-conversation-pilot) or the [13-conversation benchmark](docs/local-evaluations.md#run-the-full-benchmark) with Langfuse tracing. Judge saved results independently with Luna.

## Review the work

- [Design choices and trade-offs](docs/choices.md) explain search, chat, model limits and proposed product metrics.
- [Demo checks](docs/demo-checks.md) record desktop and mobile results and a test-first interview change.
- [Hiring brief](docs/project-requirements.md) and [implementation tickets](.scratch/trip-search/spec.md#implementation-tickets) describe the scope.
- [AI workflow](ai-logs/README.md), [agent instructions](AGENTS.md), [skills](.agents/skills/) and [assistant prompt](src/lib/agent/prompt.ts) show how the work progressed. Run `git log --oneline --no-merges` for the implementation history.
