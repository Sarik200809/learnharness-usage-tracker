// Run under several TZ values (see package.json "test"): DST and half-hour offsets.
import test from "node:test";
import assert from "node:assert/strict";
import { rangeBuckets, bucketIndex, startOfLocalDay } from "../src/core/buckets.ts";

const tz = process.env.TZ ?? "system";

test(`[${tz}] 7d/30d/90d: N local midnights ending today, across DST`, () => {
	// Dates chosen to straddle both European and North American DST changes.
	for (const now of [new Date(2026, 2, 31, 10).getTime(), new Date(2026, 10, 3, 1, 15).getTime(), new Date(2026, 11, 4, 23, 59).getTime()]) {
		for (const [range, n] of [["7d", 7], ["30d", 30], ["90d", 90]] as const) {
			const b = rangeBuckets(range, now);
			assert.equal(b.starts.length, n);
			assert.equal(b.starts.at(-1), startOfLocalDay(now));
			for (let i = 1; i < b.starts.length; i++) {
				const d = new Date(b.starts[i]!);
				assert.equal(d.getHours(), 0, "bucket starts at local midnight");
				assert.equal(d.getMinutes(), 0);
				const gapH = (b.starts[i]! - b.starts[i - 1]!) / 3_600_000;
				assert.ok(gapH >= 23 && gapH <= 25, `day length ${gapH}h`);
			}
		}
	}
});

test(`[${tz}] 24h: 24 hourly buckets, last contains now`, () => {
	const now = new Date(2026, 2, 29, 2, 40).getTime(); // EU DST night
	const b = rangeBuckets("24h", now);
	assert.equal(b.starts.length, 24);
	assert.equal(bucketIndex(b, now), 23);
	for (let i = 1; i < 24; i++) assert.ok(b.starts[i]! > b.starts[i - 1]!);
	assert.equal(new Date(b.starts[23]!).getMinutes(), 0);
});

test(`[${tz}] 24h across a fall-back night: distinct, every hour starts on :00 local`, () => {
	for (const iso of ["2026-10-25T10:20:00Z", "2026-10-25T01:40:00Z", "2026-11-01T07:10:00Z"]) {
		const now = Date.parse(iso);
		const b = rangeBuckets("24h", now);
		assert.equal(b.starts.length, 24);
		assert.equal(bucketIndex(b, now), 23);
		assert.ok(now - b.start < 25 * 3_600_000 && now - b.start >= 23 * 3_600_000);
		for (let i = 1; i < 24; i++) assert.equal(b.starts[i]! - b.starts[i - 1]!, 3_600_000);
		for (const s of b.starts) assert.equal(new Date(s).getMinutes(), 0);
	}
});

test(`[${tz}] all: daily up to 120 days, weekly beyond`, () => {
	const now = new Date(2026, 11, 4, 12).getTime();
	assert.equal(rangeBuckets("all", now, now - 100 * 86_400_000).unit, "day");
	const w = rangeBuckets("all", now, now - 300 * 86_400_000);
	assert.equal(w.unit, "week");
	assert.equal(new Date(w.starts[0]!).getDay(), 1, "weeks start Monday");
	assert.equal(bucketIndex(w, now - 300 * 86_400_000), 0);
});

test(`[${tz}] bucketIndex bounds`, () => {
	const now = Date.now();
	const b = rangeBuckets("7d", now);
	assert.equal(bucketIndex(b, b.start - 1), -1);
	assert.equal(bucketIndex(b, b.start), 0);
	assert.equal(bucketIndex(b, now), 6);
	assert.equal(bucketIndex(b, b.end), -1);
});
