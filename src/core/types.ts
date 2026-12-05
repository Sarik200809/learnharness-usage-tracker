/**
 * THE CONTRACT between backend and frontend (docs/development.md: Data, Messages).
 * Change it with care: backend, frontend, dev preview and tests all depend on it.
 * Types plus one constant list; no logic in this file.
 */

export type SourceId = "conversation" | "extraction" | "job" | "plugin";
export const SOURCE_IDS: readonly SourceId[] = ["conversation", "extraction", "job", "plugin"];

/** Same meaning as the host's CallUsage. `undefined` = not reported (never 0). */
export interface CallTokens {
	/** Fresh input; cache buckets are disjoint from it. */
	input?: number;
	/** Output, including reasoning. */
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	/** Subset of cacheWrite. */
	cacheWrite1h?: number;
	/** Subset of output; display only. */
	reasoning?: number;
	/** USD the provider billed for this call, as saved by the host on the chat message
	 * (`usage.cost.total` with `totalFromProvider`, e.g. OpenRouter). Replaces the price estimate. */
	costUsd?: number;
}

export interface UsageEvent {
	/** Stable unique key, e.g. "conv:<chatId>:<turnId>". */
	key: string;
	/** Epoch ms. */
	at: number;
	source: SourceId;
	/** "provider:id" exactly as recorded by the host. */
	model: string;
	/** At least one entry. */
	calls: CallTokens[];
	/** calls[] holds a single summed pseudo-call (old jobs); `callCount` is the real count. */
	aggregate?: boolean;
	callCount?: number;
	sessionId?: string;
	pluginId?: string;
	stage?: "extractor" | "auditor";
	/** Host-computed USD for plugin usage lines (> 0 only). */
	recordedCostUsd?: number;
	/** Its split by token type, when the line has all four parts. */
	recordedCostByType?: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

/** Light per-session info the report needs (titles, kinds) without full records. */
export interface SessionInfo {
	id: string;
	title: string;
	kind: "teach" | "practice";
	updatedAt: string;
}

export type RangeId = "24h" | "7d" | "30d" | "90d" | "all";
export type MetricId = "tokens" | "cost";
export type GroupId = "provider" | "model" | "source";
export type KindFilter = "all" | "teach" | "practice";
export type BreakdownId = "model" | "day" | "session";
export type BucketUnit = "hour" | "day" | "week";

export interface ReportQuery {
	range: RangeId;
	metric: MetricId;
	groupBy: GroupId;
	/** Empty = all sources. */
	sources: SourceId[];
	/** Events without a session pass only "all". */
	kind: KindFilter;
	breakdown: BreakdownId;
	/** Max breakdown rows (default 50). */
	limit?: number;
}

/** USD per 1M tokens. */
export interface Price {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

/** "api": real API price for an API model. "api-equivalent": a subscription priced as if on the API. */
export type PriceBasis = "api" | "api-equivalent";

export type PriceOrigin = "override" | "catalog" | "online" | "alias" | "snapshot" | "recorded" | "none";

export interface ResolvedPrice {
	price: Price | null;
	basis: PriceBasis | null;
	origin: PriceOrigin;
	/** Alias target "provider:id" when origin is alias/snapshot via an alias. */
	via?: string;
	/** Multiplier fitted from this model's provider-billed calls (billed ÷ estimated), applied
	 * to its calls that have no billed cost. Absent when there is nothing to fit. */
	billedRatio?: number;
}

export type SourceState = "ok" | "partial" | "unavailable";

export interface SourceStatus {
	id: SourceId;
	status: SourceState;
	/** Records seen. */
	records: number;
	/** Records skipped because they failed shape checks. */
	skipped: number;
	reason?: string;
}

export interface ReportSeries {
	/** Stable key: provider id, model string, or source id. */
	key: string;
	label: string;
	/** Palette slot 0..7; -1 = "other" color. Stable per key. */
	colorIndex: number;
	tokens: number;
	/** null = nothing in this series could be priced. */
	costUsd: number | null;
	/** True when part of the cost is api-equivalent. */
	approxCost: boolean;
	sessions: number;
	calls: number;
	/** Share of the active metric's total, 0..1. */
	share: number;
}

export interface ReportBucket {
	/** Epoch ms of bucket start (local time boundary). */
	start: number;
	/** Active metric value per series key (tokens or USD). Missing key = 0. */
	values: Record<string, number>;
	/** Sum over all series (active metric). */
	total: number;
}

export interface ReportTotals {
	processed: number;
	cachedInput: number;
	uncachedInput: number;
	cacheWrite: number;
	output: number;
	/** null = no call reported reasoning. */
	reasoning: number | null;
	/** null = nothing priced. */
	cacheSavingsUsd: number | null;
	/** cacheRead / (input + cacheRead + cacheWrite), null when no prompt tokens. */
	cacheHitRate: number | null;
	/** Cost split by token type for the "Cost by type" bar; null when nothing priced. */
	costByType: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
}

export interface BreakdownRow {
	key: string;
	label: string;
	/** Secondary text: provider label, session kind, weekday… */
	sub?: string;
	colorIndex?: number;
	costUsd: number | null;
	approxCost: boolean;
	tokens: number;
	/** Share of the active metric's total, 0..1. */
	share: number;
	calls: number;
	/** Conversation usage-log entries (turns, side-chat answers, compaction summaries). */
	turns: number;
	sessions?: number;
	/** Session breakdown only. */
	sessionId?: string;
	sessionKind?: "teach" | "practice";
	/** Session breakdown: last activity (epoch ms). Day breakdown: bucket start. */
	at?: number;
}

export interface Report {
	query: ReportQuery;
	generatedAt: number;
	revision: number;
	rangeStart: number;
	rangeEnd: number;
	bucket: BucketUnit;
	total: {
		tokens: number;
		costUsd: number | null;
		/** True when any of costUsd is api-equivalent. */
		approxCost: boolean;
		sessions: number;
		/** Conversation turns in range. */
		turns: number;
		calls: number;
		events: number;
		/** Events with no price at all. */
		unpricedEvents: number;
		/** Events priced from summed (not per-call) usage. */
		approximateEvents: number;
		/** USD the provider reported billing (part of costUsd); null when no call has it. */
		billedUsd: number | null;
		/** Events whose estimate was scaled by their model's billed ratio. */
		adjustedEvents: number;
	};
	/** Sorted by active metric, descending. Max 6 + one "other" row (key "__other"). */
	series: ReportSeries[];
	buckets: ReportBucket[];
	totals: ReportTotals;
	breakdown: BreakdownRow[];
	/** Total rows before `limit`. */
	breakdownTotal: number;
	sources: SourceStatus[];
	/** True when there is usage at all (any range, any filter). */
	hasAnyUsage: boolean;
	settings: Settings;
}

export interface Settings {
	version: 1;
	defaultRange: RangeId;
	defaultMetric: MetricId;
	defaultGroup: GroupId;
	defaultBreakdown: BreakdownId;
	/** Off: api-equivalent amounts are hidden (LearnHarness's own rule). */
	showApiEquivalent: boolean;
	/** Fetch live prices from OpenRouter's public model list (once a day). */
	onlinePrices: boolean;
}

export interface PriceRow {
	/** "provider:id" seen in usage (connection routes of one product merged, e.g. chatgpt). */
	model: string;
	label: string;
	tokens: number;
	resolved: ResolvedPrice;
	override: Price | null;
	/** Alias target if any. */
	alias: string | null;
	/** Share of this model's calls with a provider-billed cost, 0..1. */
	billedShare: number;
}

export interface OnlinePriceStatus {
	enabled: boolean;
	/** Display name of the live source ("OpenRouter"). */
	source: string;
	/** ms epoch of the copy in use; null when there is none yet. */
	fetchedAt: number | null;
	models: number;
	/** Last fetch error, null after a success. */
	error: string | null;
	fetching: boolean;
}

export interface PricesPayload {
	rows: PriceRow[];
	snapshotDate: string;
	online: OnlinePriceStatus;
}

export interface PricesUpdate {
	/** Map of model → price; null value removes the override. */
	overrides?: Record<string, Price | null>;
	/** Map of model → alias target; null removes (falls back to default alias). */
	aliases?: Record<string, string | null>;
}
