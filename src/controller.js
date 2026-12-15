// ToneCut controller: owns the store and builds `actions` (load, trim, convert, save, share ...).
// No DOM access here: everything that touches the page (scrolling, focus, toasts, the settings
// dialog, the web download) is injected through `hooks`, so the logic can run in Node tests and
// under any shell (desktop panels, mobile screens, Android app).
//
//   const { store, actions } = createController({ platform, initial: { lang, theme }, hooks });
//
// platform: the Platform object from src/platform (see docs/PHASE2-PLAN.md section 6).
// hooks (all optional): { scrollToStep(step), focusSource(), toast(msg, opts), openSettings(), saveBlob(blob, name) }
import { createStore, initialState, ERROR_CODES as ERROR_CODE_LIST } from './state.js';
import { t } from './i18n.js';
import { FORMATS, PRESETS, getPreset, checkDuration } from './lib/formats.js';
import { buildFfmpegArgs, inputNameFor } from './lib/args.js';
import { loadEngine, isEngineLoaded, transcode, extractWav } from './lib/ffmpeg.js';
import { decodeToBuffer, computePeaks, DecodeError } from './lib/audio-decode.js';
import { classifyInput, fetchMedia } from './lib/source.js';
import { hasBackend, getBackendConfig, resolveMedia } from './lib/backend-cobalt.js';
import {
  getLoopbackPermission, detectHelper, invalidateHelper, mapHelperError, startHelperViaProtocol, wasHelperSeen,
} from './lib/helper.js';
import { sanitizeFilename, withExt, saveBlob as defaultSaveBlob } from './lib/download.js';

export const STEPS = ['source', 'trim', 'format', 'export'];
const BUSY = new Set(['fetching', 'decoding', 'loading-engine', 'converting']);
const ERROR_CODES = new Set(ERROR_CODE_LIST);

const WARN_BYTES = 500 * 1024 * 1024;
const HARD_BYTES = 1.5 * 1024 * 1024 * 1024;
const PEAK_BUCKETS = 1200;
const MIN_GAP = 0.1;
const MAX_FADE = 5;

const HELPER_CONNECT_TIMEOUT_MS = 60000; // time for the user to answer the browser's access prompt
const HELPER_START_TIMEOUT_MS = 30000; // browser's "open link" prompt + the launcher updating itself

// ------------------------------------------------------------------ pure helpers (exported for tests)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const TRAILING_PUNCT = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '`', '”', '’', '»', '…', '。', '、', '，']);
const CLOSERS = { ')': '(', ']': '[', '}': '{' };

/**
 * First http(s) URL inside free text (e.g. what the YouTube app shares: "Song title https://youtu.be/x?si=y").
 * Trailing punctuation is dropped; a closing bracket stays only when it balances an opener inside the URL.
 * @returns {string|null}
 */
