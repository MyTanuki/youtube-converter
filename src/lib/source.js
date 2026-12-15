// Source input handling: classify user input and fetch direct media URLs.
// Import-safe in Node (no DOM / storage access at module load).

import { loopbackInit } from './helper.js';

/**
 * Platforms that need a backend (cobalt) to resolve. A host matches when it is
 * exactly one of `hosts` or a subdomain of one (never a mere suffix match).
 */
export const PLATFORM_PATTERNS = [
  { service: 'youtube', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  { service: 'tiktok', hosts: ['tiktok.com'] },
  { service: 'facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
  { service: 'instagram', hosts: ['instagram.com'] },
  { service: 'twitter', hosts: ['twitter.com', 'x.com', 't.co'] },
  { service: 'soundcloud', hosts: ['soundcloud.com', 'on.soundcloud.com'] },
  { service: 'vimeo', hosts: ['vimeo.com'] },
  { service: 'bilibili', hosts: ['bilibili.com', 'b23.tv'] },
  { service: 'reddit', hosts: ['reddit.com', 'redd.it'] },
  { service: 'twitch', hosts: ['twitch.tv'] },
  { service: 'dailymotion', hosts: ['dailymotion.com', 'dai.ly'] },
  { service: 'pinterest', hosts: ['pinterest.com', 'pin.it'] },
  { service: 'tumblr', hosts: ['tumblr.com'] },
  { service: 'streamable', hosts: ['streamable.com'] },
];

export class SourceError extends Error {
  constructor(code, { status, detail, message } = {}) {
    super(message || `SourceError: ${code}`);
    this.name = 'SourceError';
    this.code = code;
    if (status !== undefined) this.status = status;
    if (detail !== undefined) this.detail = detail;
  }
}

function matchService(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  for (const p of PLATFORM_PATTERNS) {
    for (const h of p.hosts) {
      if (host === h || host.endsWith('.' + h)) return p.service;
    }
  }
  return null;
}

/** @returns {{kind:'platform'|'direct'|'invalid', service?:string, url?:URL}} */
export function classifyInput(input) {
  if (typeof input !== 'string') return { kind: 'invalid' };
  let str = input.trim();
  if (!str || /\s/.test(str)) return { kind: 'invalid' };
  // Allow pasting without a scheme ("youtu.be/abc"), but only for host-like text.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(str) && /^[^/?#:]+\.[a-z]{2,}([/?#:]|$)/i.test(str)) {
    str = 'https://' + str;
  }
  let url;
  try {
    url = new URL(str);
  } catch {
    return { kind: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { kind: 'invalid' };
  if (!url.hostname) return { kind: 'invalid' };
  const service = matchService(url.hostname);
  if (service) return { kind: 'platform', service, url };
  return { kind: 'direct', url };
}

function isAbort(err) {
  return !!err && (err.name === 'AbortError' || err.code === 20);
}

/**
 * Download a media URL into a Blob with streamed progress.
 * onProgress receives {loaded, total, ratio} (total/ratio null when unknown).
 * @throws {SourceError} codes: cors | http | not-media | aborted | generic
 */
export async function fetchMedia(url, { onProgress, signal } = {}) {
  let response;
  try {
    response = await fetch(String(url), { signal, ...loopbackInit(url) });
  } catch (err) {
    if (isAbort(err)) throw new SourceError('aborted');
    if (err instanceof TypeError) throw new SourceError('cors', { detail: err.message });
    throw new SourceError('generic', { detail: err && err.message });
  }

  if (!response.ok) throw new SourceError('http', { status: response.status });

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType === 'text/html' || contentType === 'application/xhtml+xml') {
    throw new SourceError('not-media', { detail: contentType });
  }

  const lenHeader = Number(response.headers.get('content-length'));
  const total = Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : null;
  const type = contentType || '';
  const report = (loaded) => {
    if (onProgress) onProgress({ loaded, total, ratio: total ? Math.min(1, loaded / total) : null });
  };

  try {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const blob = await response.blob();
      report(blob.size);
      return type && blob.type !== type ? new Blob([blob], { type }) : blob;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    report(0);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      report(loaded);
    }
    return new Blob(chunks, { type });
  } catch (err) {
    if (isAbort(err)) throw new SourceError('aborted');
    throw new SourceError('generic', { detail: err && err.message });
  }
}
