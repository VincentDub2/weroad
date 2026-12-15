# 27 — Show the current search and three editable questions in chat

**Status:** ready-for-agent

**Blocked by:** None

When travelers open chat, show which criteria the assistant already knows and give them three examples of what they can ask. Keep this local to the [trip assistant](../../../src/components/trip-assistant.tsx).

## Example

A traveler selects Nature, two travelers and a maximum budget of €1,000 per person.

**Your search** · Prefers nature · 2 travelers · Up to €1,000 per person

- Which trips offer the best scenery for up to €1,000 per person?
- Could you find a hike for the two of us?
- Which trips combine time outdoors with a chance to relax?

## Acceptance criteria

- [x] Use the existing shadcn Badge to summarize the current search. Include the search text, mood preference, dates, party size, budget and required activities when set. Skip empty values, implicit defaults and the simulation reference date.
- [x] Show exactly three distinct questions in the empty chat using shadcn Buttons. Hide the suggestions after the first message. New chat uses the current search.
- [x] Keep a small pool of questions for each mood (Nature, Culture, Relaxation, History and Party) plus a general pool for Any mood. Each question should read naturally on its own. Add a short phrase for a relevant criterion where it fits.
- [x] Preserve the meaning of the filters in both badges and questions. Distinguish a preference from a requirement, a per-person limit from a group total, and a travel window from departure dates.
- [x] Pick three questions at random once when the empty chat opens. Keep their wording and order stable while the traveler types or edits a draft. Reflect changed filters when they return from search.
- [x] Clicking or using the keyboard to select a question fills and focuses the existing input for editing. Only Send or Enter in the input submits it. Opening chat preserves any existing draft.
- [x] Keep the input in place as availability loads on desktop and mobile, as in [ticket 24](24-chat-loading-state.md). Let long questions wrap and keep the suggestions inactive while chat is unavailable.

## Verification

Check a blank search, Nature alone, and Nature with two travelers and each budget scope. Confirm that editing a suggestion keeps the other choices stable and sends only the edited text on submission. Reopen chat after changing the filters and check that the badges and questions match.

## Comments

Use `session.filters` and the existing draft setter. A few complete questions per mood with optional phrases are enough. Keep results, intent classification, priority rules and LLM calls out of suggestion generation.

### Verification on 15 December 2026

All 142 unit tests and 16 desktop and mobile browser checks passed. The browser checks covered selecting and editing a suggestion, preserving the draft when changing budget scope, sending only the edited question and starting a new chat. The input stayed in place while availability loaded. The production build, lint and type checking passed.

A separate visual check at widths of 1280, 390 and 320 px confirmed that the page fits the viewport. On short screens the questions scroll above the input. Long search labels are truncated within their badges.
