// Serves the plugin folder on 127.0.0.1 so dev/preview.html can load ES modules
// (browsers block module scripts from file://).
//
//   node dev/serve.mjs [port]          fixtures only
//   node dev/serve.mjs [port] --live   also runs the REAL backend against the real
//                                      LearnHarness data dir (read-only); open
//                                      /dev/preview.html?live=1
// In live mode the backend's own data (settings/prices/cache) goes to a temp folder,
// never to the plugin's real data/ folder, and nothing is written to learning data.
import { createServer } from 'node:http';
import { readFile, readdir, mkdtemp } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const live = args.includes('--live');
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 4317);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

let handlers = null;
if (live) {
	const { activate } = await import('../src/backend/index.ts');
	const dir = process.env.LH_DATA ?? path.join(os.homedir(), '.config/LearnHarness/data');
	const readChat = (id) => JSON.parse(readFileSync(path.join(dir, 'chats', `${id}.json`), 'utf8'));
	const chatIds = async () => (await readdir(path.join(dir, 'chats'))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
	let ids = await chatIds();
	setInterval(async () => { ids = await chatIds(); }, 5000).unref();
	handlers = new Map();
	const tmp = await mkdtemp(path.join(os.tmpdir(), 'ut-live-'));
	activate({
		dataDirectory: path.join(tmp, 'data'),
		signal: new AbortController().signal,
		learning: {
			directory: dir,
			listSessions: () => ids.map((id) => { const r = readChat(id); return { id: r.id, title: r.title, updatedAt: r.updatedAt, kind: r.kind ?? 'teach' }; }),
			getSession: (id) => readChat(id),
			readGraphFile: (name) => JSON.parse(readFileSync(path.join(dir, 'graph', name), 'utf8')),
		},
		inference: { catalog: async () => ({ models: [] }) },
		handle: (name, fn) => { handlers.set(name, fn); return () => handlers.delete(name); },
		events: { on: () => () => {}, emit: () => {} },
		cleanup: () => {},
	});
	console.log(`Live backend: reading ${dir} (read-only); plugin data in ${tmp}`);
}

createServer(async (req, res) => {
	const url = new URL(req.url ?? '/', 'http://x');
	if (handlers && req.method === 'POST' && url.pathname.startsWith('/call/')) {
		const name = decodeURIComponent(url.pathname.slice('/call/'.length));
		let body = '';
		for await (const chunk of req) body += chunk;
		try {
			const fn = handlers.get(name);
			if (!fn) throw new Error(`No handler ${name}`);
			const value = await fn(JSON.parse(body || '{}'));
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, value }));
		} catch (error) {
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
		}
		return;
	}
	const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
	// Only dev/, dist/ and src/frontend/ are served; never data/ or anything outside the plugin.
	if (!['dev', 'dist', 'src/frontend'].some((d) => file.startsWith(path.join(root, d) + path.sep))) { res.writeHead(404).end(); return; }
	try {
		const body = await readFile(file);
		res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body);
	} catch { res.writeHead(404).end(); }
}).listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port}/dev/preview.html${live ? '?live=1' : ''}`));
