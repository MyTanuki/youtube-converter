import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickPlatformKind } from '../src/platform/index.js';
import { planChunks, normalizeNativeError, CHUNK_BYTES } from '../src/platform/android.js';
import { createMockPlatform, makeSineWav, wavDataUrl } from '../src/platform/mock.js';
import { createWebPlatform } from '../src/platform/web.js';

const native = { isNativePlatform: () => true };
const notNative = { isNativePlatform: () => false };

test('pickPlatformKind: mock query wins (only when allowed), then native, then web', () => {
  const allowMock = true;
  assert.equal(pickPlatformKind({ search: '?platform=mock', allowMock }), 'mock');
  assert.equal(pickPlatformKind({ search: '?shell=app&platform=mock', capacitor: native, allowMock }), 'mock');
  assert.equal(pickPlatformKind({ search: '', capacitor: native }), 'android');
  assert.equal(pickPlatformKind({ search: '?x=1', capacitor: notNative }), 'web');
  assert.equal(pickPlatformKind({}), 'web');
  assert.equal(pickPlatformKind({ search: '?platform=other', capacitor: {}, allowMock }), 'web');
  assert.equal(pickPlatformKind({ search: 'platform=mock', allowMock }), 'mock');
});

test('pickPlatformKind: production ignores ?platform=mock by default', () => {
  assert.equal(pickPlatformKind({ search: '?platform=mock' }), 'web');
  assert.equal(pickPlatformKind({ search: '?platform=mock', allowMock: false }), 'web');
  assert.equal(pickPlatformKind({ search: '?platform=mock', capacitor: native }), 'android');
});

test('planChunks splits into 1 MiB ranges', () => {
  assert.equal(CHUNK_BYTES, 1048576);
  assert.deepEqual(planChunks(0), []);
  assert.deepEqual(planChunks(1), [{ start: 0, end: 1 }]);
  assert.deepEqual(planChunks(CHUNK_BYTES), [{ start: 0, end: CHUNK_BYTES }]);
  assert.deepEqual(planChunks(CHUNK_BYTES + 1), [
    { start: 0, end: CHUNK_BYTES },
    { start: CHUNK_BYTES, end: CHUNK_BYTES + 1 },
  ]);
  const r = planChunks(2.5 * CHUNK_BYTES);
  assert.equal(r.length, 3);
  assert.equal(r.at(-1).end, 2.5 * CHUNK_BYTES);
  assert.deepEqual(planChunks(10, 4), [{ start: 0, end: 4 }, { start: 4, end: 8 }, { start: 8, end: 10 }]);
  assert.throws(() => planChunks(10, 0), RangeError);
});

test('normalizeNativeError maps codes, prefixes and abort', () => {
  for (const code of ['ytdlp-failed', 'offline', 'permission-denied', 'cancelled', 'unsupported']) {
    const e = normalizeNativeError({ code, message: 'x' });
    assert.ok(e instanceof Error);
    assert.equal(e.code, code);
  }
  assert.equal(normalizeNativeError({ code: 'PERMISSION_DENIED', message: 'x' }).code, 'permission-denied');
  assert.equal(normalizeNativeError({ code: 'UNIMPLEMENTED', message: 'x' }).code, 'unsupported');
  assert.equal(normalizeNativeError(new Error('offline: no network')).code, 'offline');
  assert.equal(normalizeNativeError('ytdlp-failed: exit 1').code, 'ytdlp-failed');
  assert.equal(normalizeNativeError(Object.assign(new Error('a'), { name: 'AbortError' })).code, 'cancelled');
  assert.equal(normalizeNativeError(new Error('boom'), 'ytdlp-failed').code, 'ytdlp-failed');
  assert.equal(normalizeNativeError(new Error('boom')).code, 'native-failed');
  assert.equal(normalizeNativeError({ message: 'weird: thing' }).code, 'native-failed');
  const same = Object.assign(new Error('m'), { code: 'offline' });
  assert.equal(normalizeNativeError(same), same);
});

test('normalizeNativeError: the message prefix of a ytdlp-failed rejection names the real reason', () => {
  const n = (message, code = 'ytdlp-failed') => normalizeNativeError({ code, message }, 'ytdlp-failed').code;
  assert.equal(n('busy: another download is running'), 'busy');
  assert.equal(n('too-large: 900 MB'), 'too-large');
  assert.equal(n('timeout: no data'), 'timeout');
  assert.equal(n('offline: no network'), 'offline');
  assert.equal(n('cancelled: by user'), 'cancelled');
  assert.equal(n('ERROR: unable to download'), 'ytdlp-failed');
  assert.equal(n('Unsupported URL: x'), 'ytdlp-failed'); // unknown prefix keeps the generic code
  assert.equal(n('busy: x', 'unsupported'), 'unsupported'); // an explicit other code is not overridden
  assert.equal(normalizeNativeError(Object.assign(new Error('busy: x'), { code: 'ytdlp-failed' })).code, 'busy');
});

