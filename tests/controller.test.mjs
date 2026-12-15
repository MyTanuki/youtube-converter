import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createController,
  extractFirstUrl,
  collectionForPreset,
  soundTypeForPreset,
  mapPlatformError,
  toError,
} from '../src/controller.js';
import { ERROR_CODES } from '../src/state.js';
import { normalizeNativeError } from '../src/platform/android.js';

// ---------------------------------------------------------------- extractFirstUrl
test('extractFirstUrl: YouTube share text (title + short link with si param)', () => {
  assert.equal(
    extractFirstUrl('Never Gonna Give You Up https://youtu.be/dQw4w9WgXcQ?si=AbC123xyz'),
    'https://youtu.be/dQw4w9WgXcQ?si=AbC123xyz',
  );
});

test('extractFirstUrl: a bare URL is returned as is', () => {
  assert.equal(extractFirstUrl('https://www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
});

test('extractFirstUrl: returns null when there is no http(s) URL', () => {
  assert.equal(extractFirstUrl('just some text'), null);
  assert.equal(extractFirstUrl(''), null);
  assert.equal(extractFirstUrl(null), null);
  assert.equal(extractFirstUrl(undefined), null);
  assert.equal(extractFirstUrl(42), null);
  assert.equal(extractFirstUrl('ftp://example.com/file.mp3'), null);
  assert.equal(extractFirstUrl('youtu.be/abc without a scheme'), null);
});

test('extractFirstUrl: keeps query strings and utm parameters', () => {
  assert.equal(
    extractFirstUrl('Look: https://example.com/a/b?utm_source=share&utm_medium=android&x=1#t=30 nice'),
    'https://example.com/a/b?utm_source=share&utm_medium=android&x=1#t=30',
  );
});

test('extractFirstUrl: multi-line text (title newline URL newline footer)', () => {
  assert.equal(
    extractFirstUrl('My song\nhttps://youtu.be/xyz?si=q\nShared from the app'),
    'https://youtu.be/xyz?si=q',
  );
  assert.equal(extractFirstUrl('line one\r\n\r\nhttps://vimeo.com/123\r\n'), 'https://vimeo.com/123');
});

test('extractFirstUrl: trailing punctuation is not part of the URL', () => {
  assert.equal(extractFirstUrl('see https://youtu.be/x.'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('see https://youtu.be/x, then'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('really? https://youtu.be/x?!'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('"https://youtu.be/x"'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('(https://youtu.be/x)'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('<https://youtu.be/x>'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('link: https://youtu.be/x;'), 'https://youtu.be/x');
  assert.equal(extractFirstUrl('“https://youtu.be/x”'), 'https://youtu.be/x');
});

test('extractFirstUrl: balanced parentheses inside the URL are kept', () => {
  assert.equal(
    extractFirstUrl('https://en.wikipedia.org/wiki/Song_(music)'),
    'https://en.wikipedia.org/wiki/Song_(music)',
  );
  assert.equal(
    extractFirstUrl('(https://en.wikipedia.org/wiki/Song_(music))'),
    'https://en.wikipedia.org/wiki/Song_(music)',
  );
});

test('extractFirstUrl: picks the FIRST URL and handles Thai text and http', () => {
  assert.equal(extractFirstUrl('เพลงนี้ http://a.example/x แล้วก็ https://b.example/y'), 'http://a.example/x');
  assert.equal(extractFirstUrl('HTTPS://YOUTU.BE/ABC'), 'HTTPS://YOUTU.BE/ABC');
});

// ---------------------------------------------------------------- preset mapping
test('collectionForPreset follows the plan (iphone/android -> ringtones, ...)', () => {
  assert.equal(collectionForPreset('iphone'), 'ringtones');
  assert.equal(collectionForPreset('android'), 'ringtones');
  assert.equal(collectionForPreset('notify'), 'notifications');
  assert.equal(collectionForPreset('alarm'), 'alarms');
  assert.equal(collectionForPreset('full'), 'music');
  assert.equal(collectionForPreset('custom'), 'music');
  assert.equal(collectionForPreset(undefined), 'music');
});

test('soundTypeForPreset preselects the Set as... type', () => {
  assert.equal(soundTypeForPreset('iphone'), 'ringtone');
  assert.equal(soundTypeForPreset('android'), 'ringtone');
  assert.equal(soundTypeForPreset('notify'), 'notification');
  assert.equal(soundTypeForPreset('alarm'), 'alarm');
  assert.equal(soundTypeForPreset('full'), 'ringtone');
});

// ---------------------------------------------------------------- error mapping
test('ERROR_CODES in state.js includes the new app codes', () => {
  for (const c of ['app-ytdlp', 'app-offline', 'app-busy', 'save-denied', 'write-settings-denied']) {
    assert.ok(ERROR_CODES.includes(c), c);
  }
});

test('mapPlatformError maps adapter rejection codes', () => {
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'ytdlp-failed', detail: 'boom' })).code, 'app-ytdlp');
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'ytdlp-failed', detail: 'boom' })).detail, 'boom');
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'offline' })).code, 'app-offline');
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'permission-denied' }), 'save').code, 'save-denied');
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'permission-denied' }), 'sound').code, 'write-settings-denied');
  const other = Object.assign(new Error('x'), { code: 'decode' });
  assert.equal(mapPlatformError(other), other);
});

