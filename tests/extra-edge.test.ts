/** Extra edge-case tests for the pure core modules (docs/development.md: Data, Pricing). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { processed, sumCalls, tokenCount } from "../src/core/tokens.ts";
import { callCost, eventCost, isValidPrice } from "../src/core/pricing.ts";
import {
	DEFAULT_SETTINGS,
	jobToEvent,
	mergeSettings,
	parseSettingsFile,
	pluginLineToEvent,
} from "../src/core/validate.ts";
import { buildReport, MAX_SERIES, type ReportInput } from "../src/core/report.ts";
import { bucketIndex, rangeBuckets, startOfLocalDay } from "../src/core/buckets.ts";
import { assignColors } from "../src/core/providers.ts";
import { aliasTarget, DEFAULT_ALIASES, makeResolver } from "../src/backend/price-resolver.ts";
import type {
	Price, Report, ReportQuery, ResolvedPrice, SessionInfo, UsageEvent,
} from "../src/core/types.ts";

// ---------------------------------------------------------------- helpers

const NO_PRICE: ResolvedPrice = { price: null, basis: null, origin: "none" };
const API_PRICE: Price = { input: 1, output: 2, cacheRead: 0.5, cacheWrite: 4 };
const API: ResolvedPrice = { price: API_PRICE, basis: "api", origin: "catalog" };
const API_EQ: ResolvedPrice = { price: API_PRICE, basis: "api-equivalent", origin: "alias" };

const NOW = new Date(2026, 11, 4, 12, 0, 0).getTime();

function costEvent(over: Partial<UsageEvent> = {}): UsageEvent {
	return {
		key: "e",
		at: NOW,
		source: "plugin",
		model: "openai:x",
		calls: [{ input: 1_000_000, output: 100_000, cacheRead: 50_000 }],
		...over,
	};
}

const BASE_QUERY: ReportQuery = {
	range: "7d",
	metric: "tokens",
	groupBy: "provider",
	sources: [],
	kind: "all",
	breakdown: "model",
};

function makeReport(events: readonly UsageEvent[], over: Partial<ReportInput> = {}): Report {
	return buildReport({
		events,
		sessions: new Map<string, SessionInfo>(),
		query: { ...BASE_QUERY },
		priceOf: () => API,
		settings: { ...DEFAULT_SETTINGS },
		sources: [],
		now: NOW,
		revision: 1,
		...over,
	});
}

function ev(over: Partial<UsageEvent> = {}): UsageEvent {
	return {
		key: "ev",
		at: NOW - 1000,
		source: "conversation",
		model: "openai:gpt-x",
		calls: [{ input: 1000, output: 100 }],
		...over,
	};
}

/** Fail on any NaN or Infinity anywhere in a nested report object. */
function assertFiniteTree(value: unknown, path = "report"): void {
	if (typeof value === "number") {
		assert.ok(Number.isFinite(value), `${path} is not finite: ${value}`);
	} else if (Array.isArray(value)) {
		value.forEach((v, i) => assertFiniteTree(v, `${path}[${i}]`));
	} else if (value !== null && typeof value === "object") {
		for (const [k, v] of Object.entries(value)) assertFiniteTree(v, `${path}.${k}`);
	}
}

// ---------------------------------------------------------------- tokens

