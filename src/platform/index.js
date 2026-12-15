// Platform adapter selection. The adapters are loaded with dynamic imports so the
// ones that are not used stay out of the main chunk. Import-safe in Node.
//
// Platform interface: see docs/PHASE2-PLAN.md section 6 ("Interfaces fixed now").

// Pure and testable. `search` is location.search (with or without the leading '?').
// `capacitor` is window.Capacitor (or undefined).
// Priority: ?platform=mock -> 'mock' (only when `allowMock`: dev build or ?debug=1; production ignores it);
// native Capacitor -> 'android'; else 'web'.
export function pickPlatformKind({ search = '', capacitor, allowMock = false } = {}) {
  let wanted = null;
  try {
    wanted = new URLSearchParams(String(search ?? '')).get('platform');
  } catch { /* ignore a malformed query */ }
  if (wanted === 'mock' && allowMock) return 'mock';
  let native = false;
  try {
    native = !!capacitor?.isNativePlatform?.();
  } catch { /* ignore */ }
  return native ? 'android' : 'web';
}

let cached = null;

export function getPlatform() {
  if (!cached) {
    cached = loadPlatform().catch((err) => {
      cached = null; // allow a retry after a failed chunk load
      throw err;
    });
  }
  return cached;
}

async function loadPlatform() {
  const hasWindow = typeof window !== 'undefined';
  const search = hasWindow ? window.location?.search ?? '' : '';
  let debug = false;
  try {
    debug = !!new URLSearchParams(search).get('debug');
  } catch { /* ignore */ }
  const kind = pickPlatformKind({
    search,
    capacitor: hasWindow ? window.Capacitor : undefined,
    allowMock: !!import.meta.env?.DEV || debug,
  });
  if (kind === 'mock') return (await import('./mock.js')).createMockPlatform();
  if (kind === 'android') return (await import('./android.js')).createAndroidPlatform();
  return (await import('./web.js')).createWebPlatform();
}
