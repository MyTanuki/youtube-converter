#!/usr/bin/env node
// ToneCut local helper: a zero-dependency bridge between the ToneCut web app and
// the user's own yt-dlp. It speaks the small subset of the cobalt API that the
// web client uses and only listens on 127.0.0.1. Requires Node >= 22.
//
//   node tonecut-helper.mjs [--port 9876] [--yt-dlp <path>] [--allow-origin <origin>]... [--idle-exit <minutes>]
//
// --idle-exit <minutes>  stop by itself (temp files removed) after that long without any
//                        request while no job is running. Decimals are accepted. Default: off.
//
// Env: TONECUT_PORT, TONECUT_YTDLP, TONECUT_ORIGINS (comma separated),
//      TONECUT_TTL_MS (tunnel lifetime), TONECUT_TIMEOUT_MS (per-job timeout).
//
// Use only with content you own or have permission to download. Downloading from
// YouTube may violate YouTube's Terms of Service. The helper runs yt-dlp on your
// own computer; ToneCut never sees your links.

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const HELPER_VERSION = 1;
const DEFAULT_PORT = 9876;
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_JOB_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 8 * 1024;
const MAX_BODY_DRAIN_BYTES = 1024 * 1024;
const MAX_URL_LENGTH = 2048;
const STALE_DIR_MS = 60 * 60 * 1000;
const NODE_MAJOR = Number(process.versions.node.split('.')[0]);

export const DEFAULT_ORIGINS = [
  'https://mytanuki.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://localhost:4174',
];

// Copy of PLATFORM_PATTERNS in src/lib/source.js (keep in sync; this file stays standalone).
const PLATFORM_PATTERNS = [
  { service: 'youtube', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  { service: 'tiktok', hosts: ['tiktok.com'] },
  { service: 'facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
  { service: 'instagram', hosts: ['instagram.com'] },
  { service: 'twitter', hosts: ['twitter.com', 'x.com', 't.co'] },
  { service: 'soundcloud', hosts: ['soundcloud.com', 'on.soundcloud.com'] },
  { service: 'vimeo', hosts: ['vimeo.com'] },
  { service: 'bilibili', hosts: ['bilibili.com', 'b23.tv'] },
  { service: 'reddit', hosts: ['reddit.com', 'redd.it'] },
  { service: 'twitch', hosts: ['twitch.tv'] },
  { service: 'dailymotion', hosts: ['dailymotion.com', 'dai.ly'] },
  { service: 'pinterest', hosts: ['pinterest.com', 'pin.it'] },
  { service: 'tumblr', hosts: ['tumblr.com'] },
  { service: 'streamable', hosts: ['streamable.com'] },
];

const CONTENT_TYPES = {
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  webm: 'audio/webm',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
};

const ERROR_STATUS = {
  'error.helper.origin': 403,
  'error.helper.host': 403,
  'error.helper.url.invalid': 400,
  'error.helper.mode': 400,
  'error.helper.content_type': 415,
  'error.helper.busy': 429,
  'error.helper.ytdlp.missing': 503,
  'error.helper.too_large': 413,
  'error.helper.timeout': 504,
  'error.helper.download': 502,
  'error.helper.not_found': 404,
};

// ---------------------------------------------------------------- exported pure helpers

function normalizeOrigin(value) {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** True when `origin` is one of the built-in origins or one of `extra`. */
export function isAllowedOrigin(origin, extra = []) {
  if (typeof origin !== 'string' || !origin || origin === 'null') return false;
  if (DEFAULT_ORIGINS.includes(origin)) return true;
  for (const e of extra) {
    const n = normalizeOrigin(e);
    if (n && n === origin) return true;
  }
  return false;
}

function matchesPlatformHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  for (const p of PLATFORM_PATTERNS) {
    for (const h of p.hosts) {
      if (host === h || host.endsWith('.' + h)) return true;
    }
  }
  return false;
}

/**
 * Validate a source URL. Returns the normalized href, or null when the URL is not
 * an http(s) URL without credentials on a known platform host.
 */
export function validateSourceUrl(input) {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw || raw.length > MAX_URL_LENGTH || raw.startsWith('-') || /[\s\u0000-\u001f]/.test(raw)) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname || !matchesPlatformHost(url.hostname)) return null;
  return url.href;
}