describe("sumCalls", () => {
	it("leaves a field undefined when every call leaves it undefined", () => {
		assert.deepEqual(sumCalls([{}, {}]), {});
		const s = sumCalls([{ input: 10 }, { output: 20 }]);
		assert.equal(s.cacheRead, undefined);
		assert.equal(s.cacheWrite, undefined);
		assert.equal(s.reasoning, undefined);
		assert.equal(s.cacheWrite1h, undefined);
	});

	it("counts a missing field as 0 when at least one call reports it", () => {
		assert.deepEqual(sumCalls([{ input: 5 }, {}, { input: 7 }]), { input: 12 });
		assert.deepEqual(sumCalls([{ output: 4 }, { output: undefined }]), { output: 4 });
	});

	it("does not report cacheWrite1h when a write-bearing call lacks the split", () => {
		const s = sumCalls([
			{ cacheWrite: 100, cacheWrite1h: 40 },
			{ cacheWrite: 50 }, // write without the 1h split → unknown
		]);
		assert.equal(s.cacheWrite, 150);
		assert.equal(s.cacheWrite1h, undefined);
	});

	it("sums cacheWrite1h when every write-bearing call reports it", () => {
		const s = sumCalls([
			{ cacheWrite: 100, cacheWrite1h: 40 },
			{ cacheWrite: 50, cacheWrite1h: 10 },
		]);
		assert.equal(s.cacheWrite1h, 50);
	});
});

describe("processed", () => {
	it("does not add reasoning on top of output (reasoning is inside output)", () => {
		assert.equal(processed({ input: 100, output: 50, reasoning: 30, cacheRead: 10, cacheWrite: 20 }), 180);
		assert.equal(processed({}), 0);
	});
});

// ---------------------------------------------------------------- pricing

describe("eventCost", () => {
	it("lets recordedCostUsd win over a resolved price", () => {
		const c = eventCost(costEvent({ recordedCostUsd: 1.23 }), API, true);
		assert.equal(c.usd, 1.23);
		assert.equal(c.byType, null);
		assert.equal(c.savings, null);
		assert.equal(c.approx, false);
	});

	it("returns usd null when there is no price", () => {
		const c = eventCost(costEvent(), NO_PRICE, true);
		assert.equal(c.usd, null);
		assert.equal(c.byType, null);
		assert.equal(c.savings, null);
	});

	it("hides api-equivalent cost when showApiEquivalent is false", () => {
		assert.equal(eventCost(costEvent(), API_EQ, false).usd, null);
		const shown = eventCost(costEvent(), API_EQ, true);
		assert.equal(shown.approx, true);
		assert.ok(shown.usd !== null && shown.usd > 0);
	});

	it("passes the aggregate flag through on every path", () => {
		assert.equal(eventCost(costEvent({ aggregate: true }), API, true).aggregate, true);
		assert.equal(eventCost(costEvent({ aggregate: true }), NO_PRICE, true).aggregate, true);
		assert.equal(eventCost(costEvent({ aggregate: true, recordedCostUsd: 0.5 }), API, true).aggregate, true);
		assert.equal(eventCost(costEvent(), API, true).aggregate, false);
	});

	it("never produces negative savings when cacheRead costs more than input", () => {
		const expensiveRead: Price = { input: 1, output: 1, cacheRead: 10, cacheWrite: 1 };
		const c = eventCost(costEvent({ calls: [{ cacheRead: 1000 }] }), { price: expensiveRead, basis: "api", origin: "catalog" }, true);
		assert.equal(c.savings, 0);
		assert.ok(c.usd !== null && c.usd > 0);
	});

	it("sums per-call cost by token type", () => {
		const c = eventCost(costEvent({ calls: [{ input: 1_000_000 }, { input: 2_000_000, output: 1_000_000 }] }), API, true);
		assert.deepEqual(c.byType, { input: 3, output: 2, cacheRead: 0, cacheWrite: 0 });
		assert.ok(c.usd !== null && Math.abs(c.usd - 5) < 1e-9);
	});
});

describe("isValidPrice", () => {
	it("accepts a well-formed price (including zeros)", () => {
		assert.equal(isValidPrice({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }), true);
		assert.equal(isValidPrice(API_PRICE), true);
	});

	it("rejects NaN, negatives, Infinity, missing keys and strings", () => {
		assert.equal(isValidPrice({ input: Number.NaN, output: 1, cacheRead: 1, cacheWrite: 1 }), false);
		assert.equal(isValidPrice({ input: -1, output: 1, cacheRead: 1, cacheWrite: 1 }), false);
		assert.equal(isValidPrice({ input: Number.POSITIVE_INFINITY, output: 1, cacheRead: 1, cacheWrite: 1 }), false);
		assert.equal(isValidPrice({ input: 1, output: 1, cacheRead: 1 }), false);
		assert.equal(isValidPrice({ input: "1", output: 1, cacheRead: 1, cacheWrite: 1 }), false);
		assert.equal(isValidPrice(null), false);
	});
});

