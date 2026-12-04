# AGENTS.md · Usage (`usage-tracker`) LearnHarness plugin

A LearnHarness community plugin: a usage dashboard for LearnHarness's own model usage.
When this folder sits in the LearnHarness plugins directory, `dist/` is what the app loads.

## Read first
1. This file.
2. [`state.md`](state.md): where the work is, decisions, follow-ups. Update it **last**,
   before you stop.
3. [`docs/development.md`](docs/development.md): architecture, messages, data sources,
   pricing, caching, UI rules, preview and release steps.
4. The full plan in [`spec/`](spec/00-overview.md) (index in `00-overview.md`, slices and
   acceptance criteria in `08-milestones.md`) when you need the reasoning behind a rule.
5. For plugin API details, the LearnHarness authoring skill (**Settings → Community plugins →
   Download authoring skill**): its `SKILL.md`, then grep `docs/plugin-api/*.md` for exact
   types instead of reading it all.

## Hard rules
- **Never call models.** No `ctx.inference.stream/complete`, agents or workers. `catalog()` only.
- **Read-only on LearnHarness data.** Write only under `data/` (via `ctx.dataDirectory`)
  and never `data/usage.jsonl`, `data/agents/`, `data/tasks/`.
- The only network request is OpenRouter's public model list (live prices). Don't add others.
- Type-only imports from `learnharness-plugin-api`. No private host imports, no React,
  no runtime dependencies. No `innerHTML` with data.
- TypeScript **erasable syntax only** (no enums/namespaces/parameter properties).
- `src/core/types.ts` is the backend/frontend contract: change it deliberately and update
  every user (backend, frontend, `dev/`, tests).
- All CSS classes start with `.ut-`; colors only from host tokens or the `--ut-*` variables.
- **No personal data in the repo.** Fixtures, tests and screenshots use made-up data only.
  A user's real learning data is private: never paste it into prompts or commit it.
- Don't commit, push or restart LearnHarness unless the user asks.

## Commands
| | |
|---|---|
| `npm run sdk -- "<skill>/types"` then `npm install` | one-off setup |
| `npm run check` | typecheck + tests + build + size budget. Must pass before you report |
| `npm test` | unit tests |
| `npm run build` | bundle to `dist/` |
| `npm run preview` + `npm run serve` | fixture page at `127.0.0.1:4317/dev/preview.html?fixture=…&theme=…&width=…` |
| `node dev/serve.mjs --live` + `?live=1` | same page on the real backend and real data (read-only) |
| `node dev/inspect.mjs [range] [metric]` | print the report from the real data dir, read-only |
| `npm run package` | release zip in `release/` |

`inspect.mjs` and `--live` read `~/.config/LearnHarness/data` unless `LH_DATA` is set. Their
output is the user's real usage: use it to check numbers, never copy it into files or prompts.

After a build, LearnHarness needs a **restart** to load changed code (no hot reload).
`dist/` is committed (a plain clone installs without building): rebuild it with any `src/`
change.

## Layout
`src/core` pure logic (tested) · `src/backend` Node, file reading, handlers ·
`src/frontend` DOM/SVG view · `dev/` preview, fake data, inspect · `tests/` · `docs/` guide
and screenshots · `spec/` plan and decisions · `scripts/` build tooling.

## Done means
`npm run check` passes; the change is checked in the preview (a dark and a light theme, and
a narrow width for layout changes); `docs/development.md` and the matching `spec/` file are
updated if behavior, messages or data files changed; `state.md` is updated (status, who
verified, follow-ups).
