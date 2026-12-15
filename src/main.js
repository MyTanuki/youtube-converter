// ToneCut controller: owns the store, builds `actions`, mounts every panel and keeps the
// chrome (stepper, theme, language, document title) in sync with state.
import '@fontsource/ibm-plex-sans-thai/400.css';
import '@fontsource/ibm-plex-sans-thai/500.css';
import '@fontsource/ibm-plex-sans-thai/600.css';

import { version as APP_VERSION } from '../package.json';
import { createStore, initialState } from './state.js';
import { initI18n, applyTranslations, t, getLang } from './i18n.js';
import { FORMATS, PRESETS, getPreset, checkDuration } from './lib/formats.js';
import { buildFfmpegArgs, inputNameFor } from './lib/args.js';
import { loadEngine, isEngineLoaded, transcode, extractWav } from './lib/ffmpeg.js';
import { decodeToBuffer, computePeaks, DecodeError } from './lib/audio-decode.js';
import { classifyInput, fetchMedia } from './lib/source.js';
import { hasBackend, getBackendConfig, resolveMedia } from './lib/backend-cobalt.js';
import {
  getLoopbackPermission, detectHelper, invalidateHelper, mapHelperError, startHelperViaProtocol, wasHelperSeen,
} from './lib/helper.js';
import { sanitizeFilename, withExt } from './lib/download.js';
import { showToast } from './ui/toast.js';
import { mount as mountHeader } from './ui/header.js';
import { mount as mountSource } from './ui/source-panel.js';
import { mount as mountTrim } from './ui/trim-panel.js';
import { mount as mountFormat } from './ui/format-panel.js';
import { mount as mountExport } from './ui/export-panel.js';
import { mount as mountSettings, openSettings } from './ui/settings-dialog.js';

const THEME_KEY = 'ytc.theme';
const THEMES = ['system', 'light', 'dark'];
const STEPS = ['source', 'trim', 'format', 'export'];
const BUSY = new Set(['fetching', 'decoding', 'loading-engine', 'converting']);
const ERROR_CODES = new Set([
  'cors', 'http', 'not-media', 'unsupported-url', 'no-backend', 'backend', 'backend-auth',
  'helper-ytdlp', 'helper-blocked', 'helper-notfound', 'picker', 'decode', 'engine', 'memory', 'too-large', 'aborted', 'generic',
]);

const WARN_BYTES = 500 * 1024 * 1024;
const HARD_BYTES = 1.5 * 1024 * 1024 * 1024;
const PEAK_BUCKETS = 1200;
const MIN_GAP = 0.1;
const MAX_FADE = 5;

// ------------------------------------------------------------------ small helpers
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function readTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

function applyThemeAttr(theme) {
  const ds = document.documentElement.dataset;
  if (theme === 'light' || theme === 'dark') ds.theme = theme;
  else delete ds.theme; // 'system' = no attribute, prefers-color-scheme decides
}

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function isAbort(e) {
  return !!e && (e.name === 'AbortError' || e.code === 'aborted');
}

function abortError() {
  const e = new Error('Aborted');
  e.name = 'AbortError';
  e.code = 'aborted';
  return e;
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortError();
}

/** Reject with an abort error as soon as `signal` fires; the underlying promise keeps running. */
function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.reject(abortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

/** Map any thrown value to the state's {code, where, detail} error shape. */
function toError(e, where) {
  if (isAbort(e)) return { code: 'aborted', where };
  let code = e && typeof e.code === 'string' && ERROR_CODES.has(e.code) ? e.code : 'generic';
  if (code === 'generic' && (e instanceof RangeError || (e && e.cause instanceof RangeError))) code = 'memory';
  let detail;
  if (code === 'http') detail = e.status != null ? String(e.status) : undefined;
  else if (e && e.detail != null) detail = String(e.detail);
  else if (code === 'generic' && e && e.message) detail = String(e.message);
  if (detail && detail.length > 300) detail = detail.slice(-300);
  // expected, user-facing failures (e.g. decode of a garbage file) stay out of the console;
  // only unexpected ones are logged
  if (code === 'generic' || code === 'engine' || code === 'memory') {
    console.error('[tonecut]', where, e);
  }
  const err = { code, where };
  if (detail) err.detail = detail;
  if (e && typeof e.reason === 'string' && e.reason) err.reason = e.reason.slice(0, 200);
  return err;
}

function baseName(name) {
  return sanitizeFilename(String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, ''));
}