// ---------------------------------------------------------------- validate

describe("jobToEvent", () => {
	const job = {
		id: "j1",
		updatedAt: "2026-12-04T10:00:00.000Z",
		usage: {
			model: "anthropic:claude-sonnet-4",
			steps: 2,
			calls: [{ inputTokens: 100, outputTokens: 50 }, { inputTokens: 200, outputTokens: 60 }],
		},
	};

	it("returns null when there is no usage object", () => {
		assert.equal(jobToEvent({ id: "j1", updatedAt: job.updatedAt }), null);
	});

	it("returns null for steps 0", () => {
		assert.equal(jobToEvent({ ...job, usage: { ...job.usage, steps: 0 } }), null);
	});

	it("makes one aggregate pseudo-call with callCount = steps when calls length mismatches", () => {
		const e = jobToEvent({
			...job,
			usage: { model: "anthropic:claude-sonnet-4", steps: 3, calls: [{ inputTokens: 100 }], inputTokens: 400, outputTokens: 50 },
		});
		assert.ok(e);
		assert.equal(e.aggregate, true);
		assert.equal(e.callCount, 3);
		assert.equal(e.calls.length, 1);
		assert.deepEqual(e.calls[0], { input: 400, output: 50 });
	});

	it("rejects bad model strings", () => {
		assert.equal(jobToEvent({ ...job, usage: { ...job.usage, model: "nocolon" } }), null);
		assert.equal(jobToEvent({ ...job, usage: { ...job.usage, model: "a: b" } }), null);
	});

	it("returns null for invalid dates", () => {
		assert.equal(jobToEvent({ ...job, updatedAt: "not-a-date", createdAt: "also-bad" }), null);
		assert.equal(jobToEvent({ ...job, updatedAt: 0, createdAt: Number.NaN }), null);
	});

	it("maps chatId to sessionId and keeps per-call usage when lengths match", () => {
		const e = jobToEvent({ ...job, chatId: "chat-42" });
		assert.ok(e);
		assert.equal(e.sessionId, "chat-42");
		assert.equal(e.key, "job:j1");
		assert.equal(e.source, "job");
		assert.equal(e.aggregate, undefined);
		assert.equal(e.calls.length, 2);
		assert.deepEqual(e.calls[0], { input: 100, output: 50 });
	});
});

describe("pluginLineToEvent", () => {
	const line = {
		timestamp: "2026-12-04T10:00:00.000Z",
		model: { provider: "openai", id: "gpt-x" },
		usage: { input: 100, output: 50, cost: { total: 0.25 } },
	};

	it("uses cost.total when cost is an object", () => {
		const e = pluginLineToEvent(line, "my-plugin", 7);
		assert.ok(e);
		assert.equal(e.recordedCostUsd, 0.25);
		assert.equal(e.pluginId, "my-plugin");
		assert.equal(e.source, "plugin");
		assert.equal(e.model, "openai:gpt-x");
		assert.equal(e.key, `plug:my-plugin:7:${Date.parse(line.timestamp)}`);
	});

	it("accepts cost as a plain number", () => {
		const e = pluginLineToEvent({ ...line, usage: { ...line.usage, cost: 0.75 } }, "p", 1);
		assert.ok(e);
		assert.equal(e.recordedCostUsd, 0.75);
	});

	it("does not set recordedCostUsd when cost is 0", () => {
		const e = pluginLineToEvent({ ...line, usage: { ...line.usage, cost: 0 } }, "p", 1);
		assert.ok(e);
		assert.equal(e.recordedCostUsd, undefined);
		assert.ok(Object.hasOwn(e, "recordedCostUsd") === false);
	});

	it("returns null when no token field is present", () => {
		assert.equal(pluginLineToEvent({ ...line, usage: { cost: 1 } }, "p", 1), null);
	});
});

