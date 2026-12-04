# 02 · Agent and tools

Two meanings, both covered: (A) the LearnHarness APIs this plugin uses and does **not**
use, and (B) the coding agents that build it and the tools they work with.

## A. Host APIs

### Used
| API | Side | Why |
|---|---|---|
| `ctx.learning.listSessions()`, `getSession(id)`, `readGraphFile("sources.json")`, `directory` | backend | Read usage records (01 §1) |
| `ctx.inference.catalog()` | backend | Prices only. **No `stream`/`complete` calls, ever** (N1) |
| `ctx.handle(name, fn)` | backend | `report`, `refresh`, `settings.get`, `settings.set`, `prices.get`, `prices.set`, `prices.refreshOnline` (07 §3) |
| `ctx.events.on` / `emit` | backend | Live sync (01 §7) |
| `ctx.dataDirectory`, `ctx.signal`, `ctx.cleanup` | both | Own storage and lifecycle |
| `ctx.registerView`, `registerAction`, `placeAction` | frontend | The page, sidebar entry, top-bar Refresh |
| `ctx.registerSettings` | frontend | Settings page (custom mount + `mountSettingsRows`) |
| `ctx.ui.mountButton`, `mountBadge`, `openMenu`, `openDialog` | frontend | Header controls, dropdowns and the sources dialog, host-styled |
| `ctx.call`, `onNotification`, `onResync` | frontend | Fetch reports, live refresh |
| `ctx.app.openSession(id)`, `openView` | frontend | Breakdown → Session row opens the session |

### Not used (on purpose)
`registerInstructions`, `registerTools`, `agents`, `workers`, question/problem types,
submission interceptors, surfaces. The plugin adds nothing to teaching sessions and
makes no model calls. A future idea (not planned): a read-only `usage_summary` tool for
the teacher, which would need the maintainer's approval because it changes prompts.

## B. Coding agents that build it

Any coding agent can work on it. Reviews use a model from a different family than the
author's. Never put real learning data into prompts for models whose provider keeps or
trains on prompts. The table records who built the first version.

| Job | Who | Notes |
|---|---|---|
| Plan, specs, final decisions, final review | Main thread (Claude Opus 5.5) | Owns `state.md` |
| Design brief, frontend view, chart | Antigravity **Gemini 4 Neon** (high) | Builds against the `Report` contract with fixtures |
| Backend, core math, tests | Main thread or Claude Sonnet 5.5 | Pure modules first, tested with `node --test` |
| Independent review of Claude-written code | Gemini 4 Carbon | Different family |
| Independent review of Gemini-written code | Claude Sonnet 5.5 | Different family |
| Sweeps, simple edits | `opencode/hy4-flash-free` | No private data in prompts |

Parallel work is allowed only where file ownership doesn't overlap (07 §Ownership).
Every delegate brief includes: the slice id, the spec files to read, files it owns,
acceptance criteria from 08, and "update nothing outside your files; report back".

### Tools agents use
- `node --test` for unit tests (no test framework dependency).
- `tsc --noEmit` against the bundled SDK types (`.sdk/` copied from the skill's `types/`).
- `esbuild` for bundling (same version as official plugins: 0.28.2).
- `npm run preview` → static fixture page `dev/preview.html` for visual checks without
  restarting LearnHarness (05).
- `playwright-cli` skill (screenshots, video) for visual review.
- The LearnHarness authoring skill (`SKILL.md`, `docs/`), from Settings → Community
  plugins → Download authoring skill.