function extOf(name) {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

function nameFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const last = u.pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : u.hostname;
  } catch {
    return 'audio';
  }
}

function round3(x, lo, hi) {
  if (x <= lo) return lo;
  if (x >= hi) return hi;
  return Math.round(x * 1000) / 1000;
}

// ------------------------------------------------------------------ store + chrome init
const startLang = initI18n();
const startTheme = readTheme();
applyThemeAttr(startTheme);

const store = createStore({
  ...initialState,
  trim: { ...initialState.trim },
  output: { ...initialState.output },
  lang: startLang,
  theme: startTheme,
});

function freshState() {
  const { lang, theme } = store.get();
  return { ...initialState, trim: { ...initialState.trim }, output: { ...initialState.output }, lang, theme };
}

function revokeResult(result) {
  if (result && result.url) {
    try {
      URL.revokeObjectURL(result.url);
    } catch {
      /* ignore */
    }
  }
}

// ------------------------------------------------------------------ jobs (one long-running task at a time)
let currentJob = null;
let jobSeq = 0;

function startJob() {
  if (currentJob) currentJob.controller.abort();
  const job = { id: ++jobSeq, controller: new AbortController() };
  currentJob = job;
  return job;
}

const isCurrent = (job) => currentJob === job;

function endJob(job) {
  if (currentJob === job) currentJob = null;
}

/** Throttled progress writer bound to a job + phase. */
function progressWriter(job, phase) {
  let last = 0;
  return (patch, force = false) => {
    if (!isCurrent(job)) return;
    const now = performance.now();
    if (!force && now - last < 90) return;
    last = now;
    store.set({ progress: { phase, ...patch } });
  };
}

// ------------------------------------------------------------------ navigation helpers
function scrollToStep(step) {
  const el = document.getElementById(`panel-${step}`);
  if (!el) return;
  requestAnimationFrame(() => {
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
}

let enginePrefetchTimer = 0;
function prefetchEngine() {
  if (isEngineLoaded()) return;
  const conn = navigator.connection;
  if (conn && conn.saveData) return;
  clearTimeout(enginePrefetchTimer);
  enginePrefetchTimer = setTimeout(() => {
    loadEngine().catch(() => {});
  }, 600);
}

// ------------------------------------------------------------------ source loading
async function ingest(source, job) {
  const { signal } = job.controller;
  store.set({ status: 'decoding', source, progress: { phase: 'decode', ratio: null }, error: null });
  try {
    const buffer = await raceAbort(
      decodeToBuffer(source.blob, {
        fallback: async (u8) => {
          if (!isEngineLoaded()) {
            const write = progressWriter(job, 'engine');
            await loadEngine({
              signal,
              onProgress: (loaded, total) =>
                write({ loaded, total, ratio: total ? clamp(loaded / total, 0, 1) : null }),
            });
          }
          if (isCurrent(job)) store.set({ progress: { phase: 'decode', ratio: null } });
          return extractWav(u8, inputNameFor(source.mime, source.name), { signal });
        },
      }),
      signal,
    );
    throwIfAborted(signal);
    if (!isCurrent(job)) return;
    if (!buffer || !(buffer.duration > 0)) throw new DecodeError('Empty audio');

    const duration = buffer.duration;
    const peaks = computePeaks(buffer, PEAK_BUCKETS);
    autoClamp = null;
    store.set({
      status: 'ready',
      step: 'trim',
      media: {
        duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        peaks,
        audioBuffer: buffer,
      },
      trim: { start: 0, end: duration, fadeIn: 0, fadeOut: 0 },
      output: { ...initialState.output, filename: baseName(source.name) },
      progress: null,
      error: null,
      result: null,
    });
    scrollToStep('trim');
    prefetchEngine();
  } catch (e) {
    failLoad(job, e);
  } finally {
    endJob(job);
  }
}

/** A failed or cancelled load returns to the empty state (aborted = silent). */
function failLoad(job, e) {
  if (!isCurrent(job)) return;
  const err = toError(e, 'source');
  const base = freshState();
  if (err.code === 'aborted') store.set(base);
  else store.set({ ...base, status: 'error', error: err });
}

async function loadFile(file) {
  if (!file) return;
  const job = startJob();
  const prev = store.get().result;
  store.set(freshState());
  revokeResult(prev);

  if (file.size > HARD_BYTES) {
    failLoad(job, Object.assign(new Error('too large'), { code: 'too-large' }));
    endJob(job);
    return;
  }
  if (file.size > WARN_BYTES) showToast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });

  await ingest(
    {
      blob: file,
      name: file.name || 'audio',
      size: file.size,
      mime: file.type || '',
      ext: extOf(file.name),
      origin: 'upload',
    },
    job,
  );
}

