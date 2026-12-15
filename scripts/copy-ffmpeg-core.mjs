// Copies the single-thread ffmpeg.wasm core from node_modules into public/ffmpeg/
// so it is served from our own origin (no CDN, no COOP/COEP).
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm');
const destDir = join(root, 'public', 'ffmpeg');
const files = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];

const missing = files.filter((f) => !existsSync(join(srcDir, f)));
if (missing.length > 0) {
  console.error(`copy-ffmpeg-core: missing in ${srcDir}: ${missing.join(', ')}`);
  console.error('Run "npm install" first.');
  process.exit(1);
}

mkdirSync(destDir, { recursive: true });
for (const f of files) {
  const from = join(srcDir, f);
  const to = join(destDir, f);
  copyFileSync(from, to);
  console.log(`copy-ffmpeg-core: ${f} -> public/ffmpeg/${f} (${statSync(to).size} bytes)`);
}