/** Build the yt-dlp argv (without the binary). The URL is always last, after `--`. */
export function buildYtDlpArgs(url, jobDir, { execPath = process.execPath, nodeMajor = NODE_MAJOR } = {}) {
  const tmpl = (p) => p.replace(/%/g, '%%'); // output templates treat % specially
  const args = [
    '--ignore-config',
    '--no-playlist',
    '--playlist-items', '1',
    '--no-progress',
    '--no-mtime',
    '--no-part',
    '-f', 'bestaudio[ext=m4a]/bestaudio/best',
    '--max-filesize', '500M',
    '--socket-timeout', '30',
    '-o', tmpl(jobDir + path.sep) + 'media.%(ext)s',
    '--print-to-file', 'after_move:%(title)j', tmpl(path.join(jobDir, 'title.json')),
  ];
  if (nodeMajor >= 22) args.push('--js-runtimes', `node:${execPath}`);
  args.push('--', url);
  return args;
}

function sanitizeTitle(title) {
  let s = String(title ?? '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = Array.from(s).slice(0, 80).join('').replace(/^\.+/, '').replace(/[. ]+$/, '').trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = `_${s}`;
  return s || 'audio';
}

// ---------------------------------------------------------------- process helpers

function isScriptPath(p) {
  return /\.(mjs|cjs|js)$/i.test(p);
}

function commandFor(bin, args) {
  return isScriptPath(bin) ? [process.execPath, [bin, ...args]] : [bin, args];
}

function killTree(child) {
  if (!child || child.pid === undefined || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, (err) => {
      if (err) { try { child.kill(); } catch { /* already gone */ } }
    });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }
}

