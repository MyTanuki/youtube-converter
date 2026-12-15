// Mock adapter (kind 'mock') for tests and dev: ?shell=app&platform=mock
//
// Test hook: window.__mockPlatform (created on first use, globalThis when there is no window)
//   .saved[]   {filename, mime, collection, size, blob}   from saveResult
//   .shared[]  {filename, mime, size}                      from shareResult
//   .sounds[]  {contentUri, type}                          from setAsSound
//   .needsPermission  set true: the next setAsSound returns 'needs-permission' once
//   .clipboard        string returned by readClipboard (default null)
//   .openedWriteSettings  count of openWriteSettings() calls
//   .emitShare(payload)  .emitBack()  .minimized (count)

const FIXTURE_PATH = 'fixtures/tone-10s.wav';
const WAV_RATE = 16000;
const WAV_SECONDS = 3;

// Pure: a mono 16-bit PCM WAV with a sine tone. Returns a Uint8Array.
export function makeSineWav({ seconds = WAV_SECONDS, rate = WAV_RATE, freq = 440 } = {}) {
  const n = Math.round(seconds * rate);
  const bytes = new Uint8Array(44 + n * 2);
  const v = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 0.5 * 32767), true);
  }
  return bytes;
}

export function wavDataUrl(bytes = makeSineWav()) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:audio/wav;base64,${btoa(bin)}`;
}

function cancelledError() {
  return Object.assign(new Error('Cancelled'), { code: 'cancelled' });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// `state` is injectable for tests; by default it is window.__mockPlatform.
export function createMockPlatform({ state } = {}) {
  const host = typeof window !== 'undefined' ? window : globalThis;
  const s = state ?? (host.__mockPlatform ??= {});
  s.saved ??= [];
  s.shared ??= [];
  s.sounds ??= [];
  s.clipboard ??= null;
  s.needsPermission ??= false;
  s.openedWriteSettings ??= 0;
  s.minimized ??= 0;
  const shareHandlers = new Set();
  const backHandlers = new Set();
  s.emitShare = (payload) => { for (const fn of [...shareHandlers]) fn(payload); };
  s.emitBack = () => { for (const fn of [...backHandlers]) fn(); };

  let counter = 0;

  async function pickFileUrl() {
    if (typeof document !== 'undefined' && typeof fetch === 'function') {
      try {
        const url = new URL(FIXTURE_PATH, document.baseURI).href;
        const res = await fetch(url, { method: 'HEAD' });
        const type = res.headers.get('content-type') || '';
        if (res.ok && !/html/i.test(type)) return { url, size: Number(res.headers.get('content-length')) || 0 };
      } catch { /* fall through to the generated WAV */ }
    }
    const bytes = makeSineWav();
    return { url: wavDataUrl(bytes), size: bytes.length };
  }

  return {
    kind: 'mock',
    canResolvePlatformUrls: true,

    async resolvePlatformUrl(url, { signal, onProgress } = {}) {
      const steps = 5;
      for (let i = 1; i <= steps; i++) {
        if (signal?.aborted) throw cancelledError();
        await sleep(30);
        onProgress?.({ ratio: i / steps, etaSec: steps - i });
      }
      if (signal?.aborted) throw cancelledError();
      const { url: fileUrl, size } = await pickFileUrl();
      return { fileUrl, filename: 'Mock song.wav', size };
    },

    async saveResult({ blob, filename, mime, collection }) {
      s.saved.push({ filename, mime, collection, size: blob?.size ?? 0, blob });
      counter += 1;
      return { contentUri: `content://mock/${counter}` };
    },

    canShare() {
      return true;
    },

    async shareResult({ blob, filename, mime }) {
      s.shared.push({ filename, mime, size: blob?.size ?? 0 });
    },

    canSetSound: true,

    async setAsSound({ contentUri, type }) {
      if (s.needsPermission) {
        s.needsPermission = false;
        return 'needs-permission';
      }
      s.sounds.push({ contentUri, type });
      return 'set';
    },

    async openWriteSettings() {
      s.openedWriteSettings += 1;
    },

    onShareReceived(fn) {
      shareHandlers.add(fn);
      return () => { shareHandlers.delete(fn); };
    },

    onBack(fn) {
      backHandlers.add(fn);
      return () => { backHandlers.delete(fn); };
    },

    minimize() {
      s.minimized += 1;
    },

    async readClipboard() {
      return s.clipboard ?? null;
    },

    async engineInfo() {
      return { ytdlp: 'mock' };
    },

    async updateEngine() {
      return { ytdlp: 'mock' };
    },
  };
}
