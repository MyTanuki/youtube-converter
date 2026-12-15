// ffmpeg.wasm (single-thread) wrapper. Lazy-loads the engine from our own origin.
// No top-level import of @ffmpeg/ffmpeg: it is pulled in dynamically on first use so the
// initial bundle stays small.

const CORE_JS_PATH = 'ffmpeg/ffmpeg-core.js';
const CORE_WASM_PATH = 'ffmpeg/ffmpeg-core.wasm';
// Size of ffmpeg-core.wasm @ 0.12.10; used when Content-Length is missing or compressed.
const WASM_SIZE_FALLBACK = 32232419;
const LOG_TAIL_LINES = 40;

const MEMORY_RE =
  /out of memory|\bOOM\b|cannot enlarge memory|memory access out of bounds|array buffer allocation|invalid typed array length|cannot allocate memory|allocation failed|could not allocate|RangeError/i;
const MISSING_VORBIS_RE = /Unknown encoder 'libvorbis'|Encoder libvorbis not found|libvorbis.*not (?:found|available)/i;

export class EngineError extends Error {
  /** @param {'aborted'|'engine'|'memory'} code */
  constructor(code, message, detail, cause) {
    super(message || code);
    this.name = 'EngineError';
    this.code = code;
    if (detail !== undefined) this.detail = detail;
    if (cause !== undefined) this.cause = cause;
  }
}

// ---------------------------------------------------------------- state
let instance = null; // FFmpeg instance (may be mid-load; usable when instance.loaded)
let loadPromise = null; // shared promise of the in-flight / completed load
let wasmPromise = null; // shared promise -> blob URL of the wasm binary (survives terminate)
let lastLoadProgress = null; // [loaded,total]
const loadProgressListeners = new Set();
const logListeners = new Set();
let runLog = null; // string[] collecting log lines of the transcode currently running

// ---------------------------------------------------------------- helpers
function abortedError() {
  return new EngineError('aborted', 'Aborted');
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortedError();
}

/** Reject with 'aborted' as soon as `signal` fires, without cancelling `promise` itself. */
function withAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.reject(abortedError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortedError());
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

function emitLoadProgress(loaded, total) {
  lastLoadProgress = [loaded, total];
  for (const fn of loadProgressListeners) {
    try {
      fn(loaded, total);
    } catch {
      /* listener errors must not break loading */
    }
  }
}

function emitLog(message, type = 'stdout') {
  if (runLog) {
    runLog.push(message);
    if (runLog.length > 200) runLog.shift();
  }
  for (const fn of logListeners) {
    try {
      fn(message, type);
    } catch {
      /* ignore */
    }
  }
}

function toEngineError(e, logText = '') {
  if (e instanceof EngineError) return e;
  const msg = e && e.message ? String(e.message) : String(e);
  if (e instanceof RangeError || MEMORY_RE.test(msg) || MEMORY_RE.test(logText)) {
    return new EngineError('memory', msg, logText || undefined, e);
  }
  return new EngineError('engine', msg, logText || undefined, e);
}

// ---------------------------------------------------------------- engine loading
async function fetchWasmBlobUrl() {
  const url = new URL(CORE_WASM_PATH, document.baseURI).href;
  const res = await fetch(url);
  if (!res.ok) throw new EngineError('engine', `HTTP ${res.status} while loading ${url}`);
  const ctype = res.headers.get('content-type') || '';
  if (/text\/html/i.test(ctype)) {
    // SPA fallback / 404 page served with 200
    throw new EngineError('engine', `Unexpected content-type "${ctype}" for ${url}`);
  }
  let total = Number(res.headers.get('content-length')) || 0;
  // With content-encoding the header is the compressed size while the stream yields decoded bytes.
  if (!total || res.headers.get('content-encoding')) total = WASM_SIZE_FALLBACK;

  emitLoadProgress(0, total);
  let blob;
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      emitLoadProgress(Math.min(loaded, total), total);
    }
    blob = new Blob(chunks, { type: 'application/wasm' });
  } else {
    const buf = await res.arrayBuffer();
    blob = new Blob([buf], { type: 'application/wasm' });
  }
  emitLoadProgress(total, total);
  return URL.createObjectURL(blob);
}

function getWasmBlobUrl() {
  if (!wasmPromise) {
    wasmPromise = fetchWasmBlobUrl().catch((e) => {
      wasmPromise = null;
      throw e;
    });
  }
  return wasmPromise;
}

