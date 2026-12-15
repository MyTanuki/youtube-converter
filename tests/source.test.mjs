import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { classifyInput, fetchMedia, SourceError, PLATFORM_PATTERNS } from '../src/lib/source.js';
import {
  BackendError, resolveMedia, checkBackend, getBackendConfig, setBackendConfig,
  hasBackend, normalizeBackendUrl,
} from '../src/lib/backend-cobalt.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function mockJson(body, init = {}) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return new Response(JSON.stringify(body), {
      status: init.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return calls;
}

describe('classifyInput', () => {
  const platforms = [
    ['https://youtu.be/dQw4w9WgXcQ', 'youtube'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://music.youtube.com/watch?v=abc', 'youtube'],
    ['https://youtube.com/shorts/abc', 'youtube'],
    ['https://www.tiktok.com/@u/video/1', 'tiktok'],
    ['https://vm.tiktok.com/ZMabc/', 'tiktok'],
    ['https://fb.watch/abc/', 'facebook'],
    ['https://www.instagram.com/reel/abc/', 'instagram'],
    ['https://x.com/u/status/1', 'twitter'],
    ['https://twitter.com/u/status/1', 'twitter'],
    ['https://soundcloud.com/a/b', 'soundcloud'],
  ];
  for (const [input, service] of platforms) {
    test(`platform: ${input}`, () => {
      const r = classifyInput(input);
      assert.equal(r.kind, 'platform');
      assert.equal(r.service, service);
      assert.ok(r.url instanceof URL);
    });
  }

  test('direct https mp3', () => {
    const r = classifyInput('https://example.com/a.mp3');
    assert.equal(r.kind, 'direct');
    assert.equal(r.url.href, 'https://example.com/a.mp3');
    assert.equal(r.service, undefined);
  });

  test('trims whitespace and accepts scheme-less platform host', () => {
    assert.equal(classifyInput('  https://youtu.be/abc \n').kind, 'platform');
    assert.equal(classifyInput('youtu.be/abc').kind, 'platform');
  });

  for (const bad of ['ftp://x', 'ftp://example.com/a.mp3', 'garbage', 'not a url', '', '   ', 'javascript:alert(1)', 'file:///etc/passwd']) {
    test(`invalid: ${JSON.stringify(bad)}`, () => {
      assert.equal(classifyInput(bad).kind, 'invalid');
    });
  }
  test('invalid: non-string', () => {
    assert.equal(classifyInput(null).kind, 'invalid');
    assert.equal(classifyInput(undefined).kind, 'invalid');
  });

  for (const fake of [
    'https://notyoutube.com/watch?v=1',
    'https://youtube.com.evil.com/watch?v=1',
    'https://evil.com/?u=https://youtube.com/watch',
    'https://youtube.com@evil.com/x',
    'https://nottiktok.com/x',
  ]) {
    test(`lookalike is not platform: ${fake}`, () => {
      assert.equal(classifyInput(fake).kind, 'direct');
    });
  }

  test('PLATFORM_PATTERNS is exported and non-empty', () => {
    assert.ok(Array.isArray(PLATFORM_PATTERNS) && PLATFORM_PATTERNS.length >= 8);
  });
});

describe('fetchMedia', () => {
  test('streams progress and returns blob with content-type', async () => {
    const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
    globalThis.fetch = async () => new Response(
      new ReadableStream({
        start(c) { chunks.forEach((x) => c.enqueue(x)); c.close(); },
      }),
      { status: 200, headers: { 'content-type': 'audio/mpeg', 'content-length': '5' } },
    );
    const seen = [];
    const blob = await fetchMedia('https://example.com/a.mp3', { onProgress: (p) => seen.push(p) });
    assert.equal(blob.size, 5);
    assert.equal(blob.type, 'audio/mpeg');
    assert.deepEqual(seen.at(-1), { loaded: 5, total: 5, ratio: 1 });
    assert.ok(seen.length >= 3);
  });

  test('unknown length gives null ratio', async () => {
    globalThis.fetch = async () => new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'video/mp4' } });
    const seen = [];
    await fetchMedia('https://example.com/a.mp4', { onProgress: (p) => seen.push(p) });
    assert.equal(seen.at(-1).ratio, null);
    assert.equal(seen.at(-1).loaded, 2);
  });

  test('html content-type -> not-media', async () => {
    globalThis.fetch = async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    await assert.rejects(fetchMedia('https://example.com/'), (e) => e instanceof SourceError && e.code === 'not-media');
  });

  test('404 -> http with status', async () => {
    globalThis.fetch = async () => new Response('nope', { status: 404 });
    await assert.rejects(fetchMedia('https://example.com/x.mp3'), (e) => e instanceof SourceError && e.code === 'http' && e.status === 404);
  });

  test('TypeError -> cors', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(fetchMedia('https://example.com/x.mp3'), (e) => e instanceof SourceError && e.code === 'cors');
  });

  test('AbortError -> aborted; signal is forwarded', async () => {
    let got;
    globalThis.fetch = async (_u, opts) => {
      got = opts.signal;
      throw new DOMException('aborted', 'AbortError');
    };
    const ac = new AbortController();
    await assert.rejects(fetchMedia('https://example.com/x.mp3', { signal: ac.signal }), (e) => e.code === 'aborted');
    assert.equal(got, ac.signal);
  });
});

