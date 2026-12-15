// Copies helper/tonecut-helper.mjs into public/ so the site serves it at ./tonecut-helper.mjs
// (ToneCut-Helper.cmd downloads it from there on every start). public/tonecut-helper.mjs is gitignored.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'helper', 'tonecut-helper.mjs');
const to = join(root, 'public', 'tonecut-helper.mjs');

if (!existsSync(from)) {
  console.error(`copy-helper: missing ${from}`);
  process.exit(1);
}
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
console.log(`copy-helper: helper/tonecut-helper.mjs -> public/tonecut-helper.mjs (${statSync(to).size} bytes)`);
