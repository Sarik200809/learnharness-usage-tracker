// Provider-billed costs (OpenRouter): reading them from chat messages, cost math, fitted
// ratios, live-price order and the report totals. Made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { billedCosts, conversationEvents } from "../src/backend/sources/learning.ts";
import { billedRatios, eventCost, MIN_BILLED_CALLS, withBilledRatios } from "../src/core/pricing.ts";
import { makeResolver } from "../src/backend/price-resolver.ts";
import { buildReport } from "../src/core/report.ts";
import { DEFAULT_SETTINGS } from "../src/core/validate.ts";
import { EventStore, type LearningLike } from "../src/backend/store.ts";
import type { Price, ReportQuery, ResolvedPrice, UsageEvent } from "../src/core/types.ts";

const OR = "openrouter:vendor/fast-model";
const step = (input: number, output: number, cacheRead = 0) => ({ inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead, cacheWriteTokens: 0, reasoningTokens: 0 });
const msg = (input: number, output: number, total: number, extra: Record<string, unknown> = {}, cacheRead = 0) => ({
	role: "assistant", provider: "openrouter", model: "vendor/fast-model", id: `m${input}`,
	usage: { input, output, cacheRead, cacheWrite: 0, reasoning: 0, totalTokens: input + output + cacheRead, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total, totalFromProvider: true } },
	...extra,
});
const turn = (id: string, steps: unknown[], model = OR) => ({ id, messageId: `x${id}`, at: "2026-12-01T10:00:00Z", model, steps });

const PRICE: Price = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 }; // USD per 1M
const api = (price: Price | null = PRICE, extra: Partial<ResolvedPrice> = {}): ResolvedPrice => ({ price, basis: price ? "api" : null, origin: price ? "catalog" : "none", ...extra });
const event = (calls: UsageEvent["calls"], model = OR, extra: Partial<UsageEvent> = {}): UsageEvent => ({ key: `k${Math.random()}`, at: 1, source: "conversation", model, calls, ...extra });
const close = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

// ---- reading ----

test("billedCosts: only assistant messages with totalFromProvider and a valid total", () => {
	const map = billedCosts([
		msg(100, 10, 0.002),
		msg(200, 20, 0.003, { role: "user" }),
		{ ...msg(300, 30, 0.004), usage: { ...msg(300, 30, 0).usage, cost: { total: 0.004 } } }, // estimate only
		msg(400, 40, -1),
		msg(500, 50, Number.NaN),
		msg(600, 60, 0), // a real $0 (free model)
		null,
		"junk",
	]);
	assert.deepEqual([...map.values()].flat(), [0.002, 0]);
	assert.deepEqual(billedCosts(undefined).size, 0);
});

test("conversationEvents: steps get the billed cost of the matching message, each used once, in order", () => {
	const r = conversationEvents("c1", [
		turn("t1", [step(100, 10), step(100, 10)]),
		turn("t2", [step(100, 10), step(999, 1)]),
	], [msg(100, 10, 0.01), msg(100, 10, 0.02), msg(100, 10, 0.03)]);
	assert.equal(r.skipped, 0);
	assert.deepEqual(r.events.map((e) => e.calls.map((c) => c.costUsd)), [[0.01, 0.02], [0.03, undefined]]);
});

test("conversationEvents: another model with the same token counts is not matched", () => {
	const r = conversationEvents("c1", [turn("t1", [step(100, 10)], "openrouter:vendor/other")], [msg(100, 10, 0.01)]);
	assert.equal(r.events[0]!.calls[0]!.costUsd, undefined);
});

test("conversationEvents: no messages (old chat, compacted) keeps plain token calls", () => {
	const r = conversationEvents("c1", [turn("t1", [step(100, 10)])]);
	assert.equal(r.events.length, 1);
	assert.equal("costUsd" in r.events[0]!.calls[0]!, false);
});

// ---- cost math ----

