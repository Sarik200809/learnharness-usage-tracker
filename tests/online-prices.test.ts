// Live prices (OpenRouter list) and the resolver order. No network: fetch is always faked.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { OnlinePrices, normalizeId, onlineKey, parseOpenRouterModels } from "../src/backend/online-prices.ts";
import { makeResolver } from "../src/backend/price-resolver.ts";
import { DEFAULT_ALIASES } from "../src/backend/price-resolver.ts";
import { writeFileSync, mkdirSync } from "node:fs";
import { formatRate, originText, timeAgo } from "../src/frontend/settings.ts";

const LIST = {
	data: [
		{ id: "openai/gpt-6.1-sol", pricing: { prompt: "0.000002", completion: "0.00001", input_cache_read: "0.0000001", input_cache_write: "0.0000025" } },
		{ id: "openai/gpt-6.1-sol:batch", pricing: { prompt: "0.000001", completion: "0.000005" } },
		{ id: "anthropic/claude-opus-5.5", pricing: { prompt: "0.000004", completion: "0.00002", input_cache_read: "0.0000002", input_cache_write: "0.000005" } },
		{ id: "google/gemini-4-neon", pricing: { prompt: "0.000003", completion: "0.000015" } },
		{ id: "x-ai/grok-5", pricing: { prompt: "-1", completion: "-1" } },
		{ id: "meta-llama/free-thing", pricing: { prompt: "0", completion: "0" } },
		{ id: "no-slash", pricing: { prompt: "1", completion: "1" } },
	],
};

test("online: parses per-token strings into USD per 1M, skips variants, 'varies' and free", () => {
	const m = parseOpenRouterModels(LIST);
	assert.deepEqual(m.get("openai/gpt61sol"), { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 });
	assert.deepEqual(m.get("google/gemini4neon"), { input: 3, output: 15, cacheRead: 3, cacheWrite: 3 }, "missing cache prices fall back to input");
	assert.equal(m.size, 3);
	assert.throws(() => parseOpenRouterModels({ nope: 1 }), /format/);
	assert.throws(() => parseOpenRouterModels({ data: [] }), /no usable/);
});

test("online: LearnHarness ids map onto OpenRouter ids (dots vs dashes, vendors, openrouter:)", () => {
	assert.equal(normalizeId("claude-opus-5-5"), normalizeId("claude-opus-5.5"));
	assert.equal(onlineKey("anthropic:claude-opus-5-5"), "anthropic/claudeopus55");
	assert.equal(onlineKey("xai:grok-5"), "x-ai/grok5");
	assert.equal(onlineKey("openrouter:google/gemini-4-neon"), "google/gemini4neon");
	assert.equal(onlineKey("openrouter:bad"), null);
	assert.equal(onlineKey("bare"), null);
});

const okFetch = (body: unknown, count = { n: 0 }) => async () => { count.n++; return { ok: true, status: 200, text: async () => JSON.stringify(body) }; };

test("online: fetch saves a copy, restart reuses it, refresh waits a day", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	const file = path.join(dir, "cache", "online.json");
	let now = 1_000_000;
	const count = { n: 0 };
	let updates = 0;
	const a = new OnlinePrices({ file, signal: new AbortController().signal, fetch: okFetch(LIST, count), now: () => now, onUpdate: () => updates++ });
	await a.load();
	assert.equal(a.status().fetchedAt, null);
	await a.refresh();
	assert.equal(updates, 1);
	assert.deepEqual(a.lookup("anthropic:claude-opus-5-5"), { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 });
	assert.equal(JSON.parse(readFileSync(file, "utf8")).version, 1);

	const b = new OnlinePrices({ file, signal: new AbortController().signal, fetch: okFetch(LIST, count), now: () => now });
	await b.load();
	assert.equal(b.status().models, 3, "restart uses the saved copy");
	b.maybeRefresh();
	assert.equal(count.n, 1, "fresh copy: no fetch");
	now += 25 * 3600_000;
	b.maybeRefresh();
	await b.refresh(); // joins the background fetch
	assert.equal(count.n, 2, "a day later: one fetch");
	rmSync(dir, { recursive: true });
});

