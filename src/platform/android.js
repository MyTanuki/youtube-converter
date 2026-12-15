// Android adapter (kind 'android'): talks to the native Capacitor plugin "ToneCut".
//
// The global window.Capacitor injected by the native bridge is only partial (no
// registerPlugin, no Plugins), so the adapter factory loads the real packages with
// LAZY dynamic imports: '@capacitor/core' ({Capacitor, registerPlugin}) and
// '@capacitor/app' ({App}: backButton listener + minimizeApp). There are no static
// imports of them, so they never enter the web entry chunk and the pure helpers in
// this file stay importable in Node without the packages installed.
// (The pure detection in index.js still uses window.Capacitor?.isNativePlatform?.().)
//
// ---------------------------------------------------------------------------
// CONTRACT FOR THE NATIVE (KOTLIN) AUTHOR
//
// Methods (all return promises; see docs/PHASE2-PLAN.md section 6):
//   fetchMedia({url}) -> {path, filename, size}     emits 'fetchProgress' {ratio 0..1, etaSec}
//   cancelFetch()
//   beginWrite({name}) -> {id}
//   appendChunk({id, base64})                       each chunk is an independent base64 string
//                                                   of <= 1 MiB raw bytes (no data: prefix)
//   endWrite({id}) -> {path}
//   saveToLibrary({path, displayName, mime, collection}) -> {contentUri}
//   shareFile({path, mime})
//   setAsSound({contentUri, type}) -> {result: 'set'|'needs-permission'|'unsupported'}
//   openWriteSettings()
//   getPendingShare() -> {kind:'url', text} | {kind:'file', fileUrl|path, name, mime, size} | {}
//                        (must clear what it returns; an empty object / null means none)
//                        'shareReceived' event carries the same payload.
//                        For kind 'file' send either `fileUrl` (already a convertFileSrc url)
//                        or `path` (a filesystem path); JS converts `path` itself.
//   readClipboard() -> {text}
//   ytdlpVersion() -> {version};  updateYtdlp() -> {version}
//
// Errors: reject with call.reject(message, code) where code is one of
//   'ytdlp-failed' | 'offline' | 'permission-denied' | 'cancelled' | 'unsupported'
// If no code is given, a message prefix 'code: details' (for example
// 'offline: no network') is recognised. The native fetch rejects with the generic code
// 'ytdlp-failed' and a message that starts with 'busy:', 'too-large:', 'timeout:', 'offline:' or
// 'cancelled:'; that prefix is the real reason and wins over 'ytdlp-failed'. Capacitor's 'UNIMPLEMENTED' maps to
// 'unsupported'. Anything else becomes 'ytdlp-failed' for fetchMedia and
// 'native-failed' for every other method. The JS side always throws an Error
// with a `.code` property.
// ---------------------------------------------------------------------------

export const CHUNK_BYTES = 1024 * 1024; // 1 MiB of raw bytes per bridge message

export const ERROR_CODES = ['ytdlp-failed', 'offline', 'permission-denied', 'cancelled', 'unsupported', 'busy', 'too-large', 'timeout'];

// Message prefixes of an 'ytdlp-failed' rejection that name the real reason.
const FETCH_REASON_PREFIXES = ['busy', 'too-large', 'timeout', 'offline', 'cancelled'];

// Pure: split `totalBytes` into [{start, end}] ranges of at most `chunkBytes` (end exclusive).
export function planChunks(totalBytes, chunkBytes = CHUNK_BYTES) {
  const total = Math.floor(Number(totalBytes));
  const size = Math.floor(Number(chunkBytes));
  if (!Number.isFinite(total) || total <= 0) return [];
  if (!Number.isFinite(size) || size <= 0) throw new RangeError('chunkBytes must be positive');
  const ranges = [];
  for (let start = 0; start < total; start += size) {
    ranges.push({ start, end: Math.min(start + size, total) });
  }
  return ranges;
}

function canonicalCode(value) {
  const c = String(value ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (ERROR_CODES.includes(c)) return c;
  if (c === 'unimplemented') return 'unsupported';
  return null;
}

// Pure: any thrown/rejected value -> Error with `.code`.
export function normalizeNativeError(err, fallbackCode = 'native-failed') {
  if (err && err.name === 'AbortError') {
    return Object.assign(new Error('Cancelled'), { code: 'cancelled' });
  }
  const message = typeof err === 'string' ? err : String(err?.message ?? err ?? 'Native error');
  let code = canonicalCode(err?.code);
  const m = /^\s*([a-z_-]+)\s*:/i.exec(message);
  const prefix = m ? canonicalCode(m[1]) : null;
  if (!code) code = prefix;
  else if (code === 'ytdlp-failed' && prefix && FETCH_REASON_PREFIXES.includes(prefix)) code = prefix;
  if (err instanceof Error && err.code === code && code) return err;
  const out = new Error(message);
  out.code = code ?? fallbackCode;
  if (err instanceof Error) out.cause = err;
  return out;
}

function cancelledError() {
  return Object.assign(new Error('Cancelled'), { code: 'cancelled' });
}

// Blob slice -> base64 string with FileReader (one small chunk at a time; no giant string).
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read data'));
    reader.onload = () => {
      const s = String(reader.result);
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    reader.readAsDataURL(blob);
  });
}

