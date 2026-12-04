// Prints the real Report from the real LearnHarness data dir, read-only (no cache writes).
// Usage: node dev/inspect.mjs [range] [metric] [groupBy] [breakdown]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventStore } from '../src/backend/store.ts';
import { buildReport } from '../src/core/report.ts';
import { providerLabel } from '../src/core/providers.ts';
import { DEFAULT_SETTINGS } from '../src/core/validate.ts';
import { DEFAULT_ALIASES, makeResolver } from '../src/backend/price-resolver.ts';

const dir = process.env.LH_DATA ?? path.join(os.homedir(), '.config/LearnHarness/data');
const [range = 'all', metric = 'tokens', groupBy = 'provider', breakdown = 'model'] = process.argv.slice(2);
const readChat = (id) => JSON.parse(readFileSync(path.join(dir, 'chats', `${id}.json`), 'utf8'));
const learning = {
	directory: dir,
	listSessions: () => readdirSync(path.join(dir, 'chats')).filter((f) => f.endsWith('.json')).map((f) => {
		const r = readChat(f.slice(0, -5));
		return { id: r.id, title: r.title, updatedAt: r.updatedAt, kind: r.kind ?? 'teach' };
	}),
	getSession: (id) => readChat(id),
	readGraphFile: (name) => JSON.parse(readFileSync(path.join(dir, 'graph', name), 'utf8')),
};
const t0 = performance.now();
const store = new EventStore({ learning, ownPluginDir: path.join(dir, 'plugins', 'usage-tracker') });
const snap = await store.get();
const t1 = performance.now();
const priceOf = makeResolver({ overrides: {}, aliases: DEFAULT_ALIASES, catalog: [] });
const report = buildReport({ events: snap.events, sessions: snap.sessions, query: { range, metric, groupBy, sources: [], kind: 'all', breakdown }, priceOf, settings: DEFAULT_SETTINGS, sources: snap.sources, now: Date.now(), revision: snap.revision, providerLabel });
const t2 = performance.now();
const bySource = {};
for (const ev of snap.events) bySource[ev.source] = (bySource[ev.source] ?? 0) + 1;
console.log(`rebuild ${(t1 - t0).toFixed(0)} ms · report ${(t2 - t1).toFixed(1)} ms · ${snap.events.length} events`, bySource);
console.log('total', report.total);
console.log('totals', report.totals);
console.log('series', report.series.map((s) => `${s.label}: ${s.tokens} tok, $${s.costUsd?.toFixed(2) ?? '—'}${s.approxCost ? ' ≈' : ''}, ${(s.share * 100).toFixed(1)}%, color ${s.colorIndex}`));
console.log('buckets', report.bucket, report.buckets.length, 'non-empty', report.buckets.filter((b) => b.total > 0).length);
console.log('breakdown', report.breakdown.slice(0, 8).map((r) => `${r.label} ${r.sub ?? ''}: ${r.tokens} tok $${r.costUsd?.toFixed(2) ?? '—'}`));
console.log('sources', report.sources);
