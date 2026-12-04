// Zips dist/ as release/usage-tracker-<version>.zip with the layout LearnHarness expects:
//   usage-tracker/dist/manifest.json, main.js, backend.cjs, styles.css
// Users extract it into the plugins directory shown in Settings → Community plugins.
// Plain Node (zlib), no zip tool needed. Run after `npm run build` (npm run package does both).
import { readFile, readdir, mkdir, writeFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
if (manifest.version !== pkg.version) {
	console.error(`Version mismatch: manifest.json ${manifest.version}, package.json ${pkg.version}.`);
	process.exit(1);
}
for (const f of [manifest.main, manifest.backend, manifest.styles].filter(Boolean)) {
	await readFile(path.join(dist, f)); // throws if the build is incomplete
}

async function walk(dir, rel = '') {
	const out = [];
	for (const name of (await readdir(dir)).sort()) {
		const full = path.join(dir, name);
		const st = await lstat(full);
		if (st.isSymbolicLink()) throw new Error(`Refusing symlink in dist/: ${name}`);
		if (st.isDirectory()) {
			if (name === 'data') throw new Error('dist/data must not exist (plugin data lives beside dist/).');
			out.push(...await walk(full, `${rel}${name}/`));
		} else {
			out.push({ name: `${rel}${name}`, data: await readFile(full) });
		}
	}
	return out;
}

const files = await walk(dist);
const prefix = `${manifest.id}/dist/`;
// Fixed timestamp (1 Jan 2020) so the same build gives the same zip.
const DOS_TIME = 0;
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;

const locals = [];
const centrals = [];
let offset = 0;
for (const f of files) {
	const name = Buffer.from(prefix + f.name, 'utf8');
	const packed = deflateRawSync(f.data, { level: 9 });
	const crc = crc32(f.data);
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(20, 4); // version needed
	local.writeUInt16LE(0x0800, 6); // UTF-8 names
	local.writeUInt16LE(8, 8); // deflate
	local.writeUInt16LE(DOS_TIME, 10);
	local.writeUInt16LE(DOS_DATE, 12);
	local.writeUInt32LE(crc, 14);
	local.writeUInt32LE(packed.length, 18);
	local.writeUInt32LE(f.data.length, 22);
	local.writeUInt16LE(name.length, 26);
	local.writeUInt16LE(0, 28);
	locals.push(local, name, packed);

	const central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, v2.0
	central.writeUInt16LE(20, 6);
	central.writeUInt16LE(0x0800, 8);
	central.writeUInt16LE(8, 10);
	central.writeUInt16LE(DOS_TIME, 12);
	central.writeUInt16LE(DOS_DATE, 14);
	central.writeUInt32LE(crc, 16);
	central.writeUInt32LE(packed.length, 20);
	central.writeUInt32LE(f.data.length, 24);
	central.writeUInt16LE(name.length, 28);
	central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
	central.writeUInt32LE(offset, 42);
	centrals.push(central, name);
	offset += local.length + name.length + packed.length;
}
const centralSize = centrals.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

const outDir = path.join(root, 'release');
await mkdir(outDir, { recursive: true });
const out = path.join(outDir, `${manifest.id}-${manifest.version}.zip`);
await writeFile(out, Buffer.concat([...locals, ...centrals, end]));
console.log(`${path.relative(root, out)}: ${files.length} files under ${prefix}`);
