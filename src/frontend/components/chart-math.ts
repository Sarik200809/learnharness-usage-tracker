/**
 * Pure chart math helpers (no DOM) so they can be unit-tested directly under Node.
 */

export interface NiceScale {
	max: number;
	step: number;
	ticks: number[];
}

export interface Point2D {
	x: number;
	y: number;
}

/**
 * Nice 1/2/5 × 10^n Y-axis scale with at most `intervals` intervals. The top tick is the
 * first step multiple at or above the data (not always `intervals` steps), so a $5.05 peak
 * gets a $6 axis rather than $8. No data (max ≤ 0) → a single 0 tick.
 */
export function niceScale(maxValue: number, intervals = 4, minStep = 1): NiceScale {
	const safeIntervals = Math.max(1, Math.floor(intervals));
	const safeMinStep = minStep > 0 && Number.isFinite(minStep) ? minStep : 1;

	let step: number;
	if (!Number.isFinite(maxValue) || maxValue <= 0) {
		return { max: 0, step: safeMinStep, ticks: [0] };
	} else {
		const rawStep = maxValue / safeIntervals;
		const exponent = Math.floor(Math.log10(rawStep));
		const power = 10 ** exponent;
		const fraction = rawStep / power;
		const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
		step = Math.max(niceFraction * power, safeMinStep);
	}

	const precision = step < 1 ? Math.min(8, Math.max(2, Math.ceil(-Math.log10(step)) + 1)) : 0;
	const round = (v: number): number => (precision > 0 ? Number(v.toFixed(precision)) : Math.round(v));

	// Tiny epsilon so float noise (0.30000000000000004 / 0.1) doesn't add an extra step.
	const count = Math.min(safeIntervals, Math.max(1, Math.ceil(maxValue / step - 1e-9)));
	const ticks: number[] = [];
	for (let i = 0; i <= count; i++) {
		ticks.push(round(i * step));
	}
	const max = ticks[ticks.length - 1] ?? round(safeIntervals * step);
	return { max, step: round(step), ticks };
}

/**
 * Fritsch–Carlson monotone cubic Hermite tangents for uniformly spaced samples (dx = 1).
 * Guarantees the resulting cubic curve never overshoots local extrema (in particular,
 * non-negative data never dips below 0).
 */
export function monotoneTangents(ys: readonly number[]): number[] {
	const n = ys.length;
	if (n === 0) return [];
	if (n === 1) return [0];

	const d = new Array<number>(n - 1);
	for (let i = 0; i < n - 1; i++) {
		d[i] = ys[i + 1]! - ys[i]!;
	}

	const m = new Array<number>(n);
	m[0] = d[0]!;
	m[n - 1] = d[n - 2]!;
	for (let i = 1; i < n - 1; i++) {
		const prev = d[i - 1]!;
		const next = d[i]!;
		m[i] = prev * next <= 0 ? 0 : (prev + next) / 2;
	}

	for (let i = 0; i < n - 1; i++) {
		const delta = d[i]!;
		if (delta === 0) {
			m[i] = 0;
			m[i + 1] = 0;
			continue;
		}
		let alpha = m[i]! / delta;
		let beta = m[i + 1]! / delta;
		if (alpha < 0) {
			alpha = 0;
			m[i] = 0;
		}
		if (beta < 0) {
			beta = 0;
			m[i + 1] = 0;
		}
		const mag = Math.hypot(alpha, beta);
		if (mag > 3) {
			const tau = 3 / mag;
			m[i] = tau * alpha * delta;
			m[i + 1] = tau * beta * delta;
		}
	}

	return m;
}

function fmtCoord(n: number): string {
	return Number(n.toFixed(2)).toString();
}

function clamp(v: number, a: number, b: number): number {
	const lo = Math.min(a, b);
	const hi = Math.max(a, b);
	return Math.max(lo, Math.min(hi, v));
}

/**
 * Build a smooth monotone SVG `<path>` `d` attribute through `points` (uniform x-spacing).
 */
export function buildCurvePath(points: readonly Point2D[]): string {
	const n = points.length;
	if (n === 0) return "";
	const first = points[0]!;
	if (n === 1) return `M${fmtCoord(first.x)},${fmtCoord(first.y)}`;

	const ys = points.map((p) => p.y);
	const tangents = monotoneTangents(ys);
	const parts: string[] = [`M${fmtCoord(first.x)},${fmtCoord(first.y)}`];

	for (let i = 0; i < n - 1; i++) {
		const p0 = points[i]!;
		const p1 = points[i + 1]!;
		const dx = p1.x - p0.x;
		const cp1x = p0.x + dx / 3;
		const cp1y = clamp(p0.y + tangents[i]! / 3, p0.y, p1.y);
		const cp2x = p1.x - dx / 3;
		const cp2y = clamp(p1.y - tangents[i + 1]! / 3, p0.y, p1.y);
		parts.push(
			`C${fmtCoord(cp1x)},${fmtCoord(cp1y)} ${fmtCoord(cp2x)},${fmtCoord(cp2y)} ${fmtCoord(p1.x)},${fmtCoord(p1.y)}`,
		);
	}

	return parts.join(" ");
}

/**
 * Build a closed monotone area `<path>` anchored to `baselineY`.
 */
export function buildAreaPath(points: readonly Point2D[], baselineY: number): string {
	if (points.length < 2) return "";
	const curve = buildCurvePath(points);
	const first = points[0]!;
	const last = points[points.length - 1]!;
	return `${curve} L${fmtCoord(last.x)},${fmtCoord(baselineY)} L${fmtCoord(first.x)},${fmtCoord(baselineY)} Z`;
}

/**
 * Pick 3 X-axis tick indices (or 5 when `wide` and `count >= 30`).
 */
export function pickXTickIndices(count: number, wide: boolean): number[] {
	if (count <= 0) return [];
	if (count === 1) return [0];
	if (count === 2) return [0, 1];
	const last = count - 1;
	if (wide && count >= 30) {
		return [
			0,
			Math.round(last * 0.25),
			Math.round(last * 0.5),
			Math.round(last * 0.75),
			last,
		];
	}
	return [0, Math.floor(last / 2), last];
}

/**
 * Map a series `colorIndex` (0..7 or -1 for other) to its CSS custom property.
 */
export function seriesColorVar(colorIndex: number | undefined): string {
	if (colorIndex !== undefined && colorIndex >= 0 && colorIndex <= 7) {
		return `var(--ut-s${colorIndex + 1})`;
	}
	return "var(--ut-s-other)";
}
