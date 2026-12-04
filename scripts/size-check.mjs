// main.js + backend.cjs must stay under 150 KB (whitespace/syntax-minified, names kept).
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dist = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist');
const sizes = await Promise.all(['main.js', 'backend.cjs'].map(async (f) => [f, (await stat(path.join(dist, f))).size]));
const total = sizes.reduce((a, [, s]) => a + s, 0);
for (const [f, s] of sizes) console.log(`${f.padEnd(12)} ${(s / 1024).toFixed(1)} KB`);
console.log(`total        ${(total / 1024).toFixed(1)} KB (budget 150 KB)`);
if (total > 150 * 1024) { console.error('Size budget exceeded.'); process.exit(1); }