test('toError produces state-shaped errors for platform codes', () => {
  assert.deepEqual(toError(Object.assign(new Error('x'), { code: 'offline' }), 'source'), { code: 'app-offline', where: 'source' });
  assert.deepEqual(
    toError(Object.assign(new Error('x'), { code: 'permission-denied' }), 'export', 'sound'),
    { code: 'write-settings-denied', where: 'export' },
  );
  assert.equal(toError(Object.assign(new Error('x'), { code: 'ytdlp-failed', detail: 'stderr' }), 'source').detail, 'stderr');
  assert.deepEqual(toError(Object.assign(new Error('x'), { code: 'aborted' }), 'source'), { code: 'aborted', where: 'source' });
});

// ---------------------------------------------------------------- controller with a stub platform
const webPlatform = () => ({ kind: 'web', canResolvePlatformUrls: false });

function fakeResult(overrides = {}) {
  return { blob: new Blob(['x']), url: '', filename: 'song.m4r', size: 1, mime: 'audio/mp4', format: 'm4r', ...overrides };
}

test('createController returns a store and the full action set', () => {
  const { store, actions } = createController({ platform: webPlatform(), initial: { lang: 'en', theme: 'dark' } });
  assert.equal(store.get().lang, 'en');
  assert.equal(store.get().theme, 'dark');
  assert.equal(store.get().status, 'idle');
  for (const name of [
    'loadFile', 'loadUrl', 'connectHelper', 'receiveShare', 'setTrim', 'applyPreset', 'setOutput', 'convert',
    'cancel', 'reset', 'goToStep', 'saveResult', 'shareResult', 'setAsSound', 'openSettings',
  ]) {
    assert.equal(typeof actions[name], 'function', name);
  }
});

test('loadUrl: an unsupported input ends in the unsupported-url error', async () => {
  const { store, actions } = createController({ platform: webPlatform() });
  await actions.loadUrl('not a url');
  assert.equal(store.get().status, 'error');
  assert.equal(store.get().error.code, 'unsupported-url');
});

test('receiveShare url: text without a link -> unsupported-url', async () => {
  const { store, actions } = createController({ platform: webPlatform() });
  await actions.receiveShare({ kind: 'url', text: 'no link in here' });
  assert.equal(store.get().error.code, 'unsupported-url');
});

