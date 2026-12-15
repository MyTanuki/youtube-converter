import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  HELPER_URL, HELPER_START_URL, loopbackInit, getLoopbackPermission, detectHelper, invalidateHelper, mapHelperError,
  startHelperViaProtocol, markHelperSeen, wasHelperSeen,
} from '../src/lib/helper.js';
import { checkBackend, resolveMedia } from '../src/lib/backend-cobalt.js';
import { fetchMedia } from '../src/lib/source.js';

const realFetch = globalThis.fetch;
const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const lsDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
}

/** Mock permissions.query: map name -> state string | Error. Records queried names. */
function mockPermissions(map) {
  const queried = [];
  setNavigator({
    permissions: {
      query: async ({ name }) => {
        queried.push(name);
        const v = map[name];
        if (v === undefined) throw new TypeError(`unknown permission ${name}`);
        if (v instanceof Error) throw v;
        return { state: v };
      },
    },
  });
  return queried;
}

const goodBody = { cobalt: { version: 'tonecut-helper-1' }, tonecut: { helper: 1, ytdlp: '2026.12.01', jsRuntime: 'node 24.1.0' } };
const jsonRes = (body, init) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

beforeEach(() => invalidateHelper());
afterEach(() => {
  globalThis.fetch = realFetch;
  if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
  else delete globalThis.navigator;
  if (lsDesc) Object.defineProperty(globalThis, 'localStorage', lsDesc);
  else delete globalThis.localStorage;
  invalidateHelper();
});

describe('loopbackInit', () => {
  it('returns targetAddressSpace for loopback hosts', () => {
    for (const u of ['http://127.0.0.1:9876/', 'http://localhost:9876/x', 'http://[::1]:9876/']) {
      assert.deepEqual(loopbackInit(u), { targetAddressSpace: 'loopback' }, u);
    }
  });
  it('returns {} for other hosts and bad input', () => {
    for (const u of ['https://api.cobalt.tools/', 'http://192.168.1.5/', 'http://localhost.evil.com/', 'not a url', '', undefined]) {
      assert.deepEqual(loopbackInit(u), {}, String(u));
    }
  });
});

describe('getLoopbackPermission', () => {
  it('uses loopback-network first and never queries local-network-access', async () => {
    const queried = mockPermissions({ 'loopback-network': 'granted', 'local-network': 'denied', 'local-network-access': 'denied' });
    assert.equal(await getLoopbackPermission(), 'granted');
    assert.deepEqual(queried, ['loopback-network']);
  });

  it('maps prompt and denied states', async () => {
    mockPermissions({ 'loopback-network': 'prompt' });
    assert.equal(await getLoopbackPermission(), 'prompt');
    mockPermissions({ 'loopback-network': 'denied' });
    assert.equal(await getLoopbackPermission(), 'denied');
  });

  it("falls back to local-network when loopback-network throws", async () => {
    const queried = mockPermissions({ 'local-network': 'prompt', 'local-network-access': 'granted' });
    assert.equal(await getLoopbackPermission(), 'prompt');
    assert.deepEqual(queried, ['loopback-network', 'local-network']);
  });

  it('returns unsupported when both queries error', async () => {
    const queried = mockPermissions({ 'loopback-network': new Error('x'), 'local-network': new Error('y') });
    assert.equal(await getLoopbackPermission(), 'unsupported');
    assert.ok(!queried.includes('local-network-access'));
  });

  it('returns unsupported for unknown states, missing permissions API or missing navigator', async () => {
    mockPermissions({ 'loopback-network': 'weird', 'local-network': 'weird' });
    assert.equal(await getLoopbackPermission(), 'unsupported');
    setNavigator({});
    assert.equal(await getLoopbackPermission(), 'unsupported');
    setNavigator(undefined);
    assert.equal(await getLoopbackPermission(), 'unsupported');
  });
});