describe("settings", () => {
	it("throws on an unknown setting key", () => {
		assert.throws(() => mergeSettings(DEFAULT_SETTINGS, { surprise: 1 }), /Unknown setting/);
	});

	it("throws on a bad enum and does not mutate the base", () => {
		assert.throws(() => mergeSettings(DEFAULT_SETTINGS, { defaultRange: "10d" }), /Unknown range/);
		assert.throws(() => mergeSettings(DEFAULT_SETTINGS, { defaultMetric: "costs" }), /Unknown metric/);
		assert.equal(DEFAULT_SETTINGS.defaultRange, "30d");
		assert.equal(DEFAULT_SETTINGS.defaultMetric, "tokens");
	});

	it("treats a version 2 settings file as read-only with defaults", () => {
		const got = parseSettingsFile({ version: 2, defaultRange: "7d", showApiEquivalent: false });
		assert.equal(got.readOnly, true);
		assert.deepEqual(got.settings, { ...DEFAULT_SETTINGS });
	});

	it("drops one bad field but keeps the valid ones", () => {
		const got = parseSettingsFile({ version: 1, defaultRange: "7d", defaultMetric: "bogus", showApiEquivalent: false });
		assert.equal(got.readOnly, false);
		assert.equal(got.settings.defaultRange, "7d");
		assert.equal(got.settings.defaultMetric, "tokens");
		assert.equal(got.settings.showApiEquivalent, false);
	});
});

// ---------------------------------------------------------------- report

