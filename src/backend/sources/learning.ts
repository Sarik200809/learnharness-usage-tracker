/**
 * Public-API sources: conversation turns and graph extraction runs, both read from
 * ChatRecord via ctx.learning, plus notes-source extraction runs from sources.json.
 */
import { fromCallUsage } from "../../core/tokens.ts";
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

export function conversationEvents(chatId: string, turns: unknown): ParseResult {
	const out: ParseResult = { events: [], records: 0, skipped: 0 };
	if (!Array.isArray(turns)) return out;
	for (const t of turns as TurnLike[]) {
		out.records++;
		const at = parseTime(t?.at);
		const calls = stepsOf(t?.steps);
		if (typeof t?.id !== "string" || at === null || typeof t.model !== "string" || !MODEL_RE.test(t.model) || !calls) { out.skipped++; continue; }
		out.events.push({ key: `conv:${chatId}:${t.id}`, at, source: "conversation", model: t.model, calls, sessionId: chatId });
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