test('loadUrl: platform link on a resolving platform calls resolvePlatformUrl, maps rejections', async () => {
  const calls = [];
  const platform = {
    kind: 'mock',
    canResolvePlatformUrls: true,
    async resolvePlatformUrl(url, opts) {
      calls.push({ url, hasSignal: !!opts.signal, hasProgress: typeof opts.onProgress === 'function' });
      throw Object.assign(new Error('yt-dlp exited 1'), { code: 'ytdlp-failed', detail: 'ERROR: Sign in' });
    },
  };
  const { store, actions } = createController({ platform });
  await actions.receiveShare({ kind: 'url', text: 'Title https://youtu.be/abc?si=q.' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://youtu.be/abc?si=q');
  assert.ok(calls[0].hasSignal && calls[0].hasProgress);
  assert.equal(store.get().status, 'error');
  assert.equal(store.get().error.code, 'app-ytdlp');
  assert.equal(store.get().error.where, 'source');
  assert.match(store.get().error.detail, /Sign in/);
});

test('loadUrl: offline rejection -> app-offline', async () => {
  const platform = {
    kind: 'mock',
    canResolvePlatformUrls: true,
    resolvePlatformUrl: async () => {
      throw Object.assign(new Error('offline'), { code: 'offline' });
    },
  };
  const { store, actions } = createController({ platform });
  await actions.loadUrl('https://www.youtube.com/watch?v=abc');
  assert.equal(store.get().error.code, 'app-offline');
});

// What the Android plugin really sends: code 'ytdlp-failed' (or 'unsupported'), the reason as a message prefix.
const nativeReject = (message, code = 'ytdlp-failed') => ({ code, message });
const loadWithNative = async (rejection) => {
  const platform = {
    kind: 'android',
    canResolvePlatformUrls: true,
    resolvePlatformUrl: async () => {
      throw normalizeNativeError(rejection, 'ytdlp-failed');
    },
  };
  const { store, actions } = createController({ platform });
  await actions.loadUrl('https://youtu.be/abc');
  return store.get();
};

test('native fetch rejections: busy / too-large / timeout / offline / cancelled prefixes', async () => {
  const busy = await loadWithNative(nativeReject('busy: another download is running'));
  assert.deepEqual([busy.status, busy.error.code, busy.error.where], ['error', 'app-busy', 'source']);
  assert.equal((await loadWithNative(nativeReject('too-large: 900 MB'))).error.code, 'too-large');
  assert.equal((await loadWithNative(nativeReject('timeout: no data for 30 s'))).error.code, 'generic');
  assert.equal((await loadWithNative(nativeReject('offline: no network'))).error.code, 'app-offline');
  const plain = await loadWithNative(nativeReject('ERROR: Sign in to confirm'));
  assert.equal(plain.error.code, 'app-ytdlp');
  const cancelled = await loadWithNative(nativeReject('cancelled: by user'));
  assert.equal(cancelled.status, 'idle'); // a cancel is not an error
  assert.equal(cancelled.error, null);
});

test('native fetch: a rejected link-shortener host (code unsupported) -> unsupported-url, not an engine error', async () => {
  const s = await loadWithNative(nativeReject('host not supported', 'unsupported'));
  assert.deepEqual([s.status, s.error.code, s.error.where], ['error', 'unsupported-url', 'source']);
  // the same code outside the source context is left alone
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'unsupported' }), 'save').code, 'unsupported');
});

test('mapPlatformError: busy -> app-busy, timeout -> generic, cancelled counts as an abort', () => {
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'busy' })).code, 'app-busy');
  assert.equal(mapPlatformError(Object.assign(new Error('x'), { code: 'timeout' })).code, 'generic');
  assert.deepEqual(toError(Object.assign(new Error('x'), { code: 'cancelled' }), 'source'), { code: 'aborted', where: 'source' });
});