describe('detectHelper', () => {
  it('succeeds, sending Accept and loopback init to HELPER_URL', async () => {
    let seen;
    globalThis.fetch = async (url, opts) => { seen = { url, opts }; return jsonRes(goodBody); };
    const r = await detectHelper();
    assert.deepEqual(r, { ok: true, cfg: { url: HELPER_URL, apiKey: '' }, ytdlp: '2026.12.01', jsRuntime: 'node 24.1.0' });
    assert.equal(seen.url, HELPER_URL);
    assert.equal(seen.opts.headers.Accept, 'application/json');
    assert.equal(seen.opts.targetAddressSpace, 'loopback');
    assert.ok(seen.opts.signal);
  });

  it('reports null ytdlp/jsRuntime when missing', async () => {
    globalThis.fetch = async () => jsonRes({ tonecut: { helper: 1, ytdlp: null, jsRuntime: null } });
    const r = await detectHelper();
    assert.equal(r.ok, true);
    assert.equal(r.ytdlp, null);
    assert.equal(r.jsRuntime, null);
  });

  it('fails (never throws) on network error, bad status, bad body or helper < 1', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.deepEqual(await detectHelper(), { ok: false });
    globalThis.fetch = async () => new Response('nope', { status: 500 });
    assert.deepEqual(await detectHelper(), { ok: false });
    globalThis.fetch = async () => new Response('<html>', { status: 200 });
    assert.deepEqual(await detectHelper(), { ok: false });
    globalThis.fetch = async () => jsonRes({ cobalt: { version: '11' } });
    assert.deepEqual(await detectHelper(), { ok: false });
    globalThis.fetch = async () => jsonRes({ tonecut: { helper: 0 } });
    assert.deepEqual(await detectHelper(), { ok: false });
  });

  it('times out via AbortController', async () => {
    globalThis.fetch = (_u, opts) => new Promise((_res, rej) => {
      opts.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
    const t0 = Date.now();
    assert.deepEqual(await detectHelper({ timeoutMs: 30 }), { ok: false });
    assert.ok(Date.now() - t0 < 1000);
  });

  it('aborts the probe immediately when the caller signal aborts', async () => {
    let fetchSignal;
    globalThis.fetch = (_u, opts) => new Promise((_res, rej) => {
      fetchSignal = opts.signal;
      opts.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
    const ac = new AbortController();
    const t0 = Date.now();
    const p = detectHelper({ timeoutMs: 60000, force: true, signal: ac.signal });
    setTimeout(() => ac.abort(), 20);
    assert.deepEqual(await p, { ok: false });
    assert.ok(Date.now() - t0 < 1000);
    assert.equal(fetchSignal.aborted, true);

    // an already-aborted signal never hits the network
    let calls = 0;
    globalThis.fetch = async () => { calls++; return jsonRes(goodBody); };
    assert.deepEqual(await detectHelper({ force: true, signal: ac.signal }), { ok: false });
    assert.equal(calls, 0);
  });

  it('caches positive results for the session', async () => {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return jsonRes(goodBody); };
    assert.equal((await detectHelper()).ok, true);
    assert.equal((await detectHelper()).ok, true);
    assert.equal(calls, 1);
  });

  it('does not cache negatives', async () => {
    let calls = 0;
    globalThis.fetch = async () => { calls++; throw new TypeError('down'); };
    assert.equal((await detectHelper()).ok, false);
    assert.equal((await detectHelper()).ok, false);
    assert.equal(calls, 2);
    globalThis.fetch = async () => { calls++; return jsonRes(goodBody); };
    assert.equal((await detectHelper()).ok, true);
    assert.equal(calls, 3);
  });

  it('invalidateHelper clears the cache; force bypasses it', async () => {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return jsonRes(goodBody); };
    await detectHelper();
    await detectHelper({ force: true });
    assert.equal(calls, 2);
    invalidateHelper();
    await detectHelper();
    assert.equal(calls, 3);
  });

  it('a failed forced probe does not wipe the working cache', async () => {
    globalThis.fetch = async () => jsonRes(goodBody);
    await detectHelper();
    globalThis.fetch = async () => { throw new TypeError('down'); };
    assert.equal((await detectHelper({ force: true })).ok, false);
    assert.equal((await detectHelper()).ok, true);
  });
});

describe('mapHelperError', () => {
  it('maps known helper codes', () => {
    assert.equal(mapHelperError('error.helper.ytdlp.missing'), 'helper-ytdlp');
    assert.equal(mapHelperError('error.helper.too_large'), 'too-large');
  });
  it('returns null otherwise', () => {
    for (const d of ['error.helper.download', 'error.api.auth.jwt.missing', '', undefined, null, 42]) {
      assert.equal(mapHelperError(d), null, String(d));
    }
  });
});

describe('loopback init is spread into network calls', () => {
  it('checkBackend / resolveMedia / fetchMedia add targetAddressSpace for loopback only', async () => {
    const seen = [];
    globalThis.fetch = async (url, opts) => {
      seen.push({ url: String(url), opts });
      if (opts && opts.method === 'POST') return jsonRes({ status: 'tunnel', url: 'http://127.0.0.1:9876/tunnel/abc', filename: 'a.m4a' });
      if (String(url).includes('/tunnel/')) return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mp4' } });
      return jsonRes(goodBody);
    };
    const cfg = { url: HELPER_URL, apiKey: '' };
    assert.equal((await checkBackend(cfg)).ok, true);
    const m = await resolveMedia('https://youtu.be/x', cfg);
    await fetchMedia(m.downloadUrl);
    assert.equal(seen.length, 3);
    for (const s of seen) assert.equal(s.opts.targetAddressSpace, 'loopback', s.url);

    seen.length = 0;
    const remote = { url: 'https://c.example.com/', apiKey: '' };
    await checkBackend(remote);
    await resolveMedia('https://youtu.be/x', remote).catch(() => {});
    await fetchMedia('https://cdn.example.com/a.mp3').catch(() => {});
    for (const s of seen) assert.ok(!('targetAddressSpace' in s.opts), s.url);
  });
});

// ---- starting the helper through the tonecut: link type -------------------------------------

function fakeDocument() {
  const frames = [];
  const doc = {
    body: { appendChild(el) { el.attached = true; frames.push(el); return el; } },
    createElement(tag) {
      return { tag, style: {}, attrs: {}, attached: false, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.attached = false; } };
    },
  };
  return { doc, frames };
}

