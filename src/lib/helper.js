// Client for the local ToneCut helper (helper/tonecut-helper.mjs) — see docs/HELPER-SPEC.md.
// Import-safe in Node: navigator / window are never touched at module load.

export const HELPER_URL = 'http://127.0.0.1:9876/';
// Custom link type registered once by ToneCut-Helper.cmd (HKCU). It carries no data: the launcher
// ignores the link and only starts the helper.
export const HELPER_START_URL = 'tonecut:start';

const SEEN_KEY = 'tonecut.helperSeen';

/** Remember that this browser has reached a helper before (storage may be blocked). */
export function markHelperSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch { /* storage blocked or unavailable */ }
}

/** True once a helper has answered in this browser. */
export function wasHelperSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Extra fetch() options for loopback URLs (Chrome Local Network Access).
 * Harmless where `targetAddressSpace` is unsupported.
 * @returns {{targetAddressSpace?: 'loopback'}}
 */
export function loopbackInit(url) {
  let host;
  try {
    host = new URL(String(url)).hostname.toLowerCase();
  } catch {
    return {};
  }
  return LOOPBACK_HOSTS.has(host) ? { targetAddressSpace: 'loopback' } : {};
}

const PERMISSION_STATES = new Set(['granted', 'prompt', 'denied']);

/**
 * Browser permission for reaching loopback. Queries 'loopback-network' first, then
 * 'local-network'; NEVER 'local-network-access' (can crash old renderers).
 * @returns {Promise<'granted'|'prompt'|'denied'|'unsupported'>}
 */
export async function getLoopbackPermission() {
  const perms = typeof navigator !== 'undefined' && navigator ? navigator.permissions : null;
  if (!perms || typeof perms.query !== 'function') return 'unsupported';
  for (const name of ['loopback-network', 'local-network']) {
    try {
      const status = await perms.query({ name });
      if (status && PERMISSION_STATES.has(status.state)) return status.state;
    } catch { /* name unknown to this browser -> try next */ }
  }
  return 'unsupported';
}

let cached = null;

/** Forget the cached positive probe (call after a network failure). */
export function invalidateHelper() {
  cached = null;
}

/**
 * Probe the local helper. Never throws. Positive results are cached for the session;
 * negatives are not.
 * @param {{timeoutMs?: number, force?: boolean, signal?: AbortSignal}} [opts] force bypasses the cache; signal aborts the probe.
 * @returns {Promise<{ok:true, cfg:{url:string, apiKey:string}, ytdlp:string|null, jsRuntime:string|null}|{ok:false}>}
 */
export async function detectHelper({ timeoutMs = 1500, force = false, signal } = {}) {
  if (!force && cached) return { ...cached, cfg: { ...cached.cfg } };
  if (signal && signal.aborted) return { ok: false };

  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  const onAbort = () => { if (ac) ac.abort(); };
  if (signal && ac) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(HELPER_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...loopbackInit(HELPER_URL),
      ...(ac ? { signal: ac.signal } : {}),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    const info = data && data.tonecut;
    if (!info || typeof info !== 'object' || !(Number(info.helper) >= 1)) return { ok: false };
    markHelperSeen();
    cached = {
      ok: true,
      cfg: { url: HELPER_URL, apiKey: '' },
      ytdlp: typeof info.ytdlp === 'string' ? info.ytdlp : null,
      jsRuntime: typeof info.jsRuntime === 'string' ? info.jsRuntime : null,
    };
    return { ...cached, cfg: { ...cached.cfg } };
  } catch {
    return { ok: false };
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Map a helper error code (BackendError.detail) to an app ErrorCode.
 * @returns {'helper-ytdlp'|'too-large'|null}
 */
export function mapHelperError(detail) {
  if (detail === 'error.helper.ytdlp.missing') return 'helper-ytdlp';
  if (detail === 'error.helper.too_large') return 'too-large';
  return null;
}

/**
 * Ask the browser to launch the helper through the "tonecut:" link type (needs the one-time setup
 * done by ToneCut-Helper.cmd), then poll until the helper answers. The link is opened in a hidden
 * iframe that is removed afterwards; the page itself never navigates.
 * @param {{signal?: AbortSignal, timeoutMs?: number, intervalMs?: number, document?: Document, detect?: Function}} [opts]
 *   document / detect are injection points for tests.
 * @returns {Promise<{ok:true, cfg:{url:string, apiKey:string}, ytdlp:string|null, jsRuntime:string|null}|{ok:false, aborted?:true}>}
 */
export async function startHelperViaProtocol({
  signal,
  timeoutMs = 20000,
  intervalMs = 700,
  document: doc = typeof document !== 'undefined' ? document : undefined,
  detect = detectHelper,
} = {}) {
  if (signal && signal.aborted) return { ok: false, aborted: true };

  let frame = null;
  try {
    if (doc && typeof doc.createElement === 'function' && doc.body) {
      frame = doc.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('title', '');
      frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;';
      frame.src = HELPER_START_URL;
      doc.body.appendChild(frame);
    }
  } catch {
    frame = null; // could not even try to launch: keep polling in case the user starts it by hand
  }

  const deadline = Date.now() + timeoutMs;
  let wake = null;
  const onAbort = () => { if (wake) wake(); };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  // Sleep that ends early when the signal aborts.
  const nap = (ms) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => { clearTimeout(timer); resolve(); };
  });

  try {
    while (!(signal && signal.aborted)) {
      await nap(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
      if (signal && signal.aborted) break;
      const res = await detect({ force: true, timeoutMs: 800, signal });
      if (res && res.ok) return res;
      if (signal && signal.aborted) break;
      if (Date.now() >= deadline) return { ok: false };
    }
    return { ok: false, aborted: true };
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    try {
      if (frame && typeof frame.remove === 'function') frame.remove();
      else if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
    } catch { /* already gone */ }
  }
}
