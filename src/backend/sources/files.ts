/**
 * Sources outside the public API, read-only: background jobs and plugins' usage.jsonl.
 * Never follows symlinks out of the learning-data directory.
 */
import { lstat, open, readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { jobToEvent, pluginLineToEvent } from "../../core/validate.ts";
import type { UsageEvent } from "../../core/types.ts";

export interface FileStamp { size: number; mtimeMs: number }

export async function stampOf(file: string): Promise<FileStamp | null> {
	try {
		const s = await lstat(file);
		if (!s.isFile()) return null;
		return { size: s.size, mtimeMs: s.mtimeMs };
	} catch { return null; }
}

/** True if `child` resolves inside `root` (guards against symlinked folders). */
export async function isInside(root: string, child: string): Promise<boolean> {
	try {
		const [r, c] = await Promise.all([realpath(root), realpath(child)]);
		return c === r || c.startsWith(r + path.sep);
	} catch { return false; }
}

export async function listDir(dir: string): Promise<string[] | null> {
	try { return await readdir(dir); } catch { return null; }
}

export async function readJobFile(file: string): Promise<UsageEvent | null | "bad"> {
	try {
		const raw: unknown = JSON.parse(await readFile(file, "utf8"));
		if (!raw || typeof raw !== "object") return "bad";
		const job = raw as { kind?: unknown; usage?: { steps?: unknown } };
		// Plugin worker jobs: their model calls are already in that plugin's usage.jsonl.
		if (job.kind === "plugin") return null;
		// No usage yet, or zero steps (just started / aborted early): normal, not "bad".
		if (!("usage" in job) || job.usage?.steps === 0) return null;
		return jobToEvent(raw) ?? "bad";
	} catch { return "bad"; }
}

export interface JsonlRead { events: UsageEvent[]; lines: number; skipped: number; bytes: number }

/**
 * Parse usage.jsonl from byte `from` (append-only file). Only complete lines are
 * consumed; `bytes` is where the next read should start.
 */
export async function readUsageJsonl(file: string, pluginId: string, from: number, firstLineNo: number): Promise<JsonlRead> {
	const out: JsonlRead = { events: [], lines: 0, skipped: 0, bytes: from };
	const fh = await open(file, "r");
	try {
		const { size } = await fh.stat();
		if (size <= from) return out;
		const buf = Buffer.alloc(size - from);
		const { bytesRead } = await fh.read(buf, 0, buf.length, from);
		// Find the last newline in the raw bytes: re-encoding decoded text would miscount
		// invalid UTF-8 (one bad byte decodes to a 3-byte U+FFFD).
		const lastNl = buf.subarray(0, bytesRead).lastIndexOf(0x0a);
		if (lastNl < 0) return out;
		const complete = buf.subarray(0, lastNl + 1).toString("utf8");
		out.bytes = from + lastNl + 1;
		let lineNo = firstLineNo;
		for (const line of complete.split("\n")) {
			if (!line.trim()) continue;
			lineNo++;
			out.lines++;
			let parsed: unknown;
			try { parsed = JSON.parse(line); } catch { out.skipped++; continue; }
			const ev = pluginLineToEvent(parsed, pluginId, lineNo);
			if (ev) out.events.push(ev); else out.skipped++;
		}
		return out;
	} finally {
		await fh.close();
	}
}