describe("buildReport", () => {
	it("empty events give zero shares and no NaN/Infinity anywhere", () => {
		const r = makeReport([]);
		assert.deepEqual(r.series, []);
		assert.equal(r.total.tokens, 0);
		assert.equal(r.total.costUsd, null);
		assert.equal(r.totals.reasoning, null);
		assert.equal(r.totals.cacheHitRate, null);
		assert.equal(r.totals.cacheSavingsUsd, null);
		assertFiniteTree(r);
	});

	it("cost metric with only unpriced events gives null total cost and zero shares", () => {
		const r = makeReport([ev({ key: "a" }), ev({ key: "b", model: "anthropic:m" })], {
			query: { ...BASE_QUERY, metric: "cost" },
			priceOf: () => NO_PRICE,
		});
		assert.equal(r.total.costUsd, null);
		assert.equal(r.total.unpricedEvents, 2);
		assert.ok(r.series.length > 0);
		for (const s of r.series) {
			assert.equal(s.costUsd, null);
			assert.equal(s.share, 0);
		}
		assertFiniteTree(r);
	});

	it("folds 9 providers into 6 series plus an Other (3)", () => {
		const events = Array.from({ length: 9 }, (_, i) => ev({ key: `e${i}`, model: `p${i + 1}:m`, calls: [{ input: (i + 1) * 1000 }] }));
		const r = makeReport(events);
		assert.equal(r.series.length, MAX_SERIES + 1);
		const other = r.series[r.series.length - 1]!;
		assert.equal(other.key, "__other");
		assert.equal(other.label, "Other (3)");
		assert.equal(new Set(r.series.slice(0, MAX_SERIES).map((s) => s.key)).size, MAX_SERIES);
	});

	it("keeps exactly 7 providers as 7 series with no Other", () => {
		const events = Array.from({ length: 7 }, (_, i) => ev({ key: `e${i}`, model: `p${i + 1}:m` }));
		const r = makeReport(events);
		assert.equal(r.series.length, 7);
		assert.equal(r.series.some((s) => s.key === "__other"), false);
	});

	it("bucket values sum to the bucket total", () => {
		const events = Array.from({ length: 9 }, (_, i) => ev({ key: `e${i}`, model: `p${i + 1}:m`, calls: [{ input: (i + 1) * 1000 }] }));
		const r = makeReport(events);
		assert.ok(r.buckets.length > 0);
		for (const b of r.buckets) {
			const sum = Object.values(b.values).reduce((a, v) => a + v, 0);
			assert.equal(sum, b.total);
		}
	});

	it("series token values sum to the total tokens", () => {
		const r = makeReport([
			ev({ key: "a", model: "openai:m" }),
			ev({ key: "b", model: "anthropic:m" }),
			ev({ key: "c", model: "google:m" }),
		]);
		assert.equal(r.series.reduce((a, s) => a + s.tokens, 0), r.total.tokens);
		assert.equal(r.total.tokens, 3300);
	});

	it("series cost values sum to the total cost", () => {
		const priced = [ev({ key: "a", model: "openai:m", calls: [{ input: 1_000_000 }] }), ev({ key: "b", model: "anthropic:m", calls: [{ input: 2_000_000 }] })];
		const r = makeReport(priced, { query: { ...BASE_QUERY, metric: "cost" } });
		assert.ok(r.total.costUsd !== null);
		const sum = r.series.reduce((a, s) => a + (s.costUsd ?? 0), 0);
		assert.ok(Math.abs(sum - r.total.costUsd) < 1e-9);
		assert.ok(Math.abs(r.total.costUsd - 3) < 1e-9);
	});

	it("kind filter practice excludes events with no session", () => {
		const sessions = new Map<string, SessionInfo>([
			["s1", { id: "s1", title: "Teach", kind: "teach", updatedAt: "" }],
			["s2", { id: "s2", title: "Practice", kind: "practice", updatedAt: "" }],
		]);
		const r = makeReport([ev({ key: "a", sessionId: "s1" }), ev({ key: "b", sessionId: "s2" }), ev({ key: "c" })], {
			sessions,
			query: { ...BASE_QUERY, kind: "practice" },
		});
		assert.equal(r.total.events, 1);
		assert.equal(r.series[0]!.sessions, 1);
	});

	it("sources filter keeps only the selected source", () => {
		const r = makeReport([ev({ key: "a", source: "job" }), ev({ key: "b", source: "plugin" })], {
			query: { ...BASE_QUERY, sources: ["job"] },
		});
		assert.equal(r.total.events, 1);
		assert.equal(r.series[0]!.tokens, 1100);
	});
});

// ---------------------------------------------------------------- buckets

describe("rangeBuckets", () => {
	it("7d gives 7 starts, the last being today's local midnight", () => {
		const b = rangeBuckets("7d", NOW);
		assert.equal(b.unit, "day");
		assert.equal(b.starts.length, 7);
		assert.equal(b.starts[6], startOfLocalDay(NOW));
	});

	it("24h gives 24 strictly increasing starts exactly one hour apart", () => {
		const b = rangeBuckets("24h", NOW);
		assert.equal(b.unit, "hour");
		assert.equal(b.starts.length, 24);
		for (let i = 1; i < b.starts.length; i++) {
			assert.ok(b.starts[i]! > b.starts[i - 1]!);
			assert.equal(b.starts[i]! - b.starts[i - 1]!, 3_600_000);
		}
	});

	it("all with an earliest 200 days ago uses weekly buckets", () => {
		const b = rangeBuckets("all", NOW, NOW - 200 * 86_400_000);
		assert.equal(b.unit, "week");
		assert.ok(b.starts.length > 0);
	});

	it("bucketIndex finds the last bucket at end-1 and -1 before start", () => {
		const b = rangeBuckets("7d", NOW);
		assert.equal(bucketIndex(b, b.end - 1), b.starts.length - 1);
		assert.equal(bucketIndex(b, b.start - 1), -1);
	});
});

// ---------------------------------------------------------------- providers / aliases

