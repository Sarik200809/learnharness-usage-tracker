# State
Updated: 29 Dec 2026, by Claude Opus 5.6 in Claude Code

## Now
- **29 Dec 2026, v0.2.1, README for the catalog:** Browse shows the
  README, so screenshots and features now come first; manual install steps moved to
  `docs/install.md`. Browse reads the README pinned to a release's commit, so this shows there
  only once 0.2.1 is listed. `npm run check` passes.
- **29 Dec 2026, catalog:** 0.2.0 is listed; issue #1136 closed. The repo now has the
  `learnharness-plugin` topic. LearnHarness can list new releases of bound plugins hourly without
  an issue; whether Usage is bound is unknown, so check after the next release. The release
  steps in `docs/development.md` still describe the older ask-the-maintainer flow.
- **05 Dec 2026, v0.2.0:** OpenRouter billed cost (PR #1, merged). LearnHarness 0.8.0 added a
  community catalog (Settings → Community plugins → Browse) that already lists Usage 0.1.0.
  README now leads with installing from the catalog; `npm run release` publishes a release
  and prints the catalog entry. Catalog updates need the maintainer to list each release.
- **05 Dec 2026, branch `openrouter-billed-cost`:** OpenRouter calls use the provider-billed
  cost saved on chat messages, a per-model billed ratio scales the rest, and `openrouter:*`
  models take the live price before the app catalog. Section below. `npm run check` passes
  (145 tests, 119.1 KB). Reviewed by Gemini 4 Neon and GitHub Copilot (auto → GPT-6 Luna);
  all findings fixed. Not tried in the app yet.
- Code complete for S0–S9 plus live prices. `npm run check` passes (typecheck, 119 tests +
  3 extra time zones, build, size 113.3 KB / 150 KB).
- Cleanup 04 Dec 2026: personal data removed from docs and fixtures; old screenshots under
  `dev/screens/` deleted (paths mentioned below no longer exist); README screenshots are in
  `docs/screenshots/`, taken from the `showcase` fixture; developer guide in
  `docs/development.md`; release zip via `npm run package`; `dist/` is committed.
- Checked on a real data folder with `node dev/inspect.mjs all`: all four sources read,
  rebuild ~200 ms, report ~3 ms. (Real totals aren't recorded here: they're private.)
- **Live preview:** `node dev/serve.mjs --live` runs the real backend on the real data
  (read-only, plugin data in a temp dir) and `dev/preview.html?live=1` shows the real
  frontend on it. Hero/legend/totals match `inspect.mjs` for 30d and all.
- Reviews: all four triaged and fixed (Sonnet frontend, Carbon plan, Carbon backend,
  Seaglass chart/format), see below.
- Blockers: none. In-app check passed (maintainer, 04 Dec 2026, after the final-review fixes):
  live update after a turn, settings and Model prices, themes, disable/enable.

## Slices
| Id | Name | Status | Verified by | Notes |
|---|---|---|---|---|
| S0 | Scaffold and install | done | Opus (build, size), maintainer in-app | |
| S1 | Conversation tokens: hero + legend | done | Opus (live preview = inspect numbers) | |
| S2 | Range control + daily chart | done | Opus (live preview, DST tests in 4 TZs) | |
| S3 | Totals + tokens by type | done | Opus (live preview) | |
| S4 | Breakdown table | done | Opus (live preview, 600 px overflow check) | |
| S5 | Cost (API-equivalent) | done | Opus, Sonnet review | Snapshot prices checked against OpenRouter (Q2 closed) |
| S6 | All sources + filters | done | Opus (all 4 sources ok on real data) | |
| S7 | Live sync + persisted cache | done | backend tests (mock timers), maintainer in-app | |
| S8 | Settings page | done | Sonnet + Neon reviews, maintainer in-app | |
| S9 | Visual polish and themes | done | Opus (5 themes × 2 widths, 9 fixtures, live data) | `dev/screens/sweep/`, `dev/screens/interaction.webm` |
| S10 | Final acceptance | done | maintainer in-app (04 Dec 2026) | |

## Decisions log
- 04 Dec 2026: D1 LearnHarness only · D2 API-equivalent cost · D3 read jobs/plugin usage
  files read-only · D4 project lives in the plugins folder (maintainer).
- 04 Dec 2026: Metric toggle is Cost | Tokens; T3's Limits dropped; Sessions is a
  Breakdown tab (from Neon's design brief).
- 04 Dec 2026: Breakdown rows carry `turns` (session tab column "Turns").
- 05 Dec 2026: Provider-billed cost wins over any price; billed ratio needs 3 calls and is fitted
  over all time; OpenRouter models prefer live over catalog (user report: plugin $0.35 vs
  OpenRouter key $1.40 for DeepSeek V4.1 Flash).
- 04 Dec 2026: Side-chat answers and compaction summaries ARE counted (they are in
  `ChatRecord.turns`; checked in LH source). Docs and footnote corrected.

## Review triage (Sonnet 5.5 frontend review)
- Fixed: B1 focus lost on re-render (segmented controls now update in place; page
  restores focus by `data-focus-key` for tabs, legend, chart; verified in browser) ·
  S1 sources dialog closed on reload · S2 `$0.00` for unpriced series → `—` · S3
  "No activity" when only unpriced → "No priced usage in this range" · S4 Show all > 1000
  rows → clamped · S5 price drafts lost on another row's save · S6 abort listeners piling up.
- Nits fixed: legend listitem role, unpriced note in both metrics, prefs save flushed on
  leave, stale body dimmed on load error, settings status live region used, hero "·" wrap.
- Not done: `reload(true)` dead path, duplicated ResizeObserver render (harmless).

## Review triage (Gemini 4 Carbon plan review)
Reviewed an older plan; most "blockers" were already handled in code (plugin cost object,
`registerSettings(fn)`, missing folder = ok, README, ChatGPT merge, rangeStart = first
bucket, test glob). Real ones fixed:
- Extraction runs append to `chats/<id>.json` without moving `updatedAt` (seen on real
  data: file written 3.5 min after updatedAt). Session stamp now = updatedAt + chat file
  size/mtime; `activity-changed` and `compaction-changed` now trigger a refresh. Test added.
- Jobs: `kind: "plugin"` skipped (already in that plugin's usage.jsonl, was double-counted);
  zero-step jobs no longer flagged "bad". Test added.
- Menus anchor on the real button (Escape restores focus); chart takes focus on click
  (host blocks native Tab).
- API-equivalent off: "—" now explains the cost is hidden (tooltips, legend "Cost hidden",
  chart message, neutral hero note) instead of "No price for this model".
Rejected as process/nits: overnight run without Q1/Q2 answers (defaults documented),
1.5 s + 0.5 s debounce, hardcoded live counts.

## Review triage (Gemini 4 Carbon backend code review)
Fixed (tests added for each):
- Provider named `toString` / `__proto__` corrupted series and bucket values → own-key
  lookups, null-prototype bucket values.
- 24h range on a fall-back DST night: duplicate bucket + missing hour → hours measured
  from the real timestamp (tested in 4 time zones).
- Refresh kept stale byte offsets for a replaced plugin usage.jsonl, and a change marked
  during a running rebuild could be lost → invalidation applied after cache load, offsets
  cleared, epoch check makes joiners re-run.
- >8 historical keys gave the active series the grey "Other" colour → palette reuse.
- Plugin lines' host cost split now feeds "Cost by type"; `approxCost` means
  api-equivalent only (aggregate jobs stay in `approximateEvents`).
- Failed chat reads are no longer cached as empty; `side-chats-changed` handled.
- Perf: 5 s freshness window (any host event marks dirty), so toolbar clicks don't re-stat
  every file.
- `prices.set` validates alias sources; atomic-write temp names are unique; settings and
  price writes are serialized.
- usage.jsonl offsets computed from raw bytes (invalid UTF-8 can't shift them).
Rejected at the time: spec-drift nits (event payload `{hint}`, aliases in prices.json; the
spec was finally corrected in the 04 Dec final review), unused `cacheWrite1h` (kept: it's host data and cheap), flush-during-abort.

## Review triage (Seaglass Alpha frontend review: chart math + formatting)
No blockers; monotone curve, ticks, hover/keyboard and perf verified clean by it.
Fixed: non-finite values guarded in chart geometry · y-axis top tick = first step at or
above the peak (less empty headroom) · empty range draws one 0 tick, not $0–$0.04 ·
x-labels positioned under their own bucket · tooltip max-width fits narrow stages ·
USD `<$0.0001` threshold per spec, `$0.00999` → `$0.01`.
Skipped: >1000T tokens, NaN tokens → "0" (backend never sends NaN).

## Final verification (04 Dec 2026, Opus)
`npm run check` passed then (98 tests, 139.5 KB / 150 KB; see "Now" for current figures).
Live preview re-checked after all fixes; interaction video re-recorded.
No `data/` folder was written by any test or preview run. Preview server and browser
closed; `.playwright-cli/` and temp folders removed.

## README screenshots (04 Dec 2026, Opus)
- New `showcase` fixture (made-up, non-personal data) → `docs/screenshots/` (tokens/cost/hover dark,
  tokens light; 2× scale, plugin root only). Regenerate: `npm run preview`, `node dev/serve.mjs`,
  open `dev/preview.html?fixture=showcase&bare=1`.
- Fixed while doing it: `format.ts` had its own short provider label map, so breakdown rows said
  "google" while the legend said "Google". It now re-exports `providerLabel` from `providers.ts`.

## Theme check (04 Dec 2026, Opus)
- All 11 LearnHarness 0.7.0 presets copied into `dev/themes.ts` from the installed app bundle;
  its colour-to-CSS-variable mapping matches the app's exactly (checked in the bundle).
- On every non-default theme, no element in `.ut-root` shows a Default-theme fallback colour
  (computed-style scan of colour, background, border, fill, stroke): all chrome follows the theme.
- Series palette is fixed per mode (dark/light set, switched by the host's `html.light` class);
  LearnHarness has no chart-colour tokens. Contrast vs each preset's background: min 4.6:1
  (Frappé), 3:1 needed. Sheets: `dev/screens/sweep/all-themes-{1,2}.png`.
- NvChad Onedark's own muted text (#565c64) is dim; that is the theme's value, used as-is.

## Tokens-by-type colours (04 Dec 2026, Opus)
- Maintainer: the grey steps were hard to tell apart. Now four hues from palette slots 5–8 (input blue,
  cache read green, cache write amber, output pink); dark/light variants follow the theme mode.
  Maintainer: clear but ugly. Compared Nord, Tokyo Night, Catppuccin and an OKLCH set side by side;
  picked Tokyo Night (`--ut-t-*`, dark + light values). README screenshots retaken.
  Validator note: no 4-colour set passes all-pairs CVD; the legend text and tooltips carry
  identity, so colour is never the only signal.

## Live prices + settings sub-page (04 Dec 2026, Opus)
- The maintainer asked why prices are typed by hand. Now: override → LearnHarness catalog → **live
  OpenRouter prices** (public list, daily background GET, cached in data/cache, setting
  `onlinePrices`, default on) → bundled snapshot; same chain through the alias for subscription
  models. Real run: 350 priced models fetched; every model in the test data priced "live"; values match
  the snapshot exactly (so Q2 is answered: the Anthropic snapshot prices were right).
- Duplicate price rows fixed (chatgpt + openai-chatgpt merged; overrides follow the merge).
- Settings: main page = host rows + "Live prices" toggle + one "Model prices ›" row; prices
  live on a sub-page with read-only rates, source, "Update now", and a per-row Override editor.
  Screens: `dev/screens/settings/`.
- Build: esbuild whitespace+syntax minify (names kept): 111 KB (unminified would be 153 KB).
  Spec 00 N3 wording updated.
- Maintainer's answers: weeks start Monday (Q1 closed) · no shortcut (Q3 closed) · model detail
  popup not needed for now.
- Review: Gemini 4 Neon (Antigravity). All findings real; all fixed:
  blocker: a failed background download never told open pages → stuck on "Updating…" (now
  notifies on success and failure) · blocker: an old override saved under `openai-chatgpt:x`
  showed on the merged row but wasn't used for `chatgpt:x` turns (resolver now matches
  overrides per product) · stale reload could overwrite a newer answer or yank an open editor
  (generation fence; Cancel disabled while saving) · `""` prices parsed as $0 · override on an
  alias target was labelled "LearnHarness model list" · spinner needed `-webkit-appearance` ·
  "Update now" errors only reached screen readers; nav row said "pending" after a failure ·
  nits: "priced as gpt-6.1-sol · OpenAI" wording, tighter rate spacing, input contrast, focus
  keys on editor buttons, resync reaches settings, load() can't overwrite a fresher fetch.
  Tests added for each (112 pass).

## OpenRouter billed cost (05 Dec 2026, Opus)
- Cause of the report: one OpenRouter model is served by ~30 providers (deepseek-v4.1-flash:
  $0.05–0.45 input, $0.20–1.80 output per 1M); the app catalog showed the cheapest
  (discounted) one, and cache reads were priced 18× under OpenRouter's list.
- pi-ai stores OpenRouter's reported charge as `usage.cost.total` + `totalFromProvider: true`
  on the assistant message. Verified on a real OpenRouter chat (free model, $0 billed,
  flag saved) and that turn steps match messages by token counts (269/275 on real chats).
- Not yet verified: a paid model's billed total vs OpenRouter's Activity page.
- Review triage (all fixed, tests added): Copilot: FIFO could hand an aborted call's charge
  to a real one → ambiguous keys stay estimated; byType short when a billed amount couldn't
  be split → no split; ratio blown up by one odd call → median outlier filter + 0.1–10 clamp;
  footnote caveat for unpriced calls; "all" shown below 100%. Neon: overrides were cancelled
  by the ratio → overrides not fitted; fewer messages than steps let an old turn take a new
  charge → never matched; footnote showed in Tokens view, said "the rest is estimated" when
  all was billed, and warned about hidden subscriptions; billedShare ignored aggregate job
  calls; call minimum not re-checked after outliers; "all of calls" wording and a "no price"
  warning on fully billed rows.
- Preview: `api-priced` fixture now has an OpenRouter row (footnote + price-row note);
  checked dark, light (latte) and 380 px prices page.

## Known issues / follow-ups
- Check a paid OpenRouter model's billed total against OpenRouter's Activity page.
- Upstream idea: LearnHarness could keep the billed cost in `turns` too (and for extraction
  runs and jobs), so no join or ratio is needed.
- Q1/Q2/Q3 closed 04 Dec 2026 (Monday; snapshot verified against OpenRouter; no shortcut).
- Cosmetic: chart y-axis sometimes has generous headroom; >8 models reuse palette colours.
- Stretch: model detail dialog (maintainer: not needed for now).
- Playwright's own video recorder needs its ffmpeg build; the video was stitched from
  frames with system ffmpeg instead.

## Handoff notes
- Real data at plan time covered all four sources (sessions, extraction runs, jobs, a plugin usage file).
- Visual checks: `npm run preview` then `node dev/serve.mjs [--live]`, open
  `http://127.0.0.1:4317/dev/preview.html?fixture=…&theme=…&width=…` (add `live=1`).

## Final review (04 Dec 2026, Opus triage)
Reviewers: Gemini 4 Neon (Antigravity, deep review) and Hy4 Flash (OpenCode, consistency sweep),
both on a copy without `data/`. Hard rules, core math, DST, lifecycle, screenshots: clean.
Fixed:
- Privacy: last real counts (spec 08 S6) and a real model list (spec 01) removed; mock-ups and
  two format tests no longer reuse numbers from a real usage screenshot.
- Huge token counts / prices overflowed cost to Infinity (shown as "unpriced"): tokens capped at
  2^53, prices at $1M per 1M tokens (overrides, saved and fetched live prices).
- Settings: an update that arrived while an override editor was open is applied when it closes
  (banner could stick on "Updating…").
- "No price" titles on Day/Session rows and Cache savings explain hidden API-equivalent cost.
- Toolbar picks made before saved defaults load are no longer undone.
- Live-price cache written by a newer version is never overwritten; onUpdate fires after
  `fetching` clears.
- Jobs show "unavailable" when every real job fails (skipped plugin jobs no longer count).
- Rows for deleted chats say "Deleted session" and aren't clickable; "Show all" past 1,000
  rows shows a caption instead of a button that can't load more; footnote names every price source.
- `dist/README.md` links point up a level (work in a clone; the zip has no screenshots).
- Spec synced with the code (messages, events, files, settings page, open questions closed).
Follow-ups done the same day: author set to "Sarik"; token labels past 1000T grouped
("1,250T"); README URL filled in and dist/README links made absolute (see Release).

## Community catalog (05 Dec 2026, Opus)
- Feed: `https://learnharness.ai/community-plugins.json`, kept in the (private) LearnHarness
  website repo. Each release is pinned by version, tag, asset name and SHA-256; the app
  shows **Update** only after a new entry is listed, so every release needs the maintainer
  to add it (send `release/catalog-entry-<version>.json`).
- App rules (LearnHarness 0.8.0 `plugin-host.ts` `catalogAction`): Install only when no
  `usage-tracker/` folder exists; Update only for a disabled, unchanged catalog install from
  the same repository, then restart before enabling. Hand installs (zip, git clone, this dev
  checkout) get neither, hence the README's switch-over steps.
- 0.2.0 ZIP checked with the app's own `readCommunityPluginZip` + `parsePluginManifest` +
  `parseCommunityFeed` (one-off script, not in the repo).

## Release (04 Dec 2026, Opus)
- GitHub: https://github.com/Sarik200809/learnharness-usage-tracker, **public** since 04 Dec 2026
  (maintainer approved). Release `v0.1.0` published with `usage-tracker-0.1.0.zip`.
- README screenshots retaken from the `showcase` fixture (system Chromium, 2× scale):
  `docs/screenshots/`. Never from real data.
- `scripts/build.mjs` makes `dist/README.md` links absolute from `package.json` `repository`
  (images via raw.githubusercontent.com: they show once the repo is public).
- Commits use the GitHub noreply email (repo-local git config), not a personal address.
- README gallery rows pair screenshots of the same shape (a tall image stretches its whole row):
  settings shot at 600 px, Model prices at 800 px, narrow shot cropped to its top part.
