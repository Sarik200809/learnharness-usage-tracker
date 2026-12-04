import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	niceScale,
	monotoneTangents,
	buildCurvePath,
	buildAreaPath,
	pickXTickIndices,
	seriesColorVar,
} from "../src/frontend/components/chart-math.ts";

describe("niceScale", () => {
	it("produces 1/2/5 × 10^n ticks covering maxValue", () => {
		const s1 = niceScale(150_000_000, 4, 1);
		assert.equal(s1.step, 50_000_000);
		assert.equal(s1.max, 150_000_000);
		assert.deepEqual(s1.ticks, [0, 50_000_000, 100_000_000, 150_000_000]);

		const s2 = niceScale(0.03, 4, 0.01);
		assert.equal(s2.step, 0.01);
		assert.equal(s2.max, 0.03);
		assert.deepEqual(s2.ticks, [0, 0.01, 0.02, 0.03]);

		const s3 = niceScale(5.05, 4, 0.01);
		assert.equal(s3.max, 6);
		assert.ok(s3.max >= 5.05);
	});

	it("always covers the data with ≤ 4 intervals and no float-noise extra step", () => {
		for (const v of [1, 3, 9, 11, 21, 0.3, 0.7, 1.0000001, 7_123_456, 0.004]) {
			const s = niceScale(v, 4, v < 1 ? 0.001 : 1);
			assert.ok(s.max >= v, `max ${s.max} < ${v}`);
			assert.ok(s.ticks.length >= 2 && s.ticks.length <= 5);
		}
		assert.equal(niceScale(0.3, 4, 0.001).max, 0.3);
	});

	it("zero, negative or non-finite maxValue → a single 0 tick", () => {
		for (const v of [0, -5, NaN, Infinity]) {
			const s = niceScale(v, 4, 1);
			assert.equal(s.max, 0);
			assert.deepEqual(s.ticks, [0]);
		}
	});
});

describe("monotoneTangents and curve paths", () => {
	it("never produces overshoot below 0 on spikes next to zeros", () => {
		// In SVG coordinates, y=260 is baseline (0 value) and smaller y is higher value.
		const ys = [260, 260, 40, 260, 260, 10, 260];
		const m = monotoneTangents(ys);
		assert.equal(m.length, ys.length);
		// Flat zero runs must have 0 tangents at the corners so the curve stays monotone.
		assert.equal(m[0], 0);
		assert.equal(m[1], 0);
		assert.equal(m[2], 0); // local extremum
		assert.equal(m[3], 0);
		assert.equal(m[4], 0);
		assert.equal(m[5], 0); // local extremum

		// Sample cubic Hermite across every segment to verify y never exceeds 260 (never dips below 0).
		for (let i = 0; i < ys.length - 1; i++) {
			const y0 = ys[i]!;
			const y1 = ys[i + 1]!;
			const m0 = m[i]!;
			const m1 = m[i + 1]!;
			for (let t = 0; t <= 1; t += 0.05) {
				const t2 = t * t;
				const t3 = t2 * t;
				const h00 = 2 * t3 - 3 * t2 + 1;
				const h10 = t3 - 2 * t2 + t;
				const h01 = -2 * t3 + 3 * t2;
				const h11 = t3 - t2;
				const y = h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1;
				assert.ok(y <= Math.max(y0, y1) + 1e-9, `segment ${i} t=${t} overshot max: ${y}`);
				assert.ok(y >= Math.min(y0, y1) - 1e-9, `segment ${i} t=${t} overshot min: ${y}`);
			}
		}
	});

	it("builds valid SVG curve and area paths", () => {
		const pts = [
			{ x: 0, y: 260 },
			{ x: 480, y: 60 },
			{ x: 960, y: 200 },
		];
		const line = buildCurvePath(pts);
		assert.ok(line.startsWith("M0,260 C"));
		const area = buildAreaPath(pts, 260);
		assert.ok(area.endsWith("L960,260 L0,260 Z"));
	});
});

describe("pickXTickIndices and seriesColorVar", () => {
	it("returns 3 ticks normally and 5 ticks when wide and >= 30 buckets", () => {
		assert.deepEqual(pickXTickIndices(0, true), []);
		assert.deepEqual(pickXTickIndices(1, true), [0]);
		assert.deepEqual(pickXTickIndices(7, true), [0, 3, 6]);
		assert.deepEqual(pickXTickIndices(30, false), [0, 14, 29]);
		assert.deepEqual(pickXTickIndices(90, true), [0, 22, 45, 67, 89]);
	});

	it("maps colorIndex to CSS variables", () => {
		assert.equal(seriesColorVar(0), "var(--ut-s1)");
		assert.equal(seriesColorVar(7), "var(--ut-s8)");
		assert.equal(seriesColorVar(-1), "var(--ut-s-other)");
		assert.equal(seriesColorVar(undefined), "var(--ut-s-other)");
	});
});
