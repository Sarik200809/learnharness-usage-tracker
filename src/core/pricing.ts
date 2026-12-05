/** Cost math given an already-resolved price (docs/development.md: Pricing). Resolution lives in backend/price-resolver.ts. */
import type { CallTokens, Price, ResolvedPrice, UsageEvent } from "./types.ts";

export interface EventCost {
	/** null = no price and nothing billed. */
	usd: number | null;
	/** Part of usd is an api-equivalent estimate (subscription model). */
	approx: boolean;
	/** Priced from summed usage, not per call. */
	aggregate: boolean;
	byType: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
	savings: number | null;
	/** Provider-billed USD included in usd. */
	billed: number;
	/** Some calls had neither a billed cost nor a price, so usd covers only the rest. */
	incomplete: boolean;
	/** The estimated part was scaled by the model's billed ratio. */
	adjusted: boolean;
}

export function callCost(call: CallTokens, price: Price): { input: number; output: number; cacheRead: number; cacheWrite: number } {
	return {
		input: ((call.input ?? 0) * price.input) / 1e6,
		output: ((call.output ?? 0) * price.output) / 1e6,
		cacheRead: ((call.cacheRead ?? 0) * price.cacheRead) / 1e6,
		cacheWrite: ((call.cacheWrite ?? 0) * price.cacheWrite) / 1e6,
	};
}
/** Money saved by cache reads versus paying full input price. Never negative. */
export function callSavings(call: CallTokens, price: Price): number {
	return Math.max(0, ((call.cacheRead ?? 0) * (price.input - price.cacheRead)) / 1e6);
}

type ByType = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * @param showApiEquivalent when false, api-equivalent prices are treated as no price
 *   (LearnHarness's own rule: subscriptions have no dollar cost).
 *
 * Per call: a provider-billed `costUsd` wins; its type split follows the price's split (the
 * provider only reports a total). Other calls are price × tokens, times `billedRatio` if set.
 */
export function eventCost(event: UsageEvent, resolved: ResolvedPrice, showApiEquivalent: boolean): EventCost {
	const aggregate = event.aggregate === true;
	if (event.recordedCostUsd !== undefined && event.recordedCostUsd > 0) {
		const byType = event.recordedCostByType ? { ...event.recordedCostByType } : null;
		return { usd: event.recordedCostUsd, approx: false, aggregate, byType, savings: null, billed: 0, incomplete: false, adjusted: false };
	}
	const price = resolved.price && !(resolved.basis === "api-equivalent" && !showApiEquivalent) ? resolved.price : null;
	const ratio = price && resolved.billedRatio !== undefined ? resolved.billedRatio : 1;
	const byType: ByType = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	let split = false;
	let unsplit = 0;
	let billed = 0;
	let billedCalls = 0;
	let estimatedCalls = 0;
	let unpricedCalls = 0;
	let savings = 0;
	const addScaled = (c: ByType, k: number) => {
		byType.input += c.input * k;
		byType.output += c.output * k;
		byType.cacheRead += c.cacheRead * k;
		byType.cacheWrite += c.cacheWrite * k;
		split = true;
	};
	for (const call of event.calls) {
		if (call.costUsd !== undefined) {
			billed += call.costUsd;
			billedCalls++;
			const est = price ? callCost(call, price) : null;
			const estTotal = est ? est.input + est.output + est.cacheRead + est.cacheWrite : 0;
			if (est && estTotal > 0) {
				const k = call.costUsd / estTotal;
				addScaled(est, k);
				savings += callSavings(call, price!) * k;
			} else {
				unsplit += call.costUsd;
			}
		} else if (price) {
			estimatedCalls++;
			addScaled(callCost(call, price), ratio);
			savings += callSavings(call, price) * ratio;
		} else {
			unpricedCalls++;
		}
	}
	if (billedCalls === 0 && !price) {
		return { usd: null, approx: false, aggregate, byType: null, savings: null, billed: 0, incomplete: false, adjusted: false };
	}
	const usd = byType.input + byType.output + byType.cacheRead + byType.cacheWrite + unsplit;
	return {
		usd,
		approx: estimatedCalls > 0 && resolved.basis === "api-equivalent",
		aggregate,
		// A billed amount that can't be split would make the parts not add up to usd.
		byType: split && unsplit === 0 ? byType : null,
		savings: price ? savings : null,
		billed,
		incomplete: unpricedCalls > 0,
		adjusted: estimatedCalls > 0 && ratio !== 1,
	};
}