const HELPER_CONNECT_TIMEOUT_MS = 60000; // time for the user to answer the browser's access prompt
const HELPER_START_TIMEOUT_MS = 30000; // browser's "open link" prompt + the launcher updating itself

const codedError = (code) => Object.assign(new Error(code), { code });

/**
 * Platform link with no cobalt server configured: look for the local helper.
 * - normal paste: only probe when the browser already allows loopback access ('granted'/'unsupported');
 *   'prompt' returns no-backend untouched so pasting never triggers the browser prompt;
 *   'denied' returns helper-blocked.
 * - connect (user clicked "Connect helper"): probe with a long timeout so the prompt can be answered.
 * - no answer and (connect, or a helper answered here before): ask the browser to start it through the
 *   "tonecut:" link type (set up once by ToneCut-Helper.cmd) and wait for it ("starting helper" state).
 * Resolves to the helper's backend config or throws a coded error.
 */
async function findHelper(job, connect) {
  const { signal } = job.controller;
  let perm = 'unsupported';
  try {
    perm = await raceAbort(Promise.resolve(getLoopbackPermission()), signal);
  } catch (e) {
    if (isAbort(e)) throw e;
  }
  if (perm === 'denied') throw codedError('helper-blocked');
  if (!connect && perm === 'prompt') throw codedError('no-backend');

  store.set({
    status: 'fetching',
    progress: connect ? { phase: 'download', ratio: null, connecting: true } : { phase: 'download', ratio: null },
  });
  let res = null;
  try {
    res = await raceAbort(
      Promise.resolve(detectHelper(connect ? { timeoutMs: HELPER_CONNECT_TIMEOUT_MS, force: true, signal } : { signal })),
      signal,
    );
  } catch (e) {
    if (isAbort(e)) throw e;
  }
  if (res && res.ok && res.cfg) return res.cfg;

  // The helper did not answer. If the user just refused the browser prompt, say so.
  if (connect) {
    try {
      if ((await raceAbort(Promise.resolve(getLoopbackPermission()), signal)) === 'denied') throw codedError('helper-blocked');
    } catch (e) {
      if (isAbort(e) || (e && e.code === 'helper-blocked')) throw e;
    }
  }

  // Not running: try to start it by itself (only after Connect, or when this browser has seen a helper before).
  if (connect || wasHelperSeen()) {
    store.set({ status: 'fetching', progress: { phase: 'download', ratio: null, starting: true } });
    let started = null;
    try {
      started = await raceAbort(
        Promise.resolve(startHelperViaProtocol({ signal, timeoutMs: HELPER_START_TIMEOUT_MS })),
        signal,
      );
    } catch (e) {
      if (isAbort(e)) throw e;
    }
    throwIfAborted(signal);
    if (started && started.ok && started.cfg) return started.cfg;
  }

  // The user pressed Connect and nothing answered: say so instead of re-rendering the same card.
  if (connect) throw codedError('helper-notfound');
  throw codedError('no-backend');
}

/** Turn a backend failure into the user-facing code (helper-specific messages, stale helper cache). */
function mapLoadError(e, viaBackend, viaHelper = false) {
  if (!viaBackend || !e || isAbort(e)) return e;
  if (e.code === 'backend' || e.code === 'cors') {
    const network = e.code === 'cors' || e.detail === 'network';
    if (network) invalidateHelper();
    // The helper we used earlier has stopped: show the setup card right away.
    if (network && viaHelper) return codedError('no-backend');
    const mapped = e.code === 'backend' ? mapHelperError(e.detail) : null;
    if (mapped) return Object.assign(codedError(mapped), e.reason ? { reason: e.reason } : {});
  }
  return e;
}

