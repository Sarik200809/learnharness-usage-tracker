import type { BucketUnit, RangeId, SourceId } from "./types.ts";
import { providerLabel } from "./providers.ts";

// One label map for the whole plugin (lives in providers.ts).
export { providerLabel };

const intFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const usd2Fmt = new Intl.NumberFormat("en-US", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

const TOKEN_UNITS: readonly { threshold: number; suffix: string }[] = [
	{ threshold: 1e12, suffix: "T" },
	{ threshold: 1e9, suffix: "B" },
	{ threshold: 1e6, suffix: "M" },
	{ threshold: 1e3, suffix: "K" },
];

const SOURCE_LABELS: Readonly<Record<SourceId, string>> = {
	conversation: "Conversation",
	extraction: "Extraction",
	job: "Jobs",
	plugin: "Plugins",
};

function stripTrailingZeros(value: string): string {
	return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

/**
 * Compact 3-significant-digit token formatter (docs/development.md: UI rules):
 * < 1,000 as integer with commas; else K/M/B/T, 3 sig digits, trailing zeros stripped.
 */
export function formatTokens(value: number): string {
	if (!Number.isFinite(value) || value === 0) return "0";
	const sign = value < 0 ? "-" : "";
	const abs = Math.abs(value);

	if (abs < 999.5) {
		return `${sign}${intFmt.format(Math.round(abs))}`;
	}

	for (let i = 0; i < TOKEN_UNITS.length; i++) {
		const unit = TOKEN_UNITS[i]!;
		if (abs >= unit.threshold) {
			const scaled = abs / unit.threshold;
			const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
			const rounded = Number(scaled.toFixed(decimals));
			if (rounded >= 1000 && i > 0) {
				const higher = TOKEN_UNITS[i - 1]!;
				return `${sign}1${higher.suffix}`;
			}
			// Past the largest unit: group digits ("1,250T") instead of "1250T" or "1e+88T".
			if (rounded >= 1000) return rounded >= 1e9 ? `${sign}>999,999,999T` : `${sign}${intFmt.format(Math.round(scaled))}T`;
			return `${sign}${stripTrailingZeros(rounded.toFixed(decimals))}${unit.suffix}`;
		}
	}

	return `${sign}1K`;
}

export interface FormatUsdOptions {
	/** Prefix with `≈` for API-equivalent subscription estimates. */
	approx?: boolean;
	/** Keep 4 decimals under $1 (for detail views). */
	detailed?: boolean;
}

/**
 * USD formatter (docs/development.md: UI rules):
 * null/undefined/NaN -> "—";
 * >= $1: 2 decimals with grouping;
 * $0.01–$1: 2 decimals (4 when detailed);
 * $0.0001–$0.01: 4 decimals; > 0 and < $0.0001: "<$0.0001" (docs/development.md: UI rules).
 */
export function formatUsd(usd: number | null | undefined, options?: FormatUsdOptions): string {
	if (usd === null || usd === undefined || !Number.isFinite(usd)) return "—";
	const prefix = options?.approx ? "≈" : "";
	if (usd === 0) return `${prefix}$0.00`;

	const sign = usd < 0 ? "-" : "";
	const abs = Math.abs(usd);

	if (abs < 0.0001) {
		return `${prefix}${sign}<$0.0001`;
	}
	// Compare after rounding, so $0.00999 prints "$0.01", not "$0.0100".
	if (Number(abs.toFixed(4)) < 0.01) {
		return `${prefix}${sign}$${abs.toFixed(4)}`;
	}
	if (abs < 1) {
		const decimals = options?.detailed ? 4 : 2;
		return `${prefix}${sign}$${abs.toFixed(decimals)}`;
	}
	return `${prefix}${sign}$${usd2Fmt.format(abs)}`;
}

/** Compact USD label for chart Y-axis ticks. */
export function formatUsdAxis(usd: number): string {
	if (!Number.isFinite(usd) || usd === 0) return "$0";
	const sign = usd < 0 ? "-" : "";
	const abs = Math.abs(usd);
	if (abs >= 1000) {
		return `${sign}$${formatTokens(abs)}`;
	}
	if (abs >= 1) {
		return `${sign}$${stripTrailingZeros(abs.toFixed(2))}`;
	}
	if (abs >= 0.01) {
		return `${sign}$${abs.toFixed(2)}`;
	}
	return `${sign}$${stripTrailingZeros(abs.toFixed(4))}`;
}

/**
 * Percentage formatter for a 0..1 ratio (docs/development.md: UI rules):
 * 1 decimal, `<0.1%` and `>99.9%` clamps.
 */
export function formatPercent(ratio: number | null | undefined): string {
	if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "—";
	const pct = ratio * 100;
	if (pct <= 0) return "0%";
	if (pct < 0.1) return "<0.1%";
	if (pct >= 100) return "100%";
	if (pct > 99.9) return ">99.9%";
	return `${pct.toFixed(1)}%`;
}

export function formatInt(value: number): string {
	if (!Number.isFinite(value)) return "0";
	return intFmt.format(Math.round(value));
}

export function formatCount(value: number, singular: string, plural?: string): string {
	const rounded = Number.isFinite(value) ? Math.round(value) : 0;
	const word = Math.abs(rounded) === 1 ? singular : (plural ?? `${singular}s`);
	return `${intFmt.format(rounded)} ${word}`;
}

const dayShortFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dayYearFmt = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	year: "numeric",
});
const weekdayDayFmt = new Intl.DateTimeFormat("en-US", {
	weekday: "short",
	month: "short",
	day: "numeric",
});
const hourShortFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric" });

