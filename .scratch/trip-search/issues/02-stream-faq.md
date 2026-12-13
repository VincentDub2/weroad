# 02: Stream a sourced FAQ answer through Qwen

**What to build:** Prove the gateway and agent work together with one complete English interaction. A traveler asking about flights receives a streamed answer and the relevant FAQ link.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

Priority: Core

Target: Day 1

## Acceptance criteria

- [ ] Configure one LangChain agent with a short, version-controlled English prompt and a streaming endpoint. Default to `alibaba/qwen4-35b-a3b` on Vercel AI Gateway. Keep the model and gateway configurable and credentials server-side.
- [ ] Use `searchFaqs` with in-memory BM25 over all 50 FAQs. Answer in English with a source link. Respect destination scope and acknowledge gaps when the articles do not support an answer.
- [ ] Enforce configurable limits of 10 model calls, 20 tool calls and 60 seconds elapsed per traveler turn. Stop at the first limit reached and report an interrupted reply.
- [ ] Without a key, explain how to enable chat and leave the rest of the page usable. No tracing setup is required.

## Tests to deliver

- [ ] Add offline fixtures for streamed answers, a missing key, unsupported questions and destination mismatches. Force each execution limit independently with a simulated model and clock and verify no further calls begin.
- [ ] With configured credentials, ask “Are flights included?” Verify a real FAQ tool call, streamed reply explaining the exclusion of international flights and a matching source. Record provider errors separately from offline results.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