async function loadUrl(input, { connect = false } = {}) {
  const classified = classifyInput(String(input ?? ''));
  const job = startJob();
  const prev = store.get().result;
  store.set(freshState());
  revokeResult(prev);
  const { signal } = job.controller;

  if (classified.kind === 'invalid') {
    failLoad(job, Object.assign(new Error('unsupported url'), { code: 'unsupported-url' }));
    endJob(job);
    return;
  }
  const viaBackend = classified.kind === 'platform';
  let backendCfg = null;
  let viaHelper = false;
  if (viaBackend) {
    if (hasBackend()) {
      backendCfg = getBackendConfig();
    } else {
      try {
        viaHelper = true;
        backendCfg = await findHelper(job, connect);
      } catch (e) {
        failLoad(job, e);
        endJob(job);
        return;
      }
      if (!isCurrent(job)) return;
    }
  }

  store.set({ status: 'fetching', progress: { phase: 'download', ratio: null } });
  let tooLarge = false;
  let warned = false;
  const write = progressWriter(job, 'download');

  try {
    let url = classified.url.href;
    let filename = '';
    if (viaBackend) {
      const resolved = await resolveMedia(url, backendCfg, { signal });
      throwIfAborted(signal);
      url = resolved.downloadUrl;
      filename = resolved.filename || '';
    }
    let blob;
    try {
      blob = await fetchMedia(url, {
        signal,
        onProgress: ({ loaded, total, ratio }) => {
          if ((total && total > HARD_BYTES) || loaded > HARD_BYTES) {
            tooLarge = true;
            job.controller.abort();
            return;
          }
          if (!warned && total && total > WARN_BYTES) {
            warned = true;
            showToast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });
          }
          write({ loaded, total, ratio }, ratio === 1);
        },
      });
    } catch (e) {
      if (tooLarge) throw Object.assign(new Error('too large'), { code: 'too-large' });
      throw e;
    }
    throwIfAborted(signal);
    if (blob.size > HARD_BYTES) throw Object.assign(new Error('too large'), { code: 'too-large' });
    if (!warned && blob.size > WARN_BYTES) showToast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });

    const name = filename || nameFromUrl(classified.url.href);
    await ingest(
      {
        blob,
        name,
        size: blob.size,
        mime: blob.type || '',
        ext: extOf(name),
        origin: viaBackend ? 'backend' : 'direct',
        url: classified.url.href,
      },
      job,
    );
  } catch (e) {
    failLoad(job, mapLoadError(e, viaBackend, viaHelper));
    endJob(job);
  }
}

/** "Connect helper" button: user-initiated probe (may show the browser's access prompt), then load. */
function connectHelper(input) {
  return loadUrl(input, { connect: true });
}

// ------------------------------------------------------------------ trim / output
// Remember a selection that applyPreset shortened, so "Full file" can restore it.
let autoClamp = null;

/** Settings changed: a finished/failed export no longer matches them. Returns the patch to merge. */
function invalidateExport(s) {
  const patch = {};
  if (s.result) patch.result = null;
  if (s.status === 'done' || (s.status === 'error' && s.error && s.error.where === 'export')) {
    patch.status = 'ready';
    patch.error = null;
  }
  return patch;
}

function applySettings(patch) {
  const s = store.get();
  const stale = s.result;
  store.set({ ...patch, ...invalidateExport(s) });
  if (stale && !store.get().result) revokeResult(stale);
}

function normalizeTrim(trim, dur, patch) {
  let { start, end, fadeIn, fadeOut } = trim;
  const gap = Math.min(MIN_GAP, dur / 2);
  start = clamp(Number(start) || 0, 0, dur);
  end = clamp(Number.isFinite(Number(end)) ? Number(end) : dur, 0, dur);
  const hasStart = patch && patch.start !== undefined;
  const hasEnd = patch && patch.end !== undefined;
  if (end - start < gap) {
    if (hasStart && !hasEnd) start = Math.max(0, end - gap);
    else {
      end = Math.min(dur, start + gap);
      if (end - start < gap) start = Math.max(0, end - gap);
    }
  }
  start = round3(start, 0, dur);
  end = round3(end, 0, dur);
  const half = (end - start) / 2;
  fadeIn = clamp(Number(fadeIn) || 0, 0, Math.min(MAX_FADE, half));
  fadeOut = clamp(Number(fadeOut) || 0, 0, Math.min(MAX_FADE, half));
  fadeIn = Math.round(fadeIn * 1000) / 1000;
  fadeOut = Math.round(fadeOut * 1000) / 1000;
  return { start, end, fadeIn, fadeOut };
}

function sameTrim(a, b) {
  return a.start === b.start && a.end === b.end && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut;
}

