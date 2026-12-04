# 07 · Architecture

## 1. Shape in one picture

```text
 LearnHarness server (Node)                        LearnHarness window (browser)
 ┌──────────────────────────────────────┐          ┌────────────────────────────────────┐
 │ backend/index.ts  (activate)         │  ctx.call │ frontend/main.ts (activate)        │
 │   handlers: report, settings.*,      │◀─────────│   registerView("usage")            │
 │             prices.*, refresh        │          │   registerAction open/refresh      │
 │   events.on(turn-settled, …) ──┐     │  emit    │   registerSettings                 │
 │                                ▼     │ ───────▶ │   onNotification("usage-changed")  │
 │ backend/store.ts  EventStore         │          │                                    │
 │   per-source caches + dirty flags    │          │ frontend/page.ts  (one per mount)  │
 │   persisted cache (data/cache/)      │          │   state: query, report, muted      │
 │      ▲                               │          │   components/* render pure DOM/SVG │
 │ backend/sources/*.ts  (read-only)    │          └────────────────────────────────────┘
 │   learning.ts (public API) ·         │
 │   files.ts (jobs, plugin usage)      │   core/*  (pure TS, no DOM, no fs)
 │ backend/price-resolver.ts            │   types · report · pricing · buckets ·
 │   override→catalog→live→snap→alias   │   tokens · providers · format · validate
 └──────────────────────────────────────┘   used by backend, frontend, tests, dev
```

**Why this split:** all file reading and math happens once, in Node, next to the data;
the browser gets a small finished `Report` (a few KB). The pure `core/` folder holds every
rule that decides a number, so it's unit-tested without LearnHarness, a browser or fs.

## 2. Files

```text
usage-tracker/                     ← = plugin id, inside <learning data>/plugins/
  AGENTS.md  state.md  README.md  LICENSE  .gitignore
  manifest.json                    source manifest, copied to dist/
  package.json  tsconfig.json
  scripts/build.mjs                esbuild → dist/ (refuses symlinked dist, dist/data)
  scripts/sdk.mjs                  copies skill types/ → .sdk/
  scripts/size-check.mjs           N3 budget
  scripts/package.mjs              release zip of dist/ into release/
  spec/                            this plan
  src/core/
    types.ts                       UsageEvent, ReportQuery, Report, Settings, PriceRow … (THE CONTRACT)
    providers.ts                   subscription providers, labels, pinned color slots
    tokens.ts                      sumCalls (host undefined rules), processed()
    pricing.ts                     callCost, eventCost, cacheSavings (given a resolved price)
    buckets.ts                     range → start/end, bucket list (local time, DST-safe)
    report.ts                      buildReport(events, query, priceOf, now, sessions) – pure
    format.ts                      tokens/usd/percent/count/date formatting
    validate.ts                    shape checks: job record, plugin usage line, settings, prices
  src/backend/
    index.ts                       activate(ctx): handlers, event wiring, cleanup
    store.ts                       EventStore
    sources/learning.ts            public API: ChatRecord.turns + extractions, sources.json → events
    sources/files.ts               non-public (D3): <data>/jobs/*.json, <data>/plugins/*/data/usage.jsonl
                                   and core-plugin-data/*/usage.jsonl → events (read-only, symlink-guarded)
    price-resolver.ts              builds priceOf(model) from overrides/catalog/live/snapshot/alias
    online-prices.ts               OpenRouter price list: daily background GET, saved copy
    files.ts                       readJson (safe), writeJsonAtomic, settings/prices io
    aliases.default.json           subscription model → API model
    prices.snapshot.json           dated USD/1M snapshot for alias targets (checked 04 Dec 2026)
  src/frontend/
    main.ts                        activate(ctx)
    api.ts                         typed wrappers around ctx.call
    page.ts                        page controller (state, fetch, render, cleanup)
    dom.ts                         tiny h() helper; text only via textContent
    text.ts                        shared UI strings (e.g. "no price" titles)
    components/                    toolbar, segmented, hero, legend, chart, totals,
                                   type-bar, breakdown, notices, states, chart-math
    settings.ts                    settings page
    styles.css                     all classes prefixed .ut-
  dev/
    preview.html  preview.ts       fake ctx + fixtures + theme switcher (05 §2)
    fixtures.ts  themes.ts
    inspect.mjs                    prints a Report from the real data dir, read-only (+ timings)
    serve.mjs                      static server for the preview; --live adds the real backend
  tests/                           node --test, *.test.ts (Node 26 strips types natively)
  dist/                            build output = installed plugin
  data/                            runtime state (03), never in dist
```

