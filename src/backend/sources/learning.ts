/**
 * Public-API sources: conversation turns and graph extraction runs, both read from
 * ChatRecord via ctx.learning, plus notes-source extraction runs from sources.json.
 */
import { MAX_BILLED_USD } from "../../core/pricing.ts";
import { fromCallUsage, tokenCount } from "../../core/tokens.ts";
import type { CallTokens, UsageEvent } from "../../core/types.ts";

/** Minimal structural view of the host records we read (we never trust them blindly). */
interface StepLike { [k: string]: unknown }
interface TurnLike { id?: unknown; at?: unknown; model?: unknown; steps?: unknown }
interface StageLike { model?: unknown; steps?: unknown }
interface RunLike { startedAt?: unknown; at?: unknown; stages?: { extractor?: StageLike; auditor?: StageLike } }

const MODEL_RE = /^[^\s:]+:\S+$/;

function stepsOf(v: unknown): CallTokens[] | null {
	if (!Array.isArray(v) || v.length === 0) return null;
	const calls: CallTokens[] = [];
	for (const s of v as StepLike[]) {
		if (!s || typeof s !== "object") return null;
		calls.push(fromCallUsage(s));
	}
	return calls;
}

const parseTime = (v: unknown): number | null => {
	if (typeof v !== "string") return null;
	const t = Date.parse(v);
	return Number.isFinite(t) ? t : null;
};

export interface ParseResult { events: UsageEvent[]; records: number; skipped: number }

/** Join key for a call: model plus its four token counts (the host copies them from the message). */
const callKey = (model: string, input: unknown, output: unknown, cacheRead: unknown, cacheWrite: unknown): string =>
	`${model}|${tokenCount(input) ?? "-"}|${tokenCount(output) ?? "-"}|${tokenCount(cacheRead) ?? "-"}|${tokenCount(cacheWrite) ?? "-"}`;

/**
 * Provider-billed costs saved on the chat's assistant messages (pi-ai's `usage.cost.total` with
 * `totalFromProvider: true`, which it sets from OpenRouter's reported charge). Only `total` is
 * the provider's number; the per-type parts next to it are still catalog estimates.
 * Returns callKey → costs in transcript order.
 */
export function billedCosts(messages: unknown): Map<string, number[]> {
	const out = new Map<string, number[]>();
	if (!Array.isArray(messages)) return out;
	for (const m of messages as Array<Record<string, unknown> | null>) {
		if (!m || typeof m !== "object" || m.role !== "assistant") continue;
		if (typeof m.provider !== "string" || typeof m.model !== "string") continue;
		const usage = m.usage as Record<string, unknown> | undefined;
		const cost = usage && typeof usage === "object" ? (usage.cost as Record<string, unknown> | undefined) : undefined;
		if (!cost || typeof cost !== "object" || cost.totalFromProvider !== true) continue;
		const total = cost.total;
		if (typeof total !== "number" || !Number.isFinite(total) || total < 0 || total > MAX_BILLED_USD) continue;
		const key = callKey(`${m.provider}:${m.model}`, usage!.input, usage!.output, usage!.cacheRead, usage!.cacheWrite);
		let list = out.get(key);
		if (!list) out.set(key, (list = []));
		list.push(total);
	}
	return out;
}

/**
 * @param messages the chat's transcript (`ChatRecord.messages`). Turn steps that match a message
 *   with a provider-billed cost get it as `costUsd`; each message is used once, in order.
 *   A join key whose message count differs from its step count is ambiguous and its steps stay
 *   estimated rather than risk taking another call's charge. More messages than steps (an
 *   aborted call that was saved but never logged) is fine when all their costs are equal; fewer
 *   messages (unbilled older turns, a compacted transcript) never is.
 */
export function conversationEvents(chatId: string, turns: unknown, messages?: unknown): ParseResult {
	const out: ParseResult = { events: [], records: 0, skipped: 0 };
	if (!Array.isArray(turns)) return out;
	const billed = billedCosts(messages);
	const pending: Array<{ key: string; call: CallTokens }> = [];
	for (const t of turns as TurnLike[]) {
		out.records++;
		const at = parseTime(t?.at);
		const calls = stepsOf(t?.steps);
		if (typeof t?.id !== "string" || at === null || typeof t.model !== "string" || !MODEL_RE.test(t.model) || !calls) { out.skipped++; continue; }
		if (billed.size > 0) {
			(t.steps as StepLike[]).forEach((s, i) => {
				const key = callKey(t.model as string, s.inputTokens, s.outputTokens, s.cacheReadTokens, s.cacheWriteTokens);
				if (billed.has(key)) pending.push({ key, call: calls[i]! });
			});
		}
		out.events.push({ key: `conv:${chatId}:${t.id}`, at, source: "conversation", model: t.model, calls, sessionId: chatId });
	}
	const steps = new Map<string, number>();
	for (const p of pending) steps.set(p.key, (steps.get(p.key) ?? 0) + 1);
	// Decided per key before any message is used.
	const sure = new Set<string>();
	for (const [key, n] of steps) {
		const list = billed.get(key)!;
		// Fewer messages than steps: some steps were never billed (or the transcript was
		// compacted), and we can't tell which. Equal costs only help when there are enough.
		if (list.length === n || (list.length > n && list.every((c) => c === list[0]))) sure.add(key);
	}
	for (const { key, call } of pending) {
		const cost = sure.has(key) ? billed.get(key)!.shift() : undefined;
		if (cost !== undefined) call.costUsd = cost;
	}
	return out;
}

/** @param owner "chat:<id>" or "src:<sourceId>" — part of the event key. */
export function extractionEvents(owner: string, runs: unknown, sessionId?: string): ParseResult {
	const out: ParseResult = { events: [], records: 0, skipped: 0 };
	if (!Array.isArray(runs)) return out;
	for (const run of runs as RunLike[]) {
		out.records++;
		const at = parseTime(run?.at);
		const startedAt = typeof run?.startedAt === "number" ? run.startedAt : null;
		if (at === null || startedAt === null || !run.stages) { out.skipped++; continue; }
		for (const stage of ["extractor", "auditor"] as const) {
			const st = run.stages[stage];
			if (!st || typeof st.model !== "string" || !MODEL_RE.test(st.model)) continue;
			const calls = stepsOf(st.steps);
			if (!calls) continue; // a stage that billed nothing
			const ev: UsageEvent = { key: `extr:${owner}:${startedAt}:${stage}`, at, source: "extraction", model: st.model, calls, stage };
			if (sessionId) ev.sessionId = sessionId;
			out.events.push(ev);
		}
	}
	return out;
}
