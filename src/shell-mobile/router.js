// Mobile shell router: PURE functions only (no DOM), so they run in Node tests.
// Screens are derived from the store (no new store fields), see docs/PHASE2-PLAN.md 3.3 and 3.8.
//
//   status idle | error(where=source)                      -> 'home'
//   fetching | decoding                                    -> 'loading'  (overlay on Home)
//   ready | loading-engine | converting | error(export...) -> 'edit'
//   done (+ result)                                        -> 'result'
//
// `ui.editAgain` is the one piece of view-only state kept by the shell (not the store): "Edit again"
// on Result shows Edit while the finished result still exists.

const RUNNING = new Set(['fetching', 'decoding', 'loading-engine', 'converting']);

/** @returns {'home'|'loading'|'edit'|'result'} */
export function screenFor(state, ui = {}) {
  const s = state || {};
  switch (s.status) {
    case 'fetching':
    case 'decoding':
      return 'loading';
    case 'ready':
    case 'loading-engine':
    case 'converting':
      return s.media ? 'edit' : 'home';
    case 'done':
      if (!s.result || !s.media) return s.media ? 'edit' : 'home';
      return ui.editAgain ? 'edit' : 'result';
    case 'error':
      // a failed load goes back to the empty state; a failed export stays on Edit
      return s.media && s.error && s.error.where !== 'source' ? 'edit' : 'home';
    default:
      return 'home';
  }
}

/** Screens that share one mounted instance: the loading overlay sits on top of Home. */
export function instanceKey(screen) {
  return screen === 'loading' ? 'home' : screen;
}

/** True while a fetch / decode / engine load / convert job is running. */
export function isRunning(state) {
  return !!state && RUNNING.has(state.status);
}

/**
 * Back-button order (first match wins):
 *   1. a sheet or tooltip is open     -> close it
 *   2. a job is running               -> cancel it
 *   3. Result                         -> back to Edit (source and settings are kept)
 *   4. Edit                           -> Home with reset()
 *   5. Home                           -> minimize the app (never exit)
 * @param {{sheetOpen?:boolean, tooltipOpen?:boolean, state:object, screen?:string, ui?:object}} ctx
 * @returns {'close-sheet'|'hide-tooltip'|'cancel'|'result-to-edit'|'edit-to-home'|'minimize'}
 */
export function backAction(ctx = {}) {
  if (ctx.sheetOpen) return 'close-sheet';
  if (ctx.tooltipOpen) return 'hide-tooltip';
  if (isRunning(ctx.state)) return 'cancel';
  const screen = ctx.screen || screenFor(ctx.state, ctx.ui);
  if (screen === 'result') return 'result-to-edit';
  if (screen === 'edit') return 'edit-to-home';
  return 'minimize';
}

/**
 * How many history entries the web shell keeps for a screen (+1 while a sheet is open), so the
 * browser back gesture walks the same path as backAction().
 */
export function historyDepth(screen, sheetOpen = false) {
  const base = screen === 'result' ? 2 : screen === 'home' ? 0 : 1;
  return base + (sheetOpen ? 1 : 0);
}

