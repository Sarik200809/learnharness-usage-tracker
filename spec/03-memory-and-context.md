# 03 · Memory and context

Two kinds of memory: what the **plugin** remembers between runs, and what the **coding
agents** remember between chat sessions.

## A. Plugin state (`ctx.dataDirectory` = `usage-tracker/data/`)

| File | Contents | Written by |
|---|---|---|
| `settings.json` | `{version:1, defaultRange, defaultMetric, defaultGroup, defaultBreakdown, showApiEquivalent, onlinePrices}` | `settings.set` |
| `prices.json` | `{version:1, overrides: {"provider:id": {input,output,cacheRead,cacheWrite}}, aliases: {"claude-code:opus": "anthropic:claude-opus-…" \| null}}`; a missing alias = bundled default | `prices.set` |
| `cache/online-prices-v1.json` | Last OpenRouter price list (`{version:1, fetchedAt, prices}`) | backend, daily |
| `cache/events-v1.json` | Persisted event cache (01 §6) | backend, throttled |

Rules:
- Every file has `version`. A file with a newer version than the code knows is **not
  rewritten**: the backend uses defaults and reports `readOnly: true`.
- Atomic writes: write `*.tmp` in the same folder, `fsync`, rename.
- Invalid values are rejected by the handler with a readable error; nothing half-saved.
- `cache/` is disposable: deleting it only costs one rebuild.
- Never write `data/usage.jsonl`, `data/agents/`, `data/tasks/` (host-reserved).
- Frontend keeps only UI state for the current mount (range, metric, hover). The last
  used range/metric is saved through `settings.set` so the page reopens the same way.

### In-memory
- Backend: event cache maps + dirty flags + `revision` counter. Freed on cleanup.
- Frontend: last `Report` for the mounted view; dropped on unmount.

## B. Agent memory: `state.md`

`../state.md` is the ledger every agent reads **first** and updates **last**. It is the
only place progress is recorded; chat history is not memory.

Format (keep it short, newest at the top of each section):

```markdown
# State
Updated: DD MMM YYYY HH:MM, by <model> in <harness>

## Now
- Slice: S3 Provider series — in progress (owner: Neon)
- Blockers: none

## Slices
| Id | Name | Status | Verified by | Notes |
|---|---|---|---|---|
| S0 | Scaffold | done | Carbon review 04 Dec | … |

## Decisions log
- 04 Dec 2026: D1–D4 (see 00-overview)

## Known issues / follow-ups
- …

## Handoff notes
- What the next agent should do first.
```

Status values: `todo`, `in progress`, `review`, `done`, `blocked`.
A slice is `done` only after its acceptance criteria are checked by someone who didn't
write it (05).

## C. Context loading order for an agent

1. `AGENTS.md` (rules, commands, layout).
2. `state.md` (where we are).
3. The spec file(s) named in the current slice in `08-milestones.md`.
4. Only then source files, and only the ones the slice owns.

Skip reading `docs/plugin-api/*.md` wholesale; grep it for the exact type you need.
