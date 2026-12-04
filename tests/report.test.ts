import test from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../src/core/report.ts";
import { DEFAULT_SETTINGS } from "../src/core/validate.ts";
import { providerLabel } from "../src/core/providers.ts";
import { makeResolver, DEFAULT_ALIASES } from "../src/backend/price-resolver.ts";
import type { ReportQuery, SessionInfo, UsageEvent } from "../src/core/types.ts";

const NOW = new Date(2026, 11, 4, 15, 30).getTime();
const DAY = 86_400_000;
const q = (over: Partial<ReportQuery> = {}): ReportQuery => ({ range: "all", metric: "tokens", groupBy: "provider", sources: [], kind: "all", breakdown: "model", ...over });
const sessions = new Map<string, SessionInfo>([
	["a", { id: "a", title: "Limits", kind: "teach", updatedAt: "" }],
	["b", { id: "b", title: "Vectors", kind: "practice", updatedAt: "" }],
	["c", { id: "c", title: "<img src=x onerror=alert(1)>", kind: "teach", updatedAt: "" }],
]);
const ev = (key: string, at: number, model: string, input: number, output: number, extra: Partial<UsageEvent> = {}): UsageEvent =>
	({ key, at, source: "conversation", model, calls: [{ input, output, cacheRead: 100, cacheWrite: 10 }], ...extra });

// 3 sessions, hand-countable.
const EVENTS: UsageEvent[] = [
	ev("1", NOW - 1 * DAY, "chatgpt:gpt-6.1-sol", 1000, 200, { sessionId: "a" }),
	ev("2", NOW - 2 * DAY, "openai-chatgpt:gpt-6.1-sol", 500, 100, { sessionId: "a" }),
	ev("3", NOW - 3 * DAY, "claude-code:opus", 2000, 400, { sessionId: "b" }),
	ev("4", NOW - 40 * DAY, "claude-code:haiku", 300, 50, { sessionId: "c" }),
	{ key: "5", at: NOW - 1 * DAY, source: "job", model: "chatgpt:gpt-6-luna", calls: [{ input: 10, output: 5 }], aggregate: true, callCount: 4, sessionId: "a" },
	{ key: "6", at: NOW - 1 * DAY, source: "plugin", model: "claude-code:haiku", calls: [{ input: 1, output: 1 }], pluginId: "x", recordedCostUsd: 0.5 },
];
const priceOf = makeResolver({ overrides: {}, aliases: DEFAULT_ALIASES, catalog: [] });
const report = (query: ReportQuery, events = EVENTS, settings = DEFAULT_SETTINGS) =>
	buildReport({ events, sessions, query, priceOf, settings, sources: [], now: NOW, revision: 1, providerLabel });

test("hand count: totals over all time", () => {
	const r = report(q());
	// processed = input + cacheRead + cacheWrite + output per event
	const expected = (1000 + 200 + 110) + (500 + 100 + 110) + (2000 + 400 + 110) + (300 + 50 + 110) + 15 + 2;
	assert.equal(r.total.tokens, expected);
	assert.equal(r.total.sessions, 3);
	assert.equal(r.total.turns, 4);
	assert.equal(r.total.calls, 4 + 4 + 1); // 4 turns + aggregate job (4) + plugin line
	assert.equal(r.totals.processed, r.totals.cachedInput + r.totals.uncachedInput + r.totals.cacheWrite + r.totals.output);
});

test("chatgpt and openai-chatgpt merge into one provider series and one model row", () => {
	const r = report(q());
	assert.deepEqual(r.series.map((s) => s.label).sort(), ["ChatGPT", "Claude Code"]);
	const sol = r.breakdown.filter((row) => row.label === "gpt-6.1-sol");
	assert.equal(sol.length, 1);
	assert.equal(sol[0]!.tokens, 1310 + 710);
});

test("shares sum to 1 and bucket values sum to bucket totals", () => {
	for (const metric of ["tokens", "cost"] as const) {
		const r = report(q({ metric }));
		const sum = r.series.reduce((a, s) => a + s.share, 0);
		assert.ok(Math.abs(sum - 1) < 1e-9, `${metric} shares sum ${sum}`);
		for (const b of r.buckets) {
			const v = Object.values(b.values).reduce((a, x) => a + x, 0);
			assert.ok(Math.abs(v - b.total) < 1e-9);
		}
	}
});

test("30d range drops the 40-day-old event; 7d gives 7 daily buckets", () => {
	const r30 = report(q({ range: "30d" }));
	assert.equal(r30.total.sessions, 2);
	assert.equal(r30.buckets.length, 30);
	const r7 = report(q({ range: "7d" }));
	assert.equal(r7.buckets.length, 7);
	assert.equal(r7.bucket, "day");
});

test("cost: subscription usage is api-equivalent (≈), plugin recorded cost is exact", () => {
	const r = report(q({ metric: "cost" }));
	assert.ok(r.total.costUsd !== null && r.total.costUsd > 0.5);
	assert.equal(r.total.approxCost, true);
	assert.equal(r.total.approximateEvents, 1);
	assert.equal(r.total.unpricedEvents, 0);
});

test("showApiEquivalent off: only host-recorded cost remains, subscription usage unpriced", () => {
	const r = report(q({ metric: "cost" }), EVENTS, { ...DEFAULT_SETTINGS, showApiEquivalent: false });
	assert.equal(r.total.costUsd, 0.5);
	assert.equal(r.total.approxCost, false);
	assert.equal(r.total.unpricedEvents, 5);
});