/** Depth the browser itself says we are at (history.state = {tonecut: n}); anything else is 0. */
export function depthFromHistoryState(state) {
  const n = state && typeof state === 'object' ? Number(state.tonecut) : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * What the web shell should do to its history right now. The real depth comes from history.state, never from
 * a counter, and nothing happens while our own history.go() is still on its way (the popstate re-runs this).
 * -> { op: 'push' | 'pop' | 'none' | 'wait', count }
 */
export function historyPlan({ state, want, popping = false }) {
  if (popping) return { op: 'wait', count: 0 };
  return historyStep(depthFromHistoryState(state), want);
}

/** Which of 'push' | 'pop' | 'none' (and by how many entries) brings history from `have` to `want`. */
export function historyStep(have, want) {
  if (want > have) return { op: 'push', count: want - have };
  if (want < have) return { op: 'pop', count: have - want };
  return { op: 'none', count: 0 };
}

// ---------------------------------------------------------------- error presentation (pure)
// state.error.code -> what the screens show: short message key, optional full-text key, ONE action.
// action: 'retry' | 'paste-again' | 'choose-file' | 'update-engine' | 'open-settings' | 'shorter' | 'get-app'
const ERR = {
  'unsupported-url': { msg: 'm.error.unsupportedUrl', action: 'paste-again' },
  'no-backend': { msg: 'm.error.noBackend', action: 'choose-file', card: true },
  'app-ytdlp': { msg: 'm.error.appYtdlp', full: 'errors.appYtdlp', action: 'retry', appAction: 'update-engine' },
  'app-offline': { msg: 'm.error.appOffline', full: 'errors.appOffline', action: 'retry' },
  // another native download still runs: a plain retry (never "update engine")
  'app-busy': { msg: 'm.error.appBusy', full: 'errors.appBusy', action: 'retry' },
  decode: { msg: 'm.error.decode', full: 'errors.decode', action: 'choose-file' },
  memory: { msg: 'm.error.memory', full: 'errors.memory', appFull: 'errors.memoryApp', action: 'shorter' },
  'too-large': { msg: 'm.error.tooLarge', full: 'errors.tooLarge', action: 'choose-file' },
  engine: { msg: 'm.error.engine', full: 'errors.engine', action: 'retry' },
  'save-denied': { msg: 'm.error.permission', full: 'errors.saveDenied', action: 'retry' },
  'write-settings-denied': { msg: 'm.error.permission', full: 'errors.writeSettingsDenied', action: 'open-settings' },
  // phase-1 texts: the full sentence is already short enough, the action is "open a file instead"
  cors: { msg: 'errors.cors', action: 'choose-file' },
  http: { msg: 'errors.http', action: 'choose-file' },
  'not-media': { msg: 'errors.notMedia', action: 'choose-file' },
  // helper / cobalt codes only reach phone-width web users who configured them
  backend: { msg: 'm.error.generic', full: 'errors.backend', action: 'choose-file' },
  'backend-auth': { msg: 'm.error.generic', full: 'errors.backendAuth', action: 'choose-file' },
  'helper-ytdlp': { msg: 'm.error.generic', full: 'errors.helperYtdlp', action: 'choose-file' },
  'helper-blocked': { msg: 'm.error.generic', full: 'errors.helperBlocked', action: 'choose-file' },
  'helper-notfound': { msg: 'm.error.noBackend', full: 'errors.helperNotFound', action: 'choose-file', card: true },
  picker: { msg: 'm.error.generic', full: 'errors.picker', action: 'choose-file' },
  generic: { msg: 'm.error.generic', full: 'errors.generic', appFull: 'errors.genericApp', action: 'retry' },
};

/**
 * @param {{code:string, where?:string, detail?:string}} error
 * @param {{app?:boolean, native?:boolean}} [opts] app: true inside the Android app with an engine (adds the
 *   engine-update action); native: any non-web shell (app wording instead of 'refresh the page'; defaults to app)
 * @returns {{code:string, msg:string, full:string|null, action:string, card:boolean, vars:object}}
 */
export function errorInfo(error, { app = false, native = app } = {}) {
  const code = error && error.code;
  const base = ERR[code] || ERR.generic;
  let action = base.action;
  if (app && base.appAction) action = base.appAction;
  // On export, "retry" is always the retry icon; load errors keep their own action.
  const where = error && error.where;
  if (where === 'export' && (action === 'choose-file' || action === 'paste-again')) action = 'retry';
  return {
    code: ERR[code] ? code : 'generic',
    msg: base.msg,
    full: (native && base.appFull) || base.full || null,
    action,
    card: !!base.card,
    vars: { status: error && error.detail != null ? error.detail : '', detail: error && error.detail != null ? error.detail : '' },
  };
}

// ---------------------------------------------------------------- link field (pure, shared by Home and the tests)
/** What submitting the link form means: a non-empty value loads it, an empty one pastes from the clipboard. */
export function submitIntent(raw) {
  const url = String(raw ?? '').trim();
  return url ? { type: 'load', url } : { type: 'paste' };
}

/**
 * The form's submit handler (Enter, the go arrow, the keyboard's Go key). The go arrow is a real
 * submit button, so a tap and Enter take exactly this path.
 * deps: { getValue, loadUrl, paste, remember? (url) }
 */
export function makeLinkSubmitHandler({ getValue, loadUrl, paste, remember }) {
  return (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const intent = submitIntent(getValue());
    if (intent.type === 'paste') {
      paste();
      return intent;
    }
    if (remember) remember(intent.url);
    loadUrl(intent.url);
    return intent;
  };
}

/**
 * Retry after a failed load: only a failed LINK is retried as a link. A failed file reopens the picker,
 * so a stale link never comes back. lastKind: 'url' | 'file' | '' (what the user last started).
 */
export function retryIntent({ lastKind, typed = '', lastUrl = '' }) {
  if (lastKind === 'file') return { type: 'file' };
  // the last link that was actually started (typed + submitted, or shared in) is what failed
  const url = (lastKind === 'url' && String(lastUrl || '').trim()) || String(typed || '').trim();
  return url ? { type: 'url', url } : { type: 'focus' };
}

/** Put the failed link back into the empty field (only when the failed load was a link). */
export function shouldRefillLink({ lastKind, typed = '', lastUrl = '' }) {
  return lastKind === 'url' && !String(typed).trim() && !!lastUrl;
}
