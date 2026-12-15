// Stand-in for yt-dlp used by tests/helper.test.mjs. Never touches the network.
//
//   --version                 -> prints 2026.12.01
//   otherwise                 -> writes media.m4a + title.json into the job dir
//
// Env:
//   FAKE_MODE=fail|toolarge|slow|empty|oldopt  (default: success)
//   FAKE_MEDIA=<file>                    copy this real file as media.m4a (default: JSON of argv)
//   FAKE_TITLE=<string>                  title to write (default: 'Fake Song: Test/Title?')
//   FAKE_SLOW_MS=<n>                     delay for slow mode (default 5000; the stub exits by itself)
//   FAKE_MARKER=<file>                   append one line per real (non --version) invocation
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);

if (args[0] === '--version') {
  console.log('2026.12.01');
  process.exit(0);
}

if (process.env.FAKE_MARKER) fs.appendFileSync(process.env.FAKE_MARKER, `${JSON.stringify(args)}\n`);

const mode = process.env.FAKE_MODE || '';
const outIdx = args.indexOf('-o');
const outTemplate = outIdx >= 0 ? args[outIdx + 1] : null;
const printIdx = args.indexOf('--print-to-file');
const titleFile = printIdx >= 0 ? args[printIdx + 2] : null;

if (!outTemplate) {
  console.error('ERROR: fake-yt-dlp: missing -o');
  process.exit(2);
}
const dir = path.dirname(outTemplate);

function writeOutputs() {
  const media = path.join(dir, 'media.m4a');
  if (process.env.FAKE_MEDIA) fs.copyFileSync(process.env.FAKE_MEDIA, media);
  else fs.writeFileSync(media, JSON.stringify(args));
  if (titleFile) fs.writeFileSync(titleFile, `${JSON.stringify(process.env.FAKE_TITLE ?? 'Fake Song: Test/Title?')}\n`);
}

if (mode === 'oldopt') {
  console.error('Usage: yt-dlp [OPTIONS] URL [URL...]\n\nyt-dlp: error: no such option: --js-runtimes');
  process.exit(2);
} else if (mode === 'fail') {
  console.error("ERROR: [youtube] fake: Sign in to confirm you're not a bot");
  process.exit(1);
} else if (mode === 'toolarge') {
  console.log('[download] File is larger than max-filesize (600000000 bytes > 524288000 bytes). Aborting.');
  process.exit(0);
} else if (mode === 'empty') {
  process.exit(0);
} else if (mode === 'slow') {
  setTimeout(() => {
    writeOutputs();
    process.exit(0);
  }, Number(process.env.FAKE_SLOW_MS) || 5000);
} else {
  writeOutputs();
  process.exit(0);
}
