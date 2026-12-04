/** Token sums following the host's rules (src/core/prices.ts sumSteps). */
import type { CallTokens } from "./types.ts";

const FIELDS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"] as const;

/** A field is undefined only when every call left it undefined; otherwise missing counts as 0. */
export function sumCalls(calls: readonly CallTokens[]): CallTokens {
	const out: CallTokens = {};
	for (const field of FIELDS) {
		let seen = false;
		let total = 0;
		for (const call of calls) {
			const v = call[field];
			if (v !== undefined) { seen = true; total += v; }
		}
		if (seen) out[field] = total;
	}
	// The 1h split is unknown if any write-bearing call lacks it.
	const writeCallsMissingSplit = calls.some((c) => (c.cacheWrite ?? 0) > 0 && c.cacheWrite1h === undefined);
	if (!writeCallsMissingSplit && calls.some((c) => c.cacheWrite1h !== undefined)) {
		out.cacheWrite1h = calls.reduce((a, c) => a + (c.cacheWrite1h ?? 0), 0);
	}
	return out;
}

/** T3's "processed tokens": everything that went through the model. Reasoning is inside output. */
export function processed(t: CallTokens): number {
	return (t.input ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0) + (t.output ?? 0);
}

/** A usable token count: finite, 0 ≤ v ≤ 2^53. Larger values are corrupt data (they would
 * overflow cost to Infinity), so they count as unknown. */
export function tokenCount(v: unknown): number | undefined {
	return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : undefined;
}

/** Host CallUsage-shaped object → CallTokens. */
export function fromCallUsage(u: Record<string, unknown>): CallTokens {
	const call: CallTokens = {};
	const input = tokenCount(u.inputTokens); if (input !== undefined) call.input = input;
	const output = tokenCount(u.outputTokens); if (output !== undefined) call.output = output;
	const cacheRead = tokenCount(u.cacheReadTokens); if (cacheRead !== undefined) call.cacheRead = cacheRead;
	const cacheWrite = tokenCount(u.cacheWriteTokens); if (cacheWrite !== undefined) call.cacheWrite = cacheWrite;
	const cacheWrite1h = tokenCount(u.cacheWrite1hTokens); if (cacheWrite1h !== undefined) call.cacheWrite1h = cacheWrite1h;
	const reasoning = tokenCount(u.reasoningTokens); if (reasoning !== undefined) call.reasoning = reasoning;
	return call;
}
