// Publishes a GitHub release that LearnHarness's community catalog can pin, then prints the
// catalog entry to send to the catalog maintainer.
//
//   npm run release -- --dry-run   # every check and the zip, no tag or release
//   npm run release                # tag v<version>, push it, create the release
//
// The catalog (https://learnharness.ai/community-plugins.json) lists each release with its
// version, tag, asset name and SHA-256; the app offers "Update" only once a new entry is
// listed there. A published asset must never be replaced: its checksum is pinned.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dryRun = process.argv.includes('--dry-run');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts }).trim();
const fail = (msg) => { console.error(`release: ${msg}`); process.exit(1); };

const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const { version, apiVersion, minAppVersion, id } = manifest;
if (pkg.version !== version) fail(`manifest.json ${version} ≠ package.json ${pkg.version}`);
const tag = `v${version}`;
const asset = `${id}-${version}.zip`;
const repo = pkg.repository?.url?.match(/github\.com[/:]([^/]+\/[^/.]+)/)?.[1];
if (!repo) fail('package.json repository.url must point at the GitHub repository');

// Release notes: the "## <version>" section of CHANGELOG.md.
const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
const section = changelog.split(/^## /m).find((s) => s.startsWith(`${version} `) || s.startsWith(`${version}\n`));
if (!section) fail(`CHANGELOG.md has no "## ${version}" section`);
const notes = section.slice(section.indexOf('\n') + 1).trim();

// The tag must point at a pushed, clean main whose dist/ matches the source.
if (run('git', ['status', '--porcelain'])) fail('working tree is not clean');
if (run('git', ['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') fail('release from main');
run('git', ['fetch', '--quiet', 'origin', 'main', '--tags']);
const head = run('git', ['rev-parse', 'HEAD']);
if (head !== run('git', ['rev-parse', 'origin/main'])) fail('main is not the same as origin/main (push or pull first)');
if (run('git', ['tag', '--list', tag])) fail(`tag ${tag} already exists: bump the version`);

console.log('release: npm run check (typecheck, tests, build, size)…');
execFileSync('npm', ['run', 'check'], { cwd: root, stdio: 'inherit' });
if (run('git', ['status', '--porcelain'])) fail('the build changed committed files: commit the rebuilt dist/ first');

execFileSync('node', ['scripts/package.mjs'], { cwd: root, stdio: 'inherit' });
const zipPath = path.join(root, 'release', asset);
const zip = await readFile(zipPath);
if (zip.length > 16 * 1024 * 1024) fail('zip is over the catalog\'s 16 MiB limit');
const sha256 = createHash('sha256').update(zip).digest('hex');

if (dryRun) {
	console.log(`\nrelease: dry run OK. ${asset} (${zip.length} bytes) sha256 ${sha256}\nNothing was tagged or published.`);
	process.exit(0);
}

run('git', ['tag', '-a', tag, '-m', `Usage ${version}`]);
run('git', ['push', 'origin', tag]);
const notesFile = path.join(root, 'release', `notes-${version}.md`);
await writeFile(notesFile, `${notes}\n`);
run('gh', ['release', 'create', tag, zipPath, '--repo', repo, '--title', `Usage ${version}`, '--notes-file', notesFile, '--verify-tag']);

// Read back what GitHub serves: the catalog pins this exact file.
const info = JSON.parse(run('gh', ['release', 'view', tag, '--repo', repo, '--json', 'publishedAt,assets']));
const uploaded = info.assets.find((a) => a.name === asset);
if (!uploaded || uploaded.digest !== `sha256:${sha256}`) fail(`uploaded asset digest ${uploaded?.digest} ≠ local sha256:${sha256}`);
const entry = {
	version,
	apiVersion,
	minAppVersion,
	publishedAt: new Date(info.publishedAt).toISOString().replace('.000Z', 'Z'),
	tag,
	asset,
	sha256,
	readme: { commit: run('git', ['rev-list', '-n', '1', tag]), path: 'README.md' },
};
const entryFile = path.join(root, 'release', `catalog-entry-${version}.json`);
await writeFile(entryFile, `${JSON.stringify(entry, null, 2)}\n`);
console.log(`\nrelease: published https://github.com/${repo}/releases/tag/${tag}`);
console.log(`Catalog entry for "${id}" (also saved to release/catalog-entry-${version}.json):\n`);
console.log(JSON.stringify(entry, null, 2));