/** Run `<bin> --version`; resolves to the trimmed version string or null. */
function detectYtDlp(bin) {
  return new Promise((resolve) => {
    let done = false;
    let out = '';
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    let child;
    try {
      const [cmd, args] = commandFor(bin, ['--version']);
      child = spawn(cmd, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => { killTree(child); finish(null); }, 10_000);
    child.stdout.on('data', (d) => { out += d; if (out.length > 1024) out = out.slice(0, 1024); });
    child.on('error', () => finish(null));
    child.on('close', (code) => finish(code === 0 && out.trim() ? out.trim().split(/\r?\n/)[0] : null));
  });
}

function lastErrorLine(output) {
  // eslint-disable-next-line no-control-regex
  const clean = output.replace(/\u001b\[[0-9;]*m/g, '');
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^ERROR:\s*(.*)$/.exec(lines[i]);
    if (m) return m[1].slice(0, 200);
  }
  return null;
}

// ---------------------------------------------------------------- server

export function createHelper(config = {}) {
  const ytdlpBin = config.ytdlp || 'yt-dlp';
  const extraOrigins = (config.origins || []).map(normalizeOrigin).filter(Boolean);
  const ttlMs = config.ttlMs > 0 ? config.ttlMs : DEFAULT_TTL_MS;
  const jobTimeoutMs = config.jobTimeoutMs > 0 ? config.jobTimeoutMs : DEFAULT_JOB_TIMEOUT_MS;
  const services = PLATFORM_PATTERNS.map((p) => p.service);
  const idleExitMs = config.idleExitMs > 0 ? config.idleExitMs : 0;

  let port = 0;
  let ytdlpVersion = null;
  let busy = false;
  let activeJob = null;
  let closing = false;
  let lastActivity = Date.now();
  let idleTimer = null;
  const tunnels = new Map();
  const dirs = new Set();
  const sockets = new Set();

  const jsRuntime = () => (ytdlpVersion ? (NODE_MAJOR >= 22 ? `node ${process.versions.node}` : 'deno(default)') : null);

  // ---- response helpers
  function corsHeaders(origin) {
    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Expose-Headers': 'Content-Length',
    };
  }

  function sendJson(res, status, body, headers = {}) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(payload);
  }

  function sendError(res, code, { detail, headers, status } = {}) {
    const error = { code };
    if (detail) error.context = { detail };
    sendJson(res, status || ERROR_STATUS[code] || 500, { status: 'error', error }, headers);
  }

  // ---- filesystem
  async function removeDir(dir) {
    try {
      await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch { /* best effort; exit handler retries */ }
    dirs.delete(dir);
  }

  function expireTunnel(id) {
    const t = tunnels.get(id);
    if (!t) return;
    tunnels.delete(id);
    clearTimeout(t.timer);
    for (const s of t.streams) s.destroy();
    return removeDir(t.dir);
  }

  // Leftovers from a crashed run: tonecut-<random> dirs in the temp folder older than 1 hour.
  async function sweepStaleDirs() {
    const root = os.tmpdir();
    let names = [];
    try { names = await fsp.readdir(root); } catch { return; }
    const cutoff = Date.now() - STALE_DIR_MS;
    for (const name of names) {
      if (!/^tonecut-[A-Za-z0-9]+$/.test(name)) continue;
      try {
        const full = path.join(root, name);
        const st = await fsp.lstat(full);
        if (!st.isDirectory() || st.mtimeMs >= cutoff) continue;
        await fsp.rm(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch { /* best effort */ }
    }
  }

  // ---- yt-dlp job
  function runYtDlp(url, dir, job) {
    return new Promise((resolve) => {
      const [cmd, args] = commandFor(ytdlpBin, buildYtDlpArgs(url, dir));
      let output = '';
      const collect = (d) => { output += d; if (output.length > 65536) output = output.slice(-65536); };
      let child;
      try {
        child = spawn(cmd, args, {
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        });
      } catch (err) {
        resolve({ spawnError: err });
        return;
      }
      job.child = child;
      const timer = setTimeout(() => { job.timedOut = true; killTree(child); }, jobTimeoutMs);
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);
      let settled = false;
      const finish = (r) => { if (!settled) { settled = true; clearTimeout(timer); resolve({ output, ...r }); } };
      child.on('error', (err) => finish({ spawnError: err }));
      child.on('close', (code) => finish({ code }));
      if (job.cancelled) killTree(child);
    });
  }

  async function findMedia(dir) {
    const names = (await fsp.readdir(dir)).filter((n) => /^media\.[a-z0-9]{1,5}$/.test(n)).sort();
    return names[0] || null;
  }

  async function readTitle(dir) {
    try {
      const text = (await fsp.readFile(path.join(dir, 'title.json'), 'utf8')).trim();
      const first = text.split(/\r?\n/)[0];
      try {
        const v = JSON.parse(first);
        return typeof v === 'string' ? v : String(v ?? '');
      } catch {
        return first;
      }
    } catch {
      return 'audio';
    }
  }

  async function handleDownload(req, res, cors, url) {
    busy = true;
    const job = { child: null, cancelled: false, timedOut: false, done: null };
    let release;
    job.done = new Promise((r) => { release = r; });
    activeJob = job;
    res.on('close', () => {
      if (!res.writableEnded) { job.cancelled = true; killTree(job.child); }
    });

    let dir = null;
    let keepDir = false;
    try {
      dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tonecut-'));
      dirs.add(dir);
      if (job.cancelled || closing) return;

      const result = await runYtDlp(url, dir, job);
      if (job.cancelled) return;

      if (result.spawnError) {
        ytdlpVersion = null;
        await removeDir(dir); dir = null;
        busy = false;
        return sendError(res, 'error.helper.ytdlp.missing', { headers: cors });
      }
      if (job.timedOut) {
        await removeDir(dir); dir = null;
        busy = false;
        return sendError(res, 'error.helper.timeout', { headers: cors });
      }

      const mediaName = result.code === 0 ? await findMedia(dir) : null;
      if (!mediaName) {
        const output = result.output || '';
        const tooLarge = /max-filesize/i.test(output);
        const errLine = lastErrorLine(output);
        // An old yt-dlp rejects options such as --js-runtimes with "error: no such option" (exit 2, no "ERROR:" line).
        const tooOld = !tooLarge && (/no such option|unrecognized arguments/i.test(output) || (result.code === 2 && !errLine));
        const detail = errLine || (result.code ? `exit ${result.code}` : undefined);
        await removeDir(dir); dir = null;
        busy = false;
        if (tooOld) {
          ytdlpVersion = null; // re-detect next time, after the user updates
          return sendError(res, 'error.helper.ytdlp.missing', { detail: 'yt-dlp too old; update it', headers: cors });
        }
        return tooLarge
          ? sendError(res, 'error.helper.too_large', { headers: cors })
          : sendError(res, 'error.helper.download', { detail, headers: cors });
      }

      const file = path.join(dir, mediaName);
      const ext = mediaName.split('.').pop();
      const stat = await fsp.stat(file);
      const title = sanitizeTitle(await readTitle(dir));
      const id = crypto.randomBytes(16).toString('hex');
      const timer = setTimeout(() => { expireTunnel(id); }, ttlMs);
      timer.unref();
      tunnels.set(id, { file, dir, ext, size: stat.size, timer, streams: new Set() });
      keepDir = true;
      busy = false;
      sendJson(res, 200, {
        status: 'tunnel',
        url: `http://127.0.0.1:${port}/tunnel/${id}`,
        filename: `${title}.${ext}`,
      }, cors);
    } catch (err) {
      if (dir && !keepDir) { await removeDir(dir); dir = null; }
      busy = false;
      if (!res.headersSent && !res.destroyed) {
        sendError(res, 'error.helper.download', { detail: String(err && err.message).slice(0, 200), headers: cors });
      }
    } finally {
      if (dir && !keepDir) await removeDir(dir);
      if (job.cancelled && keepDir) {
        // client left right as the job finished: nobody will fetch the tunnel
        for (const [id, t] of tunnels) if (t.dir === dir) expireTunnel(id);
      }
      busy = false;
      activeJob = null;
      lastActivity = Date.now();
      release();
    }
  }

  // ---- request handlers
  function drain(req) {
    let total = 0;
    req.on('data', (c) => { total += c.length; if (total > MAX_BODY_DRAIN_BYTES) req.destroy(); });
    req.on('error', () => {});
    req.resume();
  }

  function readBody(req) {
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0;
      let over = false;
      req.on('data', (c) => {
        total += c.length;
        if (over) { if (total > MAX_BODY_DRAIN_BYTES) req.destroy(); return; }
        if (total > MAX_BODY_BYTES) { over = true; resolve({ tooLarge: true }); return; }
        chunks.push(c);
      });
      req.on('end', () => { if (!over) resolve({ body: Buffer.concat(chunks).toString('utf8') }); });
      req.on('error', () => { if (!over) resolve({ aborted: true }); });
      req.on('close', () => { if (!over && !req.complete) resolve({ aborted: true }); });
    });
  }

  async function handlePost(req, res, cors) {
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (ct !== 'application/json') { drain(req); return sendError(res, 'error.helper.content_type', { headers: cors }); }
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      drain(req);
      return sendError(res, 'error.helper.body_too_large', { status: 413, headers: { ...cors, Connection: 'close' } });
    }
    const { body, tooLarge, aborted } = await readBody(req);
    if (aborted) return;
    if (tooLarge) {
      return sendError(res, 'error.helper.body_too_large', { status: 413, headers: { ...cors, Connection: 'close' } });
    }
    let data;
    try { data = JSON.parse(body); } catch { data = null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return sendError(res, 'error.helper.url.invalid', { headers: cors });
    if (data.downloadMode !== 'audio') return sendError(res, 'error.helper.mode', { headers: cors });
    const url = validateSourceUrl(data.url);
    if (!url) return sendError(res, 'error.helper.url.invalid', { headers: cors });

    if (!ytdlpVersion) ytdlpVersion = await detectYtDlp(ytdlpBin); // user may have installed it meanwhile
    if (!ytdlpVersion) return sendError(res, 'error.helper.ytdlp.missing', { headers: cors });
    if (busy || closing) return sendError(res, 'error.helper.busy', { headers: cors });
    return handleDownload(req, res, cors, url);
  }

  function handleTunnel(req, res, cors, id) {
    const t = /^[a-f0-9]{32}$/.test(id) ? tunnels.get(id) : undefined;
    if (!t) return sendError(res, 'error.helper.not_found', { headers: cors, detail: 'tunnel' });
    const stream = fs.createReadStream(t.file);
    t.streams.add(stream);
    stream.on('close', () => t.streams.delete(stream));
    stream.on('error', () => {
      if (!res.headersSent) sendError(res, 'error.helper.not_found', { headers: cors, detail: 'tunnel' });
      else res.destroy();
    });
    stream.on('open', () => {
      res.writeHead(200, {
        'Content-Type': CONTENT_TYPES[t.ext] || 'application/octet-stream',
        'Content-Length': t.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...cors,
      });
      stream.pipe(res);
    });
    res.on('close', () => stream.destroy());
  }

  async function handle(req, res) {
    lastActivity = Date.now();
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      drain(req);
      return sendError(res, 'error.helper.host');
    }

    const origin = req.headers.origin;
    const allowed = typeof origin === 'string' && isAllowedOrigin(origin, extraOrigins);
    const method = req.method || 'GET';

    if (method === 'OPTIONS') {
      if (!allowed) return sendError(res, 'error.helper.origin');
      const headers = {
        ...corsHeaders(origin),
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Accept,Authorization',
        'Access-Control-Max-Age': '600',
        'Content-Length': 0,
      };
      if (String(req.headers['access-control-request-private-network'] || '').toLowerCase() === 'true') {
        headers['Access-Control-Allow-Private-Network'] = 'true';
      }
      res.writeHead(204, headers);
      return res.end();
    }

    let pathname;
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch { pathname = ''; }

    // Only GET / may be called without an Origin (curl health check).
    const cors = allowed ? corsHeaders(origin) : {};
    if (method === 'GET' && pathname === '/') {
      if (origin !== undefined && !allowed) return sendError(res, 'error.helper.origin');
      if (!ytdlpVersion) ytdlpVersion = await detectYtDlp(ytdlpBin);
      return sendJson(res, 200, {
        cobalt: { version: 'tonecut-helper-1', url: `http://127.0.0.1:${port}/`, services },
        tonecut: { helper: HELPER_VERSION, ytdlp: ytdlpVersion, jsRuntime: jsRuntime() },
      }, cors);
    }

    if (!allowed) { drain(req); return sendError(res, 'error.helper.origin'); }

    if (method === 'POST' && pathname === '/') return handlePost(req, res, cors);
    const m = method === 'GET' ? /^\/tunnel\/([^/]*)$/.exec(pathname) : null;
    if (m) return handleTunnel(req, res, cors, m[1]);

    drain(req);
    return sendError(res, 'error.helper.not_found', { headers: cors });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) { try { sendError(res, 'error.helper.download', { status: 500 }); } catch { /* ignore */ } }
      else res.destroy();
    });
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  async function start() {
    await sweepStaleDirs();
    ytdlpVersion = await detectYtDlp(ytdlpBin);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port ?? DEFAULT_PORT, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    port = server.address().port;
    lastActivity = Date.now();
    if (idleExitMs > 0 && typeof config.onIdle === 'function') {
      // Checked every 30 s (more often for tiny test values); unref'd so it never keeps the process alive.
      const every = Math.min(30_000, Math.max(50, Math.floor(idleExitMs / 4)));
      idleTimer = setInterval(() => {
        if (closing || busy || activeJob) return;
        if (Date.now() - lastActivity >= idleExitMs) {
          clearInterval(idleTimer);
          config.onIdle();
        }
      }, every);
      idleTimer.unref();
    }
    return { port, ytdlp: ytdlpVersion };
  }

  function removeAllDirsSync() {
    for (const d of dirs) {
      try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* best effort */ }
    }
    dirs.clear();
  }

  async function close() {
    if (closing) return;
    closing = true;
    if (idleTimer) clearInterval(idleTimer);
    server.close();
    for (const t of tunnels.values()) { clearTimeout(t.timer); for (const s of t.streams) s.destroy(); }
    tunnels.clear();
    if (activeJob) {
      killTree(activeJob.child);
      await Promise.race([activeJob.done, new Promise((r) => setTimeout(r, 3000))]);
    }
    for (const s of sockets) s.destroy();
    removeAllDirsSync();
  }

  return { server, start, close, removeAllDirsSync, get port() { return port; } };
}

