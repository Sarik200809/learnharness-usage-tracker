import type {
	BreakdownRow,
	BucketUnit,
	Price,
	PriceRow,
	PricesPayload,
	RangeId,
	Report,
	ReportBucket,
	ReportQuery,
	ReportSeries,
	Settings,
	SourceId,
	SourceStatus,
} from "../src/core/types.ts";
import { prettyModel, providerLabel, sourceLabel } from "../src/core/format.ts";

export type FixtureId =
	| "showcase"
	| "two-subscriptions"
	| "many-series"
	| "api-priced"
	| "empty"
	| "empty-range"
	| "one-point"
	| "partial-sources"
	| "huge"
	| "error";

export const FIXTURE_OPTIONS: readonly { id: FixtureId; label: string }[] = [
	{ id: "showcase", label: "showcase (fake data for README screenshots)" },
	{ id: "two-subscriptions", label: "two-subscriptions (2 subscription providers)" },
	{ id: "many-series", label: "many-series (9 providers → Other)" },
	{ id: "api-priced", label: "api-priced (catalog, OpenRouter-billed, unpriced)" },
	{ id: "empty", label: "empty (no usage ever)" },
	{ id: "empty-range", label: "empty-range (zero in window)" },
	{ id: "one-point", label: "one-point (single active bucket)" },
	{ id: "partial-sources", label: "partial-sources (degraded sources)" },
	{ id: "huge", label: "huge (90d × 8 series, B/T, long names)" },
	{ id: "error", label: "error (backend failure banner)" },
];

interface SeedSeries {
	provider: string;
	model: string;
	colorIndex: number;
	weight: number;
	price: Price | null;
	approx: boolean;
	sessions: number;
	source: SourceId;
	kind: "teach" | "practice";
}

// Deterministic pseudo-random generator so screenshots are 100% reproducible.
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// Anchored at 2026-12-04 local midday so date labels look identical across runs.
const NOW_MS = new Date(2026, 11, 4, 14, 0, 0).getTime();
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function makeBuckets(range: RangeId): {
	starts: number[];
	unit: BucketUnit;
	rangeStart: number;
	rangeEnd: number;
} {
	if (range === "24h") {
		const endHour = Math.floor(NOW_MS / HOUR_MS) * HOUR_MS;
		const starts: number[] = [];
		for (let i = 23; i >= 0; i--) starts.push(endHour - i * HOUR_MS);
		return { starts, unit: "hour", rangeStart: starts[0]!, rangeEnd: NOW_MS };
	}
	const count = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : 120;
	const todayStart = new Date(2026, 11, 4, 0, 0, 0).getTime();
	const starts: number[] = [];
	for (let i = count - 1; i >= 0; i--) {
		const d = new Date(todayStart);
		d.setDate(d.getDate() - i);
		starts.push(d.getTime());
	}
	return { starts, unit: "day", rangeStart: starts[0]!, rangeEnd: NOW_MS };
}

function defaultSources(): SourceStatus[] {
	return [
		{ id: "conversation", status: "ok", records: 160, skipped: 0 },
		{ id: "extraction", status: "ok", records: 22, skipped: 0 },
		{ id: "job", status: "ok", records: 9, skipped: 0 },
		{ id: "plugin", status: "ok", records: 4, skipped: 0 },
	];
}

