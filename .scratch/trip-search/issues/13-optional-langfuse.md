# 13: Trace agent turns when Langfuse is configured

**What to build:** Let developers inspect a conversation in Langfuse while keeping every search and chat feature usable with tracing disabled.

**Blocked by:** [05 Refine the current search through streaming chat](05-chat-refinements.md)

**Status:** ready-for-agent

Priority: High

Target: Day 4

## Acceptance criteria

- [ ] With tracing configured, group turns by session and capture tool calls, latency, model and token usage. Report cost when available. Keep secrets and sensitive traveler data out of traces.
- [ ] Verify the same search and follow-up with tracing absent and with a simulated export failure. Neither case blocks, changes or duplicates search updates.
- [ ] Make the trace link available to the developer panel when present. Document optional setup and verify the local agent runs without Langfuse.

[Back to the V1 plan](../spec.md#implementation-tickets)

## Comments
