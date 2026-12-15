# 36 — Switch Qwen models in the chat header

**Status:** ready-for-agent

**Blocked by:** None. Keep ticket 35’s keyword search in a separate PR.

A reviewer can compare the two benchmarked models during the demo by switching models between turns in the same conversation.

| Chat label | Gateway model |
|---|---|
| Qwen4 Max (default) | `alibaba/qwen4-max` |
| Qwen4 35B A3B | `alibaba/qwen4-35b-a3b` |

## Acceptance criteria

- [x] Add a compact shadcn Select with an accessible “Chat model” label to the chat header. Show the selected model and only the two options above. Keep Back to search and New chat usable on mobile and desktop.
- [x] Start with Qwen4 Max. Changing the selection affects the next message and sends nothing by itself. Disable the selector while a reply is streaming. Preserve the selection when returning from the search page within the same session.
- [x] Keep the existing conversation ID, checkpoints, summaries, visible messages, cards, citations, draft and search filters when switching in either direction. A follow-up about a previously displayed trip must still work.
- [x] Validate the model on the server for every chat POST. Omission defaults to Max. Reject unknown IDs, empty strings, null and non-string values with HTTP 400 before opening a thread or calling the gateway. Never forward arbitrary client model names.
- [x] Use the validated model for all generations in that turn, including summarization. Keep the existing agent, prompt, tools, retrieval, availability checks, presentation protocol and memory implementation unchanged. Preserve independent benchmark and judge configuration.
- [x] When Langfuse is enabled, record the effective gateway model ID on the turn trace even with content capture off. Generation observations must agree with the trace. Consecutive turns with different models must retain the same Langfuse session ID.

## Verification

- [x] Cover the default, both allowed models and invalid requests in route tests. Verify rejected requests make no provider call and leave memory untouched.
- [x] Exercise Max → 35B → Max in the same chat with a trip recommendation and follow-up. Check the outgoing model on each turn, retained context, streamed replies and Langfuse metadata. Include a forced summary and content capture off.
- [x] Check keyboard access and header layout at desktop and mobile widths. Update the demo instructions with the default and how to switch.

## Comments

Keep the selection per conversation in the UI and pass it with the existing chat request. Reuse the gateway and tracing paths. No parallel answers, automatic retries with a different model or new comparison infrastructure.

Implemented and verified on 15 December 2026. A new chat defaults to Max. The selected model lives in the existing tab snapshot, and the server allows only the two listed gateway IDs. The benchmark and judge keep their own configuration.

In the local checkout with ticket 35, a live Max → 35B → Max conversation showed the €879 January Bali card, recalled its price and then recalled 20 January 2027. All three Langfuse traces shared a session ID. The root model metadata matched every generation with content capture off. Separate route tests forced a summary after a switch with content capture both on and off.

The isolated selector change on `main` passed lint, type checking, 156 tests, 40 offline trials, the production build and 18 browser checks. The browser checks covered keyboard selection, drafts, cards, citations, refresh and disabling the selector during a reply. Header layout was also checked at 320, 390, 768 and 1280 pixels. See the [demo steps](../../../docs/demo-checks.md#switch-models-in-one-conversation).