describe('backend config', () => {
  test('normalizeBackendUrl', () => {
    assert.equal(normalizeBackendUrl('https://api.example.com'), 'https://api.example.com/');
    assert.equal(normalizeBackendUrl('https://api.example.com///'), 'https://api.example.com/');
    assert.equal(normalizeBackendUrl(' http://localhost:9000/cobalt?x=1#h '), 'http://localhost:9000/cobalt/');
    assert.equal(normalizeBackendUrl(''), '');
    assert.equal(normalizeBackendUrl('ftp://x.com'), null);
    assert.equal(normalizeBackendUrl('javascript:alert(1)'), null);
    assert.equal(normalizeBackendUrl('not a url'), null);
  });

  test('set/get/hasBackend roundtrip (in-memory fallback in Node)', () => {
    setBackendConfig({ url: '', apiKey: '' });
    assert.deepEqual(getBackendConfig(), { url: '', apiKey: '' });
    assert.equal(hasBackend(), false);
    setBackendConfig({ url: 'https://c.example.com', apiKey: ' k ' });
    assert.deepEqual(getBackendConfig(), { url: 'https://c.example.com/', apiKey: 'k' });
    assert.equal(hasBackend(), true);
    assert.throws(() => setBackendConfig({ url: 'ftp://c.example.com' }), (e) => e instanceof BackendError);
    assert.equal(getBackendConfig().url, 'https://c.example.com/');
    setBackendConfig({ url: '', apiKey: '' });
    assert.equal(hasBackend(), false);
  });
});

describe('checkBackend', () => {
  test('ok with version and services', async () => {
    const calls = mockJson({ cobalt: { version: '11.0', services: ['youtube'] } });
    const r = await checkBackend({ url: 'https://c.example.com' });
    assert.deepEqual(r, { ok: true, version: '11.0', services: ['youtube'] });
    assert.equal(calls[0].url, 'https://c.example.com/');
  });
  test('network failure', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const r = await checkBackend({ url: 'https://c.example.com' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'network');
  });
  test('non-cobalt JSON, http error, bad url', async () => {
    mockJson({ hello: 1 });
    assert.equal((await checkBackend({ url: 'https://c.example.com' })).ok, false);
    mockJson({}, { status: 500 });
    assert.equal((await checkBackend({ url: 'https://c.example.com' })).error, 'http-500');
    assert.equal((await checkBackend({ url: 'ftp://x' })).ok, false);
  });
});