// ---------------------------------------------------------------- CLI

function parseConfig(argv, env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      port: { type: 'string' },
      'yt-dlp': { type: 'string' },
      'allow-origin': { type: 'string', multiple: true },
      'idle-exit': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  const portRaw = values.port ?? env.TONECUT_PORT;
  const port = portRaw === undefined || portRaw === '' ? DEFAULT_PORT : Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port: ${portRaw}`);
  const envOrigins = (env.TONECUT_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origins = [...(values['allow-origin'] || []), ...envOrigins];
  for (const o of origins) {
    if (!normalizeOrigin(o)) throw new Error(`Invalid origin: ${o} (expected e.g. https://example.com)`);
  }
  let idleExitMs = 0;
  if (values['idle-exit'] !== undefined) {
    const raw = values['idle-exit'].trim();
    const minutes = Number(raw);
    if (raw === '' || !Number.isFinite(minutes) || minutes < 0) {
      throw new Error(`Invalid --idle-exit: ${values['idle-exit']} (expected a number of minutes such as 120 or 0.5; 0 = off)`);
    }
    idleExitMs = Math.round(minutes * 60_000);
  }
  return {
    help: !!values.help,
    port,
    idleExitMs,
    ytdlp: values['yt-dlp'] || env.TONECUT_YTDLP || 'yt-dlp',
    origins,
    ttlMs: Number(env.TONECUT_TTL_MS) || undefined,
    jobTimeoutMs: Number(env.TONECUT_TIMEOUT_MS) || undefined,
  };
}

