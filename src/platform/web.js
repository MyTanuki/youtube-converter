// Web adapter (kind 'web'): wraps what the browser can do on its own.
// Import-safe in Node: navigator/document are touched only inside methods.

import { saveBlob } from '../lib/download.js';

function unsupportedError(message) {
  return Object.assign(new Error(message), { code: 'unsupported' });
}

function noopUnsubscribe() {
  return () => {};
}

function makeProbeFile() {
  if (typeof File !== 'function') return null;
  try {
    return new File([''], 'probe.mp3', { type: 'audio/mpeg' });
  } catch {
    return null;
  }
}

export function createWebPlatform() {
  return {
    kind: 'web',
    canResolvePlatformUrls: false,

    async resolvePlatformUrl() {
      throw unsupportedError('Platform links are not resolved by the web adapter');
    },

    // Same behaviour as before: a normal browser download.
    async saveResult({ blob, filename }) {
      saveBlob(blob, filename);
      return {};
    },

    canShare() {
      if (typeof navigator === 'undefined') return false;
      if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
      const probe = makeProbeFile();
      if (!probe) return false;
      try {
        return !!navigator.canShare({ files: [probe] });
      } catch {
        return false;
      }
    },

    async shareResult({ blob, filename, mime }) {
      const file = new File([blob], filename, { type: mime || blob.type || 'audio/mpeg' });
      await navigator.share({ files: [file], title: filename });
    },

    canSetSound: false,
    async setAsSound() {
      return 'unsupported';
    },

    onShareReceived: noopUnsubscribe,
    onBack: noopUnsubscribe,
    minimize() {},

    async readClipboard() {
      try {
        const text = await navigator.clipboard.readText();
        return typeof text === 'string' && text ? text : null;
      } catch {
        return null;
      }
    },

    async engineInfo() {
      return {};
    },
  };
}
