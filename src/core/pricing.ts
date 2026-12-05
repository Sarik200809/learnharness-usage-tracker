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
		byType: split ? byType : null,
		savings: price ? savings : null,
		billed,
		incomplete: unpricedCalls > 0,
		adjusted: estimatedCalls > 0 && ratio !== 1,
	};
}

/** Calls a model needs with both a billed cost and an estimate before its ratio is used. */
export const MIN_BILLED_CALLS = 3;

/**
 * Per model: what the provider billed ÷ what its price would have charged, over calls that
 * have both. OpenRouter routes one model to many providers at different rates, so this
 * reflects how the user's requests were actually served. Only "api" prices are fitted.
 */
export function billedRatios(events: readonly UsageEvent[], priceOf: (model: string) => ResolvedPrice): Map<string, number> {
	const sums = new Map<string, { billed: number; est: number; calls: number }>();
	for (const ev of events) {
		if (!ev.calls.some((c) => c.costUsd !== undefined)) continue;
		const r = priceOf(ev.model);
		if (!r.price || r.basis !== "api") continue;
		let s = sums.get(ev.model);
		if (!s) sums.set(ev.model, (s = { billed: 0, est: 0, calls: 0 }));
		for (const call of ev.calls) {
			if (call.costUsd === undefined) continue;
			const c = callCost(call, r.price);
			const est = c.input + c.output + c.cacheRead + c.cacheWrite;
			if (est <= 0) continue;
			s.billed += call.costUsd;
			s.est += est;
			s.calls++;
		}
	}
	const out = new Map<string, number>();
	for (const [model, s] of sums) {
		const ratio = s.billed / s.est;
		if (s.calls >= MIN_BILLED_CALLS && Number.isFinite(ratio)) out.set(model, ratio);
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
