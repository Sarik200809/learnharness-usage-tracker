// Copies the LearnHarness authoring skill's type-only SDK into .sdk/ (one-off, before npm install).
// Usage: npm run sdk -- "<authoring skill>/types"   (or set LEARNHARNESS_SDK)
// Get the skill from Settings → Community plugins → Download authoring skill.
import { cp, rm, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const from = process.argv[2] ?? process.env.LEARNHARNESS_SDK;
if (!from) {
	console.error('Pass the authoring skill\'s types folder: npm run sdk -- "<learnharness-plugins>/types"\n'
		+ '(Settings → Community plugins → Download authoring skill), or set LEARNHARNESS_SDK.');
	process.exit(1);
}
try {
	await access(path.join(from, 'index.d.ts'));
} catch {
	console.error(`No index.d.ts in ${from}: point at the skill's types/ folder.`);
	process.exit(1);
}
await rm(path.join(root, '.sdk'), { recursive: true, force: true });
await cp(from, path.join(root, '.sdk'), { recursive: true });
console.log(`SDK copied from ${from}`);