test('makeSineWav produces a valid 3 s WAV and a data url', () => {
  const b = makeSineWav();
  assert.equal(String.fromCharCode(...b.subarray(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...b.subarray(8, 12)), 'WAVE');
  assert.equal(b.length, 44 + 3 * 16000 * 2);
  assert.ok(wavDataUrl(b).startsWith('data:audio/wav;base64,UklGR'));
});

test('mock: resolvePlatformUrl reports progress and returns a file', async () => {
  const p = createMockPlatform({ state: {} });
  assert.equal(p.kind, 'mock');
  assert.equal(p.canResolvePlatformUrls, true);
  const ratios = [];
  const res = await p.resolvePlatformUrl('https://youtu.be/x', { onProgress: (e) => ratios.push(e.ratio) });
  assert.ok(ratios.length > 1);
  assert.equal(ratios.at(-1), 1);
  assert.equal(res.filename, 'Mock song.wav');
  assert.ok(res.fileUrl.startsWith('data:audio/wav'));
  assert.ok(res.size > 0);
});

test('mock: resolvePlatformUrl honours abort', async () => {
  const p = createMockPlatform({ state: {} });
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => p.resolvePlatformUrl('u', { signal: ac.signal }), { code: 'cancelled' });
});

test('mock: save, share, sound, clipboard are recorded', async () => {
  const state = {};
  const p = createMockPlatform({ state });
  const blob = new Blob([new Uint8Array(10)]);
  const r1 = await p.saveResult({ blob, filename: 'a.mp3', mime: 'audio/mpeg', collection: 'ringtones' });
  const r2 = await p.saveResult({ blob, filename: 'b.mp3', mime: 'audio/mpeg', collection: 'music' });
  assert.equal(r1.contentUri, 'content://mock/1');
  assert.equal(r2.contentUri, 'content://mock/2');
  assert.equal(state.saved.length, 2);
  assert.equal(state.saved[0].collection, 'ringtones');
  assert.equal(state.saved[0].size, 10);
  await p.shareResult({ blob, filename: 'a.mp3', mime: 'audio/mpeg' });
  assert.equal(state.shared.length, 1);
  assert.equal(p.canShare(), true);
  assert.equal(p.canSetSound, true);
  assert.equal(await p.setAsSound({ contentUri: r1.contentUri, type: 'ringtone' }), 'set');
  state.needsPermission = true;
  assert.equal(await p.setAsSound({ contentUri: r1.contentUri, type: 'ringtone' }), 'needs-permission');
  assert.equal(await p.setAsSound({ contentUri: r1.contentUri, type: 'ringtone' }), 'set');
  assert.equal(state.sounds.length, 2);
  assert.equal(await p.readClipboard(), null);
  state.clipboard = 'https://youtu.be/abc';
  assert.equal(await p.readClipboard(), 'https://youtu.be/abc');
});

test('mock: emitShare / emitBack reach handlers and unsubscribe works', () => {
  const state = {};
  const p = createMockPlatform({ state });
  const shares = [];
  let backs = 0;
  const offShare = p.onShareReceived((x) => shares.push(x));
  const offBack = p.onBack(() => { backs += 1; });
  state.emitShare({ kind: 'url', text: 'https://youtu.be/x' });
  state.emitBack();
  assert.deepEqual(shares, [{ kind: 'url', text: 'https://youtu.be/x' }]);
  assert.equal(backs, 1);
  offShare();
  offBack();
  state.emitShare({ kind: 'url', text: 'y' });
  state.emitBack();
  assert.equal(shares.length, 1);
  assert.equal(backs, 1);
});

test('web: capabilities without a DOM', async () => {
  const p = createWebPlatform();
  assert.equal(p.kind, 'web');
  assert.equal(p.canResolvePlatformUrls, false);
  assert.equal(p.canSetSound, false);
  assert.equal(p.canShare(), false);
  assert.equal(await p.setAsSound({}), 'unsupported');
  assert.deepEqual(await p.engineInfo(), {});
  assert.equal(p.updateEngine, undefined);
  assert.equal(typeof p.onShareReceived(() => {}), 'function');
  assert.equal(typeof p.onBack(() => {}), 'function');
  assert.doesNotThrow(() => p.minimize());
  assert.equal(await p.readClipboard(), null);
  await assert.rejects(() => p.resolvePlatformUrl('u'), { code: 'unsupported' });
});