export function formatDayShort(ms: number): string {
	return dayShortFmt.format(new Date(ms));
}

export function formatHourShort(ms: number): string {
	return hourShortFmt.format(new Date(ms));
}

export function formatAxisTick(ms: number, unit: BucketUnit): string {
	if (unit === "hour") return formatHourShort(ms).toUpperCase();
	return formatDayShort(ms).toUpperCase();
}

export function formatTableDate(ms: number, unit: BucketUnit): string {
	if (unit === "hour") return `${formatDayShort(ms)}, ${formatHourShort(ms)}`;
	return formatDayShort(ms);
}

export function formatTooltipDate(ms: number, unit: BucketUnit): string {
	const d = new Date(ms);
	if (unit === "hour") {
		return `${weekdayDayFmt.format(d)} · ${formatHourShort(ms)}`;
	}
	if (unit === "week") {
		return `Week of ${formatDayShort(ms)}`;
	}
	return weekdayDayFmt.format(d);
}

export function formatRangeLabel(startMs: number, endMs: number, range: RangeId): string {
	if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return "";
	const start = new Date(startMs);
	const end = new Date(endMs);
	if (range === "24h") {
		const sameDay =
			start.getFullYear() === end.getFullYear() &&
			start.getMonth() === end.getMonth() &&
			start.getDate() === end.getDate();
		if (sameDay) {
			return `${formatDayShort(startMs)}, ${formatHourShort(startMs)} – ${formatHourShort(endMs)}`;
		}
		return `${formatDayShort(startMs)}, ${formatHourShort(startMs)} – ${formatDayShort(endMs)}, ${formatHourShort(endMs)}`;
	}
	const sameYear = start.getFullYear() === end.getFullYear();
	if (sameYear) {
		return `${formatDayShort(startMs)} – ${formatDayShort(endMs)}`;
	}
	return `${dayYearFmt.format(start)} – ${dayYearFmt.format(end)}`;
}

export function formatSessionDate(ms: number, nowMs: number = Date.now()): string {
	const d = new Date(ms);
	const now = new Date(nowMs);
	if (d.getFullYear() === now.getFullYear()) {
		return dayShortFmt.format(d);
	}
	return dayYearFmt.format(d);
}


export function sourceLabel(source: SourceId): string {
	return SOURCE_LABELS[source];
}

/**
 * LearnHarness `prettyModel` format: `model-id · Provider Label` (docs/development.md: UI rules).
 */
export function prettyModel(qualifiedId: string, includeProvider = true): string {
	const sep = qualifiedId.indexOf(":");
	if (sep === -1) return qualifiedId;
	const provider = qualifiedId.slice(0, sep);
	const id = qualifiedId.slice(sep + 1);
	if (!includeProvider) return id;
	return `${id} · ${providerLabel(provider)}`;
}
