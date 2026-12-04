/** Cost math given an already-resolved price (docs/development.md: Pricing). Resolution lives in backend/price-resolver.ts. */
import type { CallTokens, Price, ResolvedPrice, UsageEvent } from "./types.ts";

export interface EventCost {
	/** null = no price. */
	usd: number | null;
	/** Priced as if on the API (subscription model). */
	approx: boolean;
	/** Priced from summed usage, not per call. */
	aggregate: boolean;
	byType: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
	savings: number | null;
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

/**
 * @param showApiEquivalent when false, api-equivalent prices are treated as no price
 *   (LearnHarness's own rule: subscriptions have no dollar cost).
 */
export function eventCost(event: UsageEvent, resolved: ResolvedPrice, showApiEquivalent: boolean): EventCost {
	const aggregate = event.aggregate === true;
	if (event.recordedCostUsd !== undefined && event.recordedCostUsd > 0) {
		const byType = event.recordedCostByType ? { ...event.recordedCostByType } : null;
		return { usd: event.recordedCostUsd, approx: false, aggregate, byType, savings: null };
	}
	const price = resolved.price;
	if (!price || (resolved.basis === "api-equivalent" && !showApiEquivalent)) {
		return { usd: null, approx: false, aggregate, byType: null, savings: null };
	}
	const byType = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	let savings = 0;
	for (const call of event.calls) {
		const c = callCost(call, price);
		byType.input += c.input;
		byType.output += c.output;
		byType.cacheRead += c.cacheRead;
		byType.cacheWrite += c.cacheWrite;
		savings += callSavings(call, price);
	}
	const usd = byType.input + byType.output + byType.cacheRead + byType.cacheWrite;
	return { usd, approx: resolved.basis === "api-equivalent", aggregate, byType, savings };
}

/** Highest accepted price, USD per 1M tokens. Keeps cost finite for any valid token count. */
export const MAX_PRICE_PER_M = 1e6;

export function isValidPrice(p: unknown): p is Price {
	if (!p || typeof p !== "object") return false;
	const o = p as Record<string, unknown>;
	return ["input", "output", "cacheRead", "cacheWrite"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k]) && (o[k] as number) >= 0 && (o[k] as number) <= MAX_PRICE_PER_M);
}