describe("aliasTarget", () => {
	it("prefers an exact alias over a wildcard", () => {
		assert.equal(
			aliasTarget("claude-code:opus", { "claude-code:opus": "anthropic:claude-opus-5-5", "claude-code:*": "anthropic:*" }),
			"anthropic:claude-opus-5-5",
		);
	});

	it("maps chatgpt:* to openai:* while keeping the model id", () => {
		assert.equal(aliasTarget("chatgpt:gpt-6.1-sol", { "chatgpt:*": "openai:*" }), "openai:gpt-6.1-sol");
		assert.equal(aliasTarget("chatgpt:gpt-6.1-sol", {}), null);
	});
});

describe("assignColors", () => {
	it("assigns the same slots regardless of input order", () => {
		const a = assignColors(["openai:m", "anthropic:m2", "google:m3"], "model");
		const b = assignColors(["google:m3", "openai:m", "anthropic:m2"], "model");
		assert.deepEqual(a, b);
	});

	it("steps claude-code and anthropic apart even though both pin slot 0", () => {
		const c = assignColors(["claude-code:opus", "anthropic:claude"], "model");
		assert.notEqual(c.get("claude-code:opus"), c.get("anthropic:claude"));
	});
});

// ---------------------------------------------------------------- resolver

describe("makeResolver", () => {
	it("lets an override beat a catalog entry", () => {
		const override: Price = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 3 };
		const catalogPrice: Price = { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 };
		const r = makeResolver({ overrides: { "openai:x": override }, aliases: {}, catalog: [{ provider: "openai", id: "x", cost: catalogPrice }] });
		assert.deepEqual(r("openai:x"), { price: override, basis: "api", origin: "override" });
	});

	it("marks a subscription model priced from the catalog as api-equivalent", () => {
		const p: Price = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 3 };
		const r = makeResolver({ overrides: {}, aliases: {}, catalog: [{ provider: "claude-code", id: "haiku", cost: p }] });
		assert.deepEqual(r("claude-code:haiku"), { price: p, basis: "api-equivalent", origin: "catalog" });
	});

	it("returns origin none for an unpriced, unaliased model", () => {
		const r = makeResolver({ overrides: {}, aliases: {}, catalog: [] });
		assert.deepEqual(r("mystery:model"), { price: null, basis: null, origin: "none" });
	});

	it("resolves a default alias through the snapshot with a via target", () => {
		const r = makeResolver({ overrides: {}, aliases: DEFAULT_ALIASES, catalog: [] });
		const got = r("chatgpt:gpt-6-luna");
		assert.equal(got.origin, "snapshot");
		assert.equal(got.basis, "api-equivalent");
		assert.equal(got.via, "openai:gpt-6-luna");
		assert.ok(got.price !== null);
	});
});

describe("overflow guards (final review, 04 Dec 2026)", () => {
	it("treats token counts above 2^53 as unknown, so cost can't become Infinity", () => {
		assert.equal(tokenCount(1e308), undefined);
		assert.equal(tokenCount(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
	});
	it("rejects prices above $1,000,000 per 1M tokens", () => {
		assert.equal(isValidPrice({ input: 1e308, output: 0, cacheRead: 0, cacheWrite: 0 }), false);
		assert.equal(isValidPrice({ input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0 }), true);
	});
	it("keeps the largest valid token count × largest valid price finite", () => {
		const max = Number.MAX_SAFE_INTEGER;
		const c = callCost({ input: max, output: max, cacheRead: max, cacheWrite: max }, { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 });
		assert.ok(Number.isFinite(c.input + c.output + c.cacheRead + c.cacheWrite));
		const ev = pluginLineToEvent({ timestamp: "2026-12-01T10:00:00Z", model: { provider: "a", id: "b" }, usage: { input: 1e308, output: 5 } }, "p", 1);
		assert.equal(ev?.calls[0]?.input, undefined);
	});
});
