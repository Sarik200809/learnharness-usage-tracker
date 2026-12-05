/**
 * EventStore (docs/development.md: Caching and live sync): turns LearnHarness records into UsageEvents and
 * keeps them cached per item. Change detection is by stamps (session updatedAt plus the
 * chat file's mtime/size, other files' mtime/size), plus "forced" sessions named by host events. One rebuild at a time.
 */
import path from "node:path";
import { conversationEvents, extractionEvents } from "./sources/learning.ts";
import { isInside, listDir, readJobFile, readUsageJsonl, stampOf, type FileStamp } from "./sources/files.ts";
import { readJson, writeJsonAtomic } from "./files.ts";
import type { SessionInfo, SourceId, SourceStatus, UsageEvent } from "../core/types.ts";

/** The slice of ctx.learning the store needs (lets tests and dev/inspect pass a fake). */
export interface LearningLike {
	readonly directory: string;
	listSessions(): ReadonlyArray<{ id: string; title: string; updatedAt: string; kind: string }>;
	getSession(id: string): { turns?: unknown; extractions?: unknown; messages?: unknown } | null;
	readGraphFile(name: "sources.json"): unknown;
}

/** `stamp` = updatedAt + chat file size/mtime: extraction runs append without moving updatedAt. */
interface SessionEntry { stamp: string; info: SessionInfo; conv: UsageEvent[]; extr: UsageEvent[]; counts: Counts }
interface Counts { convRecords: number; convSkipped: number; extrRecords: number; extrSkipped: number }
interface JobEntry { stamp: FileStamp; event: UsageEvent | null; bad: boolean }
interface PluginEntry { pluginId: string; bytes: number; lines: number; events: UsageEvent[]; skipped: number; mtimeMs: number }

/** 2: conversation calls carry provider-billed `costUsd`; v1 caches are rebuilt. */
const CACHE_VERSION = 2;
const SAVE_DELAY_MS = 10_000;

export interface Snapshot {
	events: UsageEvent[];
	sessions: Map<string, SessionInfo>;
	sources: SourceStatus[];
	revision: number;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

export class EventStore {
	private sessions = new Map<string, SessionEntry>();
	private jobs = new Map<string, JobEntry>();
	private plugins = new Map<string, PluginEntry>();
	private notes: { stamp: FileStamp | null; events: UsageEvent[]; records: number; skipped: number; error?: string } = { stamp: null, events: [], records: 0, skipped: 0 };
	private jobsFolder = true;
	private forced = new Set<string>();
	/** Bumped by markSession/markDirty/invalidateAll; a rebuild that started earlier is redone. */
	private epoch = 0;
	private runningEpoch = 0;
	private invalidatePending = false;
	private dirty = true;
	private builtAt = 0;
	private readonly freshMs: number;
	private revision = 0;
	private snapshot: Snapshot | null = null;
	private running: Promise<Snapshot> | null = null;
	private loadedCache = false;
	private dirtyCache = false;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly learning: LearningLike;
	private readonly cacheFile: string | null;
	private readonly ownPluginDir: string | null;
	private readonly signal: AbortSignal | undefined;
	/** Instrumentation for tests: how many full records were read. */
	getSessionCalls = 0;

	/**
	 * @param opts.freshMs reuse the last snapshot this long when no host event marked anything
	 *   dirty (toolbar clicks then cost no file I/O). 0 = always re-check stamps.
	 */
	constructor(opts: { learning: LearningLike; cacheFile?: string; ownPluginDir?: string; signal?: AbortSignal; freshMs?: number }) {
		this.learning = opts.learning;
		this.freshMs = opts.freshMs ?? 0;
		this.cacheFile = opts.cacheFile ?? null;
		this.ownPluginDir = opts.ownPluginDir ?? null;
		this.signal = opts.signal;
	}

	/** A host event said this session changed (e.g. extraction appended without a new updatedAt). */
	markSession(chatId: string): void { this.forced.add(chatId); this.markDirty(); }

	/** Something may have changed (any host event): the next get() re-checks stamps. */
	markDirty(): void { this.dirty = true; this.epoch++; }

	/** Forget every stamp: the next rebuild re-reads everything (applied after the cache load). */
	invalidateAll(): void { this.invalidatePending = true; this.markDirty(); }