const USAGE = `Usage: node tonecut-helper.mjs [--port 9876] [--yt-dlp <path>] [--allow-origin <origin>]... [--idle-exit <minutes>]
Env: TONECUT_PORT, TONECUT_YTDLP, TONECUT_ORIGINS, TONECUT_TTL_MS, TONECUT_TIMEOUT_MS`;

export async function main(argv = process.argv.slice(2), env = process.env) {
  if (NODE_MAJOR < 22) {
    console.error(`ToneCut helper needs Node 22 or newer (found ${process.versions.node}).`);
    process.exit(1);
  }
  let config;
  try {
    config = parseConfig(argv, env);
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exit(2);
  }
  if (config.help) { console.log(USAGE); return; }

  let stop = async () => {};
  const helper = createHelper({
    ...config,
    onIdle: () => {
      console.log(`No requests for ${config.idleExitMs / 60_000} minute(s) and no job running: ToneCut helper is stopping. The ToneCut page can start it again.`);
      stop();
    },
  });
  let info;
  try {
    info = await helper.start();
  } catch (err) {
    console.error(err && err.code === 'EADDRINUSE'
      ? `Port ${config.port} is already in use. Is the helper already running? Use --port to pick another.`
      : `Could not start: ${err && err.message}`);
    process.exit(1);
  }

  let stopping = false;
  stop = async () => {
    if (stopping) return;
    stopping = true;
    await helper.close();
    process.exit(0);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);
  process.on('exit', () => helper.removeAllDirsSync());

  console.log(JSON.stringify({ listening: info.port }));
  console.log(`ToneCut helper listening on http://127.0.0.1:${info.port}/ (local only)`);
  console.log(info.ytdlp
    ? `yt-dlp ${info.ytdlp} found.`
    : 'yt-dlp was not found. Install it (winget install -e --id yt-dlp.yt-dlp) or pass --yt-dlp <path>.');
  console.log('Use only with content you own or have permission to download. Downloading from YouTube may violate YouTube\'s Terms of Service.');
  console.log('The helper runs yt-dlp on your own computer; ToneCut never sees your links. No cookies are used and DRM is not bypassed.');
  if (config.idleExitMs > 0) console.log(`Stops by itself after ${config.idleExitMs / 60_000} minute(s) without requests.`);
  console.log('Press Ctrl+C to stop; temporary files are deleted on exit.');
}

function isEntryPoint() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((err) => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}
