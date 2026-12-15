# 33 — Render Markdown in trip assistant replies

**Status:** ready-for-agent

**Blocked by:** None

Travelers should be able to scan a reply for prices, dates and trade-offs without seeing Markdown punctuation. Today the [trip assistant](../../../src/components/trip-assistant.tsx) displays each section of the answer as plain text.

## Example

Given this assistant reply, show a heading, two bullets and bold prices.

```markdown
### Two ways to adjust your search

- Keep your dates and raise the budget by **€80 per person**.
- Leave a week later and stay within **€1,000 per person**.
```

## Acceptance criteria

- [x] Render paragraphs, headings, bold, italics, numbered lists and bullet lists in assistant replies. Use readable spacing and visible list markers on desktop and mobile. Keep traveler messages and chat status text literal.
- [x] Show text as it streams, including when a Markdown delimiter arrives across chunks. An interrupted reply stays readable. Reloading a saved conversation preserves the formatting.
- [x] Keep inline trip cards in their original positions and FAQ source links intact. Render the text segments returned by [answerParts](../../../src/lib/agent/chat-events.ts) after splitting at card offsets. Keep internal references out of the conversation.
- [x] Treat generated Markdown as untrusted text. Disable raw HTML and remote images. Keep linked destinations under application control through the existing trip cards and FAQ sources.
- [x] Preserve the assistant label and announce the completed reply once without reading formatting markers aloud. Long content wraps without pushing the input or navigation offscreen.

## Verification

Use the [browser checks](../../../scripts/check-demo.mjs) to stream a formatted reply with a trip card between two paragraphs and an FAQ source. Verify semantic markup, card order and source links before and after reload. Cover a split bold marker, a stopped reply, literal Markdown in a traveler message and unsafe HTML or link input.

## Comments

Keep the change in the chat UI. Use a small React Markdown renderer and preserve the original answer string for storage, card offsets and conversation history. Leave the agent prompt, streaming protocol and search behavior unchanged.

### Verification on 15 December 2026

The original browser check failed to find a heading in a streamed reply. With the renderer in place, Playwright verified the heading before the stream finished, a bold price split across chunks, both list types, emphasis, card position and the FAQ link. The checks also covered reload, stopping a reply, unsafe markup, literal traveler text, wrapping and the text in the live region. Spoken output was not tested with a screen reader.

Lint, type checking, the production build, 154 unit tests and 18 desktop and mobile checks passed on the base that includes ticket 32.