TypeScript with **erasable syntax only** (`erasableSyntaxOnly: true`: no enums, no
namespaces, no parameter properties) so Node runs tests and dev scripts directly.
esbuild bundles `src/frontend/main.ts` → `dist/main.js` (ESM, browser, es2022) and
`src/backend/index.ts` → `dist/backend.cjs` (CJS, node22, Node built-ins external).
No runtime dependencies. Dev deps: `esbuild@0.28.2`, `typescript@5.9.3`, `@types/node`,
`learnharness-plugin-api` (`file:.sdk`) and its peers for typecheck.

## 3. Messages (`ctx.handle` names)

| Name | Input | Output |
|---|---|---|
| `report` | `ReportQuery` | `Report` |
| `refresh` | `{}` | `{revision}` (marks everything dirty, rebuilds) |
| `settings.get` | `{}` | `Settings & {readOnly: boolean}` |
| `settings.set` | `Partial<Settings>` | `Settings` |
| `prices.get` | `{}` | `PricesPayload` (rows, snapshot date, live-price status) |
| `prices.set` | `{overrides?, aliases?}` | same as `prices.get` |
| `prices.refreshOnline` | `{}` | same as `prices.get`, after fetching OpenRouter now |

Notification: `usage-changed {hint}` (backend → frontend; `hint` is a counter the frontend
ignores). All inputs validated in
the backend; bad input → thrown `Error` with a readable message (host shows it).

## 4. Key behaviours

- **EventStore.** Map per source of `itemKey → {stamp, events[]}`. `getEvents()` refreshes
  only dirty/changed items, yields to the event loop between sessions (`await
  setImmediate`) so the server stays responsive. One rebuild at a time (a shared
  promise); concurrent `report` calls await it. `revision` increments when events change.
- **Persisted cache.** Loaded lazily on first `report`; items are still validated
  against current stamps (`updatedAt`, mtime/size) before use. Saved throttled (10 s) and
  on cleanup (best effort, never blocks disable for long).
- **Pricing** is resolved per distinct model per report (tiny map), not per call.
  The catalog is fetched at most once per 60 s, and on `subscriptions-changed`.
- **Time.** Backend uses Node local time for buckets; same machine as the window.
- **Frontend page.** One controller per mount, holding an `AbortController` tied to the
  mount signal. Every async result checks a generation counter before rendering (stale
  responses dropped). Host widgets get `{signal}`. `ResizeObserver` disconnects on abort.
  Notifications are handled by `main.ts`, which forwards to the currently mounted pages
  (a `Set`); no page mounted → nothing fetched.
- **Rendering.** Each component is `render(container, props)` replacing its own subtree;
  no virtual DOM. The chart re-renders on report change and resize only; hover moves a
  crosshair/tooltip without re-rendering paths.
- **Safety.** Text only through `textContent`; SVG built with `createElementNS`; no
  `innerHTML` with data. Model names and session titles are untrusted text.

## 5. Ownership (for parallel agents)

| Area | Owner | Others may |
|---|---|---|
| `src/core/types.ts` | main thread | propose changes in their report only |
| `src/core/*` (except format.ts), `src/backend/*`, `tests/*`, `dev/inspect.mjs` | backend track | read |
| `src/core/format.ts`, `src/frontend/*`, `dev/preview*`, `dev/fixtures.ts`, `dev/themes.ts` | frontend track | read |
| `scripts/*`, `package.json`, `manifest.json`, `tsconfig.json` | main thread | read |
| `spec/*`, `AGENTS.md`, `state.md` | main thread | read; append handoff notes to `state.md` only when asked |

## 6. Risks and how the design handles them

| Risk | Handling |
|---|---|
| Non-public job/plugin file formats change in an app update | Validators skip + source status `unavailable`; rest of the page still works |
| Big histories make `getSession` slow (images inside records) | Per-session cache keyed by `updatedAt`, persisted; yield between reads |
| Wrong prices | Every api-equivalent number has `≈` + badge; prices editable; snapshot dated |
| Event storms during a lesson | 1.5 s backend debounce, 0.5 s frontend debounce, only mounted pages fetch |
| Theme breakage | Only host tokens + palette with light overrides; preview reviews 5 themes |
| Disable/restart leaks | All listeners via `ctx.cleanup`/signals; S0 and S10 test disable/enable in-app |