function setTrim(patch = {}) {
  const s = store.get();
  if (!s.media || !(s.media.duration > 0)) return;
  if (BUSY.has(s.status)) {
    store.set({}); // let panels snap controls back to the real values
    return;
  }
  const next = normalizeTrim({ ...s.trim, ...patch }, s.media.duration, patch);
  if (sameTrim(next, s.trim)) {
    store.set({}); // re-render so a rejected edit reverts in the UI
    return;
  }
  if (patch.start !== undefined || patch.end !== undefined) autoClamp = null;
  applySettings({ trim: next });
}

function matchPreset(format, bitrate, currentId) {
  const matches = (p) => p && p.format === format && p.bitrate === bitrate;
  const cur = getPreset(currentId);
  if (matches(cur)) return cur.id;
  const full = getPreset('full');
  if (matches(full)) return full.id;
  const any = PRESETS.find(matches);
  return any ? any.id : 'custom';
}

function applyPreset(id) {
  const s = store.get();
  const preset = getPreset(id);
  if (!preset || !s.media) return;
  if (BUSY.has(s.status)) {
    store.set({});
    return;
  }
  const fmt = FORMATS[preset.format];
  const dur = s.media.duration;
  let { start, end } = s.trim;
  if (preset.defaultDuration != null && end - start > preset.defaultDuration) {
    autoClamp = { prevEnd: end, clampedEnd: round3(start + preset.defaultDuration, 0, dur) };
    end = autoClamp.clampedEnd;
  } else if (preset.defaultDuration == null && autoClamp && end === autoClamp.clampedEnd) {
    end = autoClamp.prevEnd;
    autoClamp = null;
  }
  const trim = normalizeTrim({ start, end, fadeIn: preset.fadeIn, fadeOut: preset.fadeOut }, dur, { end });
  applySettings({
    trim,
    output: {
      ...s.output,
      presetId: preset.id,
      format: preset.format,
      bitrate: preset.bitrate,
      sampleRate: fmt.sampleRate,
    },
  });
}

function setOutput(patch = {}) {
  const s = store.get();
  const prev = s.output;
  if (BUSY.has(s.status)) {
    store.set({});
    return;
  }
  const next = { ...prev };
  if (patch.format !== undefined && FORMATS[patch.format]) {
    const f = FORMATS[patch.format];
    next.format = f.id;
    next.sampleRate = patch.sampleRate || f.sampleRate;
    next.bitrate = patch.bitrate !== undefined ? patch.bitrate : f.defaultBitrate;
  } else if (patch.bitrate !== undefined) {
    next.bitrate = patch.bitrate;
  }
  const f = FORMATS[next.format];
  if (f.lossless) next.bitrate = null;
  else if (!f.bitrates.includes(next.bitrate)) next.bitrate = f.defaultBitrate;

  if (patch.sampleRate !== undefined && patch.format === undefined) next.sampleRate = patch.sampleRate;
  if (patch.normalize !== undefined) next.normalize = !!patch.normalize;
  if (patch.filename !== undefined) next.filename = String(patch.filename);
  if (patch.presetId !== undefined) next.presetId = patch.presetId;

  const manual = (patch.format !== undefined || patch.bitrate !== undefined) && patch.presetId === undefined;
  if (manual && (next.format !== prev.format || next.bitrate !== prev.bitrate)) {
    next.presetId = matchPreset(next.format, next.bitrate, prev.presetId);
  }

  const onlyName =
    next.format === prev.format &&
    next.bitrate === prev.bitrate &&
    next.sampleRate === prev.sampleRate &&
    next.normalize === prev.normalize &&
    next.presetId === prev.presetId;

  if (onlyName && s.result && s.status === 'done') {
    // a rename does not invalidate the encoded file; the download just takes the new name
    const filename = withExt(next.filename || baseName(s.source && s.source.name), FORMATS[s.result.format].ext);
    store.set({ output: next, result: { ...s.result, filename } });
    return;
  }
  const changed = Object.keys(next).some((k) => next[k] !== prev[k]);
  if (!changed) {
    store.set({}); // revert any rejected UI edit
    return;
  }
  applySettings({ output: next });
}

