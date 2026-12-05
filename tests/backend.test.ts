// Backend + store with a fake ctx and a temp learning-data folder (never the real data dir).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, appendFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { activate, parseQuery } from "../src/backend/index.ts";
import { EventStore, type LearningLike } from "../src/backend/store.ts";
import { DEFAULT_SETTINGS } from "../src/core/validate.ts";
import type { Report } from "../src/core/types.ts";

const turn = (id: string, at: string, model = "chatgpt:gpt-6.1-sol") => ({ id, messageId: "m", at, model, steps: [{ inputTokens: 100, outputTokens: 20, cacheReadTokens: 1000, cacheWriteTokens: 0, reasoningTokens: 5 }] });

function makeData() {
	const root = mkdtempSync(path.join(os.tmpdir(), "ut-test-"));
	const chats: Record<string, { id: string; title: string; updatedAt: string; kind: string; turns: unknown[]; extractions?: unknown[] }> = {
		s1: { id: "s1", title: "One", updatedAt: "2026-12-01T10:00:00Z", kind: "teach", turns: [turn("t1", "2026-12-01T10:00:00Z")] },
		s2: { id: "s2", title: "Two", updatedAt: "2026-12-02T10:00:00Z", kind: "practice", turns: [turn("t2", "2026-12-02T10:00:00Z", "claude-code:opus")],
			extractions: [{ startedAt: 1, at: "2026-12-02T10:05:00Z", durationMs: 5, stages: { extractor: { model: "claude-code:haiku", steps: [{ inputTokens: 50, outputTokens: 5 }] }, auditor: { model: "claude-code:haiku", steps: [] } } }] },
	};
	mkdirSync(path.join(root, "jobs"));
	writeFileSync(path.join(root, "jobs", "j1.json"), JSON.stringify({ id: "j1", chatId: "s1", createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:01:00Z", usage: { model: "chatgpt:gpt-6-luna", inputTokens: 10, outputTokens: 2, steps: 3 } }));
	writeFileSync(path.join(root, "jobs", "broken.json"), "{ not json");
	mkdirSync(path.join(root, "plugins", "other", "data"), { recursive: true });
	writeFileSync(path.join(root, "plugins", "other", "data", "usage.jsonl"), JSON.stringify({ timestamp: "2026-12-03T00:00:00Z", model: { provider: "claude-code", id: "haiku" }, usage: { input: 5, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 6, cost: { total: 0.01 } } }) + "\n");
	let getSessionCalls = 0;
	const learning: LearningLike = {
		directory: root,
		listSessions: () => Object.values(chats).map(({ id, title, updatedAt, kind }) => ({ id, title, updatedAt, kind })),
		getSession: (id) => { getSessionCalls++; return chats[id] ?? null; },
		readGraphFile: () => { throw new Error("no graph"); },
	};
	return { root, chats, learning, calls: () => getSessionCalls };
}

test("store: reads every source, flags the broken job as partial", async () => {
	const d = makeData();
	const store = new EventStore({ learning: d.learning });
	const snap = await store.get();
	const by = (s: string) => snap.events.filter((e) => e.source === s).length;
	assert.equal(by("conversation"), 2);
	assert.equal(by("extraction"), 1); // auditor billed nothing
	assert.equal(by("job"), 1);
	assert.equal(by("plugin"), 1);
	const job = snap.sources.find((s) => s.id === "job")!;
	assert.equal(job.status, "partial");
	assert.equal(job.skipped, 1);
	const jobEv = snap.events.find((e) => e.source === "job")!;
	assert.equal(jobEv.aggregate, true);
	assert.equal(jobEv.callCount, 3);
	rmSync(d.root, { recursive: true });
});

test("store: unchanged sessions are not re-read; restart reuses the cache", async () => {
	const d = makeData();
	const cacheFile = path.join(d.root, "own", "cache", "events-v1.json");
	const a = new EventStore({ learning: d.learning, cacheFile });
	await a.get();
	assert.equal(d.calls(), 2);
	await a.get();
	assert.equal(d.calls(), 2, "second get reads nothing");
	await a.flush();
	assert.ok(existsSync(cacheFile));
	const b = new EventStore({ learning: d.learning, cacheFile });
	const snap = await b.get();
	assert.equal(d.calls(), 2, "restart: no getSession for unchanged sessions");
	assert.equal(snap.events.filter((e) => e.source === "conversation").length, 2);
	// A change is picked up.
	d.chats.s1!.turns.push(turn("t3", "2026-12-03T10:00:00Z"));
	d.chats.s1!.updatedAt = "2026-12-03T10:00:00Z";
	const snap2 = await b.get();
	assert.equal(d.calls(), 3);
	assert.equal(snap2.events.filter((e) => e.source === "conversation").length, 3);
	assert.ok(snap2.revision > snap.revision);
	rmSync(d.root, { recursive: true });
});

test("store: a cache file from a newer version is ignored and not overwritten", async () => {
	const d = makeData();
	const cacheFile = path.join(d.root, "own", "events.json");
	mkdirSync(path.dirname(cacheFile), { recursive: true });
	writeFileSync(cacheFile, JSON.stringify({ version: 99, future: true }));
	const s = new EventStore({ learning: d.learning, cacheFile });
	await s.get();
	await s.flush();
	assert.deepEqual(JSON.parse(readFileSync(cacheFile, "utf8")), { version: 99, future: true });
	rmSync(d.root, { recursive: true });
});

test("store: plugin usage.jsonl is read incrementally", async () => {
	const d = makeData();
	const s = new EventStore({ learning: d.learning });
	await s.get();
	const file = path.join(d.root, "plugins", "other", "data", "usage.jsonl");
	appendFileSync(file, JSON.stringify({ timestamp: "2026-12-03T01:00:00Z", model: { provider: "x", id: "y" }, usage: { input: 1, output: 1 } }) + "\n" + "garbage\n");
	const snap = await s.get();
	assert.equal(snap.events.filter((e) => e.source === "plugin").length, 2);
	assert.equal(snap.sources.find((x) => x.id === "plugin")!.skipped, 1);
	rmSync(d.root, { recursive: true });
});

/** Tests never touch the network: live price fetches fail unless a test passes its own fetch. */
const offlineFetch = async (): Promise<never> => { throw new TypeError("fetch failed (offline in tests)"); };

function fakeCtx(d: ReturnType<typeof makeData>, fetchImpl: unknown = offlineFetch) {
	const handlers = new Map<string, (input: unknown) => unknown>();
	const emitted: Array<{ topic: string; data: unknown }> = [];
	const listeners: Array<(e: { type: string; chatId?: string }) => void> = [];
	const cleanups: Array<() => unknown> = [];
	const controller = new AbortController();
	const dataDir = path.join(d.root, "plugins", "usage-tracker", "data");
	const ctx = {
		dataDirectory: dataDir,
		signal: controller.signal,
		learning: d.learning,
		inference: { catalog: async () => ({ models: [{ provider: "openai", id: "gpt-6.1-sol", cost: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } }] }) },
		handle: (name: string, fn: (input: unknown) => unknown) => { handlers.set(name, fn); return () => handlers.delete(name); },
		events: { on: (fn: (e: { type: string }) => void) => { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1); }, emit: (topic: string, data: unknown) => emitted.push({ topic, data }) },
		cleanup: (fn: () => unknown) => cleanups.push(fn),
	};
	activate(ctx as never, { fetch: fetchImpl as never });
	return { handlers, emitted, listeners, cleanups, controller, dataDir, call: (n: string, i: unknown = {}) => Promise.resolve(handlers.get(n)!(i)) };
}

test("backend: report end to end, catalog price used for alias target", async () => {
	const d = makeData();
	const b = fakeCtx(d);
	const r = await b.call("report", { range: "all", metric: "cost" }) as Report;
	assert.equal(r.total.turns, 2);
	assert.equal(r.total.sessions, 2);
	assert.ok(r.total.costUsd !== null && r.total.approxCost);
	for (const fn of b.cleanups) await fn();
	rmSync(d.root, { recursive: true });
});

test("backend: a burst of host events produces one debounced usage-changed", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const d = makeData();
	const b = fakeCtx(d);
	for (let i = 0; i < 10; i++) for (const l of b.listeners) l({ type: "turn-settled", chatId: "s1" });
	assert.equal(b.emitted.length, 0);
	t.mock.timers.tick(1_600);
	assert.equal(b.emitted.filter((e) => e.topic === "usage-changed").length, 1);
	for (const fn of b.cleanups) await fn();
	t.mock.timers.reset();
	rmSync(d.root, { recursive: true });
});