test("eventCost: billed calls use the provider's total; the type split adds up to it", () => {
	const c = eventCost(event([{ input: 1_000_000, output: 1_000_000, costUsd: 9 }]), api(), true);
	close(c.usd, 9);
	close(c.billed, 9);
	const t = c.byType!;
	close(t.input + t.output + t.cacheRead + t.cacheWrite, 9);
	close(t.output / t.input, 2); // same proportions as the price
	assert.equal(c.adjusted, false);
	assert.equal(c.incomplete, false);
});

test("eventCost: a billed $0 is $0, not 'no price'", () => {
	const c = eventCost(event([{ input: 1000, output: 10, costUsd: 0 }]), api(null), true);
	assert.equal(c.usd, 0);
	assert.equal(c.byType, null);
});

test("eventCost: billed calls count even when the model has no price", () => {
	const c = eventCost(event([{ input: 1000, output: 10, costUsd: 0.5 }]), api(null), true);
	close(c.usd, 0.5);
	assert.equal(c.savings, null);
});

test("eventCost: billed + unpriced calls are incomplete", () => {
	const c = eventCost(event([{ input: 1000, output: 10, costUsd: 0.5 }, { input: 1000, output: 10 }]), api(null), true);
	close(c.usd, 0.5);
	assert.equal(c.incomplete, true);
});

test("eventCost: unbilled calls are price × tokens × billedRatio", () => {
	const plain = eventCost(event([{ input: 1_000_000, output: 0 }]), api(), true);
	close(plain.usd, 1);
	assert.equal(plain.adjusted, false);
	const scaled = eventCost(event([{ input: 1_000_000, output: 0 }, { input: 5, output: 5, costUsd: 0.25 }]), api(PRICE, { billedRatio: 3 }), true);
	close(scaled.usd, 3 + 0.25);
	assert.equal(scaled.adjusted, true);
});

test("eventCost: plugin recorded cost and hidden api-equivalent behave as before", () => {
	close(eventCost(event([{ input: 1 }], "x:y", { recordedCostUsd: 0.2 }), api(), true).usd, 0.2);
	const sub: ResolvedPrice = { price: PRICE, basis: "api-equivalent", origin: "alias" };
	assert.equal(eventCost(event([{ input: 1000 }], "chatgpt:x"), sub, false).usd, null);
	assert.equal(eventCost(event([{ input: 1000 }], "chatgpt:x"), sub, true).approx, true);
});

// ---- fitted ratio ----

const billedEvents = (n: number, factor: number): UsageEvent[] =>
	Array.from({ length: n }, () => event([{ input: 1_000_000, output: 0, costUsd: factor }])); // estimate is $1 each

test("billedRatios: billed ÷ estimate per model, only with enough calls", () => {
	const priceOf = () => api();
	assert.equal(billedRatios(billedEvents(MIN_BILLED_CALLS - 1, 4), priceOf).size, 0);
	close(billedRatios(billedEvents(MIN_BILLED_CALLS, 4), priceOf).get(OR) ?? null, 4);
});

test("billedRatios: api-equivalent and unpriced models are not fitted", () => {
	assert.equal(billedRatios(billedEvents(5, 4), () => ({ price: PRICE, basis: "api-equivalent", origin: "alias" })).size, 0);
	assert.equal(billedRatios(billedEvents(5, 4), () => api(null)).size, 0);
});

test("withBilledRatios: attaches the ratio to that model only", () => {
	const f = withBilledRatios(billedEvents(5, 2), () => api());
	close(f(OR).billedRatio ?? null, 2);
	assert.equal(f("openai:x").billedRatio, undefined);
});

// ---- live price first for OpenRouter ----

test("resolver: OpenRouter models use the live price before the app's catalog; others keep catalog first", () => {
	const catalogPrice: Price = { input: 0.05, output: 0.2, cacheRead: 0.001, cacheWrite: 0 };
	const live: Price = { input: 0.05, output: 0.48, cacheRead: 0.018, cacheWrite: 0.05 };
	const r = makeResolver({
		overrides: {}, aliases: {},
		catalog: [{ provider: "openrouter", id: "vendor/fast-model", cost: catalogPrice }, { provider: "openai", id: "x", cost: catalogPrice }],
		online: () => live,
	});
	assert.deepEqual(r(OR), { price: live, basis: "api", origin: "online" });
	assert.equal(r("openai:x").origin, "catalog");
	const off = makeResolver({ overrides: {}, aliases: {}, catalog: [{ provider: "openrouter", id: "vendor/fast-model", cost: catalogPrice }] });
	assert.equal(off(OR).origin, "catalog");
});

