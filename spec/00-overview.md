# 00 · Overview

**Plugin:** Usage (`usage-tracker`) · LearnHarness community plugin · API v1
**Target app:** LearnHarness 0.7.0 (plugin API 1, SDK 1.0.0, from the authoring skill's `bundle.json`)
**Status:** built (04 Dec 2026). This is the original plan, kept for the reasoning behind
each decision. Where it and [`../docs/development.md`](../docs/development.md) disagree, the
guide and the code win. Progress lives in [`../state.md`](../state.md).

## What it is

A dashboard page inside LearnHarness that shows how much AI model usage LearnHarness
itself has caused: tokens, API-equivalent cost, sessions, by day, by provider and by model.
The look and behaviour copy T3 Code's Usage page (reference screenshot in
[06-ui-design](06-ui-design.md)), restyled to match LearnHarness's own design language
(mono chrome, flat dark surfaces, theme tokens).

## Who it's for

A learner using LearnHarness on a modest laptop, mostly with **subscription** models
(ChatGPT plan `chatgpt:` / `openai-chatgpt:`, Claude Code `claude-code:`), who wants to
see how hard they're using those subscriptions and what it would cost on the API.

## Decisions already made (4 Dec 2026, by the maintainer)

| # | Question | Decision |
|---|---|---|
| D1 | What usage? | **LearnHarness only.** No Claude Code/OpenCode/Codex/Antigravity log reading. |
| D2 | Cost for subscription models | **API-equivalent estimate**, always labelled as such. No price → `—`, never `$0`. |
| D3 | Non-public files (`data/jobs/*.json`, other plugins' `data/usage.jsonl`) | **Read them, read-only**, with strict shape checks. A source whose format doesn't match is skipped and shown as *unavailable*. |
| D4 | Where the project lives | **Inside the plugins folder:** `<plugins directory>/usage-tracker/` (build writes straight to `dist/`). |

## Use cases

1. **"How much did I study with AI this week?"** Open Usage from the sidebar → 7 days →
   see total processed tokens, session count, and the daily chart.
2. **"Which model am I leaning on?"** Breakdown → Model: share and tokens per model
   (`gpt-6.1-sol · chatgpt` vs `opus · claude-code`).
3. **"What would this cost without subscriptions?"** Switch metric to Cost: API-equivalent
   dollars per provider/model, plus cache savings.
4. **"Which session was the expensive one?"** Breakdown → Session: top sessions by tokens,
   click to open the session.
5. **"Is background work eating my quota?"** Group by Source: conversation turns vs graph
   extraction vs background jobs vs plugin calls.
6. **Live view:** while a lesson runs in another window, the page updates after each
   turn settles, without polling.

## Requirements

### Functional
- F1 Sidebar entry + app-wide action "Open usage" opens the plugin view.
- F2 Time range: Past 24h, 7 days, 30 days, 90 days, All time. Default 30 days.
- F3 Metric: Cost | Tokens. (T3's "Limits" tab is dropped: no plugin API for quotas. Sessions get a Breakdown tab instead; see 06.)
- F4 Group series by: Provider (default), Model, Source.
- F5 Filters: Source (All, Conversation, Extraction, Jobs, Plugins) and Session kind (All, Teaching, Practice). Clicking a legend row mutes/isolates that series.
- F6 Hero total, per-series legend with share, daily (hourly for 24h) chart, totals row,
  tokens-by-type bar, breakdown table (Model / Day / Session).
- F7 Cost uses per-call pricing. Resolution: user override → host catalog price → live
  OpenRouter price → bundled snapshot, then the same chain through the alias map for
  subscription models → unpriced. Every subscription figure says "API-equivalent".
- F8 Settings page: defaults (range, metric, group, breakdown), "show API-equivalent cost" and "Live
  prices" toggles, and a "Model prices" sub-page with per-model overrides.
- F9 Live refresh on host events; manual refresh button.

### Non-functional
- N1 **No model calls.** The plugin never spends tokens or money.
- N2 **Read-only on core data.** Writes only under `ctx.dataDirectory`.
- N3 Light: first paint of a cached report < 300 ms; full rebuild of the current data
  (a few sessions, a few hundred turns, a few dozen jobs) < 1 s on a 2-core laptop. No charting library; hand-written SVG.
  Bundle (main.js + backend.cjs) < 150 KB, whitespace/syntax-minified with names kept
  (04 Dec 2026: was "unminified"; live prices took that to 153 KB, minified is ~111 KB).
- N4 Works on all 11 LearnHarness themes, light and dark, through host CSS tokens.
- N5 Honest numbers: missing token fields stay unknown, never become 0; unpriced
  usage is counted and shown, never silently dropped.
- N6 Clean lifecycle: disable removes every view, listener and timer; restart keeps data.

## Constraints (from the LearnHarness skill)
- Type-only imports from `learnharness-plugin-api`; no private host imports, no React.
- Host owns the top bar/title/gear; the plugin mounts the body only.
- Build into `dist/` (never `dist/<id>/`), refuse symlinked `dist/` or `dist/data/`.
- Reserved under our data dir: `data/agents/`, `data/tasks/`, `data/usage.jsonl`.
- Product decisions belong to the maintainer: open questions are listed below, not guessed.

## Out of scope
- External coding-tool logs (D1). Provider quota/limit bars (no API). Exporting
  CSV (maybe later). Editing or deleting any usage record.

## Open questions (all closed 04 Dec 2026)
- Q1 Week start for "All time" weekly buckets → **Monday**.
- Q2 Bundled price snapshot for aliases → values checked against OpenRouter's live list; they match.
- Q3 Default keyboard shortcut for "Open usage" → **none** (unbound).

## Spec map
| File | Covers |
|---|---|
| [01-data-and-sync](01-data-and-sync.md) | Sources, normalized event model, pricing, caching, live refresh |
| [02-agent-and-tools](02-agent-and-tools.md) | Host APIs the plugin uses; which coding agents build it and how |
| [03-memory-and-context](03-memory-and-context.md) | Plugin persistent state + `state.md` ledger for agents |
| [04-commands-and-skills](04-commands-and-skills.md) | In-app actions/shortcuts, npm scripts, skills to load |
| [05-review-video](05-review-video.md) | Review gates, fresh reviewers, screenshot/video review |
| [06-ui-design](06-ui-design.md) | Design language, layout, components, colors, formatting |
| [07-architecture](07-architecture.md) | Files, modules, message contracts, lifecycle |
| [08-milestones](08-milestones.md) | Vertical slices with acceptance criteria |
