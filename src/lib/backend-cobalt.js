// Client for a user-configured cobalt instance (https://github.com/imputnet/cobalt).
// Import-safe in Node: localStorage is guarded, with an in-memory fallback.

import { loopbackInit } from './helper.js';

const STORAGE_KEY = 'ytc.backend';

export class BackendError extends Error {
  /** @param {'backend'|'backend-auth'|'picker'} code */
  constructor(code, detail, reason) {
    super(`BackendError: ${code}${detail ? ` (${detail})` : ''}`);
    this.name = 'BackendError';
    this.code = code;
    this.detail = detail;
    if (reason) this.reason = reason; // human-readable cause from the helper (yt-dlp's message)
  }
}

let memoryValue = null;

function storageGet() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(STORAGE_KEY);
  } catch { /* storage blocked */ }
  return memoryValue;
}

function storageSet(value) {
  memoryValue = value;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, value);
  } catch { /* storage blocked: memory fallback only */ }
}

/**
 * Normalize a backend base URL: http(s) only, no query/hash, exactly one trailing slash.
 * @returns {string|null} normalized URL, '' for empty input, null when invalid.
 */
export function normalizeBackendUrl(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname) return null;
  url.search = '';
  url.hash = '';
  url.username = '';
  url.password = '';
  url.pathname = url.pathname.replace(/\/+$/, '') + '/';
  return url.href;
}

export function getBackendConfig() {
  let cfg = {};
  try {
    const raw = storageGet();
    if (raw) cfg = JSON.parse(raw) || {};
  } catch { /* corrupt value -> defaults */ }
  const url = normalizeBackendUrl(cfg.url);
  return {
    url: url || '',
    apiKey: typeof cfg.apiKey === 'string' ? cfg.apiKey : '',
  };
}

/** Persist config. Throws BackendError('backend','invalid-url') for a non-http(s) URL. */
export function setBackendConfig(cfg = {}) {
  const url = normalizeBackendUrl(cfg.url);
  if (url === null) throw new BackendError('backend', 'invalid-url');
  const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
  storageSet(JSON.stringify({ url, apiKey }));
  return { url, apiKey };
}

export function hasBackend() {
  return !!getBackendConfig().url;
}

/** GET {url}; never throws. @returns {{ok:boolean, version?:string, services?:string[], error?:string}} */
export async function checkBackend(cfg = getBackendConfig()) {
  const url = normalizeBackendUrl(cfg && cfg.url);
  if (!url) return { ok: false, error: 'invalid-url' };
  try {
    const res = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, ...loopbackInit(url) });
    if (!res.ok) return { ok: false, error: `http-${res.status}` };
    let data;
    try {
      data = await res.json();
    } catch {
      return { ok: false, error: 'not-cobalt' };
    }
    const info = data && data.cobalt;
    if (!info || typeof info !== 'object') return { ok: false, error: 'not-cobalt' };
    return {
      ok: true,
      version: info.version,
      services: Array.isArray(info.services) ? info.services : undefined,
    };
  } catch (err) {
    return { ok: false, error: err && err.name === 'AbortError' ? 'aborted' : 'network' };
  }
}

/**
 * Ask cobalt for a downloadable audio URL. Caller must fetch it immediately (tunnels expire).
 * @returns {Promise<{downloadUrl:string, filename:string}>}
 * @throws {BackendError} 'backend' | 'backend-auth' | 'picker' (aborts are rethrown as-is)
 */
export async function resolveMedia(sourceUrl, cfg = getBackendConfig(), { signal } = {}) {
  const base = normalizeBackendUrl(cfg && cfg.url);
  if (!base) throw new BackendError('backend', 'invalid-url');

  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const apiKey = cfg.apiKey && String(cfg.apiKey).trim();
  if (apiKey) headers.Authorization = `Api-Key ${apiKey}`;

  let res;
  try {
    res = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: String(sourceUrl),
        downloadMode: 'audio',
        audioFormat: 'best',
        alwaysProxy: true,
        filenameStyle: 'basic',
      }),
      signal,
      ...loopbackInit(base),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new BackendError('backend', 'network');
  }

  let data = null;
  try {
    data = await res.json();
  } catch { /* non-JSON body */ }

  if (!data || typeof data !== 'object' || typeof data.status !== 'string') {
    if (res.status === 401 || res.status === 403) throw new BackendError('backend-auth', `http-${res.status}`);
    throw new BackendError('backend', res.ok ? 'bad-response' : `http-${res.status}`);
  }

  switch (data.status) {
    case 'tunnel':
    case 'redirect':
      if (typeof data.url !== 'string' || !data.url) throw new BackendError('backend', 'bad-response');
      return { downloadUrl: data.url, filename: data.filename || 'audio' };
    case 'picker':
      if (typeof data.audio === 'string' && data.audio) {
        return { downloadUrl: data.audio, filename: data.audioFilename || 'audio' };
      }
      throw new BackendError('picker');
    case 'local-processing': {
      const first = Array.isArray(data.tunnel) ? data.tunnel[0] : null;
      if (data.type === 'audio' && typeof first === 'string' && first) {
        return { downloadUrl: first, filename: (data.output && data.output.filename) || 'audio' };
      }
      throw new BackendError('backend', 'local-processing');
    }
    case 'error': {
      const code = data.error && typeof data.error === 'object' ? data.error.code : data.error;
      const detail = typeof code === 'string' ? code : undefined;
      // Real instances emit "error.api.auth.*"; the docs abbreviate to "api.auth.*".
      if (detail && /^(error\.)?api\.auth/.test(detail)) throw new BackendError('backend-auth', detail);
      // The local helper puts yt-dlp's own message in error.context.detail.
      const ctx = data.error && typeof data.error === 'object' ? data.error.context : null;
      const reason =
        detail && detail.startsWith('error.helper.') && ctx && typeof ctx.detail === 'string' && ctx.detail.trim()
          ? ctx.detail.trim().slice(0, 200)
          : undefined;
      throw new BackendError('backend', detail, reason);
    }
    default:
      throw new BackendError('backend', `unknown-status:${data.status}`);
  }
}
