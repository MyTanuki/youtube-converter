// Tests for helper/tonecut-helper.mjs. No network and no real yt-dlp: the helper is
// spawned with --port 0 and a stub (tests/fixtures/fake-yt-dlp.mjs) as yt-dlp.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildYtDlpArgs, isAllowedOrigin, validateSourceUrl } from '../helper/tonecut-helper.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.join(HERE, '..', 'helper', 'tonecut-helper.mjs');
const STUB = path.join(HERE, 'fixtures', 'fake-yt-dlp.mjs');
const ORIGIN = 'https://mytanuki.github.io';
const YT_URL = 'https://www.youtube.com/watch?v=l6zCSCrnIDE&list=RDl6zCSCrnIDE&start_radio=1';

// One scratch root per test file; each helper gets its own TEMP inside it, so
// "tonecut-*" job dirs never touch the real temp folder and are easy to assert on.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-helper-test-'));
const helpers = new Set();

after(async () => {
  for (const h of [...helpers]) await h.stop();
  fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, { timeout = 5000, interval = 50 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return v;
    await sleep(interval);
  }
}

function jobDirs(tmp) {
  return fs.readdirSync(tmp).filter((n) => n.startsWith('tonecut-'));
}

/** Spawn the helper on a free port; resolves when it printed {"listening":port}. */
async function launch({ env = {}, args = [], ytdlp = STUB, prepare } = {}) {
  const tmp = fs.mkdtempSync(path.join(SCRATCH, 'tmp-'));
  if (prepare) prepare(tmp);
  const child = spawn(process.execPath, [HELPER, '--port', '0', '--yt-dlp', ytdlp, ...args], {
    env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stderr.resume();
  const rl = readline.createInterface({ input: child.stdout });
  const exited = new Promise((r) => child.once('exit', (code, signal) => r({ code, signal })));
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('helper did not start in time')), 15000);
    rl.once('line', (line) => {
      clearTimeout(timer);
      try { resolve(JSON.parse(line).listening); } catch (e) { reject(e); }
    });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`helper exited early (${code})`)); });
  });
  rl.on('line', () => {}); // keep draining the human-readable banner

  const h = {
    port,
    tmp,
    exited,
    child,
    async stop() {
      helpers.delete(h);
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32') {
          try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* gone */ }
        } else {
          child.kill('SIGKILL');
        }
        await exited;
      }
      rl.close();
      child.stdout.destroy();
      child.stderr.destroy();
    },
  };
  helpers.add(h);
  return h;
}

/** Minimal http client (no keep-alive, Host/Origin fully controllable). */
function request(h, { method = 'GET', path: p = '/', headers = {}, body, origin = ORIGIN, url } = {}) {
  return new Promise((resolve, reject) => {
    const hdrs = { ...headers };
    if (origin) hdrs.Origin = origin;
    let target = { host: '127.0.0.1', port: h.port, path: p };
    if (url) {
      const u = new URL(url);
      target = { host: u.hostname, port: u.port, path: u.pathname + u.search };
    }
    const req = http.request({ ...target, method, headers: hdrs, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buf,
          text: buf.toString('utf8'),
          json() { return JSON.parse(buf.toString('utf8')); },
        });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
    h.lastReq = req;
  });
}

function post(h, payload, opts = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return request(h, {
    method: 'POST',
    body,
    ...opts,
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...(opts.headers || {}) },
  });
}

const audio = (url = YT_URL) => ({ url, downloadMode: 'audio' });

// ---------------------------------------------------------------------------

test('1 GET / returns cobalt + tonecut info and CORS for an allowed origin', async () => {
  const h = await launch();
  const res = await request(h, { path: '/' });
  assert.equal(res.status, 200);
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  assert.match(res.headers.vary, /Origin/);
  const j = res.json();
  assert.equal(j.cobalt.version, 'tonecut-helper-1');
  assert.equal(j.cobalt.url, `http://127.0.0.1:${h.port}/`);
  assert.ok(j.cobalt.services.includes('youtube'));
  assert.equal(j.tonecut.helper, 1);
  assert.equal(j.tonecut.ytdlp, '2026.12.01');
  assert.match(j.tonecut.jsRuntime, /^node /);

  // curl-style health check without Origin is allowed and carries no CORS headers
  const bare = await request(h, { path: '/', origin: null });
  assert.equal(bare.status, 200);
  assert.equal(bare.headers['access-control-allow-origin'], undefined);
});