export function extractFirstUrl(text) {
  if (typeof text !== 'string' || !text) return null;
  const re = /https?:\/\/[^\s<>"'`​]+/gi;
  let m;
  while ((m = re.exec(text))) {
    let url = m[0];
    for (;;) {
      const last = url[url.length - 1];
      if (TRAILING_PUNCT.has(last)) {
        url = url.slice(0, -1);
        continue;
      }
      if (CLOSERS[last]) {
        const open = CLOSERS[last];
        const opens = url.split(open).length - 1;
        const closes = url.split(last).length - 1;
        if (closes > opens) {
          url = url.slice(0, -1);
          continue;
        }
      }
      break;
    }
    try {
      const u = new URL(url);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) return url;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

/** MediaStore collection for a preset id (the Android app saves into the matching system folder). */
export function collectionForPreset(presetId) {
  switch (presetId) {
    case 'iphone':
    case 'android':
      return 'ringtones';
    case 'notify':
      return 'notifications';
    case 'alarm':
      return 'alarms';
    default:
      return 'music'; // full, custom, unknown
  }
}

/** Sound type for "Set as..." preselected from a preset id. */
export function soundTypeForPreset(presetId) {
  switch (presetId) {
    case 'notify':
      return 'notification';
    case 'alarm':
      return 'alarm';
    default:
      return 'ringtone';
  }
}

const SOUND_COLLECTION = { ringtone: 'ringtones', notification: 'notifications', alarm: 'alarms' };

function isAbort(e) {
  return !!e && (e.name === 'AbortError' || e.code === 'aborted' || e.code === 'cancelled');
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

const codedError = (code) => Object.assign(new Error(code), { code });

/**
 * Platform adapter rejections -> ToneCut error codes (by err.code):
 * 'ytdlp-failed' -> 'app-ytdlp', 'offline' -> 'app-offline', 'busy' -> 'app-busy' (another native download is running),
 * 'timeout' -> 'generic' (retry-able), 'too-large' -> 'too-large', 'cancelled' -> treated as an abort,
 * 'unsupported' -> 'unsupported-url' (context 'source': the native layer only takes hosts with a dedicated extractor),
 * 'permission-denied' -> 'save-denied' (context 'save'/'source') or 'write-settings-denied' (context 'sound').
 * Anything else is returned untouched.
 */
export function mapPlatformError(e, context = 'save') {
  if (!e || isAbort(e)) return e;
  let code = null;
  if (e.code === 'ytdlp-failed') code = 'app-ytdlp';
  else if (e.code === 'offline') code = 'app-offline';
  else if (e.code === 'busy') code = 'app-busy';
  else if (e.code === 'timeout') code = 'generic';
  else if (e.code === 'unsupported' && context === 'source') code = 'unsupported-url';
  else if (e.code === 'permission-denied') code = context === 'sound' ? 'write-settings-denied' : 'save-denied';
  if (!code) return e;
  const out = Object.assign(new Error(e.message || code), { code });
  if (e.detail != null) out.detail = e.detail;
  if (typeof e.reason === 'string' && e.reason) out.reason = e.reason;
  return out;
}

/** Map any thrown value to the state's {code, where, detail} error shape. */
export function toError(e, where, context = 'save') {
  if (isAbort(e)) return { code: 'aborted', where };
  e = mapPlatformError(e, context);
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

function matchPreset(format, bitrate, currentId) {
  const matches = (p) => p && p.format === format && p.bitrate === bitrate;
  const cur = getPreset(currentId);
  if (matches(cur)) return cur.id;
  const full = getPreset('full');
  if (matches(full)) return full.id;
  const any = PRESETS.find(matches);
  return any ? any.id : 'custom';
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

// ------------------------------------------------------------------ controller
/**
 * @param {{platform: object, initial?: {lang?: string, theme?: string}, hooks?: object}} opts
 * @returns {{store: object, actions: object}}
 */
export function createController({ platform, initial = {}, hooks = {} } = {}) {
  const plat = platform || { kind: 'web', canResolvePlatformUrls: false };
  const hook = (name) => (typeof hooks[name] === 'function' ? hooks[name] : null);
  const toast = (msg, opts) => {
    const fn = hook('toast');
    if (fn) fn(msg, opts);
  };
  const scrollToStep = (step) => {
    const fn = hook('scrollToStep');
    if (fn) fn(step);
  };

  const store = createStore({
    ...initialState,
    trim: { ...initialState.trim },
    output: { ...initialState.output },
    ...(initial.lang ? { lang: initial.lang } : {}),
    ...(initial.theme ? { theme: initial.theme } : {}),
  });

  function freshState() {
    const { lang, theme } = store.get();
    return { ...initialState, trim: { ...initialState.trim }, output: { ...initialState.output }, lang, theme };
  }

  // ---------------------------------------------------------------- jobs (one long-running task at a time)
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

  let enginePrefetchTimer = 0;
  function prefetchEngine() {
    if (isEngineLoaded()) return;
    const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
    if (conn && conn.saveData) return;
    clearTimeout(enginePrefetchTimer);
    enginePrefetchTimer = setTimeout(() => {
      loadEngine().catch(() => {});
    }, 600);
  }

  // Remember a selection that applyPreset shortened, so "Full file" can restore it.
  let autoClamp = null;

  // ---------------------------------------------------------------- source loading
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
    const err = toError(e, 'source', 'source');
    const base = freshState();
    if (err.code === 'aborted') store.set(base);
    else store.set({ ...base, status: 'error', error: err });
  }

  /** Start a load job: abort whatever runs, return to the empty state, free the previous result. */
  function beginLoad() {
    const job = startJob();
    const prev = store.get().result;
    store.set(freshState());
    revokeResult(prev);
    return job;
  }

  async function ingestFile(file, job) {
    if (file.size > HARD_BYTES) {
      failLoad(job, Object.assign(new Error('too large'), { code: 'too-large' }));
      endJob(job);
      return;
    }
    if (file.size > WARN_BYTES) toast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });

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

  async function loadFile(file) {
    if (!file) return;
    const job = beginLoad();
    await ingestFile(file, job);
  }

  /** Stream `url` into a Blob with progress + the size limits (warn / hard stop). */
  async function downloadToBlob(url, job, write) {
    const { signal } = job.controller;
    let tooLarge = false;
    let warned = false;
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
            toast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });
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
    if (!warned && blob.size > WARN_BYTES) toast(t('errors.tooLarge'), { kind: 'info', timeout: 8000 });
    return blob;
  }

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
    const job = beginLoad();
    const { signal } = job.controller;

    if (classified.kind === 'invalid') {
      failLoad(job, Object.assign(new Error('unsupported url'), { code: 'unsupported-url' }));
      endJob(job);
      return;
    }
    const viaBackend = classified.kind === 'platform';
    // App / mock platform: the device resolves platform links itself (yt-dlp), no helper / cobalt.
    const viaPlatform = viaBackend && !!plat.canResolvePlatformUrls && typeof plat.resolvePlatformUrl === 'function';
    let backendCfg = null;
    let viaHelper = false;
    if (viaBackend && !viaPlatform) {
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
    const write = progressWriter(job, 'download');

    try {
      let url = classified.url.href;
      let filename = '';
      if (viaPlatform) {
        const resolved = await raceAbort(
          Promise.resolve(
            plat.resolvePlatformUrl(url, {
              signal,
              onProgress: (p) => {
                const ratio = p && Number.isFinite(p.ratio) ? clamp(p.ratio, 0, 1) : null;
                const patch = { ratio };
                if (p && p.etaSec != null) patch.etaSec = p.etaSec;
                write(patch, ratio === 1);
              },
            }),
          ),
          signal,
        );
        throwIfAborted(signal);
        if (!resolved || !resolved.fileUrl) throw codedError('generic');
        url = resolved.fileUrl;
        filename = resolved.filename || '';
      } else if (viaBackend) {
        const resolved = await resolveMedia(url, backendCfg, { signal });
        throwIfAborted(signal);
        url = resolved.downloadUrl;
        filename = resolved.filename || '';
      }
      const blob = await downloadToBlob(url, job, write);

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
      failLoad(job, viaPlatform ? mapPlatformError(e, 'source') : mapLoadError(e, viaBackend, viaHelper));
      endJob(job);
    }
  }

  /** "Connect helper" button: user-initiated probe (may show the browser's access prompt), then load. */
  function connectHelper(input) {
    return loadUrl(input, { connect: true });
  }

  /**
   * Share-sheet / "open with" intake from the platform.
   *  {kind:'url', text}: first http(s) URL in the text, then loadUrl (no URL -> unsupported-url error).
   *  {kind:'file', fileUrl, name, mime, size}: fetch the file into a File, then the loadFile pipeline.
   */
  async function receiveShare(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.kind === 'url') {
      await loadUrl(extractFirstUrl(String(payload.text ?? '')) || '');
      return;
    }
    if (payload.kind !== 'file' || !payload.fileUrl) return;

    const job = beginLoad();
    store.set({ status: 'fetching', progress: { phase: 'download', ratio: null } });
    try {
      const blob = await downloadToBlob(String(payload.fileUrl), job, progressWriter(job, 'download'));
      const name = String(payload.name || '') || nameFromUrl(String(payload.fileUrl));
      const mime = String(payload.mime || blob.type || '');
      const file = typeof File === 'function' ? new File([blob], name, { type: mime }) : new Blob([blob], { type: mime });
      await ingest({ blob: file, name, size: file.size, mime, ext: extOf(name), origin: 'upload' }, job);
    } catch (e) {
      failLoad(job, mapPlatformError(e, 'source'));
      endJob(job);
    }
  }

  // ---------------------------------------------------------------- trim / output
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

  // ---------------------------------------------------------------- convert / cancel / reset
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
        toast(t('errors.aborted'), { kind: 'info' });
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
    const focus = hook('focusSource');
    if (focus) focus();
  }

  function goToStep(step) {
    if (!STEPS.includes(step)) return;
    const s = store.get();
    if (step !== 'source' && !s.media) return;
    if (s.step !== step) store.set({ step });
    scrollToStep(step);
  }

  // ---------------------------------------------------------------- result: save / share / set as sound
  // contentUri of results already written to the device library (keyed by blob: survives a rename)
  const savedUris = new WeakMap();

  const failure = (e, context) => (isAbort(e) ? { ok: false, aborted: true } : { ok: false, error: toError(e, 'export', context) });

  /**
   * Save the current result. Web: the normal browser download. App/mock: platform.saveResult into the
   * MediaStore collection derived from the preset (or `collection` when given).
   * @returns {Promise<{ok:true, collection:string, contentUri?:string}|{ok:false, aborted?:true, error?:object}>}
   */
  async function saveResult({ collection } = {}) {
    const s = store.get();
    const r = s.result;
    if (!r) return { ok: false, error: { code: 'generic', where: 'export' } };
    const target = collection || collectionForPreset(s.output.presetId);

    if (plat.kind === 'web' || typeof plat.saveResult !== 'function') {
      (hook('saveBlob') || defaultSaveBlob)(r.blob, r.filename);
      return { ok: true, collection: target };
    }
    try {
      const res = await plat.saveResult({ blob: r.blob, filename: r.filename, mime: r.mime, collection: target });
      const contentUri = res && res.contentUri ? res.contentUri : undefined;
      if (contentUri) savedUris.set(r.blob, { contentUri, collection: target });
      return contentUri ? { ok: true, collection: target, contentUri } : { ok: true, collection: target };
    } catch (e) {
      return failure(e, 'save');
    }
  }

  /** Native share sheet for the current result (needs platform.canShare()). */
  async function shareResult() {
    const r = store.get().result;
    if (!r) return { ok: false, error: { code: 'generic', where: 'export' } };
    if (typeof plat.shareResult !== 'function' || typeof plat.canShare !== 'function' || !plat.canShare()) {
      return { ok: false, unsupported: true };
    }
    try {
      await plat.shareResult({ blob: r.blob, filename: r.filename, mime: r.mime });
      return { ok: true };
    } catch (e) {
      return failure(e, 'save');
    }
  }

  /**
   * Set the current result as the phone's ringtone / notification / alarm sound (app only).
   * Saves it to the library first when that has not happened yet.
   * @param {'ringtone'|'notification'|'alarm'} [type] default: from the preset
   * @returns {Promise<{ok:true, status:'set'}|{ok:false, status?:'needs-permission'|'unsupported', unsupported?:true, aborted?:true, error?:object}>}
   */
  async function setAsSound(type) {
    const s = store.get();
    const r = s.result;
    if (!r) return { ok: false, error: { code: 'generic', where: 'export' } };
    if (!plat.canSetSound || typeof plat.setAsSound !== 'function') return { ok: false, unsupported: true, status: 'unsupported' };
    const kind = SOUND_COLLECTION[type] ? type : soundTypeForPreset(s.output.presetId);

    let saved = savedUris.get(r.blob);
    if (!saved) {
      const res = await saveResult({ collection: SOUND_COLLECTION[kind] });
      if (!res.ok) return res;
      saved = res.contentUri ? { contentUri: res.contentUri, collection: res.collection } : null;
    }
    if (!saved) return { ok: false, error: { code: 'generic', where: 'export' } };
    try {
      const status = await plat.setAsSound({ contentUri: saved.contentUri, type: kind });
      if (status === 'set') return { ok: true, status };
      return { ok: false, status, ...(status === 'needs-permission' ? { error: { code: 'write-settings-denied', where: 'export' } } : {}) };
    } catch (e) {
      return failure(e, 'sound');
    }
  }

  const actions = {
    loadFile,
    loadUrl: (input) => loadUrl(input),
    connectHelper,
    receiveShare,
    setTrim,
    applyPreset,
    setOutput,
    convert,
    cancel,
    reset,
    goToStep,
    saveResult,
    shareResult,
    setAsSound,
    openSettings: () => {
      const fn = hook('openSettings');
      if (fn) fn();
    },
  };

  return { store, actions };
}