test("backend: settings/prices validate, persist and notify immediately", async () => {
	const d = makeData();
	const b = fakeCtx(d);
	await assert.rejects(b.call("settings.set", { defaultRange: "1y" }), /Unknown range/);
	await assert.rejects(b.call("prices.set", { overrides: { "claude-code:opus": { input: -1, output: 1, cacheRead: 1, cacheWrite: 1 } } }), /Invalid price/);
	await assert.rejects(b.call("prices.set", { overrides: { "claude-code:opus": { input: Number.NaN, output: 1, cacheRead: 1, cacheWrite: 1 } } }), /Invalid price/);
	// Count only what each call emits (a failed background price download also emits one).
	let before = b.emitted.length;
	const s = await b.call("settings.set", { defaultRange: "7d", showApiEquivalent: false, onlinePrices: false });
	assert.equal((s as { defaultRange: string }).defaultRange, "7d");
	assert.equal(b.emitted.length - before, 1);
	before = b.emitted.length;
	const p = await b.call("prices.set", { overrides: { "claude-code:opus": { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } } }) as { rows: Array<{ model: string; resolved: { origin: string } }> };
	assert.equal(p.rows.find((r) => r.model === "claude-code:opus")?.resolved.origin, "override");
	assert.equal(b.emitted.length - before, 1);
	assert.equal(JSON.parse(readFileSync(path.join(b.dataDir, "settings.json"), "utf8")).defaultRange, "7d");
	for (const fn of b.cleanups) await fn();
	rmSync(d.root, { recursive: true });
});

