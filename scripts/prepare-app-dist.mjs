// App-mode post-build step: removes the Windows helper files from dist/ so they are not
// bundled in the Android app. Usage: node scripts/prepare-app-dist.mjs [distDir]  (default: dist)
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HELPER_FILES = ['ToneCut-Helper.cmd', 'tonecut-helper.mjs'];

/** Deletes the helper files from distDir. Returns the list of files actually removed. */
export function prepareAppDist(distDir) {
  const removed = [];
  for (const name of HELPER_FILES) {
    const p = join(distDir, name);
    if (existsSync(p)) {
      rmSync(p, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dist = resolve(process.argv[2] ?? join(root, 'dist'));
  if (!existsSync(dist)) {
    console.error(`prepare-app-dist: ${dist} does not exist (run "vite build --mode app" first)`);
    process.exit(1);
  }
  const removed = prepareAppDist(dist);
  console.log(`prepare-app-dist: removed ${removed.length ? removed.join(', ') : 'nothing (already clean)'} from ${dist}`);
}