	private applyInvalidation(): void {
		this.invalidatePending = false;
		for (const s of this.sessions.values()) s.stamp = "";
		for (const j of this.jobs.values()) j.stamp = { size: -1, mtimeMs: -1 };
		this.plugins.clear(); // byte offsets too: a replaced usage.jsonl is re-read from 0
		this.notes.stamp = null;
	}

	/**
	 * Current events; refreshes only changed items. Concurrent callers share one rebuild,
	 * but if something was marked after that rebuild started, they get a fresh one.
	 */
	get(): Promise<Snapshot> {
		if (this.running) {
			const started = this.runningEpoch;
			return this.running.then((snap) => (this.epoch === started ? snap : this.get()));
		}
		if (this.snapshot && !this.dirty && Date.now() - this.builtAt < this.freshMs) return Promise.resolve(this.snapshot);
		this.runningEpoch = this.epoch;
		this.dirty = false;
		this.running = this.rebuild()
			.catch((error: unknown) => { this.dirty = true; throw error; })
			.finally(() => { this.running = null; this.builtAt = Date.now(); });
		return this.running;
	}

	private async rebuild(): Promise<Snapshot> {
		if (!this.loadedCache) { this.loadedCache = true; await this.loadCache(); }
		if (this.invalidatePending) this.applyInvalidation();
		let changed = false;
		changed = (await this.refreshSessions()) || changed;
		changed = (await this.refreshNotes()) || changed;
		changed = (await this.refreshJobs()) || changed;
		changed = (await this.refreshPlugins()) || changed;
		if (changed || !this.snapshot) {
			this.revision++;
			this.snapshot = this.compose();
			if (changed) this.scheduleSave();
		}
		return this.snapshot;
	}

	private checkAbort(): void {
		if (this.signal?.aborted) throw new Error("Usage plugin is shutting down.");
	}

	private async refreshSessions(): Promise<boolean> {
		const list = this.learning.listSessions();
		const seen = new Set<string>();
		let changed = false;
		for (const item of list) {
			seen.add(item.id);
			const prev = this.sessions.get(item.id);
			const kind: SessionInfo["kind"] = item.kind === "practice" ? "practice" : "teach";
			const info: SessionInfo = { id: item.id, title: item.title, kind, updatedAt: item.updatedAt };
			const file = await stampOf(path.join(this.learning.directory, "chats", `${item.id}.json`));
			const stamp = file ? `${item.updatedAt}|${file.size}|${file.mtimeMs}` : item.updatedAt;
			if (prev && prev.stamp === stamp && !this.forced.has(item.id)) {
				if (prev.info.title !== info.title || prev.info.kind !== info.kind) { prev.info = info; changed = true; }
				continue;
			}
			this.forced.delete(item.id);
			this.checkAbort();
			let record: { turns?: unknown; extractions?: unknown; messages?: unknown } | null = null;
			try { this.getSessionCalls++; record = this.learning.getSession(item.id); } catch { record = null; }
			const conv = conversationEvents(item.id, record?.turns, record?.messages);
			const extr = extractionEvents(`chat:${item.id}`, record?.extractions, item.id);
			this.sessions.set(item.id, {
				// A failed read is not cached: an empty stamp makes the next get() try again.
				stamp: record ? stamp : "", info, conv: conv.events, extr: extr.events,
				counts: { convRecords: conv.records, convSkipped: conv.skipped + (record ? 0 : 1), extrRecords: extr.records, extrSkipped: extr.skipped },
			});
			changed = true;
			await tick(); // keep the server responsive between full-record reads
		}
		for (const id of [...this.sessions.keys()]) if (!seen.has(id)) { this.sessions.delete(id); changed = true; }
		return changed;
	}