test("parseQuery rejects junk and fills defaults", () => {
	assert.throws(() => parseQuery({ range: "1y" }, DEFAULT_SETTINGS), /Invalid range/);
	assert.throws(() => parseQuery({ sources: ["nope"] }, DEFAULT_SETTINGS), /Invalid sources/);
	assert.deepEqual(parseQuery({}, DEFAULT_SETTINGS), { range: "30d", metric: "tokens", groupBy: "provider", sources: [], kind: "all", breakdown: "model" });
});

test("store: an extraction appended without a new updatedAt is picked up via the chat file stamp", async () => {
	const d = makeData();
	const chatsDir = path.join(d.root, "chats");
	mkdirSync(chatsDir);
	const save = (id: string) => writeFileSync(path.join(chatsDir, `${id}.json`), JSON.stringify(d.chats[id]));
	save("s1"); save("s2");
	const store = new EventStore({ learning: d.learning });
	const before = await store.get();
	assert.equal(before.events.filter((e) => e.source === "extraction").length, 1);
	// LearnHarness appends the run to s2 but leaves updatedAt alone (real data shows this).
	d.chats.s2!.extractions!.push({ startedAt: 2, at: "2026-12-02T10:20:00Z", durationMs: 5, stages: { extractor: { model: "claude-code:haiku", steps: [{ inputTokens: 70, outputTokens: 7 }] }, auditor: { model: "claude-code:haiku", steps: [] } } });
	save("s2");
	const after = await store.get();
	assert.equal(after.events.filter((e) => e.source === "extraction").length, 2);
	assert.ok(after.revision > before.revision);
	rmSync(d.root, { recursive: true });
});

