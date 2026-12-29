# Changelog

## 0.2.1 (29 Dec 2026)

- New README, shown in **Settings → Community plugins → Browse**: screenshots and features come
  first, with shorter install steps. Installing by hand is now in `docs/install.md`.
- No changes to the plugin itself.

## 0.2.0 (05 Dec 2026)

- **OpenRouter costs match your bill.** OpenRouter serves one model through many providers
  at different prices, so a single listed price could be far off (one user saw $0.35 in the
  plugin against $1.40 on their key). LearnHarness saves the charge OpenRouter reports for
  each call, and the plugin now uses it. A free model's $0 counts as $0.
- OpenRouter calls without a saved charge (graph extraction, background jobs, older chats)
  are estimated at the rate your billed calls of the same model came out to.
- OpenRouter models use OpenRouter's live price before the price list shipped with the app.
- The footnote says how much of the cost was billed and how much is estimated; Model prices
  shows the share of each model's calls that were billed.
- Install and update from **Settings → Community plugins → Browse** (LearnHarness 0.8.0+).

## 0.1.0 (04 Dec 2026)

- First release: tokens, sessions and API-equivalent cost by day, provider, model and
  session, from conversations, graph extraction, background jobs and other plugins.