export async function createAndroidPlatform() {
  const { Capacitor: C, registerPlugin } = await import('@capacitor/core');
  const ToneCut = registerPlugin('ToneCut');
  let appPlugin = null;
  try {
    appPlugin = (await import('@capacitor/app')).App ?? null;
  } catch {
    appPlugin = null; // back/minimize degrade to no-ops
  }
  const getApp = () => appPlugin;

  // Run a native call and normalise its failure.
  async function call(fn, fallbackCode) {
    try {
      return await fn();
    } catch (err) {
      throw normalizeNativeError(err, fallbackCode);
    }
  }

  // Blob -> native cache file. Returns the cache path.
  async function writeBlob(blob, name) {
    const { id } = await ToneCut.beginWrite({ name });
    for (const { start, end } of planChunks(blob.size)) {
      const base64 = await blobToBase64(blob.slice(start, end));
      await ToneCut.appendChunk({ id, base64 });
    }
    const { path } = await ToneCut.endWrite({ id });
    return path;
  }

  function toFileUrl(path) {
    return C.convertFileSrc(path);
  }

  // Subscribe to a native event; returns a synchronous unsubscribe.
  function listen(target, event, handler) {
    let removed = false;
    let handle = null;
    Promise.resolve(target?.addListener?.(event, handler))
      .then((h) => {
        if (removed) h?.remove?.();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      removed = true;
      handle?.remove?.();
      handle = null;
    };
  }

  return {
    kind: 'android',
    canResolvePlatformUrls: true,

    async resolvePlatformUrl(url, { signal, onProgress } = {}) {
      if (signal?.aborted) throw cancelledError();
      let handle = null;
      let onAbort = null;
      try {
        if (typeof onProgress === 'function') {
          handle = await ToneCut.addListener('fetchProgress', (e) => {
            onProgress({ ratio: Number(e?.ratio) || 0, etaSec: e?.etaSec ?? null });
          });
        }
        if (signal) {
          onAbort = () => { ToneCut.cancelFetch().catch(() => {}); };
          signal.addEventListener('abort', onAbort, { once: true });
        }
        // The user may have cancelled while addListener was pending: do not start (and hold the native slot).
        if (signal?.aborted) throw cancelledError();
        const res = await call(() => ToneCut.fetchMedia({ url }), 'ytdlp-failed');
        if (signal?.aborted) throw cancelledError();
        return { fileUrl: toFileUrl(res.path), filename: res.filename, size: res.size };
      } catch (err) {
        if (signal?.aborted) throw cancelledError();
        throw err;
      } finally {
        if (onAbort) signal.removeEventListener('abort', onAbort);
        try { await handle?.remove(); } catch { /* ignore */ }
      }
    },

    async saveResult({ blob, filename, mime, collection }) {
      return call(async () => {
        const path = await writeBlob(blob, filename);
        const { contentUri } = await ToneCut.saveToLibrary({
          path,
          displayName: filename,
          mime: mime || blob.type || 'audio/mpeg',
          collection: collection || 'music',
        });
        return { contentUri };
      });
    },

    canShare() {
      return true;
    },

    async shareResult({ blob, filename, mime }) {
      await call(async () => {
        const path = await writeBlob(blob, filename);
        await ToneCut.shareFile({ path, mime: mime || blob.type || 'audio/mpeg' });
      });
    },

    canSetSound: true,

    async setAsSound({ contentUri, type }) {
      const res = await call(() => ToneCut.setAsSound({ contentUri, type }));
      const r = res?.result;
      return r === 'set' || r === 'needs-permission' || r === 'unsupported' ? r : 'unsupported';
    },

    // Call after setAsSound() returned 'needs-permission': opens the system write-settings screen.
    async openWriteSettings() {
      await call(() => ToneCut.openWriteSettings());
    },

    onShareReceived(fn) {
      let active = true;
      const deliver = (p) => {
        if (active && p && (p.kind === 'url' || p.kind === 'file')) fn(normalizeShare(p));
      };
      const normalizeShare = (p) => {
        if (p.kind !== 'file') return p;
        return { ...p, fileUrl: p.fileUrl ?? (p.path ? toFileUrl(p.path) : undefined) };
      };
      const off = listen(ToneCut, 'shareReceived', deliver);
      Promise.resolve(ToneCut.getPendingShare?.()).then(deliver).catch(() => {});
      return () => {
        active = false;
        off();
      };
    },

    onBack(fn) {
      return listen(getApp(), 'backButton', (e) => fn(e));
    },

    minimize() {
      try { getApp()?.minimizeApp?.(); } catch { /* ignore */ }
    },

    async readClipboard() {
      try {
        const res = await ToneCut.readClipboard();
        const text = res?.text;
        return typeof text === 'string' && text ? text : null;
      } catch {
        return null;
      }
    },

    async engineInfo() {
      try {
        const res = await ToneCut.ytdlpVersion();
        return res?.version ? { ytdlp: String(res.version) } : {};
      } catch {
        return {};
      }
    },

    async updateEngine() {
      const res = await call(() => ToneCut.updateYtdlp(), 'ytdlp-failed');
      return { ytdlp: String(res?.version ?? '') };
    },
  };
}