/** Calls a model needs with both a billed cost and an estimate before its ratio is used. */
export const MIN_BILLED_CALLS = 3;
/** A fitted ratio is kept within these bounds (OpenRouter's provider prices for one model
 * span about 9×, so a wider ratio means bad data, not routing). */
export const MIN_BILLED_RATIO = 0.1;
export const MAX_BILLED_RATIO = 10;
/** Calls whose own billed ÷ estimate is more than this factor from the median are outliers. */
const OUTLIER_FACTOR = 5;

/**
 * Per model: what the provider billed ÷ what its price would have charged, over calls that
 * have both. OpenRouter routes one model to many providers at different rates, so this
 * reflects how the user's requests were actually served. Only "api" prices that aren't the
 * user's own override are fitted.
 * Robust to odd calls: calls far from the median per-call ratio are dropped, and a non-zero
 * result is clamped to [MIN_BILLED_RATIO, MAX_BILLED_RATIO].
 */
export function billedRatios(events: readonly UsageEvent[], priceOf: (model: string) => ResolvedPrice): Map<string, number> {
	const samples = new Map<string, Array<{ billed: number; est: number }>>();
	for (const ev of events) {
		if (!ev.calls.some((c) => c.costUsd !== undefined)) continue;
		const r = priceOf(ev.model);
		// An override is the user's own price: never second-guess it with a ratio.
		if (!r.price || r.basis !== "api" || r.origin === "override") continue;
		let list = samples.get(ev.model);
		if (!list) samples.set(ev.model, (list = []));
		for (const call of ev.calls) {
			if (call.costUsd === undefined) continue;
			const c = callCost(call, r.price);
			const est = c.input + c.output + c.cacheRead + c.cacheWrite;
			if (est > 0) list.push({ billed: call.costUsd, est });
		}
	}
	const out = new Map<string, number>();
	for (const [model, list] of samples) {
		if (list.length < MIN_BILLED_CALLS) continue;
		const per = list.map((x) => x.billed / x.est).sort((a, b) => a - b);
		const mid = per.length >> 1;
		const median = per.length % 2 ? per[mid]! : (per[mid - 1]! + per[mid]!) / 2;
		const kept = median > 0
			? list.filter((x) => { const r = x.billed / x.est; return r >= median / OUTLIER_FACTOR && r <= median * OUTLIER_FACTOR; })
			: list.filter((x) => x.billed === 0);
		if (kept.length < MIN_BILLED_CALLS) continue;
		const billed = kept.reduce((a, x) => a + x.billed, 0);
		const est = kept.reduce((a, x) => a + x.est, 0);
		const ratio = est > 0 ? billed / est : Number.NaN;
		if (!Number.isFinite(ratio)) continue;
		// Mostly-$0 bills (a free promotion) give exactly 0; anything else is clamped.
		out.set(model, ratio === 0 ? 0 : Math.min(MAX_BILLED_RATIO, Math.max(MIN_BILLED_RATIO, ratio)));
	}
	return out;
}

/** priceOf with each model's billed ratio attached (see billedRatios). */
export function withBilledRatios(events: readonly UsageEvent[], priceOf: (model: string) => ResolvedPrice): (model: string) => ResolvedPrice {
	const ratios = billedRatios(events, priceOf);
	if (ratios.size === 0) return priceOf;
	return (model) => {
		const r = priceOf(model);
		const ratio = ratios.get(model);
		return ratio === undefined || !r.price ? r : { ...r, billedRatio: ratio };
	};
}

/** Highest provider-billed cost accepted for one call, USD. Larger values are corrupt data. */
export const MAX_BILLED_USD = 1e6;

/** Highest accepted price, USD per 1M tokens. Keeps cost finite for any valid token count. */
export const MAX_PRICE_PER_M = 1e6;

export function isValidPrice(p: unknown): p is Price {
	if (!p || typeof p !== "object") return false;
	const o = p as Record<string, unknown>;
	return ["input", "output", "cacheRead", "cacheWrite"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k]) && (o[k] as number) >= 0 && (o[k] as number) <= MAX_PRICE_PER_M);
}