	private async refreshNotes(): Promise<boolean> {
		const stamp = await stampOf(path.join(this.learning.directory, "graph", "sources.json"));
		const same = stamp === null ? this.notes.stamp === null && this.notes.records === 0 && !this.notes.error
			: this.notes.stamp !== null && stamp.size === this.notes.stamp.size && stamp.mtimeMs === this.notes.stamp.mtimeMs;
		if (same && this.snapshot) return false;
		const next: typeof this.notes = { stamp, events: [], records: 0, skipped: 0 };
		if (stamp) {
			try {
				const sources = this.learning.readGraphFile("sources.json");
				if (Array.isArray(sources)) {
					for (const src of sources as Array<{ id?: unknown; extractions?: unknown }>) {
						if (typeof src?.id !== "string") { next.skipped++; continue; }
						const r = extractionEvents(`src:${src.id}`, src.extractions);
						next.events.push(...r.events);
						next.records += r.records;
						next.skipped += r.skipped;
					}
				}
			} catch (error) {
				next.error = error instanceof Error ? error.message : String(error);
			}
		}
		this.notes = next;
		return true;
	}

	private async refreshJobs(): Promise<boolean> {
		const dir = path.join(this.learning.directory, "jobs");
		const names = await listDir(dir);
		this.jobsFolder = names !== null;
		let changed = false;
		const seen = new Set<string>();
		if (names && await isInside(this.learning.directory, dir)) {
			for (const name of names) {
				if (!name.endsWith(".json")) continue;
				const file = path.join(dir, name);
				seen.add(file);
				const stamp = await stampOf(file);
				if (!stamp) continue;
				const prev = this.jobs.get(file);
				if (prev && prev.stamp.size === stamp.size && prev.stamp.mtimeMs === stamp.mtimeMs) continue;
				this.checkAbort();
				const r = await readJobFile(file);
				this.jobs.set(file, { stamp, event: r === "bad" ? null : r, bad: r === "bad" });
				changed = true;
			}
		}
		for (const file of [...this.jobs.keys()]) if (!seen.has(file)) { this.jobs.delete(file); changed = true; }
		return changed;
	}

	private async pluginFiles(): Promise<Array<{ file: string; pluginId: string }>> {
		const root = this.learning.directory;
		const out: Array<{ file: string; pluginId: string }> = [];
		for (const [folder, sub] of [["plugins", "data"], ["core-plugin-data", ""]] as const) {
			const base = path.join(root, folder);
			const ids = await listDir(base);
			if (!ids) continue;
			for (const id of ids) {
				const pluginDir = path.join(base, id);
				if (this.ownPluginDir && path.resolve(pluginDir) === path.resolve(this.ownPluginDir)) continue;
				const file = path.join(pluginDir, sub, "usage.jsonl");
				if (!(await stampOf(file))) continue;
				if (!(await isInside(root, file))) continue;
				out.push({ file, pluginId: id });
			}
		}
		return out;
	}

	private async refreshPlugins(): Promise<boolean> {
		let changed = false;
		const files = await this.pluginFiles();
		const seen = new Set<string>();
		for (const { file, pluginId } of files) {
			seen.add(file);
			const stamp = await stampOf(file);
			if (!stamp) continue;
			let entry = this.plugins.get(file);
			if (entry && stamp.size === entry.bytes && stamp.mtimeMs === entry.mtimeMs) continue;
			// Shrunk or replaced (not append-only any more): start over.
			if (!entry || stamp.size < entry.bytes) entry = { pluginId, bytes: 0, lines: 0, events: [], skipped: 0, mtimeMs: 0 };
			this.checkAbort();
			try {
				const r = await readUsageJsonl(file, pluginId, entry.bytes, entry.lines);
				entry = { pluginId, bytes: r.bytes, lines: entry.lines + r.lines, events: [...entry.events, ...r.events], skipped: entry.skipped + r.skipped, mtimeMs: stamp.mtimeMs };
			} catch {
				entry = { ...entry, mtimeMs: stamp.mtimeMs, skipped: entry.skipped + 1 };
			}
			this.plugins.set(file, entry);
			changed = true;
		}
		for (const file of [...this.plugins.keys()]) if (!seen.has(file)) { this.plugins.delete(file); changed = true; }
		return changed;
	}