test("store: plugin-kind and zero-step jobs are skipped without a warning", async () => {
	const d = makeData();
	rmSync(path.join(d.root, "jobs", "broken.json"));
	writeFileSync(path.join(d.root, "jobs", "p.json"), JSON.stringify({ id: "p", kind: "plugin", chatId: "s1", createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:01:00Z", usage: { model: "claude-code:haiku", inputTokens: 10, outputTokens: 2, steps: 1 } }));
	writeFileSync(path.join(d.root, "jobs", "z.json"), JSON.stringify({ id: "z", kind: "pdf", chatId: "s1", createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:01:00Z", usage: { model: "chatgpt:gpt-6-luna", inputTokens: 0, outputTokens: 0, steps: 0 } }));
	const snap = await new EventStore({ learning: d.learning }).get();
	assert.equal(snap.events.filter((e) => e.source === "job").length, 1, "only j1");
	assert.equal(snap.sources.find((s) => s.id === "job")!.status, "ok");
	rmSync(d.root, { recursive: true });
});

test("store: Refresh re-reads a replaced usage.jsonl from byte 0", async () => {
	const d = makeData();
	const file = path.join(d.root, "plugins", "other", "data", "usage.jsonl");
	const line = (ts: string, input: number) => JSON.stringify({ timestamp: ts, model: { provider: "claude-code", id: "haiku" }, usage: { input, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: input + 1, cost: { total: 0 } } }) + "\n";
	writeFileSync(file, line("2026-12-03T00:00:00Z", 5) + line("2026-12-03T00:01:00Z", 6));
	const store = new EventStore({ learning: d.learning });
	assert.equal((await store.get()).events.filter((e) => e.source === "plugin").length, 2);
	// Replaced by a longer file with different content.
	writeFileSync(file, line("2026-12-03T05:00:00Z", 123456789) + "\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n");
	store.invalidateAll();
	const snap = await store.get();
	const plug = snap.events.filter((e) => e.source === "plugin");
	assert.equal(plug.length, 1);
	assert.equal(plug[0]!.calls[0]!.input, 123456789);
	assert.equal(snap.sources.find((s) => s.id === "plugin")!.status, "ok");
	rmSync(d.root, { recursive: true });
});

test("store: a change marked during a running rebuild is not lost", async () => {
	const d = makeData();
	const store = new EventStore({ learning: d.learning });
	const first = store.get();
	d.chats.s1!.turns.push(turn("t9", "2026-12-03T10:00:00Z"));
	d.chats.s1!.updatedAt = "2026-12-03T10:00:00Z";
	store.markSession("s1");
	const joined = await store.get(); // joins the running rebuild, then redoes it
	await first;
	assert.equal(joined.events.filter((e) => e.source === "conversation").length, 3);
	rmSync(d.root, { recursive: true });
});

test("store: freshness window skips re-scans until something is marked dirty", async () => {
	const d = makeData();
	const store = new EventStore({ learning: d.learning, freshMs: 60_000 });
	await store.get();
	d.chats.s1!.turns.push(turn("t9", "2026-12-03T10:00:00Z"));
	d.chats.s1!.updatedAt = "2026-12-03T10:00:00Z";
	const fresh = await store.get();
	assert.equal(fresh.events.filter((e) => e.source === "conversation").length, 2, "reused within the window");
	store.markDirty();
	const after = await store.get();
	assert.equal(after.events.filter((e) => e.source === "conversation").length, 3);
	rmSync(d.root, { recursive: true });
});

test("backend: price rows merge chatgpt/openai-chatgpt into one row; overrides follow the merge", async () => {
	const d = makeData();
	d.chats.s1!.turns.push(turn("t9", "2026-12-01T12:00:00Z", "openai-chatgpt:gpt-6.1-sol"));
	const b = fakeCtx(d);
	type Payload = { rows: Array<{ model: string; tokens: number; override: unknown; resolved: { origin: string } }>; online: { enabled: boolean; error: string | null } };
	const p = await b.call("prices.get") as Payload;
	const sol = p.rows.filter((r) => r.model.endsWith(":gpt-6.1-sol"));
	assert.equal(sol.length, 1, "one row for the product");
	assert.equal(sol[0]!.model, "chatgpt:gpt-6.1-sol");
	assert.equal(p.online.enabled, true);
	// An old override stored under the other route is shown on the merged row, then replaced by a save.
	await b.call("prices.set", { overrides: { "openai-chatgpt:gpt-6.1-sol": { input: 3, output: 3, cacheRead: 3, cacheWrite: 3 } } });
	let q = await b.call("prices.get") as Payload;
	assert.deepEqual(q.rows.find((r) => r.model === "chatgpt:gpt-6.1-sol")!.override, { input: 3, output: 3, cacheRead: 3, cacheWrite: 3 });
	assert.equal(q.rows.find((r) => r.model === "chatgpt:gpt-6.1-sol")!.resolved.origin, "override", "shown and used, not just shown");
	await b.call("prices.set", { overrides: { "chatgpt:gpt-6.1-sol": null } });
	q = await b.call("prices.get") as Payload;
	assert.equal(q.rows.find((r) => r.model === "chatgpt:gpt-6.1-sol")!.override, null, "removing on the merged row clears both routes");
	const saved = JSON.parse(readFileSync(path.join(b.dataDir, "prices.json"), "utf8"));
	assert.deepEqual(saved.overrides, {});
	for (const fn of b.cleanups) await fn();
	rmSync(d.root, { recursive: true });
});

test("backend: live prices download in the background, are used, and can be switched off", async () => {
	const d = makeData();
	const list = { data: [{ id: "anthropic/claude-opus-5.5", pricing: { prompt: "0.000007", completion: "0.00003", input_cache_read: "0.0000007", input_cache_write: "0.000009" } }] };
	let calls = 0;
	const b = fakeCtx(d, async () => { calls++; return { ok: true, status: 200, text: async () => JSON.stringify(list) }; });
	await b.call("report", { range: "all" });
	const p = await b.call("prices.refreshOnline") as { rows: Array<{ model: string; resolved: { origin: string; price: { input: number } | null } }>; online: { fetchedAt: number | null } };
	assert.ok(p.online.fetchedAt !== null);
	const opus = p.rows.find((r) => r.model === "claude-code:opus")!;
	assert.equal(opus.resolved.origin, "online");
	assert.equal(opus.resolved.price?.input, 7);
	assert.ok(calls >= 1 && calls <= 2, "background + manual fetch at most");
	assert.ok(b.emitted.some((e) => e.topic === "usage-changed"), "frontend told to re-render");
	await b.call("settings.set", { onlinePrices: false });
	const off = await b.call("prices.get") as { rows: Array<{ model: string; resolved: { origin: string } }> };
	assert.equal(off.rows.find((r) => r.model === "claude-code:opus")!.resolved.origin, "snapshot");
	await assert.rejects(b.call("prices.refreshOnline"), /turned off/);
	for (const fn of b.cleanups) await fn();
	rmSync(d.root, { recursive: true });
});

test("store: jobs are unavailable when every real job fails, even beside skipped plugin jobs", async () => {
	const d = makeData();
	rmSync(path.join(d.root, "jobs", "j1.json"));
	for (const id of ["p1", "p2", "p3"]) writeFileSync(path.join(d.root, "jobs", `${id}.json`), JSON.stringify({ id, kind: "plugin", chatId: "s1", createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:01:00Z", usage: { model: "claude-code:haiku", inputTokens: 10, outputTokens: 2, steps: 1 } }));
	const snap = await new EventStore({ learning: d.learning }).get();
	const job = snap.sources.find((s) => s.id === "job")!;
	assert.equal(job.status, "unavailable");
	assert.equal(job.records, 1);
	rmSync(d.root, { recursive: true });
});

test("backend: billedShare counts every call of an aggregate job", async () => {
	const d = makeData();
	// One billed conversation call on the job's model; the job (3 calls, aggregate) has none.
	d.chats.s1!.turns.push(turn("t5", "2026-12-01T12:00:00Z", "chatgpt:gpt-6-luna"));
	(d.chats.s1 as unknown as { messages: unknown[] }).messages = [{
		role: "assistant", provider: "chatgpt", model: "gpt-6-luna", id: "m5",
		usage: { input: 100, output: 20, cacheRead: 1000, cacheWrite: 0, cost: { total: 0.001, totalFromProvider: true } },
	}];
	const b = fakeCtx(d);
	const p = await b.call("prices.get") as { rows: Array<{ model: string; billedShare: number }> };
	assert.equal(p.rows.find((r) => r.model === "chatgpt:gpt-6-luna")!.billedShare, 0.25);
	for (const fn of b.cleanups) await fn();
	rmSync(d.root, { recursive: true });
});