async function startLoad() {
  let ff = null;
  try {
    const [{ FFmpeg }, wasmURL] = await Promise.all([import('@ffmpeg/ffmpeg'), getWasmBlobUrl()]);
    const coreURL = new URL(CORE_JS_PATH, document.baseURI).href;
    ff = new FFmpeg();
    ff.on('log', ({ message, type }) => emitLog(message, type));
    instance = ff;
    await ff.load({ coreURL, wasmURL });
    if (instance !== ff) throw abortedError(); // terminate() was called while loading
  } catch (e) {
    if (ff) {
      try {
        ff.terminate();
      } catch {
        /* ignore */
      }
      if (instance === ff) instance = null;
    }
    throw toEngineError(e);
  }
}

export function isEngineLoaded() {
  return !!(instance && instance.loaded);
}

/**
 * Idempotent. Callers may pass onProgress(loaded,total) (bytes of the wasm download) and a signal.
 * Aborting the signal only stops *this caller from waiting*; a shared in-flight load keeps going
 * so a quiet prefetch is never wasted.
 */
export function loadEngine({ onProgress, signal } = {}) {
  if (signal && signal.aborted) return Promise.reject(abortedError());
  if (isEngineLoaded()) return Promise.resolve();

  if (onProgress) {
    loadProgressListeners.add(onProgress);
    if (lastLoadProgress) onProgress(lastLoadProgress[0], lastLoadProgress[1]);
  }
  if (!loadPromise) {
    const p = startLoad();
    loadPromise = p;
    p.catch(() => {
      if (loadPromise === p) loadPromise = null; // allow retry
    });
  }
  return withAbort(loadPromise, signal).finally(() => {
    if (onProgress) loadProgressListeners.delete(onProgress);
  });
}

export function terminate() {
  const ff = instance;
  instance = null;
  loadPromise = null;
  if (ff) {
    try {
      ff.terminate();
    } catch {
      /* ignore */
    }
  }
}

export function onLog(fn) {
  logListeners.add(fn);
  return () => logListeners.delete(fn);
}

// ---------------------------------------------------------------- transcode
// Serialise jobs: one MEMFS, one exec at a time.
let queue = Promise.resolve();
function enqueue(fn) {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => {},
    () => {},
  );
  return run;
}

function parseDurationArg(args) {
  const i = args.indexOf('-t');
  if (i >= 0) {
    const d = Number(args[i + 1]);
    if (Number.isFinite(d) && d > 0) return d;
  }
  return 0;
}

// libvorbis missing in the core -> native (experimental) vorbis encoder.
function applyVorbisFallback(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-c:a' && args[i + 1] === 'libvorbis') {
      out.push('-c:a', 'vorbis', '-strict', '-2');
      i += 1;
    } else if (a === '-q:a') {
      // native vorbis has no VBR quality scale: map the libvorbis -q:a values back to bitrate
      const kbps = { 4: 128, 5: 160, 6: 192, 7: 224, 8: 256, 9: 320 }[Number(args[i + 1])] || 192;
      out.push('-b:a', `${kbps}k`);
      i += 1;
    } else {
      out.push(a);
    }
  }
  return out;
}