	private compose(): Snapshot {
		const events: UsageEvent[] = [];
		const sessions = new Map<string, SessionInfo>();
		let convRecords = 0, convSkipped = 0, extrRecords = this.notes.records, extrSkipped = this.notes.skipped;
		for (const s of this.sessions.values()) {
			sessions.set(s.info.id, s.info);
			events.push(...s.conv, ...s.extr);
			convRecords += s.counts.convRecords; convSkipped += s.counts.convSkipped;
			extrRecords += s.counts.extrRecords; extrSkipped += s.counts.extrSkipped;
		}
		events.push(...this.notes.events);
		let jobRecords = 0, jobSkipped = 0;
		for (const j of this.jobs.values()) {
			// Jobs skipped on purpose (plugin jobs, zero steps) aren't records: a source whose
			// every real record fails must show as unavailable, not partial.
			if (j.bad) { jobRecords++; jobSkipped++; }
			else if (j.event) { jobRecords++; events.push(j.event); }
		}
		let plugRecords = 0, plugSkipped = 0;
		for (const p of this.plugins.values()) { plugRecords += p.lines; plugSkipped += p.skipped; events.push(...p.events); }

		const status = (id: SourceId, records: number, skipped: number, reason?: string): SourceStatus => {
			const st: SourceStatus = { id, records, skipped, status: skipped === 0 ? "ok" : skipped >= records ? "unavailable" : "partial" };
			if (reason) { st.reason = reason; if (st.status === "ok") st.status = "partial"; }
			else if (st.status === "unavailable") st.reason = "Unrecognized record format";
			else if (st.status === "partial") st.reason = `${skipped} unreadable record${skipped === 1 ? "" : "s"} skipped`;
			return st;
		};
		const sources: SourceStatus[] = [
			status("conversation", convRecords, convSkipped),
			status("extraction", extrRecords, extrSkipped, this.notes.error ? `Notes sources unreadable: ${this.notes.error}` : undefined),
			status("job", jobRecords, jobSkipped),
			status("plugin", plugRecords, plugSkipped),
		];
		events.sort((a, b) => a.at - b.at);
		return { events, sessions, sources, revision: this.revision };
	}

	// ---- persisted cache (disposable; validated against live stamps before use) ----

	private async loadCache(): Promise<void> {
		if (!this.cacheFile) return;
		const raw = await readJson(this.cacheFile) as { version?: unknown; sessions?: unknown; jobs?: unknown; plugins?: unknown } | undefined;
		if (!raw || raw.version !== CACHE_VERSION) return; // newer/broken: ignore, never rewrite what we don't understand
		try {
			if (raw.sessions && typeof raw.sessions === "object") for (const [id, e] of Object.entries(raw.sessions as Record<string, SessionEntry>)) if (e && typeof e.stamp === "string" && Array.isArray(e.conv) && Array.isArray(e.extr) && e.info && e.counts) this.sessions.set(id, e);
			if (raw.jobs && typeof raw.jobs === "object") for (const [f, e] of Object.entries(raw.jobs as Record<string, JobEntry>)) if (e && e.stamp) this.jobs.set(f, e);
			if (raw.plugins && typeof raw.plugins === "object") for (const [f, e] of Object.entries(raw.plugins as Record<string, PluginEntry>)) if (e && Array.isArray(e.events) && typeof e.bytes === "number") this.plugins.set(f, e);
		} catch {
			this.sessions.clear(); this.jobs.clear(); this.plugins.clear();
		}
	}

	/** Refuse to overwrite a cache file written by a newer version. */
	private async cacheWritable(): Promise<boolean> {
		if (!this.cacheFile) return false;
		const raw = await readJson(this.cacheFile) as { version?: unknown } | undefined;
		return !(raw && typeof raw.version === "number" && raw.version > CACHE_VERSION);
	}

	private scheduleSave(): void {
		if (!this.cacheFile) return;
		this.dirtyCache = true;
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.flush().catch(() => {}); }, SAVE_DELAY_MS);
		this.saveTimer.unref?.();
	}

	async flush(): Promise<void> {
		if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
		if (!this.dirtyCache || !this.cacheFile || !(await this.cacheWritable())) return;
		this.dirtyCache = false;
		await writeJsonAtomic(this.cacheFile, {
			version: CACHE_VERSION,
			sessions: Object.fromEntries(this.sessions),
			jobs: Object.fromEntries(this.jobs),
			plugins: Object.fromEntries(this.plugins),
		});
	}

	dispose(): void {
		if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
	}
}