// ------------------------------------------------------------------ convert / cancel / reset
async function convert() {
  const s = store.get();
  if (!s.media || !s.source || BUSY.has(s.status)) return;
  const { trim, output, source } = s;
  if (checkDuration(output.presetId, trim.end - trim.start).level === 'block') return;

  const job = startJob();
  const { signal } = job.controller;
  const fmt = FORMATS[output.format];
  const needEngine = !isEngineLoaded();
  const oldResult = s.result;
  store.set({
    result: null,
    error: null,
    status: needEngine ? 'loading-engine' : 'converting',
    progress: needEngine ? { phase: 'engine', ratio: null } : { phase: 'encode', ratio: 0 },
  });
  revokeResult(oldResult);

  try {
    if (needEngine) {
      const write = progressWriter(job, 'engine');
      await loadEngine({
        signal,
        onProgress: (loaded, total) =>
          write({ loaded, total, ratio: total ? clamp(loaded / total, 0, 1) : null }, loaded >= total),
      });
      throwIfAborted(signal);
      if (!isCurrent(job)) return;
      store.set({ status: 'converting', progress: { phase: 'encode', ratio: 0 } });
    }

    const data = new Uint8Array(await source.blob.arrayBuffer());
    throwIfAborted(signal);
    const base = sanitizeFilename(output.filename || baseName(source.name));
    const outputName = `output${fmt.ext}`;
    const args = buildFfmpegArgs({
      inputName: inputNameFor(source.mime, source.name),
      outputName,
      format: output.format,
      bitrate: output.bitrate,
      sampleRate: output.sampleRate,
      start: trim.start,
      end: trim.end,
      fadeIn: trim.fadeIn,
      fadeOut: trim.fadeOut,
      normalize: output.normalize,
      title: base,
    });

    const write = progressWriter(job, 'encode');
    const bytes = await transcode({
      data,
      inputName: inputNameFor(source.mime, source.name),
      args,
      outputName,
      signal,
      onProgress: (ratio) => write({ ratio: clamp(ratio, 0, 1) }),
    });
    throwIfAborted(signal);
    if (!isCurrent(job)) return;

    const blob = new Blob([bytes], { type: fmt.mime });
    const url = URL.createObjectURL(blob);
    store.set({
      status: 'done',
      step: 'export',
      progress: null,
      error: null,
      result: {
        blob,
        url,
        filename: withExt(base, fmt.ext),
        size: blob.size,
        mime: fmt.mime,
        format: fmt.id,
      },
    });
    scrollToStep('export');
  } catch (e) {
    if (!isCurrent(job)) return;
    const err = toError(e, 'export');
    if (err.code === 'aborted') {
      store.set({ status: 'ready', progress: null, error: null });
      showToast(t('errors.aborted'), { kind: 'info' });
    } else {
      store.set({ status: 'error', progress: null, error: err });
    }
  } finally {
    endJob(job);
  }
}

function cancel() {
  if (currentJob) currentJob.controller.abort();
}

function reset() {
  if (currentJob) currentJob.controller.abort();
  currentJob = null;
  autoClamp = null;
  const prev = store.get().result;
  store.set(freshState());
  revokeResult(prev);
  scrollToStep('source');
  // reset only runs from user actions ("Start over"/"change"); keep keyboard focus in the app
  const urlInput = document.querySelector('#panel-source #source-url');
  if (urlInput) urlInput.focus({ preventScroll: true });
}

function goToStep(step) {
  if (!STEPS.includes(step)) return;
  const s = store.get();
  if (step !== 'source' && !s.media) return;
  if (s.step !== step) store.set({ step });
  scrollToStep(step);
}

const actions = {
  loadFile,
  loadUrl: (input) => loadUrl(input),
  connectHelper,
  setTrim,
  applyPreset,
  setOutput,
  convert,
  cancel,
  reset,
  goToStep,
  openSettings,
};

// ------------------------------------------------------------------ chrome sync (stepper, titles, dimming)
const stepperEl = document.getElementById('stepper');
const stepperItems = stepperEl ? [...stepperEl.querySelectorAll('.stepper__item')] : [];
const srStatusEl = document.getElementById('sr-status');
const REVEAL_PANELS = ['panel-trim', 'panel-format', 'panel-export'];
let prevHasMedia = false;