test('loadUrl: resolved fileUrl goes through the fetch + ingest pipeline (backend origin)', async () => {
  const platform = {
    kind: 'mock',
    canResolvePlatformUrls: true,
    resolvePlatformUrl: async () => ({ fileUrl: 'data:audio/wav;base64,AAAA', filename: 'clip.wav', size: 3 }),
  };
  const { store, actions } = createController({ platform });
  await actions.loadUrl('https://youtu.be/abc');
  // Node has no WebAudio/DOM, so decoding the 3 dummy bytes fails in decode (or in the ffmpeg fallback,
  // which needs a DOM): reaching either proves the file was fetched and handed to ingest().
  const s = store.get();
  assert.equal(s.status, 'error');
  assert.ok(['decode', 'engine'].includes(s.error.code), s.error.code);
  assert.equal(s.error.where, 'source');
});

test('saveResult on web uses the download hook with the result file name', async () => {
  const saved = [];
  const { store, actions } = createController({
    platform: webPlatform(),
    hooks: { saveBlob: (blob, name) => saved.push(name) },
  });
  assert.equal((await actions.saveResult()).ok, false); // nothing to save yet
  store.set({ result: fakeResult(), output: { ...store.get().output, presetId: 'iphone' } });
  const res = await actions.saveResult();
  assert.deepEqual(saved, ['song.m4r']);
  assert.equal(res.ok, true);
  assert.equal(res.collection, 'ringtones');
});

test('saveResult on the app platform passes the preset collection and keeps contentUri', async () => {
  const seen = [];
  const platform = {
    kind: 'mock',
    canSetSound: true,
    saveResult: async (p) => {
      seen.push(p);
      return { contentUri: 'content://media/42' };
    },
    setAsSound: async (p) => {
      seen.push(p);
      return 'set';
    },
  };
  const { store, actions } = createController({ platform });
  store.set({ result: fakeResult({ filename: 'a.mp3', mime: 'audio/mpeg' }), output: { ...store.get().output, presetId: 'notify' } });
  const res = await actions.saveResult();
  assert.equal(seen[0].collection, 'notifications');
  assert.equal(seen[0].filename, 'a.mp3');
  assert.equal(res.contentUri, 'content://media/42');
  // Set as sound reuses the saved uri (no second save)
  const snd = await actions.setAsSound('notification');
  assert.deepEqual(snd, { ok: true, status: 'set' });
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[1], { contentUri: 'content://media/42', type: 'notification' });
});

test('saveResult: permission rejection -> save-denied; setAsSound: needs-permission and denial', async () => {
  const platform = {
    kind: 'mock',
    canSetSound: true,
    saveResult: async () => {
      throw Object.assign(new Error('no'), { code: 'permission-denied' });
    },
    setAsSound: async () => 'needs-permission',
  };
  const { store, actions } = createController({ platform });
  store.set({ result: fakeResult() });
  const res = await actions.saveResult();
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'save-denied');

  platform.saveResult = async () => ({ contentUri: 'content://media/1' });
  const snd = await actions.setAsSound();
  assert.equal(snd.ok, false);
  assert.equal(snd.status, 'needs-permission');
  assert.equal(snd.error.code, 'write-settings-denied');

  platform.setAsSound = async () => {
    throw Object.assign(new Error('no'), { code: 'permission-denied' });
  };
  const denied = await actions.setAsSound();
  assert.equal(denied.error.code, 'write-settings-denied');
});

test('shareResult / setAsSound report unsupported on a platform without them', async () => {
  const { store, actions } = createController({ platform: webPlatform() });
  store.set({ result: fakeResult() });
  assert.deepEqual(await actions.shareResult(), { ok: false, unsupported: true });
  assert.equal((await actions.setAsSound('ringtone')).unsupported, true);
});

test('shareResult calls platform.shareResult when canShare()', async () => {
  const shared = [];
  const platform = { kind: 'mock', canShare: () => true, shareResult: async (p) => shared.push(p.filename) };
  const { store, actions } = createController({ platform });
  store.set({ result: fakeResult() });
  assert.deepEqual(await actions.shareResult(), { ok: true });
  assert.deepEqual(shared, ['song.m4r']);
});
