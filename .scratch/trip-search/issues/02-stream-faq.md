# 02: Stream a sourced FAQ answer through Qwen

**What to build:** Prove the gateway and agent work together with one complete English interaction. A traveler asking about flights receives a streamed answer and the relevant FAQ link.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Priority: Core

Target: Day 1

## Acceptance criteria

- [x] Configure one LangChain agent with a short, version-controlled English prompt and a streaming endpoint. Default to `alibaba/qwen4-35b-a3b` on Vercel AI Gateway. Keep the model and gateway configurable and credentials server-side.
- [x] Use `searchFaqs` with in-memory BM25 over all 50 FAQs. Answer in English with a source link. Respect destination scope and acknowledge gaps when the articles do not support an answer.
- [x] Enforce configurable limits of 10 model calls, 20 tool calls and 60 seconds elapsed per traveler turn. Stop at the first limit reached and report an interrupted reply.
- [x] Without a key, explain how to enable chat and leave the rest of the page usable. No tracing setup is required.

## Tests to deliver

- [x] Add offline fixtures for streamed answers, a missing key, unsupported questions and destination mismatches. Force each execution limit independently with a simulated model and clock and verify no further calls begin.
- [x] With configured credentials, ask “Are flights included?” Verify a real FAQ tool call, streamed reply explaining the exclusion of international flights and a matching source. Record provider errors separately from offline results.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments

Implemented and verified on 13 December 2026.

- Offline checks passed for all 50 FAQ titles, destination scope, unsupported questions, citations split across tokens, credential handling, provider interruptions and all three turn limits. Chromium also verified streaming against a local gateway fixture and the missing-key instructions.
- Initial live requests returned HTTP 403 from Vercel AI Gateway before the FAQ tool ran. The gateway requested account payment setup.
- A later `npm run test:live` passed using `alibaba/qwen4-35b-a3b`. The final run called `searchFaqs`, streamed 29 text chunks explaining that international flights are excluded and returned the [matching FAQ](https://weroadsupport-travel.zendesk.com/hc/en-gb/articles/9841189586194-Are-flights-included). The live production browser check also passed and retained the party size after closing chat.

To run chat locally, set `AI_GATEWAY_API_KEY` in the project’s ignored `.env.local` and restart the app. Override the gateway and model with `AI_GATEWAY_BASE_URL` and `AI_GATEWAY_MODEL`. The optional limits are `CHAT_MAX_MODEL_CALLS`, `CHAT_MAX_TOOL_CALLS` and `CHAT_MAX_ELAPSED_MS`. Run `npm test` for offline checks. The separate live check uses gateway credits.

### [Ticket 19](19-native-execution-middleware.md) follow-up

Native LangChain limits replace the original first-limit stopping rule. A turn can use the remaining model or tool budget independently. Earlier successful actions survive an interruption.