test("kind filter: practice keeps only session b; plugin events (no session) excluded", () => {
	const r = report(q({ kind: "practice" }));
	assert.equal(r.total.sessions, 1);
	assert.equal(r.total.events, 1);
});

test("session breakdown keeps titles as data and links ids", () => {
	const r = report(q({ breakdown: "session" }));
	const c = r.breakdown.find((row) => row.sessionId === "c");
	assert.equal(c?.label, "<img src=x onerror=alert(1)>");
	assert.equal(c?.sessionKind, "teach");
});

test("day breakdown is newest first and only has days with usage", () => {
	const r = report(q({ breakdown: "day", range: "30d" }));
	const starts = r.breakdown.map((row) => row.at!);
	assert.deepEqual(starts, [...starts].sort((a, b) => b - a));
	assert.equal(r.breakdown.length, 3);
});

test("empty input: no NaN anywhere", () => {
	const r = report(q({ metric: "cost" }), []);
	const walk = (v: unknown): void => {
		if (typeof v === "number") assert.ok(Number.isFinite(v), "non-finite number in report");
		else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
	};
	walk(r);
	assert.equal(r.hasAnyUsage, false);
	assert.equal(r.total.costUsd, null);
});

test("colors are stable when the range changes", () => {
	const all = report(q());
	const week = report(q({ range: "7d" }));
	for (const s of week.series) assert.equal(s.colorIndex, all.series.find((x) => x.key === s.key)?.colorIndex);
});

test("random events: processed identity and share sum hold", () => {
	let seed = 42;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
	const models = ["a:x", "b:y", "c:z", "d:w", "e:v", "f:u", "g:t", "h:s", "i:r"];
	const events: UsageEvent[] = Array.from({ length: 500 }, (_, i) => ({
		key: String(i), at: NOW - Math.floor(rnd() * 80 * DAY), source: "conversation", model: models[Math.floor(rnd() * models.length)]!,
		calls: [{ input: rnd() < 0.1 ? undefined : Math.floor(rnd() * 5000), output: Math.floor(rnd() * 900), cacheRead: rnd() < 0.5 ? undefined : Math.floor(rnd() * 9e4), cacheWrite: Math.floor(rnd() * 100) }],
	}));
	const r = report(q({ range: "90d" }), events);
	assert.equal(r.totals.processed, r.totals.cachedInput + r.totals.uncachedInput + r.totals.cacheWrite + r.totals.output);
	assert.equal(r.series.length, 7);
	assert.equal(r.series.at(-1)!.key, "__other");
	assert.ok(Math.abs(r.series.reduce((a, s) => a + s.share, 0) - 1) < 1e-9);
	assert.equal(r.buckets.reduce((a, b) => a + b.total, 0), r.total.tokens);
});

test("provider names that are Object.prototype keys are plain keys", () => {
	const evs: UsageEvent[] = [
		ev("p1", NOW - DAY, "toString:v1", 100, 0),
		ev("p2", NOW - DAY, "__proto__:v1", 50, 0),
		ev("p3", NOW - DAY, "constructor:v1", 25, 0),
	];
	const r = report(q({ range: "7d" }), evs);
	const keys = r.series.map((s) => s.key).sort();
	assert.deepEqual(keys, ["__proto__", "constructor", "toString"]);
	for (const s of r.series) {
		assert.equal(typeof s.label, "string");
		assert.ok(s.colorIndex >= 0 && s.colorIndex < 8);
	}
	const b = r.buckets.find((x) => x.total > 0)!;
	assert.equal(b.values["toString"], 210);
	assert.equal(Object.hasOwn(b.values, "__proto__") && b.values["__proto__"], 160);
	const sum = Object.keys(b.values).reduce((n, k) => n + b.values[k]!, 0);
	assert.equal(sum, b.total);
});

test("more than 8 historical keys: the active series never gets the Other grey", () => {
	const old = "abcdefgh".split("").map((c, i) => ev(`o${i}`, NOW - 60 * DAY, `${c}:1`, 1, 0));
	const r = report(q({ range: "7d", groupBy: "model" }), [...old, ev("z", NOW - DAY, "z:main", 1_000_000, 0)]);
	assert.equal(r.series.length, 1);
	assert.ok(r.series[0]!.colorIndex >= 0);
});

test("aggregate jobs on an API model are not labelled API-equivalent", () => {
	const evs: UsageEvent[] = [{ key: "j", at: NOW - DAY, source: "job", model: "openai:gpt-6-luna", calls: [{ input: 1000, output: 100 }], aggregate: true, callCount: 3 }];
	const apiPrice = makeResolver({ overrides: { "openai:gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } }, aliases: DEFAULT_ALIASES, catalog: [] });
	const r = buildReport({ events: evs, sessions, query: q({ metric: "cost" }), priceOf: apiPrice, settings: DEFAULT_SETTINGS, sources: [], now: NOW, revision: 1, providerLabel });
	assert.ok(r.total.costUsd !== null && r.total.costUsd > 0);
	assert.equal(r.total.approxCost, false);
	assert.equal(r.total.approximateEvents, 1);
});

test("session breakdown: a job pointing at a deleted chat is not openable", () => {
	const gone: UsageEvent = { key: "g", at: NOW - DAY, source: "job", model: "chatgpt:gpt-6-luna", calls: [{ input: 10, output: 5 }], sessionId: "deleted-id" };
	const r = report(q({ breakdown: "session" }), [...EVENTS, gone]);
	const row = r.breakdown.find((x) => x.key === "deleted-id");
	assert.equal(row?.label, "Deleted session");
	assert.equal(row?.sessionId, undefined);
});