test("online: a failed fetch keeps the old copy, reports why, and waits an hour to retry", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	const file = path.join(dir, "online.json");
	let now = 5_000_000;
	let fail = false;
	let calls = 0;
	const fetch = async () => {
		calls++;
		if (fail) throw new TypeError("fetch failed");
		return { ok: true, status: 200, text: async () => JSON.stringify(LIST) };
	};
	const o = new OnlinePrices({ file, signal: new AbortController().signal, fetch, now: () => now });
	await o.load();
	await o.refresh();
	fail = true;
	now += 25 * 3600_000;
	await assert.rejects(o.refresh());
	assert.match(o.status().error ?? "", /Couldn't reach OpenRouter/);
	assert.ok(o.lookup("openai:gpt-6.1-sol"), "old copy still used");
	o.maybeRefresh();
	assert.equal(calls, 2, "no retry within the hour");
	now += 3600_000;
	fail = false;
	o.maybeRefresh();
	await o.refresh();
	assert.equal(o.status().error, null);
	rmSync(dir, { recursive: true });
});

test("online: HTTP errors and junk are reported, not thrown into reports", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	const o = new OnlinePrices({ file: path.join(dir, "x.json"), signal: new AbortController().signal, fetch: async () => ({ ok: false, status: 503, text: async () => "" }) });
	await o.load();
	await assert.rejects(o.refresh());
	assert.match(o.status().error ?? "", /HTTP 503/);
	const j = new OnlinePrices({ file: path.join(dir, "y.json"), signal: new AbortController().signal, fetch: async () => ({ ok: true, status: 200, text: async () => "<html>" }) });
	await assert.rejects(j.refresh());
	assert.match(j.status().error ?? "", /valid JSON/);
	rmSync(dir, { recursive: true });
});

test("resolver: override → catalog → live → bundled, for the model and through its alias", () => {
	const live = parseOpenRouterModels(LIST);
	const online = (m: string) => { const k = onlineKey(m); return k ? live.get(k) : undefined; };
	const catalog = [{ provider: "openai", id: "gpt-6.1-sol", cost: { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 } }];
	const r = makeResolver({ overrides: {}, aliases: DEFAULT_ALIASES, catalog, online });
	// Subscription → alias target; the catalog beats live for the target.
	assert.equal(r("chatgpt:gpt-6.1-sol").origin, "alias");
	assert.equal(r("chatgpt:gpt-6.1-sol").price?.input, 9);
	// Claude Code opus → anthropic:claude-opus-5-5, found live via the dot/dash match.
	const opus = r("claude-code:opus");
	assert.equal(opus.origin, "online");
	assert.equal(opus.via, "anthropic:claude-opus-5-5");
	assert.equal(opus.basis, "api-equivalent");
	// API model with a live price.
	assert.equal(r("google:gemini-4-neon").origin, "online");
	assert.equal(r("google:gemini-4-neon").basis, "api");
	// Live off: bundled copy.
	const off = makeResolver({ overrides: {}, aliases: DEFAULT_ALIASES, catalog: [] });
	assert.equal(off("claude-code:opus").origin, "snapshot");
	assert.equal(off("google:gemini-4-neon").origin, "none");
	// An override saved for the merged "chatgpt:" row also covers "openai-chatgpt:".
	const ov = makeResolver({ overrides: { "chatgpt:gpt-6.1-sol": { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } }, aliases: DEFAULT_ALIASES, catalog, online });
	assert.equal(ov("openai-chatgpt:gpt-6.1-sol").origin, "override");
	assert.equal(ov("openai-chatgpt:gpt-6.1-sol").basis, "api-equivalent");
});

test("online: empty-string prices are missing, not $0", () => {
	const m = parseOpenRouterModels({ data: [{ id: "a/b", pricing: { prompt: "0.000001", completion: "0.000002", input_cache_read: "", input_cache_write: " " } }] });
	assert.deepEqual(m.get("a/b"), { input: 1, output: 2, cacheRead: 1, cacheWrite: 1 });
});

test("online: a failed background fetch still tells listeners, so no page stays on 'Updating…'", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	let settled = 0;
	const o = new OnlinePrices({ file: path.join(dir, "x.json"), signal: new AbortController().signal, fetch: async () => { throw new TypeError("fetch failed"); }, onUpdate: () => settled++ });
	await o.load();
	o.maybeRefresh();
	assert.equal(o.status().fetching, true);
	await o.refresh().catch(() => {});
	assert.equal(o.status().fetching, false);
	assert.equal(settled, 1);
	rmSync(dir, { recursive: true });
});