test('2 preflight: allowed origin 204 with CORS, other origin 403 without ACAO', async () => {
  const h = await launch();
  const ok = await request(h, {
    method: 'OPTIONS',
    headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(ok.headers['access-control-allow-methods'], 'GET,POST,OPTIONS');
  assert.match(ok.headers['access-control-allow-headers'], /Content-Type/);
  assert.equal(ok.headers['access-control-max-age'], '600');
  assert.equal(ok.headers['access-control-allow-private-network'], undefined);

  const pna = await request(h, { method: 'OPTIONS', headers: { 'Access-Control-Request-Private-Network': 'true' } });
  assert.equal(pna.headers['access-control-allow-private-network'], 'true');

  const evil = await request(h, { method: 'OPTIONS', origin: 'https://evil.test' });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
});

test('3 POST/tunnel with a bad or missing Origin, or a foreign Host, is rejected with 403', async () => {
  const marker = path.join(SCRATCH, 'marker-3.txt');
  const h = await launch({ env: { FAKE_MARKER: marker } });

  const evil = await post(h, audio(), { origin: 'https://evil.test' });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
  assert.equal(evil.json().error.code, 'error.helper.origin');

  const none = await post(h, audio(), { origin: null });
  assert.equal(none.status, 403);
  assert.equal(none.headers['access-control-allow-origin'], undefined);

  const tunnel = await request(h, { path: `/tunnel/${'a'.repeat(32)}`, origin: null });
  assert.equal(tunnel.status, 403);

  const host = await post(h, audio(), { headers: { Host: 'evil.test' } });
  assert.equal(host.status, 403);
  assert.equal(host.json().error.code, 'error.helper.host');
  assert.equal(host.headers['access-control-allow-origin'], undefined);

  // localhost:<port> is an accepted Host
  const local = await request(h, { path: '/', headers: { Host: `localhost:${h.port}` } });
  assert.equal(local.status, 200);

  assert.equal(fs.existsSync(marker), false, 'yt-dlp must never have been started');
});

test('4 invalid URLs are rejected with url.invalid and yt-dlp never runs', async () => {
  const marker = path.join(SCRATCH, 'marker-4.txt');
  const h = await launch({ env: { FAKE_MARKER: marker } });
  const bad = [
    'file:///etc/passwd',
    'https://example.com/watch?v=1',
    '-o',
    'https://user:pw@www.youtube.com/watch?v=abc',
    'https://youtube.com.evil.test/watch?v=abc',
    'https://notyoutube.com/watch?v=abc',
    'ftp://www.youtube.com/watch?v=abc',
    '',
    42,
    undefined,
  ];
  for (const url of bad) {
    const res = await post(h, { url, downloadMode: 'audio' });
    assert.equal(res.status, 400, `url ${JSON.stringify(url)}`);
    assert.equal(res.json().error.code, 'error.helper.url.invalid', `url ${JSON.stringify(url)}`);
  }
  const noBody = await post(h, '{}');
  assert.equal(noBody.json().error.code, 'error.helper.mode');
  const notJson = await post(h, 'not json');
  assert.equal(notJson.status, 400);
  const wrongType = await post(h, audio(), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(wrongType.status, 415);
  const mode = await post(h, { url: YT_URL, downloadMode: 'auto' });
  assert.equal(mode.status, 400);
  assert.equal(mode.json().error.code, 'error.helper.mode');
  assert.equal(fs.existsSync(marker), false, 'yt-dlp must never have been started');
});

test('5 a list=RD URL yields one tunnel; yt-dlp gets the safe argv; audio/mp4 is served', async () => {
  const h = await launch();
  const res = await post(h, audio());
  assert.equal(res.status, 200);
  const j = res.json();
  assert.equal(j.status, 'tunnel');
  assert.match(j.url, new RegExp(`^http://127\\.0\\.0\\.1:${h.port}/tunnel/[a-f0-9]{32}$`));
  assert.match(j.filename, /\.m4a$/);
  assert.doesNotMatch(j.filename, /[<>:"/\\|?*]/);
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);

  const media = await request(h, { url: j.url });
  assert.equal(media.status, 200);
  assert.equal(media.headers['content-type'], 'audio/mp4');
  assert.equal(Number(media.headers['content-length']), media.buf.length);
  assert.equal(media.headers['access-control-allow-origin'], ORIGIN);

  const argv = JSON.parse(media.text); // the stub writes the argv it received as the "media"
  assert.ok(argv.includes('--no-playlist'));
  const pi = argv.includes('--playlist-items') ? argv.indexOf('--playlist-items') : argv.indexOf('-I');
  assert.ok(pi >= 0 && argv[pi + 1] === '1', '--playlist-items 1');
  assert.ok(argv.includes('--ignore-config'));
  assert.equal(argv[argv.length - 2], '--');
  assert.equal(argv[argv.length - 1], YT_URL);
  assert.ok(!argv.includes('--cookies-from-browser'));
  const js = argv.indexOf('--js-runtimes');
  assert.ok(js >= 0 && argv[js + 1] === `node:${process.execPath}`);
  assert.ok(argv.indexOf('-o') < argv.length - 2 && argv[argv.indexOf('-o') + 1].endsWith('media.%(ext)s'));
});

test('6 malformed, unknown and traversal tunnel ids are 404', async () => {
  const h = await launch();
  const ids = ['', 'abc', 'A'.repeat(32), 'g'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(32), '..%2f..%2fetc%2fpasswd', '%2e%2e/%2e%2e/secret', '../package.json'];
  for (const id of ids) {
    const res = await request(h, { path: `/tunnel/${id}` });
    assert.equal(res.status, 404, `id ${JSON.stringify(id)}`);
  }
  const other = await request(h, { path: '/nope' });
  assert.equal(other.status, 404);
});

test('7 a second concurrent POST gets 429 busy; dropping the first request kills the job and cleans up', async () => {
  const h = await launch({ env: { FAKE_MODE: 'slow', FAKE_SLOW_MS: '8000' } });
  const first = post(h, audio());
  first.catch(() => {});
  const firstReq = h.lastReq;
  await waitFor(() => jobDirs(h.tmp).length === 1);
  await sleep(200);

  const second = await post(h, audio());
  assert.equal(second.status, 429);
  assert.equal(second.json().error.code, 'error.helper.busy');

  firstReq.destroy(); // client disconnects -> helper must kill yt-dlp and delete the job dir
  const cleaned = await waitFor(() => jobDirs(h.tmp).length === 0, { timeout: 4000 });
  assert.ok(cleaned, 'job dir removed after client disconnect');

  // the slot is free again
  const info = await request(h, { path: '/' });
  assert.equal(info.status, 200);
});

test('8 yt-dlp failure -> 502 download (with detail); max-filesize -> 413 too_large; empty -> download', async () => {
  const failing = await launch({ env: { FAKE_MODE: 'fail' } });
  const f = await post(failing, audio());
  assert.equal(f.status, 502);
  const fj = f.json();
  assert.equal(fj.status, 'error');
  assert.equal(fj.error.code, 'error.helper.download');
  assert.match(fj.error.context.detail, /Sign in to confirm/);
  assert.ok(fj.error.context.detail.length <= 200);
  assert.equal(jobDirs(failing.tmp).length, 0);

  const big = await launch({ env: { FAKE_MODE: 'toolarge' } });
  const b = await post(big, audio());
  assert.equal(b.status, 413);
  assert.equal(b.json().error.code, 'error.helper.too_large');
  assert.equal(jobDirs(big.tmp).length, 0);

  const empty = await launch({ env: { FAKE_MODE: 'empty' } });
  const e = await post(empty, audio());
  assert.equal(e.status, 502);
  assert.equal(e.json().error.code, 'error.helper.download');
});

test('9 a missing yt-dlp binary reports ytdlp:null and error.helper.ytdlp.missing', async () => {
  const h = await launch({ ytdlp: path.join(SCRATCH, 'does-not-exist', 'yt-dlp') });
  const info = (await request(h, { path: '/' })).json();
  assert.equal(info.tonecut.ytdlp, null);
  assert.equal(info.tonecut.jsRuntime, null);
  const res = await post(h, audio());
  assert.equal(res.status, 503);
  assert.equal(res.json().error.code, 'error.helper.ytdlp.missing');
});

test('10 tunnels expire after the TTL and their job dir is deleted', async () => {
  const h = await launch({ env: { TONECUT_TTL_MS: '1000' } });
  const res = await post(h, audio());
  assert.equal(res.status, 200);
  const { url } = res.json();
  assert.equal((await request(h, { url })).status, 200);
  assert.equal(jobDirs(h.tmp).length, 1);

  const gone = await waitFor(async () => (await request(h, { url })).status === 404, { timeout: 5000 });
  assert.ok(gone, 'tunnel is 404 after TTL');
  const cleaned = await waitFor(() => jobDirs(h.tmp).length === 0, { timeout: 3000 });
  assert.ok(cleaned, 'job dir deleted after TTL');
});

test('11 a body larger than 8 KB is rejected with 413', async () => {
  const marker = path.join(SCRATCH, 'marker-11.txt');
  const h = await launch({ env: { FAKE_MARKER: marker } });
  const big = JSON.stringify({ url: YT_URL, downloadMode: 'audio', pad: 'x'.repeat(20000) });
  const res = await post(h, big);
  assert.equal(res.status, 413);
  assert.equal(fs.existsSync(marker), false);

  // chunked/undeclared length is capped too
  const chunked = await request(h, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
    body: big,
  });
  assert.equal(chunked.status, 413);
});

test('12 exported helpers: origins, URL validation, argv', () => {
  assert.ok(isAllowedOrigin('https://mytanuki.github.io'));
  assert.ok(isAllowedOrigin('http://localhost:4174'));
  assert.ok(!isAllowedOrigin('https://evil.test'));
  assert.ok(!isAllowedOrigin('null'));
  assert.ok(!isAllowedOrigin(undefined));
  assert.ok(isAllowedOrigin('http://localhost:3000', ['http://localhost:3000']));
  assert.ok(!isAllowedOrigin('https://evil.test', ['*']));

  assert.equal(validateSourceUrl(YT_URL), YT_URL);
  assert.ok(validateSourceUrl('https://youtu.be/abc'));
  assert.ok(validateSourceUrl('https://music.youtube.com/watch?v=abc'));
  assert.equal(validateSourceUrl('https://127.0.0.1/x'), null);
  assert.equal(validateSourceUrl('http://localhost/x'), null);
  assert.equal(validateSourceUrl('https://youtube.com@evil.test/x'), null);

  const args = buildYtDlpArgs('https://youtu.be/abc', path.join(os.tmpdir(), 'tonecut-x'), { execPath: '/n/node', nodeMajor: 20 });
  assert.equal(args[args.length - 1], 'https://youtu.be/abc');
  assert.equal(args[args.length - 2], '--');
  assert.ok(!args.includes('--js-runtimes'));
  const withJs = buildYtDlpArgs('https://youtu.be/abc', '/tmp/tonecut-x', { execPath: '/n/node', nodeMajor: 22 });
  assert.deepEqual(withJs.slice(withJs.indexOf('--js-runtimes'), withJs.indexOf('--js-runtimes') + 2), ['--js-runtimes', 'node:/n/node']);
});

test('13 an old yt-dlp that rejects --js-runtimes -> error.helper.ytdlp.missing with an "update" hint', async () => {
  const h = await launch({ env: { FAKE_MODE: 'oldopt' } });
  const res = await post(h, audio());
  assert.equal(res.status, 503);
  const j = res.json();
  assert.equal(j.error.code, 'error.helper.ytdlp.missing');
  assert.match(j.error.context.detail, /update/i);
  assert.equal(jobDirs(h.tmp).length, 0);
});

test('14 startup sweeps stale tonecut-* dirs (>1h) and leaves fresh or non-matching ones', async () => {
  const old = new Date(Date.now() - 2 * 3600 * 1000);
  const h = await launch({
    prepare(tmp) {
      for (const name of ['tonecut-OLD123', 'tonecut-FRESH1', 'tonecut-old.keep', 'other-OLD123']) {
        fs.mkdirSync(path.join(tmp, name));
        fs.writeFileSync(path.join(tmp, name, 'f.txt'), 'x');
      }
      fs.writeFileSync(path.join(tmp, 'tonecut-OLDFILE'), 'x'); // a file, not a directory
      for (const name of ['tonecut-OLD123', 'tonecut-old.keep', 'other-OLD123', 'tonecut-OLDFILE']) {
        fs.utimesSync(path.join(tmp, name), old, old);
      }
    },
  });
  assert.ok(await waitFor(() => !fs.existsSync(path.join(h.tmp, 'tonecut-OLD123'))), 'stale dir removed');
  assert.ok(fs.existsSync(path.join(h.tmp, 'tonecut-FRESH1')), 'fresh dir kept');
  assert.ok(fs.existsSync(path.join(h.tmp, 'tonecut-old.keep')), 'non-matching name kept');
  assert.ok(fs.existsSync(path.join(h.tmp, 'other-OLD123')), 'other prefix kept');
  assert.ok(fs.existsSync(path.join(h.tmp, 'tonecut-OLDFILE')), 'plain file kept');
});

// ---- --idle-exit -----------------------------------------------------------

const withTimeout = (p, ms, label) => Promise.race([p, sleep(ms).then(() => { throw new Error(`timeout: ${label}`); })]);

test('15 --idle-exit: exits cleanly by itself when no request arrives (decimal minutes), temp files removed', async () => {
  const h = await launch({ args: ['--idle-exit', '0.03'] }); // 1.8 s
  // leave a job dir behind to prove the normal cleanup path runs
  const res = await post(h, audio());
  assert.equal(res.status, 200);
  assert.equal(jobDirs(h.tmp).length, 1);
  const { code, signal } = await withTimeout(h.exited, 15000, 'helper should have exited by itself');
  assert.equal(code, 0);
  assert.equal(signal, null);
  assert.equal(jobDirs(h.tmp).length, 0, 'job dirs removed on idle exit');
});

test('16 --idle-exit: requests keep the helper alive; it exits once they stop', async () => {
  const h = await launch({ args: ['--idle-exit', '0.05'] }); // 3 s
  const t0 = Date.now();
  while (Date.now() - t0 < 5500) {
    assert.equal((await request(h, { path: '/' })).status, 200, 'still serving');
    await sleep(1000);
  }
  assert.equal(h.child.exitCode, null, 'alive while requests keep arriving');
  const { code } = await withTimeout(h.exited, 15000, 'helper should exit after the requests stop');
  assert.equal(code, 0);
});

test('17 --idle-exit: a running job is never interrupted; the idle clock restarts after it', async () => {
  const h = await launch({ args: ['--idle-exit', '0.02'], env: { FAKE_MODE: 'slow', FAKE_SLOW_MS: '4000' } }); // 1.2 s idle, 4 s job
  const res = await post(h, audio());
  assert.equal(res.status, 200, 'job outlived the idle period and finished');
  assert.equal(h.child.exitCode, null, 'still alive right after the job');
  const { code } = await withTimeout(h.exited, 15000, 'exit after the job');
  assert.equal(code, 0);
});

test('18 --idle-exit rejects bad values; 0 means off', async () => {
  for (const bad of ['abc', '-1', '']) {
    const r = spawnSync(process.execPath, [HELPER, '--idle-exit', bad], { encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 2, `--idle-exit ${JSON.stringify(bad)}`);
    assert.match(r.stderr, /idle-exit/);
  }
  const off = await launch({ args: ['--idle-exit', '0'] });
  await sleep(1500);
  assert.equal(off.child.exitCode, null, '0 = off');
});