function setLocalStorage(impl) {
  Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true, writable: true });
}
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, _m: m };
}

describe('startHelperViaProtocol', () => {
  const okResult = { ok: true, cfg: { url: HELPER_URL, apiKey: '' }, ytdlp: null, jsRuntime: null };

  it('uses the data-free tonecut:start link', () => {
    assert.equal(HELPER_START_URL, 'tonecut:start');
  });

  it('opens the link in a hidden iframe, polls until the helper answers, then removes the iframe', async () => {
    const { doc, frames } = fakeDocument();
    const calls = [];
    const detect = async (o) => { calls.push(o); return calls.length >= 3 ? okResult : { ok: false }; };
    const ac = new AbortController();
    const r = await startHelperViaProtocol({ signal: ac.signal, timeoutMs: 5000, intervalMs: 10, document: doc, detect });
    assert.deepEqual(r, okResult);
    assert.equal(calls.length, 3);
    for (const c of calls) {
      assert.equal(c.force, true);
      assert.equal(c.timeoutMs, 800);
      assert.equal(c.signal, ac.signal);
    }
    assert.equal(frames.length, 1);
    assert.equal(frames[0].tag, 'iframe');
    assert.equal(frames[0].src, 'tonecut:start');
    assert.equal(frames[0].attrs['aria-hidden'], 'true');
    assert.equal(frames[0].attached, false, 'iframe removed afterwards');
  });

  it('times out with {ok:false} and still removes the iframe', async () => {
    const { doc, frames } = fakeDocument();
    let n = 0;
    const t0 = Date.now();
    const r = await startHelperViaProtocol({ timeoutMs: 120, intervalMs: 20, document: doc, detect: async () => { n++; return { ok: false }; } });
    assert.deepEqual(r, { ok: false });
    assert.ok(n >= 2, 'polled several times');
    assert.ok(Date.now() - t0 < 2000);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].attached, false);
  });

  it('stops immediately when the signal aborts (no more polling, iframe removed)', async () => {
    const { doc, frames } = fakeDocument();
    const ac = new AbortController();
    let n = 0;
    const p = startHelperViaProtocol({ signal: ac.signal, timeoutMs: 60000, intervalMs: 10000, document: doc, detect: async () => { n++; return { ok: false }; } });
    setTimeout(() => ac.abort(), 30);
    const t0 = Date.now();
    const r = await p;
    assert.equal(r.ok, false);
    assert.equal(r.aborted, true);
    assert.ok(Date.now() - t0 < 1000, 'did not wait for the poll interval');
    assert.equal(n, 0);
    assert.equal(frames[0].attached, false);
  });

  it('does nothing when the signal is already aborted', async () => {
    const { doc, frames } = fakeDocument();
    const ac = new AbortController();
    ac.abort();
    const r = await startHelperViaProtocol({ signal: ac.signal, document: doc, detect: async () => okResult });
    assert.equal(r.ok, false);
    assert.equal(frames.length, 0);
  });

  it('still polls when there is no document (e.g. an old embedder)', async () => {
    const r = await startHelperViaProtocol({ timeoutMs: 500, intervalMs: 5, document: null, detect: async () => okResult });
    assert.equal(r.ok, true);
  });

  it('does not touch fetch itself: the real detectHelper is the default poller', async () => {
    const { doc } = fakeDocument();
    let calls = 0;
    globalThis.fetch = async () => { calls++; return calls < 2 ? new Response('x', { status: 500 }) : jsonRes(goodBody); };
    const r = await startHelperViaProtocol({ timeoutMs: 3000, intervalMs: 10, document: doc });
    assert.equal(r.ok, true);
    assert.equal(calls, 2);
  });
});

describe('helperSeen flag', () => {
  it('is false by default, set by markHelperSeen, stored under tonecut.helperSeen', () => {
    const ls = memoryStorage();
    setLocalStorage(ls);
    assert.equal(wasHelperSeen(), false);
    markHelperSeen();
    assert.equal(wasHelperSeen(), true);
    assert.equal(ls._m.get('tonecut.helperSeen'), '1');
  });

  it('detectHelper marks it on success only', async () => {
    setLocalStorage(memoryStorage());
    globalThis.fetch = async () => { throw new TypeError('down'); };
    assert.equal((await detectHelper()).ok, false);
    assert.equal(wasHelperSeen(), false);
    globalThis.fetch = async () => jsonRes(goodBody);
    assert.equal((await detectHelper()).ok, true);
    assert.equal(wasHelperSeen(), true);
  });

  it('never throws when storage is blocked or missing', async () => {
    setLocalStorage({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    assert.equal(wasHelperSeen(), false);
    assert.doesNotThrow(() => markHelperSeen());
    globalThis.fetch = async () => jsonRes(goodBody);
    assert.equal((await detectHelper()).ok, true);
    setLocalStorage(undefined);
    assert.equal(wasHelperSeen(), false);
    assert.doesNotThrow(() => markHelperSeen());
  });
});