function getSeeds(fixture: FixtureId): {
	seeds: SeedSeries[];
	baseDailyTokens: number;
	sessionsMeta: { id: string; title: string; kind: "teach" | "practice"; weight: number }[];
} {
	if (fixture === "many-series") {
		const providers: [string, string, number, number][] = [
			["claude-code", "claude-code:opus", 0, 0.24],
			["chatgpt", "chatgpt:gpt-6.1-sol", 1, 0.20],
			["google", "google:gemini-4-neon", 2, 0.16],
			["openrouter", "openrouter:deepseek-v4", 3, 0.12],
			["xai-subscription", "xai-subscription:grok-4", 4, 0.09],
			["github-copilot-subscription", "github-copilot-subscription:gpt-5", 5, 0.07],
			["mistral", "mistral:mistral-large", 6, 0.05],
			["groq", "groq:llama-4-70b", 7, 0.04],
			["ollama", "ollama:qwen3-32b", 0, 0.03],
		];
		return {
			baseDailyTokens: 28_000_000,
			seeds: providers.map(([provider, model, colorIndex, weight], idx) => ({
				provider,
				model,
				colorIndex,
				weight,
				price: provider === "ollama" ? null : { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
				approx: provider === "claude-code" || provider === "chatgpt" || provider.includes("subscription"),
				sessions: Math.max(1, Math.round(weight * 32)),
				source: idx % 3 === 0 ? "extraction" : "conversation",
				kind: idx % 2 === 0 ? "teach" : "practice",
			})),
			sessionsMeta: [
				{ id: "sess-1", title: "Electrostatics & Gauss's Law problem set", kind: "practice", weight: 0.32 },
				{ id: "sess-2", title: "Organic chemistry reaction mechanisms", kind: "teach", weight: 0.26 },
				{ id: "sess-3", title: "Linear transformations & eigenvalues", kind: "teach", weight: 0.22 },
				{ id: "sess-4", title: "Thermodynamics cyclic processes drill", kind: "practice", weight: 0.20 },
			],
		};
	}

	if (fixture === "showcase") {
		// Made-up, non-personal data for the README screenshot.
		const showcase: [string, string, number, number, Price | null, boolean, number, SourceId, "teach" | "practice"][] = [
			["claude-code", "claude-code:opus", 0, 0.34, { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 }, true, 9, "conversation", "teach"],
			["chatgpt", "chatgpt:gpt-6.1-sol", 1, 0.29, { input: 2.5, output: 10, cacheRead: 0.625, cacheWrite: 2.5 }, true, 7, "conversation", "practice"],
			["google", "google:gemini-4-neon", 2, 0.21, { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 1.25 }, false, 5, "extraction", "teach"],
			["openrouter", "openrouter:deepseek-v4.1", 3, 0.11, { input: 0.27, output: 1.1, cacheRead: 0.07, cacheWrite: 0.27 }, false, 4, "job", "practice"],
			["claude-code", "claude-code:haiku", 0, 0.05, { input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 }, true, 3, "plugin", "teach"],
		];
		return {
			baseDailyTokens: 18_000_000,
			seeds: showcase.map(([provider, model, colorIndex, weight, price, approx, sessions, source, kind]) => ({
				provider, model, colorIndex, weight, price, approx, sessions, source, kind,
			})),
			sessionsMeta: [
				{ id: "demo-1", title: "Projectile motion: worked examples", kind: "teach", weight: 0.27 },
				{ id: "demo-2", title: "Organic chemistry naming drill", kind: "practice", weight: 0.22 },
				{ id: "demo-3", title: "Matrices and determinants", kind: "teach", weight: 0.19 },
				{ id: "demo-4", title: "French Revolution: causes and timeline", kind: "teach", weight: 0.14 },
				{ id: "demo-5", title: "Probability practice set", kind: "practice", weight: 0.10 },
				{ id: "demo-6", title: "Intro to sorting algorithms", kind: "teach", weight: 0.08 },
			],
		};
	}

	if (fixture === "api-priced") {
		return {
			baseDailyTokens: 16_000_000,
			seeds: [
				{
					provider: "anthropic",
					model: "anthropic:claude-sonnet-4",
					colorIndex: 0,
					weight: 0.35,
					price: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
					approx: false,
					sessions: 7,
					source: "conversation",
					kind: "teach",
				},
				{
					provider: "google",
					model: "google:gemini-2.5-pro",
					colorIndex: 2,
					weight: 0.30,
					price: { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 1.25 },
					approx: false,
					sessions: 5,
					source: "extraction",
					kind: "practice",
				},
				{
					provider: "openai",
					model: "openai:gpt-5.2",
					colorIndex: 1,
					weight: 0.15,
					price: { input: 2.5, output: 10, cacheRead: 0.625, cacheWrite: 2.5 },
					approx: false,
					sessions: 3,
					source: "job",
					kind: "teach",
				},
				{
					provider: "openrouter",
					model: "openrouter:deepseek/deepseek-v4.1-flash",
					colorIndex: 3,
					weight: 0.10,
					price: { input: 0.0503, output: 0.48, cacheRead: 0.018, cacheWrite: 0.0503 },
					approx: false,
					sessions: 2,
					source: "conversation",
					kind: "teach",
				},
				{
					provider: "ollama",
					model: "ollama:qwen3-32b-local",
					colorIndex: 6,
					weight: 0.10,
					price: null,
					approx: false,
					sessions: 2,
					source: "plugin",
					kind: "practice",
				},
			],
			sessionsMeta: [
				{ id: "sess-api-1", title: "Wave optics interference derivations", kind: "teach", weight: 0.42 },
				{ id: "sess-api-2", title: "Calculus timed drill", kind: "practice", weight: 0.33 },
				{ id: "sess-api-3", title: "Recursion and memoization", kind: "teach", weight: 0.25 },
			],
		};
	}

	if (fixture === "huge") {
		const entries: [string, string, number, number][] = [
			["claude-code", "claude-code:claude-opus-5-5-extended-thinking-preview-20261101", 0, 0.25],
			["chatgpt", "chatgpt:gpt-6.1-sol-reasoning-high-context-128k", 1, 0.22],
			["google", "google:gemini-4-carbon-ultra-long-context-experimental", 2, 0.16],
			["openrouter", "openrouter:anthropic/claude-sonnet-5-5-beta-nitro-provider", 3, 0.12],
			["xai-subscription", "xai-subscription:grok-4-heavy-reasoning", 4, 0.09],
			["deepseek", "deepseek:deepseek-v4.1-pro-reasoner", 5, 0.07],
			["ollama", "ollama:llama-4-maverick-400b-q4", 6, 0.05],
			["openai", "openai:o4-mini-high-throughput", 7, 0.04],
		];
		return {
			baseDailyTokens: 92_000_000,
			seeds: entries.map(([provider, model, colorIndex, weight], idx) => ({
				provider,
				model,
				colorIndex,
				weight,
				price: provider === "ollama" ? null : { input: 5, output: 20, cacheRead: 0.5, cacheWrite: 6.25 },
				approx: provider === "claude-code" || provider === "chatgpt" || provider === "xai-subscription",
				sessions: Math.max(4, Math.round(weight * 420)),
				source: (["conversation", "extraction", "job", "plugin"] as const)[idx % 4]!,
				kind: idx % 2 === 0 ? "teach" : "practice",
			})),
			sessionsMeta: [
				{
					id: "sess-xss",
					title: "<img src=x onerror=alert(1)> Electrostatics & Integration Review",
					kind: "teach",
					weight: 0.30,
				},
				{
					id: "sess-long",
					title: "Complete Physics, Chemistry and Mathematics Revision Marathon With A Very Long Title That Must Truncate Cleanly",
					kind: "practice",
					weight: 0.28,
				},
				{ id: "sess-3", title: "Differential equations boundary problems", kind: "practice", weight: 0.22 },
				{ id: "sess-4", title: "Coordination compounds crystal field theory", kind: "teach", weight: 0.20 },
			],
		};
	}

	// Default: `two-subscriptions` (also used as base for `one-point` and `partial-sources`)
	return {
		baseDailyTokens: 14_500_000,
		seeds: [
			{
				provider: "chatgpt",
				model: "chatgpt:gpt-6.1-sol",
				colorIndex: 1,
				weight: 0.52,
				price: { input: 2.5, output: 10, cacheRead: 0.625, cacheWrite: 2.5 },
				approx: true,
				sessions: 4,
				source: "conversation",
				kind: "teach",
			},
			{
				provider: "claude-code",
				model: "claude-code:opus",
				colorIndex: 0,
				weight: 0.28,
				price: { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
				approx: true,
				sessions: 2,
				source: "conversation",
				kind: "practice",
			},
			{
				provider: "chatgpt",
				model: "chatgpt:gpt-6-luna",
				colorIndex: 1,
				weight: 0.12,
				price: { input: 0.5, output: 2, cacheRead: 0.125, cacheWrite: 0.5 },
				approx: true,
				sessions: 2,
				source: "extraction",
				kind: "teach",
			},
			{
				provider: "claude-code",
				model: "claude-code:haiku",
				colorIndex: 0,
				weight: 0.08,
				price: { input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 },
				approx: true,
				sessions: 1,
				source: "job",
				kind: "teach",
			},
		],
		sessionsMeta: [
			{ id: "sess-bio", title: "Photosynthesis and the light reactions", kind: "teach", weight: 0.28 },
			{ id: "sess-geo", title: "Geometry proofs practice", kind: "practice", weight: 0.22 },
			{ id: "sess-hist", title: "World War I: causes", kind: "teach", weight: 0.18 },
			{ id: "sess-lang", title: "Spanish verb conjugation drill", kind: "teach", weight: 0.14 },
			{ id: "sess-stats", title: "Statistics: hypothesis testing", kind: "practice", weight: 0.10 },
			{ id: "sess-cs", title: "Intro to sorting algorithms", kind: "teach", weight: 0.08 },
		],
	};
}

export function buildFixtureReport(
	fixture: FixtureId,
	query: ReportQuery,
	settings: Settings,
	overrides: Readonly<Record<string, Price | null>>,
	revision = 1,
): Report {
	const { starts, unit, rangeStart, rangeEnd } = makeBuckets(query.range);

	const sources = defaultSources();
	if (fixture === "partial-sources") {
		sources[2] = {
			id: "job",
			status: "unavailable",
			records: 0,
			skipped: 9,
			reason: "unrecognized file format",
		};
		sources[3] = {
			id: "plugin",
			status: "partial",
			records: 3,
			skipped: 2,
			reason: "2 lines failed schema validation",
		};
	}

	if (fixture === "empty") {
		return {
			query,
			generatedAt: NOW_MS,
			revision,
			rangeStart,
			rangeEnd,
			bucket: unit,
			total: {
				tokens: 0,
				costUsd: null,
				approxCost: false,
				sessions: 0,
				turns: 0,
				calls: 0,
				events: 0,
				unpricedEvents: 0,
				approximateEvents: 0,
				billedUsd: null,
				adjustedEvents: 0,
			},
			series: [],
			buckets: starts.map((start) => ({ start, values: {}, total: 0 })),
			totals: {
				processed: 0,
				cachedInput: 0,
				uncachedInput: 0,
				cacheWrite: 0,
				output: 0,
				reasoning: null,
				cacheSavingsUsd: null,
				cacheHitRate: null,
				costByType: null,
			},
			breakdown: [],
			breakdownTotal: 0,
			sources: sources.map((s) => ({ ...s, records: 0 })),
			hasAnyUsage: false,
			settings,
		};
	}

	if (fixture === "empty-range") {
		return {
			query,
			generatedAt: NOW_MS,
			revision,
			rangeStart,
			rangeEnd,
			bucket: unit,
			total: {
				tokens: 0,
				costUsd: null,
				approxCost: false,
				sessions: 0,
				turns: 0,
				calls: 0,
				events: 0,
				unpricedEvents: 0,
				approximateEvents: 0,
				billedUsd: null,
				adjustedEvents: 0,
			},
			series: [],
			buckets: starts.map((start) => ({ start, values: {}, total: 0 })),
			totals: {
				processed: 0,
				cachedInput: 0,
				uncachedInput: 0,
				cacheWrite: 0,
				output: 0,
				reasoning: null,
				cacheSavingsUsd: null,
				cacheHitRate: null,
				costByType: null,
			},
			breakdown: [],
			breakdownTotal: 0,
			sources,
			hasAnyUsage: true,
			settings,
		};
	}

	const { seeds: allSeeds, baseDailyTokens, sessionsMeta } = getSeeds(fixture);

	// Apply Source & Kind filters
	const activeSeeds = allSeeds.filter((s) => {
		if (query.sources.length > 0 && !query.sources.includes(s.source)) return false;
		if (query.kind !== "all" && s.kind !== query.kind) return false;
		return true;
	});

	if (activeSeeds.length === 0) {
		return buildFixtureReport("empty-range", query, settings, overrides, revision);
	}

	const rand = mulberry32(fixture.length * 1337 + starts.length * 31);
	const scalePerBucket = unit === "hour" ? baseDailyTokens / 16 : baseDailyTokens;

	// Build raw series keyed by groupBy
	interface AccSeries {
		key: string;
		label: string;
		colorIndex: number;
		tokens: number;
		costUsd: number;
		hasPriced: boolean;
		approxCost: boolean;
		sessions: number;
		calls: number;
		bucketVals: number[];
	}

	const groupMap = new Map<string, AccSeries>();
	const modelAcc = new Map<
		string,
		{
			model: string;
			provider: string;
			colorIndex: number;
			tokens: number;
			costUsd: number;
			hasPriced: boolean;
			approxCost: boolean;
			calls: number;
		}
	>();

	const bucketTokensTotal = new Array<number>(starts.length).fill(0);
	const bucketCostTotal = new Array<number>(starts.length).fill(0);
	const bucketHasPriced = new Array<boolean>(starts.length).fill(false);

	let grandCached = 0;
	let grandInput = 0;
	let grandCacheWrite = 0;
	let grandOutput = 0;
	let grandReasoning = 0;
	let grandCacheSavings = 0;
	let anyPriced = false;
	let anyApprox = false;
	let unpricedEvents = 0;
	let costInput = 0;
	let costCacheRead = 0;
	let costCacheWrite = 0;
	let costOutput = 0;

	const singleIdx = Math.floor(starts.length * 0.65);

	for (const seed of activeSeeds) {
		const effectivePrice =
			overrides[seed.model] !== undefined
				? overrides[seed.model]!
				: seed.approx && !settings.showApiEquivalent
					? null
					: seed.price;
		const isApprox = seed.approx && overrides[seed.model] === undefined;

		let groupKey: string;
		let groupLabel: string;
		let groupColor: number;
		if (query.groupBy === "provider") {
			groupKey = seed.provider;
			groupLabel = providerLabel(seed.provider);
			groupColor = seed.colorIndex;
		} else if (query.groupBy === "model") {
			groupKey = seed.model;
			groupLabel = prettyModel(seed.model, false);
			groupColor = seed.colorIndex;
		} else {
			groupKey = seed.source;
			groupLabel = sourceLabel(seed.source);
			groupColor =
				seed.source === "conversation"
					? 1
					: seed.source === "extraction"
						? 2
						: seed.source === "job"
							? 4
							: 3;
		}

		let g = groupMap.get(groupKey);
		if (!g) {
			g = {
				key: groupKey,
				label: groupLabel,
				colorIndex: groupColor,
				tokens: 0,
				costUsd: 0,
				hasPriced: false,
				approxCost: false,
				sessions: 0,
				calls: 0,
				bucketVals: new Array<number>(starts.length).fill(0),
			};
			groupMap.set(groupKey, g);
		}
		g.sessions = Math.max(g.sessions, seed.sessions);

		let m = modelAcc.get(seed.model);
		if (!m) {
			m = {
				model: seed.model,
				provider: seed.provider,
				colorIndex: seed.colorIndex,
				tokens: 0,
				costUsd: 0,
				hasPriced: false,
				approxCost: false,
				calls: 0,
			};
			modelAcc.set(seed.model, m);
		}

		for (let i = 0; i < starts.length; i++) {
			let active = true;
			if (fixture === "one-point") {
				active = i === singleIdx;
			} else if (fixture === "showcase") {
				active = rand() > 0.1;
			} else {
				// Realistic bursts & quiet days
				const wave = Math.sin(i * 0.45 + seed.colorIndex) * 0.5 + 0.5;
				active = rand() < 0.35 + wave * 0.45;
			}
			if (!active) continue;

			const spike =
				fixture === "showcase"
					? 0.45 + (Math.sin(i * 0.33 + seed.colorIndex * 1.7) * 0.5 + 0.5) * 0.9 + rand() * 0.35
					: rand() < 0.14
						? 2.4 + rand() * 1.8
						: 0.35 + rand() * 1.1;
			const toks = Math.round(scalePerBucket * seed.weight * spike);
			const cached = Math.round(toks * 0.86);
			const uncached = Math.round(toks * 0.075);
			const cacheWrite = Math.round(toks * 0.035);
			const output = Math.max(1, toks - cached - uncached - cacheWrite);
			const reasoning = Math.round(output * 0.35);

			grandCached += cached;
			grandInput += uncached;
			grandCacheWrite += cacheWrite;
			grandOutput += output;
			grandReasoning += reasoning;

			let usd: number | null = null;
			if (effectivePrice) {
				const cIn = (uncached * effectivePrice.input) / 1e6;
				const cCr = (cached * effectivePrice.cacheRead) / 1e6;
				const cCw = (cacheWrite * effectivePrice.cacheWrite) / 1e6;
				const cOut = (output * effectivePrice.output) / 1e6;
				usd = cIn + cCr + cCw + cOut;
				costInput += cIn;
				costCacheRead += cCr;
				costCacheWrite += cCw;
				costOutput += cOut;
				grandCacheSavings += (cached * Math.max(0, effectivePrice.input - effectivePrice.cacheRead)) / 1e6;
				anyPriced = true;
				if (isApprox) anyApprox = true;
			} else {
				unpricedEvents += 1;
			}

			const callsInBucket = Math.max(1, Math.round(toks / 240_000));
			g.tokens += toks;
			g.calls += callsInBucket;
			m.tokens += toks;
			m.calls += callsInBucket;
			if (usd !== null) {
				g.costUsd += usd;
				g.hasPriced = true;
				if (isApprox) g.approxCost = true;
				m.costUsd += usd;
				m.hasPriced = true;
				if (isApprox) m.approxCost = true;
				bucketCostTotal[i]! += usd;
				bucketHasPriced[i] = true;
			}
			bucketTokensTotal[i]! += toks;
			g.bucketVals[i]! += query.metric === "cost" ? (usd ?? 0) : toks;
		}
	}

	const grandTokens = grandCached + grandInput + grandCacheWrite + grandOutput;
	const grandCost = anyPriced ? costInput + costCacheRead + costCacheWrite + costOutput : null;
	const isCost = query.metric === "cost";
	const activeTotal = isCost ? (grandCost ?? 0) : grandTokens;

	// Sort groups desc by active metric; cap at 6 + __other
	const sorted = Array.from(groupMap.values()).sort((a, b) => {
		const av = isCost ? (a.hasPriced ? a.costUsd : -1) : a.tokens;
		const bv = isCost ? (b.hasPriced ? b.costUsd : -1) : b.tokens;
		if (bv !== av) return bv - av;
		return b.tokens - a.tokens;
	});

	const top = sorted.slice(0, 6);
	const tail = sorted.slice(6);

	const finalSeries: ReportSeries[] = top.map((s) => ({
		key: s.key,
		label: s.label,
		colorIndex: s.colorIndex,
		tokens: s.tokens,
		costUsd: s.hasPriced ? s.costUsd : null,
		approxCost: s.approxCost,
		sessions: s.sessions,
		calls: s.calls,
		share:
			activeTotal > 0
				? (isCost ? (s.hasPriced ? s.costUsd : 0) : s.tokens) / activeTotal
				: 0,
	}));

	const otherVals = new Array<number>(starts.length).fill(0);
	if (tail.length > 0) {
		let oTokens = 0;
		let oCost = 0;
		let oPriced = false;
		let oApprox = false;
		let oSessions = 0;
		let oCalls = 0;
		for (const t of tail) {
			oTokens += t.tokens;
			if (t.hasPriced) {
				oCost += t.costUsd;
				oPriced = true;
				if (t.approxCost) oApprox = true;
			}
			oSessions += t.sessions;
			oCalls += t.calls;
			for (let i = 0; i < starts.length; i++) {
				otherVals[i]! += t.bucketVals[i]!;
			}
		}
		finalSeries.push({
			key: "__other",
			label: `Other (${tail.length})`,
			colorIndex: -1,
			tokens: oTokens,
			costUsd: oPriced ? oCost : null,
			approxCost: oApprox,
			sessions: oSessions,
			calls: oCalls,
			share:
				activeTotal > 0 ? (isCost ? (oPriced ? oCost : 0) : oTokens) / activeTotal : 0,
		});
	}

	const buckets: ReportBucket[] = starts.map((start, i) => {
		const values: Record<string, number> = {};
		let sum = 0;
		for (const s of top) {
			const v = s.bucketVals[i]!;
			if (v > 0) values[s.key] = v;
			sum += v;
		}
		if (tail.length > 0) {
			const ov = otherVals[i]!;
			if (ov > 0) values.__other = ov;
			sum += ov;
		}
		return { start, values, total: sum };
	});

	// Breakdown rows
	let allRows: BreakdownRow[] = [];
	if (query.breakdown === "model") {
		allRows = Array.from(modelAcc.values())
			.sort((a, b) => {
				const av = isCost ? (a.hasPriced ? a.costUsd : -1) : a.tokens;
				const bv = isCost ? (b.hasPriced ? b.costUsd : -1) : b.tokens;
				if (bv !== av) return bv - av;
				return b.tokens - a.tokens;
			})
			.map((m) => ({
				key: m.model,
				label: prettyModel(m.model, false),
				sub: providerLabel(m.provider),
				colorIndex: m.colorIndex,
				costUsd: m.hasPriced ? m.costUsd : null,
				approxCost: m.approxCost,
				tokens: m.tokens,
				share:
					activeTotal > 0
						? (isCost ? (m.hasPriced ? m.costUsd : 0) : m.tokens) / activeTotal
						: 0,
				calls: m.calls,
				turns: Math.round(m.calls * 0.45),
			}));
	} else if (query.breakdown === "day") {
		// Newest first
		for (let i = starts.length - 1; i >= 0; i--) {
			const toks = bucketTokensTotal[i]!;
			const cost = bucketHasPriced[i] ? bucketCostTotal[i]! : null;
			const start = starts[i]!;
			const sessionsInDay = toks > 0 ? Math.max(1, Math.min(6, Math.round(toks / 8_000_000))) : 0;
			allRows.push({
				key: String(start),
				label: new Date(start).toDateString(),
				costUsd: cost,
				approxCost: anyApprox,
				tokens: toks,
				share: activeTotal > 0 ? (isCost ? (cost ?? 0) : toks) / activeTotal : 0,
				calls: toks > 0 ? Math.max(1, Math.round(toks / 240_000)) : 0,
				turns: toks > 0 ? Math.max(1, Math.round(toks / 540_000)) : 0,
				sessions: sessionsInDay,
				at: start,
			});
		}
	} else {
		const filteredSessions = sessionsMeta.filter(
			(s) => query.kind === "all" || s.kind === query.kind,
		);
		const weightSum = filteredSessions.reduce((a, s) => a + s.weight, 0) || 1;
		allRows = filteredSessions.map((s, idx) => {
			const frac = s.weight / weightSum;
			const toks = Math.round(grandTokens * frac);
			const cost = grandCost !== null ? grandCost * frac : null;
			return {
				key: s.id,
				label: s.title,
				costUsd: cost,
				approxCost: anyApprox,
				tokens: toks,
				share: frac,
				calls: Math.max(4, Math.round((grandTokens / 220_000) * frac)),
				turns: Math.max(2, Math.round((grandTokens / 500_000) * frac)),
				sessionId: s.id,
				sessionKind: s.kind,
				at: NOW_MS - idx * 2 * DAY_MS,
			};
		});
	}

	const limit = query.limit ?? 50;
	const promptTokens = grandInput + grandCached + grandCacheWrite;
	const totalSessions =
		fixture === "huge"
			? 612
			: fixture === "two-subscriptions"
				? 8
				: fixture === "showcase"
					? 14
					: sessionsMeta.length;
	const totalTurns =
		fixture === "huge" ? 8420 : fixture === "two-subscriptions" ? 160 : fixture === "showcase" ? 342 : 94;
	const totalCalls = Math.max(totalTurns, Math.round(grandTokens / 210_000));

	return {
		query,
		generatedAt: NOW_MS,
		revision,
		rangeStart,
		rangeEnd,
		bucket: unit,
		total: {
			tokens: grandTokens,
			costUsd: grandCost,
			approxCost: anyApprox,
			sessions: totalSessions,
			turns: totalTurns,
			calls: totalCalls,
			events: totalTurns + 31,
			unpricedEvents,
			approximateEvents: fixture === "two-subscriptions" ? 4 : 0,
			// api-priced: part of the cost was billed by OpenRouter; its extraction runs were scaled.
			// The OpenRouter seed is ~0.4% of the fake cost; ~82% of its calls were billed.
			billedUsd: fixture === "api-priced" && grandCost !== null ? grandCost * 0.0033 : null,
			adjustedEvents: fixture === "api-priced" ? 6 : 0,
		},
		series: finalSeries,
		buckets,
		totals: {
			processed: grandTokens,
			cachedInput: grandCached,
			uncachedInput: grandInput,
			cacheWrite: grandCacheWrite,
			output: grandOutput,
			reasoning: grandReasoning > 0 ? grandReasoning : null,
			cacheSavingsUsd: anyPriced && grandCached > 0 ? grandCacheSavings : null,
			cacheHitRate: promptTokens > 0 ? grandCached / promptTokens : null,
			costByType: anyPriced
				? {
						input: costInput,
						output: costOutput,
						cacheRead: costCacheRead,
						cacheWrite: costCacheWrite,
					}
				: null,
		},
		breakdown: allRows.slice(0, limit),
		breakdownTotal: allRows.length,
		sources,
		hasAnyUsage: true,
		settings,
	};
}

export function buildFixturePrices(
	fixture: FixtureId,
	overrides: Readonly<Record<string, Price | null>>,
	onlineEnabled = true,
): PricesPayload {
	const online = {
		enabled: onlineEnabled,
		source: "OpenRouter",
		fetchedAt: onlineEnabled ? NOW_MS - 3 * HOUR_MS : null,
		models: onlineEnabled ? 468 : 0,
		error: null,
		fetching: false,
	};
	if (fixture === "empty") {
		return { rows: [], snapshotDate: "04 Dec 2026", online };
	}
	const { seeds } = getSeeds(fixture);
	// Same all-time token totals the dashboard shows, so the two pages agree.
	const allTime = buildFixtureReport(
		fixture,
		{ range: "all", metric: "tokens", groupBy: "model", sources: [], kind: "all", breakdown: "model", limit: 1000 },
		{ version: 1, defaultRange: "all", defaultMetric: "tokens", defaultGroup: "model", defaultBreakdown: "model", showApiEquivalent: true, onlinePrices: onlineEnabled },
		{},
	);
	const tokensOf = new Map(allTime.breakdown.map((r) => [r.key, r.tokens]));
	const rows: PriceRow[] = seeds.map((s) => {
		const override = overrides[s.model] ?? null;
		const resolvedPrice = override ?? s.price;
		const origin = override
			? "override"
			: s.price === null
				? "none"
				: onlineEnabled
					? "online"
					: s.approx
						? "snapshot"
						: "catalog";
		return {
			model: s.model,
			label: prettyModel(s.model),
			tokens: tokensOf.get(s.model) ?? 0,
			resolved: {
				price: resolvedPrice,
				basis: resolvedPrice ? (s.approx ? "api-equivalent" : "api") : null,
				origin,
				via: s.approx && !override && s.price ? apiTwin(s.model) : undefined,
				billedRatio: s.provider === "openrouter" ? 3.6 : undefined,
			},
			override,
			alias: s.approx ? apiTwin(s.model) : null,
			billedShare: s.provider === "openrouter" ? 0.82 : 0,
		};
	});
	return { rows, snapshotDate: "04 Dec 2026", online };
}

/** Subscription model → the API model it is priced as (fixture-only approximation). */
function apiTwin(model: string): string {
	const id = model.slice(model.indexOf(":") + 1);
	if (model.startsWith("claude-code:")) return `anthropic:claude-${id}-5-5`;
	return `openai:${id}`;
}
