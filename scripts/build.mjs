// Bundles the plugin straight into dist/ (the installed runtime root).
// Refuses a symlinked dist/ or a misplaced dist/data, per the LearnHarness skill.
import { build } from 'esbuild';
import { mkdir, copyFile, lstat, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'dist');
const preview = process.argv.includes('--preview');

async function guard() {
  let stat;
  try { stat = await lstat(out); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (stat.isSymbolicLink()) throw new Error('Refusing to build into a symlinked dist/.');
  try { await lstat(path.join(out, 'data')); throw new Error('Refusing to build: dist/data exists. Move it out first.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

await guard();
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// Whitespace + syntax minify only: names stay readable in stack traces.
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const repoUrl = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '')
  .replace(/^git\+/, '').replace(/\.git$/, '');
const absoluteLink = (link) => {
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(repoUrl)) return `../${link}`;
  if (link.startsWith('../../')) return `${repoUrl}/${link.slice(6)}`; // e.g. ../../releases/latest
  if (/\.(png|jpe?g|gif|svg|webp)$/i.test(link)) return `${repoUrl.replace('https://github.com/', 'https://raw.githubusercontent.com/')}/main/${link}`;
  return `${repoUrl}/blob/main/${link}`;
};
const common = { bundle: true, legalComments: 'none', logLevel: 'warning', minifyWhitespace: true, minifySyntax: true };
await Promise.all([
  build({ ...common, entryPoints: [path.join(root, 'src/frontend/main.ts')], outfile: path.join(out, 'main.js'), format: 'esm', platform: 'browser', target: 'es2022' }),
  build({ ...common, entryPoints: [path.join(root, 'src/backend/index.ts')], outfile: path.join(out, 'backend.cjs'), format: 'cjs', platform: 'node', target: 'node22' }),
  copyFile(path.join(root, 'src/frontend/styles.css'), path.join(out, 'styles.css')),
  ...['manifest.json', 'LICENSE'].map((file) => copyFile(path.join(root, file), path.join(out, file))),
  // dist/README.md is read outside the repo (release zip, plugin folder): make its relative
  // links absolute GitHub URLs (images from raw.githubusercontent.com), or "../" without a repo.
  readFile(path.join(root, 'README.md'), 'utf8').then((md) => writeFile(path.join(out, 'README.md'),
    md.replace(/\]\((?!https?:|#|mailto:|\/)([^)\s]+)\)/g, (_m, link) => `](${absoluteLink(link)})`))),
]);
if (preview) {
  await build({ ...common, entryPoints: [path.join(root, 'dev/preview.ts')], outfile: path.join(root, 'dev/preview.js'), format: 'esm', platform: 'browser', target: 'es2022' });
  console.log('Preview built. Run: npm run serve  (then open http://127.0.0.1:4317/dev/preview.html)');
}
console.log(`Built ${out}`);
