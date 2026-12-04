/**
 * Time ranges and buckets in LOCAL time (the backend runs on the user's machine).
 * Day/week boundaries use Date's local calendar arithmetic, so DST days are 23/25 h
 * long instead of being dropped or duplicated.
 */
import type { BucketUnit, RangeId } from "./types.ts";

export const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Spans longer than this many days switch "all" to weekly buckets. */
export const ALL_DAILY_MAX_DAYS = 120;
/** Weeks start on Monday (1). */
export const WEEK_START = 1;

/**
 * Subtracts the local minutes/seconds instead of setting them: setMinutes() goes through
 * wall-clock time, which maps both copies of a repeated fall-back hour to the first one.
 */
export function startOfLocalHour(t: number): number {
	const d = new Date(t);
	return t - (d.getMinutes() * 60_000 + d.getSeconds() * 1_000 + d.getMilliseconds());
}

export function startOfLocalDay(t: number): number {
	const d = new Date(t);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

export function addLocalDays(dayStart: number, days: number): number {
	const d = new Date(dayStart);
	d.setDate(d.getDate() + days);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

export function startOfLocalWeek(t: number): number {
	const day = startOfLocalDay(t);
	const dow = new Date(day).getDay();
	return addLocalDays(day, -((dow - WEEK_START + 7) % 7));
}

export interface RangeBuckets {
	unit: BucketUnit;
	/** Inclusive start of the first bucket. */
	start: number;
	/** Exclusive end (= now). */
	end: number;
	/** Bucket start times, ascending. */
	starts: number[];
}

const RANGE_DAYS: Record<Exclude<RangeId, "24h" | "all">, number> = { "7d": 7, "30d": 30, "90d": 90 };

/**
 * @param earliest first event time, used only for "all" (undefined → 30 days).
 */
export function rangeBuckets(range: RangeId, now: number, earliest?: number): RangeBuckets {
	const end = now + 1;
	if (range === "24h") {
		const last = startOfLocalHour(now);
		const starts: number[] = [];
		// Real elapsed hours: a fall-back night shows the repeated hour twice, a spring-forward
		// night skips the missing one; always 24 distinct buckets.
		for (let i = 23; i >= 0; i--) starts.push(last - i * HOUR_MS);
		// Rolling: the first bucket starts exactly 24 h before the current hour's end.
		return { unit: "hour", start: starts[0]!, end, starts };
	}
	const today = startOfLocalDay(now);
	if (range !== "all") {
		const days = RANGE_DAYS[range];
		const starts: number[] = [];
		for (let i = days - 1; i >= 0; i--) starts.push(addLocalDays(today, -i));
		return { unit: "day", start: starts[0]!, end, starts };
	}
	const firstDay = earliest !== undefined && earliest <= now ? startOfLocalDay(earliest) : addLocalDays(today, -29);
	const spanDays = Math.round((today - firstDay) / DAY_MS) + 1;
	if (spanDays <= ALL_DAILY_MAX_DAYS) {
		const starts: number[] = [];
		for (let d = firstDay; d <= today; d = addLocalDays(d, 1)) starts.push(d);
		return { unit: "day", start: firstDay, end, starts };
	}
	const starts: number[] = [];
	for (let w = startOfLocalWeek(firstDay); w <= today; w = addLocalDays(w, 7)) starts.push(w);
	return { unit: "week", start: starts[0]!, end, starts };
}

/** Index of the bucket containing t, or -1 if outside [start, end). */
export function bucketIndex(b: RangeBuckets, t: number): number {
	if (t < b.start || t >= b.end) return -1;
	let lo = 0;
	let hi = b.starts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (b.starts[mid]! <= t) lo = mid; else hi = mid - 1;
	}
	return lo;
}