// ---- report ----

test("report: billed total, adjusted records and incomplete events", () => {
	const q: ReportQuery = { range: "all", metric: "cost", groupBy: "model", sources: [], kind: "all", breakdown: "model" };
	const events: UsageEvent[] = [
		...billedEvents(3, 2), // $6 billed, ratio 2
		event([{ input: 1_000_000, output: 0 }], OR, { source: "extraction" }), // estimated $1 × 2
		event([{ input: 10, costUsd: 0.1 }, { input: 10 }], "openrouter:vendor/unpriced"),
	];
	const priceOf = (m: string) => (m === OR ? api() : api(null));
	const r = buildReport({ events, sessions: new Map(), query: q, priceOf, settings: DEFAULT_SETTINGS, sources: [], now: 10, revision: 1 });
	close(r.total.billedUsd, 6.1);
	close(r.total.costUsd, 6 + 2 + 0.1);
	assert.equal(r.total.adjustedEvents, 1);
	assert.equal(r.total.unpricedEvents, 1);
});

test("report: no billed calls → billedUsd null", () => {
	const q: ReportQuery = { range: "all", metric: "cost", groupBy: "model", sources: [], kind: "all", breakdown: "model" };
	const r = buildReport({ events: [event([{ input: 10 }])], sessions: new Map(), query: q, priceOf: () => api(), settings: DEFAULT_SETTINGS, sources: [], now: 10, revision: 1 });
	assert.equal(r.total.billedUsd, null);
	assert.equal(r.total.adjustedEvents, 0);
});

// ---- store ----

test("store: reads billed costs from the chat's messages; a v1 cache is rebuilt", async () => {
	const root = mkdtempSync(path.join(os.tmpdir(), "ut-billed-"));
	mkdirSync(path.join(root, "chats"));
	const cacheFile = path.join(root, "events-cache.json");
	// A v1 cache claiming the session has no billed cost must be ignored.
	writeFileSync(cacheFile, JSON.stringify({ version: 1, sessions: { s1: { stamp: "2026-12-01T10:00:00Z", info: { id: "s1", title: "Old", kind: "teach", updatedAt: "2026-12-01T10:00:00Z" }, conv: [], extr: [], counts: { convRecords: 0, convSkipped: 0, extrRecords: 0, extrSkipped: 0 } } } }));
	const learning: LearningLike = {
		directory: root,
		listSessions: () => [{ id: "s1", title: "One", updatedAt: "2026-12-01T10:00:00Z", kind: "teach" }],
		getSession: () => ({ turns: [turn("t1", [step(100, 10)])], messages: [{ role: "user", id: "u" }, msg(100, 10, 0.0123)] }),
		readGraphFile: () => [],
	};
	const store = new EventStore({ learning, cacheFile });
	const snap = await store.get();
	assert.equal(snap.events.length, 1);
	assert.equal(snap.events[0]!.calls[0]!.costUsd, 0.0123);
	store.dispose();
});

// ---- review fixes (Copilot review, 05 Dec 2026) ----

test("conversationEvents: an extra message with the same counts but another cost leaves the step estimated", () => {
	// An aborted call saved a message but no turn step: FIFO would hand its $0.01 to the real call.
	const r = conversationEvents("c1", [turn("t1", [step(100, 10)])], [msg(100, 10, 0.01), msg(100, 10, 0.02)]);
	assert.equal(r.events[0]!.calls[0]!.costUsd, undefined);
	const same = conversationEvents("c1", [turn("t1", [step(100, 10)])], [msg(100, 10, 0.02), msg(100, 10, 0.02)]);
	assert.equal(same.events[0]!.calls[0]!.costUsd, 0.02);
});

