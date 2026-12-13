<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project requirements

Whenever you're unsure about the project requirements, consult the [original hiring brief](docs/project-requirements.md) before making an implementation decision.

## Agent skills

Find project skills in [`.agents/skills/`](.agents/skills/) and their sources in [`skills-lock.json`](skills-lock.json). The [AI workflow log](ai-logs/README.md) records how we set up the skills and used them to plan trip search.

### Issue tracker

Store specs and tickets in local Markdown under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels in each ticket’s `Status:` field. See `docs/agents/triage-labels.md`.

### Domain docs

This project has one domain context. Use `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