test("online: corrupt or future-version saved copies are ignored", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	mkdirSync(dir, { recursive: true });
	const bad = path.join(dir, "bad.json");
	writeFileSync(bad, "{ nope");
	const a = new OnlinePrices({ file: bad, signal: new AbortController().signal, fetch: async () => { throw new Error("x"); } });
	await a.load();
	assert.equal(a.status().fetchedAt, null);
	const future = path.join(dir, "future.json");
	writeFileSync(future, JSON.stringify({ version: 2, fetchedAt: 1, prices: { "a/b": { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } } }));
	const b = new OnlinePrices({ file: future, signal: new AbortController().signal });
	await b.load();
	assert.equal(b.status().models, 0);
	rmSync(dir, { recursive: true });
});

test("resolver: an override under the other ChatGPT route prices the merged model too", () => {
	const p = { input: 7, output: 7, cacheRead: 7, cacheWrite: 7 };
	const r = makeResolver({ overrides: { "openai-chatgpt:gpt-6.1-sol": p }, aliases: DEFAULT_ALIASES, catalog: [] });
	assert.equal(r("chatgpt:gpt-6.1-sol").origin, "override");
	assert.deepEqual(r("chatgpt:gpt-6.1-sol").price, p);
	assert.deepEqual(r("openai-chatgpt:gpt-6.1-sol").price, p, "both routes priced the same");
});

test("resolver: an override on the alias target shows as an override, not the model list", () => {
	const p = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 };
	const r = makeResolver({ overrides: { "anthropic:claude-opus-5-5": p }, aliases: DEFAULT_ALIASES, catalog: [] });
	const opus = r("claude-code:opus");
	assert.equal(opus.origin, "override");
	assert.equal(opus.via, "anthropic:claude-opus-5-5");
	assert.equal(opus.basis, "api-equivalent");
});

test("settings helpers: rates, ages and source wording", () => {
	assert.equal(formatRate(2), "$2.00");
	assert.equal(formatRate(0.125), "$0.125");
	assert.equal(formatRate(0.0375), "$0.0375");
	assert.equal(formatRate(0.01), "$0.01");
	const now = 10_000_000;
	assert.equal(timeAgo(now - 20_000, now), "just now");
	assert.equal(timeAgo(now - 5 * 60_000, now), "5 min ago");
	assert.equal(timeAgo(now - 3 * 3600_000, now), "3 h ago");
	assert.equal(timeAgo(now - 3 * 86_400_000, now), "3 days ago");
	const online = { enabled: true, source: "OpenRouter", fetchedAt: now, models: 1, error: null, fetching: false };
	const row = (origin: string, via?: string) => ({ model: "claude-code:opus", label: "opus", tokens: 1, override: null, alias: null, resolved: { price: null, basis: null, origin, via } }) as never;
	assert.equal(originText(row("online", "anthropic:claude-opus-5-5"), online, "04 Dec 2026"), "OpenRouter, live, priced as claude-opus-5-5 · Anthropic");
	assert.equal(originText(row("snapshot", "openai:gpt-6.1-sol"), online, "04 Dec 2026"), "Bundled prices, 04 Dec 2026, priced as gpt-6.1-sol · OpenAI");
	assert.equal(originText(row("none"), online, "04 Dec 2026"), "No price found");
});

test("online: a newer-version saved file is never overwritten; onUpdate sees fetching false", async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "ut-online-"));
	const file = path.join(dir, "online.json");
	const newer = JSON.stringify({ version: 2, fetchedAt: 1, prices: {} });
	writeFileSync(file, newer);
	let fetchingAtUpdate: boolean | null = null;
	const o: OnlinePrices = new OnlinePrices({ file, signal: new AbortController().signal, fetch: okFetch(LIST), now: () => 5_000_000, onUpdate: () => { fetchingAtUpdate = o.status().fetching; } });
	await o.load();
	await o.refresh();
	assert.equal(readFileSync(file, "utf8"), newer);
	assert.ok(o.lookup("anthropic:claude-opus-5-5"), "fetched prices are still used in memory");
	assert.equal(fetchingAtUpdate, false);
	rmSync(dir, { recursive: true, force: true });
});