test("eventCost: a billed amount that can't be split drops byType instead of a short split", () => {
	const c = eventCost(event([{ input: 0, output: 0, costUsd: 0.5 }, { input: 1_000_000, output: 0 }]), api(), true);
	close(c.usd, 1.5);
	assert.equal(c.byType, null);
});

test("billedRatios: one odd call doesn't drag the ratio; results are bounded", () => {
	const priceOf = () => api();
	const odd: UsageEvent[] = [...billedEvents(3, 1), event([{ input: 1_000_000, output: 0, costUsd: 1000 }])];
	close(billedRatios(odd, priceOf).get(OR) ?? null, 1);
	close(billedRatios(billedEvents(3, 50), priceOf).get(OR) ?? null, 10);
	close(billedRatios(billedEvents(3, 0.001), priceOf).get(OR) ?? null, 0.1);
	assert.equal(billedRatios(billedEvents(3, 0), priceOf).get(OR), 0);
});

test("billedText: 'all' only when every call was billed", async () => {
	const { billedText } = await import("../src/frontend/settings.ts");
	const row = (share: number) => ({ model: OR, label: "", tokens: 1, resolved: api(PRICE, { billedRatio: 2 }), override: null, alias: null, billedShare: share });
	assert.equal(billedText(row(0)), "");
	assert.equal(billedText(row(1)), "all calls billed by provider");
	assert.match(billedText(row(0.996)), /^99% of calls billed by provider; other calls estimated at ×2\.00/);
});

// ---- review fixes (Neon review, 05 Dec 2026) ----

test("billedRatios: a user override is never fitted, so it isn't cancelled out", () => {
	const ratios = billedRatios(billedEvents(3, 4), () => api(PRICE, { origin: "override" }));
	assert.equal(ratios.size, 0);
});

test("conversationEvents: fewer messages than steps leaves them all estimated, even with one cost", () => {
	// An older unbilled turn and a newer billed one with the same counts: the charge must not
	// move to the older turn.
	const r = conversationEvents("c1", [turn("old", [step(100, 10)]), turn("new", [step(100, 10)])], [msg(100, 10, 0.05)]);
	assert.deepEqual(r.events.map((e) => e.calls[0]!.costUsd), [undefined, undefined]);
});

test("billedRatios: the call minimum is re-checked after dropping outliers", () => {
	// Two $0 calls and one paid: median 0 keeps only the two $0 calls → too few, no ratio.
	const mixed: UsageEvent[] = [...billedEvents(2, 0), ...billedEvents(1, 4)];
	assert.equal(billedRatios(mixed, () => api()).size, 0);
});

test("footnoteParts: billed sentence only in cost views, 'all billed' when nothing is estimated, no caveat for hidden subscriptions", async () => {
	const { footnoteParts } = await import("../src/frontend/components/notices.ts");
	const q = (metric: ReportQuery["metric"]): ReportQuery => ({ range: "all", metric, groupBy: "model", sources: [], kind: "all", breakdown: "model" });
	const build = (events: UsageEvent[], metric: ReportQuery["metric"], settings = DEFAULT_SETTINGS) =>
		buildReport({ events, sessions: new Map(), query: q(metric), priceOf: (m) => (m === OR ? api() : m.startsWith("chatgpt:") ? { price: PRICE, basis: "api-equivalent", origin: "alias" } : api(null)), settings, sources: [], now: 10, revision: 1 });
	const billedOnly = billedEvents(2, 1);
	assert.equal(footnoteParts(build(billedOnly, "tokens")).some((t) => t.includes("billed")), false);
	const all = footnoteParts(build(billedOnly, "cost")).join(" ");
	assert.match(all, /All of the cost is what the provider billed/);
	assert.doesNotMatch(all, /the rest is estimated/);
	const mixed = footnoteParts(build([...billedOnly, event([{ input: 1_000_000 }])], "cost")).join(" ");
	assert.match(mixed, /of the cost is what the provider billed .* the rest is estimated from prices\./);
	const hidden = footnoteParts(build([...billedOnly, event([{ input: 10 }], "chatgpt:x")], "cost", { ...DEFAULT_SETTINGS, showApiEquivalent: false })).join(" ");
	assert.doesNotMatch(hidden, /calls with no price/);
});
