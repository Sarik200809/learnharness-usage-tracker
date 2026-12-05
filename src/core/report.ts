/**
 * buildReport: events → the dashboard's Report. Pure: no clock, fs or host access;
 * everything comes in through the arguments (docs/development.md: Data, Pricing).
 */
import { rangeBuckets, bucketIndex } from "./buckets.ts";
import { eventCost, withBilledRatios, type EventCost } from "./pricing.ts";
import { assignColors, canonicalModel, canonicalProvider, OTHER_KEY, providerOf, modelIdOf } from "./providers.ts";
import { processed, sumCalls } from "./tokens.ts";
import type {
	BreakdownRow, GroupId, Report, ReportBucket, ReportQuery, ReportSeries, ReportTotals,
	ResolvedPrice, SessionInfo, Settings, SourceStatus, UsageEvent,
} from "./types.ts";

export interface ReportInput {
	events: readonly UsageEvent[];
	sessions: ReadonlyMap<string, SessionInfo>;
	query: ReportQuery;
	priceOf: (model: string) => ResolvedPrice;
	settings: Settings;
	sources: SourceStatus[];
	now: number;
	revision: number;
	/** Display label for a provider id (frontend owns formatting; backend passes the same table). */
	providerLabel?: (provider: string) => string;
}

/** Max named series before the rest fold into "Other". */
export const MAX_SERIES = 6;
const DEFAULT_LIMIT = 50;

interface Acc {
	tokens: number;
	turns: number;
	cost: number;
	priced: boolean;
	approx: boolean;
	calls: number;
	sessions: Set<string>;
}
const acc = (): Acc => ({ tokens: 0, turns: 0, cost: 0, priced: false, approx: false, calls: 0, sessions: new Set() });

function add(a: Acc, ev: UsageEvent, tokens: number, cost: EventCost): void {
	a.tokens += tokens;
	if (ev.source === "conversation") a.turns++;
	a.calls += callCount(ev);
	if (cost.usd !== null) { a.cost += cost.usd; a.priced = true; if (cost.approx) a.approx = true; /* api-equivalent only; aggregate jobs → approximateEvents */ }
	if (ev.sessionId) a.sessions.add(ev.sessionId);
}

export function callCount(ev: UsageEvent): number {
	return ev.aggregate && ev.callCount !== undefined ? ev.callCount : ev.calls.length;
}

function seriesKey(ev: UsageEvent, groupBy: GroupId): string {
	if (groupBy === "provider") return canonicalProvider(providerOf(ev.model));
	if (groupBy === "model") return canonicalModel(ev.model);
	return ev.source;
}

const SOURCE_LABELS: Record<string, string> = { conversation: "Conversation", extraction: "Graph extraction", job: "Background jobs", plugin: "Plugins" };

function seriesLabel(key: string, groupBy: GroupId, providerLabel: (p: string) => string): string {
	if (groupBy === "provider") return providerLabel(key);
	if (groupBy === "model") return `${modelIdOf(key)} · ${providerLabel(providerOf(key))}`;
	return Object.hasOwn(SOURCE_LABELS, key) ? SOURCE_LABELS[key]! : key;
}

/** Metric value of an accumulator: tokens, or dollars (0 when unpriced). */
function metricOf(a: Acc, metric: ReportQuery["metric"]): number {
	return metric === "tokens" ? a.tokens : a.cost;
}

/** Sort: metric desc; in Cost, unpriced rows go last, ordered by tokens. */
function compareAcc(metric: ReportQuery["metric"]) {
	return (x: Acc, y: Acc): number => {
		if (metric === "cost" && x.priced !== y.priced) return x.priced ? -1 : 1;
		return metricOf(y, metric) - metricOf(x, metric) || y.tokens - x.tokens;
	};
}

const share = (v: number, total: number): number => (total > 0 && Number.isFinite(v) ? v / total : 0);

export function filterEvents(events: readonly UsageEvent[], query: ReportQuery, sessions: ReadonlyMap<string, SessionInfo>): UsageEvent[] {
	const sources = new Set(query.sources);
	return events.filter((ev) => {
		if (sources.size > 0 && !sources.has(ev.source)) return false;
		if (query.kind !== "all") {
			const kind = ev.sessionId ? sessions.get(ev.sessionId)?.kind : undefined;
			if (kind !== query.kind) return false;
		}
		return true;
	});
}