describe('resolveMedia', () => {
  const cfg = { url: 'https://c.example.com', apiKey: '' };
  const src = 'https://youtu.be/abc';

  test('request shape without key', async () => {
    const calls = mockJson({ status: 'tunnel', url: 'https://c.example.com/tunnel?id=1', filename: 'song.mp3' });
    const r = await resolveMedia(src, cfg, {});
    assert.deepEqual(r, { downloadUrl: 'https://c.example.com/tunnel?id=1', filename: 'song.mp3' });
    const { url, opts } = calls[0];
    assert.equal(url, 'https://c.example.com/');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers.Accept, 'application/json');
    assert.equal(opts.headers['Content-Type'], 'application/json');
    assert.equal(opts.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(opts.body), {
      url: src, downloadMode: 'audio', audioFormat: 'best', alwaysProxy: true, filenameStyle: 'basic',
    });
  });

  test('Api-Key header and signal forwarded', async () => {
    const calls = mockJson({ status: 'tunnel', url: 'https://t/1', filename: 'a.mp3' });
    const ac = new AbortController();
    await resolveMedia(src, { ...cfg, apiKey: 'secret' }, { signal: ac.signal });
    assert.equal(calls[0].opts.headers.Authorization, 'Api-Key secret');
    assert.equal(calls[0].opts.signal, ac.signal);
  });

  test('redirect', async () => {
    mockJson({ status: 'redirect', url: 'https://cdn.example.com/x.mp3', filename: 'x.mp3' });
    assert.deepEqual(await resolveMedia(src, cfg, {}), { downloadUrl: 'https://cdn.example.com/x.mp3', filename: 'x.mp3' });
  });

  test('picker with audio', async () => {
    mockJson({
      status: 'picker', audio: 'https://t/audio', audioFilename: 'slide-audio.mp3',
      picker: [{ type: 'photo', url: 'https://t/p1' }],
    });
    assert.deepEqual(await resolveMedia(src, cfg, {}), { downloadUrl: 'https://t/audio', filename: 'slide-audio.mp3' });
  });

  test('helper error: context.detail becomes BackendError.reason (<=200 chars), code stays in detail', async () => {
    mockJson({ status: 'error', error: { code: 'error.helper.download', context: { detail: "Sign in to confirm you're not a bot" } } }, { status: 502 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) =>
      e instanceof BackendError && e.code === 'backend' && e.detail === 'error.helper.download' && e.reason === "Sign in to confirm you're not a bot");
    mockJson({ status: 'error', error: { code: 'error.helper.ytdlp.missing', context: { detail: 'x'.repeat(500) } } }, { status: 503 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e.detail === 'error.helper.ytdlp.missing' && e.reason.length === 200);
    // non-helper codes never get a reason
    mockJson({ status: 'error', error: { code: 'error.api.content.video.unavailable', context: { detail: 'nope' } } }, { status: 400 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e.code === 'backend' && e.reason === undefined);
  });

  test('picker without audio -> BackendError picker', async () => {
    mockJson({ status: 'picker', picker: [{ type: 'video', url: 'https://t/v1' }] });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e instanceof BackendError && e.code === 'picker');
  });

  test('local-processing audio uses tunnel[0]', async () => {
    mockJson({
      status: 'local-processing', type: 'audio', service: 'youtube',
      tunnel: ['https://t/a'], output: { type: 'audio/mpeg', filename: 'out.mp3' },
    });
    assert.deepEqual(await resolveMedia(src, cfg, {}), { downloadUrl: 'https://t/a', filename: 'out.mp3' });
  });

  test('local-processing non-audio -> backend', async () => {
    mockJson({ status: 'local-processing', type: 'merge', tunnel: ['https://t/a', 'https://t/b'], output: { filename: 'v.mp4' } });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e instanceof BackendError && e.code === 'backend');
  });

  for (const code of ['error.api.auth.key.missing', 'error.api.auth.jwt.invalid', 'api.auth.key.invalid']) {
    test(`error ${code} -> backend-auth`, async () => {
      mockJson({ status: 'error', error: { code } }, { status: 401 });
      await assert.rejects(resolveMedia(src, cfg, {}), (e) => e instanceof BackendError && e.code === 'backend-auth' && e.detail === code);
    });
  }

  test('other error -> backend with detail', async () => {
    mockJson({ status: 'error', error: { code: 'error.api.content.video.unavailable' } }, { status: 400 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e instanceof BackendError && e.code === 'backend' && e.detail === 'error.api.content.video.unavailable');
  });

  test('network failure -> backend', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e instanceof BackendError && e.code === 'backend');
  });

  test('non-JSON 401 -> backend-auth; non-JSON 500 -> backend', async () => {
    globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e.code === 'backend-auth');
    globalThis.fetch = async () => new Response('oops', { status: 500 });
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e.code === 'backend');
  });

  test('AbortError is rethrown unchanged', async () => {
    globalThis.fetch = async () => { throw new DOMException('aborted', 'AbortError'); };
    await assert.rejects(resolveMedia(src, cfg, {}), (e) => e.name === 'AbortError');
  });

  test('invalid backend URL -> backend', async () => {
    await assert.rejects(resolveMedia(src, { url: 'ftp://x', apiKey: '' }, {}), (e) => e instanceof BackendError && e.code === 'backend');
    await assert.rejects(resolveMedia(src, { url: '', apiKey: '' }, {}), (e) => e instanceof BackendError);
  });
});
