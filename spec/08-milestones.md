# 08 · Milestones (vertical slices)

Each slice goes from data to pixels and ends in something you can see or run. Within a
slice, the backend half and the frontend half may run in parallel **only** against the
frozen contract in `src/core/types.ts` (07 §5). A slice is `done` after the review gate
in 05. Progress: [`../state.md`](../state.md).

Common acceptance for every slice: `npm run check` passes (typecheck, tests, build, size);
no file written outside `usage-tracker/`; nothing new in the browser console.

---

### S0 · Scaffold and install
**Builds:** `package.json`, `tsconfig.json`, `scripts/*`, `manifest.json`, `.sdk/`,
backend `activate` with a `ping` handler, frontend `activate` with view `usage`
("Usage" heading + `ping` result), sidebar action `open-usage`, `dev/preview.html` skeleton.
**Accept:**
- `npm run build` creates `dist/{manifest.json,main.js,backend.cjs,styles.css}`; refuses
  a symlinked `dist/`.
- LearnHarness lists **Usage**, enabling shows a sidebar entry that opens the view.
- Disable removes the entry; re-enable works; no console errors.

### S1 · Conversation tokens: hero + legend
**Builds:** `core/types.ts` (contract frozen at S0 so tracks can start; changes only by the main thread), `core/tokens.ts`, `core/report.ts`
(totals + series only), conversation source, `EventStore` (memory only), `report`
handler; frontend `page.ts`, `hero`, `legend`, skeleton/empty/error states, `format.ts`
(tokens, counts, percent).
**Accept:**
- Report for range `all` equals a hand count from a fixture of 3 sessions (unit test),
  including `undefined` token fields not counted as 0 when all calls miss them.
- Real data, range `all`: total turns and sessions from `node dev/inspect.mjs all` match the page.
- Legend ranks providers by tokens; share sums to 100% ± 0.1.

### S2 · Range control + daily chart
**Builds:** `core/buckets.ts`, buckets in report, toolbar range/metric controls,
`chart.ts` (curve, axes, gridlines, hover, keyboard, sr table).
**Accept:**
- Unit tests: 24h → 24 hourly buckets; 7d/30d/90d → 7/30/90 local days ending today,
  correct across a DST change (test with `TZ=Europe/London` and `TZ=Asia/Kolkata`);
  all → daily ≤ 120 days, else weekly. Empty buckets present.
- Curve never dips below 0 (monotone); one-point data shows a dot.
- Hover and ←/→ show the same tooltip values as the report buckets; Esc clears.

### S3 · Totals + tokens by type
**Builds:** totals in report (processed, cached, uncached, cache write, output, reasoning);
`totals.ts`, `type-bar.ts`.
**Accept:** processed = cached + uncached + cache write + output for every fixture
(property test over random events); bar segments proportional; hidden when total = 0.

### S4 · Breakdown table
**Builds:** breakdown in report (model / day / session, top 50); `breakdown.ts`.
**Accept:** model rows sum to the hero total; day view newest first and covers the range;
session row click calls `ctx.app.openSession(id)`; titles are rendered as text (a title
`<img src=x onerror=alert(1)>` shows literally).

### S5 · Cost (API-equivalent)
**Builds:** `core/pricing.ts`, `backend/price-resolver.ts`, `aliases.default.json`,
`prices.snapshot.json` (values checked against official price pages, date recorded),
cost metric across hero/legend/chart/totals/breakdown, cache savings, `≈` + badge.
**Accept:**
- Unit tests: per-call cost formula; resolution order override → catalog → alias →
  snapshot → unpriced; unpriced never shows `$0`; aggregate job flagged approximate.
- Toggle "Show API-equivalent cost" off → subscription usage shows `—`/Subscription.

### S6 · All sources + filters
(The sources ended up in two files: `src/backend/sources/learning.ts` for the public API and
`sources/files.ts` for jobs and plugin files.)
**Builds:** extraction, jobs and plugin-usage sources,
`validate.ts`, source statuses, Source/Kind/Group menus, sources notice.
**Accept:**
- Real data, range `all`: every source present on disk shows as ok, and stage events ≤ 2 × extraction runs.
- Corrupt fixture files → skipped and counted, source `partial`; missing folder →
  `unavailable`; page still renders.
- Group by Source shows exactly the selected sources; Kind filter excludes plugin events.

### S7 · Live sync + persisted cache
**Builds:** event wiring, debounce, `usage-changed`, frontend forwarding to mounted pages,
`onResync`, persisted cache with versioning, refresh action.
**Accept:**
- Simulated `turn-settled` (test with fake ctx) → one `usage-changed` within 2 s for a
  burst of 10 events.
- No fetch when no page is mounted (spy test).
- Restart with cache: no `getSession` calls for unchanged sessions (spy test).
- Cache file with `version: 99` is ignored, not overwritten.

### S8 · Settings page
**Builds:** `settings.*`/`prices.*` handlers, `files.ts` atomic writes, `settings.ts` page.
**Accept:** defaults persist across restart; invalid price (negative, NaN) rejected
inline; override changes cost immediately on the page; settings with newer `version`
shown read-only.

### S9 · Visual polish and themes
**Builds:** preview fixtures + theme switcher complete, screenshots/video (05 §2–3),
fixes from visual review, palette re-check with dataviz validator.
**Accept:** reviewer signs off screenshots for 5 themes × 2 widths with no blocker;
nothing under 11px; no horizontal page scroll at 600px.

### S10 · Final acceptance
**Builds:** README (install, what's counted, pricing caveats), in-app verification (05 §4),
final fresh review (05 §5). Stretch: model detail dialog.
**Accept:** every F1–F9 / N1–N6 item has evidence in `state.md` (command output, screenshot
path or test name) plus the reviewer's name; N3 timings measured with `performance.now()` in
`dev/inspect.mjs` (rebuild) and the preview (first paint) and recorded.

---

## Execution plan for the first build (4–5 Dec 2026, overnight)

The maintainer asked for a built, tested, polished plugin. Order:
1. Main thread: S0 scaffold + freeze `core/types.ts`.
2. Parallel tracks against the contract:
   - **Backend track** (main thread, Claude Opus): S1/S2/S3/S4/S5/S6/S7/S8 backend halves + tests.
   - **Frontend track** (Antigravity Gemini 4 Neon): all frontend halves + preview harness.
   - **Extra tests** (OpenCode Hy4 Flash, free): only new files `tests/extra-*.test.ts`,
     edge cases from the spec. No real data in prompts.
3. Integrate slice by slice in S1 → S8 order, `npm run check` each time.
4. Reviews: Gemini 4 Carbon on backend/core, Claude Sonnet on frontend, a stealth OpenCode
   model as an extra code-only reviewer. Triage per 05 §1.
5. S9 visual review with screenshots + video; S10 in-app check (lifecycle only; no
   paid/model calls: the plugin makes none).