async function runOnce({ data, inputName, args, outputName, onProgress, signal }) {
  throwIfAborted(signal);
  await loadEngine({ signal });
  throwIfAborted(signal);
  const ff = instance;
  if (!ff || !ff.loaded) throw new EngineError('engine', 'Engine is not loaded');

  const durationSec = parseDurationArg(args);
  let lastRatio = 0;
  const report = (r) => {
    if (!onProgress || !Number.isFinite(r)) return;
    r = Math.max(0, Math.min(0.99, r));
    if (r > lastRatio) {
      lastRatio = r;
      onProgress(r);
    }
  };
  // `time` is encoded media time in microseconds. With -ss/-t the built-in `progress` ratio is
  // relative to the *input* duration, so prefer time/duration(-t) and fall back to `progress`.
  const progressHandler = ({ progress, time }) => {
    if (durationSec > 0 && Number.isFinite(time) && time > 0) report(time / 1e6 / durationSec);
    else if (Number.isFinite(progress) && progress >= 0 && progress <= 1) report(progress);
  };

  const onAbort = () => terminate();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  runLog = [];
  const getLogText = () => (runLog || []).slice(-LOG_TAIL_LINES).join('\n');
  try {
    // writeFile transfers the underlying buffer to the worker -> always hand over a copy so the
    // caller can keep re-using `data` (re-convert to another format, round trips).
    await ff.writeFile(inputName, new Uint8Array(data));
    try {
      await ff.deleteFile(outputName); // stale output from a failed run would trigger an overwrite prompt
    } catch {
      /* not there: fine */
    }
    ff.on('progress', progressHandler);
    const code = await ff.exec(args);
    if (code !== 0) {
      const logText = getLogText();
      const tail = logText.split('\n').slice(-8).join('\n');
      const err = toEngineError(new Error(`ffmpeg exited with code ${code}`), logText);
      err.detail = tail;
      err.logText = logText;
      err.kind = 'exec-failed'; // the engine ran fine, ffmpeg rejected the input
      throw err;
    }
    const out = await ff.readFile(outputName);
    if (!(out instanceof Uint8Array) || out.byteLength === 0) {
      const err = new EngineError('engine', 'ffmpeg produced no output', getLogText());
      err.kind = 'exec-failed';
      throw err;
    }
    if (onProgress) onProgress(1);
    return out;
  } catch (e) {
    if (signal && signal.aborted) throw abortedError();
    const err = toEngineError(e, getLogText());
    if (err.logText === undefined) err.logText = getLogText();
    // A dead/aborted wasm module cannot be reused.
    if (err.code === 'memory' || (!(e instanceof EngineError) && err.code === 'engine')) {
      if (instance === ff) terminate();
    }
    throw err;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    runLog = null;
    if (instance === ff && ff.loaded) {
      try {
        ff.off('progress', progressHandler);
      } catch {
        /* ignore */
      }
      for (const f of [inputName, outputName]) {
        try {
          await ff.deleteFile(f);
        } catch {
          /* ignore */
        }
      }
    }
  }
}

/**
 * writeFile -> exec -> readFile -> deleteFile.
 * @returns {Promise<Uint8Array>}
 * @throws {EngineError} code 'aborted' | 'engine' | 'memory'
 */
// libopus in @ffmpeg/core 0.12.10 (single thread) crashes with "memory access out of bounds" on
// stereo input; the native (experimental) opus encoder works. Remember the failure for the session.
let libopusBroken = false;
function applyOpusFallback(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c:a' && args[i + 1] === 'libopus') {
      out.push('-c:a', 'opus', '-strict', '-2');
      i += 1;
    } else out.push(args[i]);
  }
  return out;
}

export function transcode({ data, inputName, args, outputName, onProgress, signal }) {
  const usesOpus = args.some((a, i) => a === 'libopus' && args[i - 1] === '-c:a');
  if (usesOpus && libopusBroken) args = applyOpusFallback(args);
  const job = enqueue(async () => {
    try {
      return await runOnce({ data, inputName, args, outputName, onProgress, signal });
    } catch (e) {
      if (usesOpus && !libopusBroken && e instanceof EngineError && (e.code === 'memory' || e.code === 'engine')) {
        libopusBroken = true;
        emitLog('[tonecut] libopus crashed in this ffmpeg core; falling back to native opus (-strict -2)', 'info');
        return runOnce({ data, inputName, args: applyOpusFallback(args), outputName, onProgress, signal });
      }
      const text = `${e && e.logText ? e.logText : ''}\n${e && e.message ? e.message : ''}`;
      const usesVorbis = args.some((a, i) => a === 'libvorbis' && args[i - 1] === '-c:a');
      if (e instanceof EngineError && e.code === 'engine' && usesVorbis && MISSING_VORBIS_RE.test(text)) {
        emitLog('[tonecut] libvorbis not available in this ffmpeg core; falling back to native vorbis (-strict -2)', 'info');
        return runOnce({ data, inputName, args: applyVorbisFallback(args), outputName, onProgress, signal });
      }
      throw e;
    }
  });
  return withAbort(job, signal);
}

/** Decode any audio/video container to a small mono 22.05 kHz 16-bit WAV (for waveform / preview). */
export function extractWav(data, inputName = 'input.bin', { signal, onProgress } = {}) {
  const outputName = 'extract.wav';
  return transcode({
    data,
    inputName,
    outputName,
    signal,
    onProgress,
    args: [
      '-i', inputName,
      '-vn', '-map', '0:a:0',
      '-ac', '1', '-ar', '22050',
      '-c:a', 'pcm_s16le',
      '-f', 'wav', outputName,
    ],
  });
}
