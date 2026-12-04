# 05 · Review and video

How work is checked. Nothing is `done` until someone who didn't write it has checked the
acceptance criteria (08) and the visuals.

## 1. Review gates per slice

1. **Self-check by the author:** `npm run check` passes; acceptance criteria ticked in the
   report with evidence (command output, screenshot path).
2. **Fresh reviewer, different model family**: Gemini reviews Claude's code, Claude
   reviews Gemini's. Brief = slice id + spec files + changed files + acceptance criteria.
   The reviewer gets **no** author reasoning, only the artifacts.
3. **Optional extra reviewer:** a free OpenCode model (Hy4 Flash, or a stealth model:
   Tidepool/Seaglass Alpha) for a second look. Models whose provider keeps prompts get code only,
   never real learning data or personal paths.
4. **Main thread triage** (below), fix, re-run `npm run check`, update `state.md`.

### Triage: reviewers nitpick
Every finding is sorted into one of:

| Class | Meaning | Action |
|---|---|---|
| **Blocker** | Wrong number, crash, data write outside `data/`, lifecycle leak, spec violation, broken on a theme | Fix now, re-review that part |
| **Should** | Real but small (a11y gap, edge case, perf) | Fix if verified by reproducing it; else log in `state.md` follow-ups |
| **Nit** | Style, naming, "could be cleaner", speculative | Ignore unless trivial. Don't loop on nits |

A finding is only real if the reviewer points at a concrete input/state that goes wrong,
or the main thread can reproduce it. "Might be an issue" without a scenario = Nit.
Don't let a reviewer redesign the architecture mid-slice; architecture concerns go to
`state.md` for an explicit decision.

## 2. Visual review (screenshots)

`dev/preview.html` renders the real frontend view code with fixture `Report`s and a fake
`ctx` (no LearnHarness needed). It has a theme switcher that sets the host CSS variables of all 11 LearnHarness presets
(`dev/themes.ts`); the review set is:
**Default** (dark), **Catppuccin Latte** (light), **Gruvbox Dark**, **Pastel** (light, low
contrast) and **Catppuccin Frappé** (lightest dark surface), plus fixture switcher:

| Fixture | Shows |
|---|---|
| `two-subscriptions` | Subscription-only usage (2 providers, 160 turns) |
| `many-series` | 9 providers (palette overflow → Other) |
| `api-priced` | Real API models with catalog prices, mixed with unpriced |
| `empty` | No usage ever |
| `empty-range` | Usage exists, none in range |
| `one-point` | Single bucket with data |
| `partial-sources` | Jobs unavailable, plugin usage partial |
| `huge` | 90 days × 8 series, large numbers (B/T), long model names |

Screenshots via the `playwright-cli` skill at widths **1100** and **600**, for every
theme × the first three fixtures, plus each state fixture in Default. Saved to
`dev/screens/<fixture>-<theme>-<width>.png` (git-ignored). The reviewer compares against
the layout in 06 §2 and checks: alignment, no overflow, no clipped labels,
readable series colors on light themes, tooltip stays inside the plot, nothing smaller
than 11px.

## 3. Video

Short screen recording (≈ 20 s, `playwright-cli` video or T3 preview recording) of the
preview page: hover across the chart, keyboard ←/→ through buckets, switch range
24h → 90d, switch metric, toggle a legend row, switch breakdown tabs, open a menu.
Saved to `dev/screens/interaction.webm`. Purpose: catch flicker, layout jumps on
refresh/dim, tooltip jitter, focus rings.

## 4. In-app verification (real LearnHarness)

Done once per milestone that touches lifecycle (S0, S8, S10), because the preview can't
prove host integration:
1. `npm run build`; LearnHarness → Settings → Community plugins → Refresh → enable Usage.
2. Open from sidebar; numbers match `node dev/inspect.mjs` (a CLI that prints the same
   report from the real data dir, read-only).
3. Run one teaching turn (only if the maintainer is present: it uses their subscription) or wait for
   a natural one; page updates within ~2 s without manual refresh.
4. Disable plugin → view and sidebar entry gone, no errors in the devtools console.
   Re-enable → works. Restart app → cache reused (fast first paint).
5. Switch through 3 themes in Settings → Appearance; page follows live.

## 5. Final acceptance (before calling v1 done)
A fresh reviewer (not involved in any slice) reads `00-overview.md` requirements F1–F9 and
N1–N6, and checks each against the running plugin/preview with evidence, plus an
architecture review against `07-architecture.md` ("is anything here unnecessary or
fragile?"). Results go to `state.md`.