export function buildReport(input: ReportInput): Report {
	const { query, settings, now, sessions } = input;
	const providerLabel = input.providerLabel ?? ((p: string) => p);
	const filtered = filterEvents(input.events, query, sessions);
	const earliest = filtered.reduce<number | undefined>((m, ev) => (m === undefined || ev.at < m ? ev.at : m), undefined);
	const range = rangeBuckets(query.range, now, earliest);

	// Colors are assigned over every key in the (unranged) data so they stay put across ranges.
	const colors = assignColors(input.events.map((ev) => seriesKey(ev, query.groupBy)), query.groupBy);

	// Ratios are fitted over all events (not just this range) so a model's estimate is stable.
	const fitted = withBilledRatios(input.events, input.priceOf);
	const priceCache = new Map<string, ResolvedPrice>();
	const priceOf = (model: string): ResolvedPrice => {
		let p = priceCache.get(model);
		if (!p) { p = fitted(model); priceCache.set(model, p); }
		return p;
	};

	const total = acc();
	const bySeries = new Map<string, Acc>();
	const byModel = new Map<string, Acc>();
	const bySession = new Map<string, Acc & { last: number }>();
	const byBucket = range.starts.map(() => acc());
	const bucketSeries = range.starts.map(() => new Map<string, number>());
	const tokenParts = { cachedInput: 0, uncachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0, reasoningSeen: false };
	const costByType = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	let costTypeSeen = false;
	let savings = 0;
	let savingsSeen = false;
	let turns = 0;
	let events = 0;
	let unpricedEvents = 0;
	let approximateEvents = 0;
	let billedUsd = 0;
	let billedSeen = false;
	let adjustedEvents = 0;

	for (const ev of filtered) {
		const bi = bucketIndex(range, ev.at);
		if (bi < 0) continue;
		events++;
		if (ev.source === "conversation") turns++;
		const sums = sumCalls(ev.calls);
		const tokens = processed(sums);
		const cost = eventCost(ev, priceOf(ev.model), settings.showApiEquivalent);
		if (cost.usd === null || cost.incomplete) unpricedEvents++;
		if (cost.usd !== null && cost.aggregate) approximateEvents++;
		if (cost.adjusted) adjustedEvents++;
		if (ev.calls.some((c) => c.costUsd !== undefined)) { billedUsd += cost.billed; billedSeen = true; }

		tokenParts.cachedInput += sums.cacheRead ?? 0;
		tokenParts.uncachedInput += sums.input ?? 0;
		tokenParts.cacheWrite += sums.cacheWrite ?? 0;
		tokenParts.output += sums.output ?? 0;
		if (sums.reasoning !== undefined) { tokenParts.reasoning += sums.reasoning; tokenParts.reasoningSeen = true; }
		if (cost.byType) {
			costTypeSeen = true;
			costByType.input += cost.byType.input;
			costByType.output += cost.byType.output;
			costByType.cacheRead += cost.byType.cacheRead;
			costByType.cacheWrite += cost.byType.cacheWrite;
		}
		if (cost.savings !== null) { savings += cost.savings; savingsSeen = true; }

		add(total, ev, tokens, cost);
		const key = seriesKey(ev, query.groupBy);
		let s = bySeries.get(key);
		if (!s) { s = acc(); bySeries.set(key, s); }
		add(s, ev, tokens, cost);
		const modelKey = canonicalModel(ev.model);
		let m = byModel.get(modelKey);
		if (!m) { m = acc(); byModel.set(modelKey, m); }
		add(m, ev, tokens, cost);
		if (ev.sessionId) {
			let ss = bySession.get(ev.sessionId);
			if (!ss) { ss = { ...acc(), last: 0 }; bySession.set(ev.sessionId, ss); }
			add(ss, ev, tokens, cost);
			if (ev.at > ss.last) ss.last = ev.at;
		}
		add(byBucket[bi]!, ev, tokens, cost);
		const value = query.metric === "tokens" ? tokens : (cost.usd ?? 0);
		const bs = bucketSeries[bi]!;
		bs.set(key, (bs.get(key) ?? 0) + value);
	}

	const metricTotal = metricOf(total, query.metric);

	// Series: top MAX_SERIES, the rest folded into "Other" (only when 2+ would fold).
	const ranked = [...bySeries.entries()].sort((a, b) => compareAcc(query.metric)(a[1], b[1]));
	const keep = ranked.length <= MAX_SERIES + 1 ? ranked : ranked.slice(0, MAX_SERIES);
	const folded = ranked.length <= MAX_SERIES + 1 ? [] : ranked.slice(MAX_SERIES);
	const series: ReportSeries[] = keep.map(([key, a]) => toSeries(key, seriesLabel(key, query.groupBy, providerLabel), colors.get(key) ?? -1, a, query.metric, metricTotal));
	const foldedKeys = new Set(folded.map(([k]) => k));
	if (folded.length > 0) {
		const other = acc();
		for (const [, a] of folded) {
			other.tokens += a.tokens; other.turns += a.turns; other.cost += a.cost; other.calls += a.calls;
			other.priced ||= a.priced; other.approx ||= a.approx;
			for (const id of a.sessions) other.sessions.add(id);
		}
		series.push(toSeries(OTHER_KEY, `Other (${folded.length})`, -1, other, query.metric, metricTotal));
	}

	const buckets: ReportBucket[] = range.starts.map((start, i) => {
		// Null prototype: a provider called "toString" or "__proto__" is just a key here.
		const values: Record<string, number> = Object.create(null) as Record<string, number>;
		let bucketTotal = 0;
		for (const [key, v] of bucketSeries[i]!) {
			const k = foldedKeys.has(key) ? OTHER_KEY : key;
			values[k] = (values[k] ?? 0) + v;
			bucketTotal += v;
		}
		return { start, values, total: bucketTotal };
	});

	const promptTokens = tokenParts.uncachedInput + tokenParts.cachedInput + tokenParts.cacheWrite;
	const totals: ReportTotals = {
		processed: total.tokens,
		cachedInput: tokenParts.cachedInput,
		uncachedInput: tokenParts.uncachedInput,
		cacheWrite: tokenParts.cacheWrite,
		output: tokenParts.output,
		reasoning: tokenParts.reasoningSeen ? tokenParts.reasoning : null,
		cacheSavingsUsd: savingsSeen ? savings : null,
		cacheHitRate: promptTokens > 0 ? tokenParts.cachedInput / promptTokens : null,
		costByType: costTypeSeen ? costByType : null,
	};

	// Breakdown
	let rows: BreakdownRow[];
	if (query.breakdown === "model") {
		const modelColors = query.groupBy === "model" ? colors : assignColors(input.events.map((ev) => canonicalModel(ev.model)), "model");
		rows = [...byModel.entries()].sort((a, b) => compareAcc(query.metric)(a[1], b[1])).map(([model, a]) => ({
			key: model,
			label: modelIdOf(model),
			sub: providerLabel(providerOf(model)),
			colorIndex: query.groupBy === "provider" ? (colors.get(providerOf(model)) ?? -1) : (modelColors.get(model) ?? -1),
			...rowNumbers(a, query.metric, metricTotal),
		}));
	} else if (query.breakdown === "day") {
		rows = range.starts
			.map((start, i) => ({ start, a: byBucket[i]! }))
			.filter(({ a }) => a.calls > 0)
			.reverse()
			.map(({ start, a }) => ({ key: String(start), label: String(start), at: start, ...rowNumbers(a, query.metric, metricTotal) }));
	} else {
		rows = [...bySession.entries()].sort((a, b) => compareAcc(query.metric)(a[1], b[1])).map(([id, a]) => {
			const info = sessions.get(id);
			// No info: the chat was deleted but a job file still points at it. Not openable.
			if (!info) return { key: id, label: "Deleted session", sub: "No longer in LearnHarness", at: a.last, ...rowNumbers(a, query.metric, metricTotal) };
			return {
				key: id,
				label: info.title || "Untitled session",
				sub: info.kind === "practice" ? "Practice" : "Teaching",
				sessionId: id,
				sessionKind: info.kind,
				at: a.last,
				...rowNumbers(a, query.metric, metricTotal),
			};
		});
	}
	const limit = query.limit ?? DEFAULT_LIMIT;

	return {
		query,
		generatedAt: now,
		revision: input.revision,
		rangeStart: range.start,
		rangeEnd: now,
		bucket: range.unit,
		total: {
			tokens: total.tokens,
			costUsd: total.priced ? total.cost : null,
			approxCost: total.approx,
			sessions: total.sessions.size,
			turns,
			calls: total.calls,
			events,
			unpricedEvents,
			approximateEvents,
			billedUsd: billedSeen ? billedUsd : null,
			adjustedEvents,
		},
		series,
		buckets,
		totals,
		breakdown: rows.slice(0, limit),
		breakdownTotal: rows.length,
		sources: input.sources,
		hasAnyUsage: input.events.length > 0,
		settings,
	};
}

function toSeries(key: string, label: string, colorIndex: number, a: Acc, metric: ReportQuery["metric"], metricTotal: number): ReportSeries {
	return {
		key, label, colorIndex,
		tokens: a.tokens,
		costUsd: a.priced ? a.cost : null,
		approxCost: a.approx,
		sessions: a.sessions.size,
		calls: a.calls,
		share: share(metricOf(a, metric), metricTotal),
	};
}

function rowNumbers(a: Acc, metric: ReportQuery["metric"], metricTotal: number) {
	return {
		costUsd: a.priced ? a.cost : null,
		approxCost: a.approx,
		tokens: a.tokens,
		share: share(metricOf(a, metric), metricTotal),
		calls: a.calls,
		turns: a.turns,
		sessions: a.sessions.size,
	};
}