/** One-shot fade/rise on the panels that just unlocked (CSS: .panel.is-revealing). */
function revealPanels() {
  for (const id of REVEAL_PANELS) {
    const panel = document.getElementById(id);
    if (!panel) continue;
    if (panel._revealTimer) clearTimeout(panel._revealTimer);
    panel.classList.remove('is-revealing');
    void panel.offsetWidth; // restart the animation if it was mid-run
    panel.classList.add('is-revealing');
    const done = () => {
      clearTimeout(panel._revealTimer);
      panel._revealTimer = 0;
      panel.classList.remove('is-revealing');
      panel.removeEventListener('animationend', onEnd);
    };
    const onEnd = (e) => {
      if (e.animationName === 'panel-reveal') done();
    };
    panel.addEventListener('animationend', onEnd);
    panel._revealTimer = setTimeout(done, 300); // fallback: reduced motion / no animation fires
  }
}

function syncChrome(s) {
  const hasMedia = !!s.media;
  if (stepperEl) stepperEl.hidden = !hasMedia;
  if (hasMedia !== prevHasMedia) {
    if (hasMedia) {
      revealPanels();
      if (srStatusEl) srStatusEl.textContent = t('steps.unlocked');
    } else if (srStatusEl) {
      srStatusEl.textContent = '';
    }
    prevHasMedia = hasMedia;
  }
  const cur = STEPS.indexOf(s.step);
  for (const item of stepperItems) {
    const step = item.dataset.step;
    const idx = STEPS.indexOf(step);
    const link = item.querySelector('.stepper__link');
    if (!link) continue;
    const disabled = step !== 'source' && !hasMedia;
    const done =
      step === 'source' ? hasMedia : step === 'export' ? s.status === 'done' && !!s.result : hasMedia && cur > idx;
    item.classList.toggle('is-done', done);
    if (step === s.step) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
    if (disabled) {
      link.setAttribute('aria-disabled', 'true');
      link.setAttribute('tabindex', '-1');
    } else {
      link.removeAttribute('aria-disabled');
      link.removeAttribute('tabindex');
    }
  }
  // The trim card is a static skeleton that trim-panel mounts into: dim it until a file is loaded.
  const trimCard = document.querySelector('#panel-trim > .card');
  if (trimCard) {
    if (hasMedia) trimCard.removeAttribute('aria-disabled');
    else trimCard.setAttribute('aria-disabled', 'true');
  }
  document.documentElement.dataset.status = s.status;
}

if (stepperEl) {
  stepperEl.addEventListener('click', (e) => {
    const link = e.target.closest && e.target.closest('.stepper__link');
    if (!link) return;
    e.preventDefault();
    if (link.getAttribute('aria-disabled') === 'true') return;
    actions.goToStep(link.dataset.step);
  });
}

function syncDocumentTitle() {
  document.title = `ToneCut — ${t('app.title')}`;
}

// ------------------------------------------------------------------ mount
function mountAll() {
  applyTranslations(document);
  syncDocumentTitle();

  const ctx = { store, actions, t };
  const mounts = [
    ['app-header', mountHeader],
    ['panel-source', mountSource],
    ['panel-trim', mountTrim],
    ['panel-format', mountFormat],
    ['panel-export', mountExport],
    ['settings-dialog', mountSettings],
  ];
  for (const [id, mount] of mounts) {
    const root = document.getElementById(id);
    if (!root) {
      console.warn(`[tonecut] missing mount point #${id}`);
      continue;
    }
    try {
      mount(root, ctx);
    } catch (e) {
      console.error(`[tonecut] failed to mount #${id}`, e);
    }
  }

  // footer: version + source link
  const ver = document.getElementById('app-version');
  if (ver) ver.textContent = `v${APP_VERSION}`;
  const gh = document.getElementById('github-link');
  if (gh) {
    const host = location.hostname;
    const repo = location.pathname.split('/').filter(Boolean)[0];
    if (host.endsWith('.github.io') && repo) gh.href = `https://github.com/${host.split('.')[0]}/${repo}`;
  }
}

store.subscribe(syncChrome);

window.addEventListener('langchange', () => {
  applyTranslations(document);
  syncDocumentTitle();
  const lang = getLang();
  if (store.get().lang !== lang) store.set({ lang });
});

mountAll();
syncChrome(store.get());

// keep the theme attribute honest if the store theme changes (header persists + applies it too)
store.subscribe((s, prev) => {
  if (!prev || s.theme !== prev.theme) applyThemeAttr(s.theme);
});

const params = new URLSearchParams(location.search);
if (params.get('selftest')) {
  import('./selftest.js').then((m) => m.run(document.querySelector('main')));
}
if (params.get('debug') || import.meta.env.DEV) {
  window.__tonecut = { store, actions, lib: { transcode, loadEngine } };
}
