// Client for the local ToneCut helper (helper/tonecut-helper.mjs) — see docs/HELPER-SPEC.md.
// Import-safe in Node: navigator / window are never touched at module load.

export const HELPER_URL = 'http://127.0.0.1:9876/';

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
