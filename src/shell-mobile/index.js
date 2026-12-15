// ToneCut mobile shell (data-shell = app | mobile): one task per screen, icons instead of menus.
// Screens are derived from the store (see router.js); nothing here adds store fields.
//
//   mount({ controller: { store, actions }, platform }) -> { destroy() }
import '../styles/shell-mobile.css';
import { setLang } from '../i18n.js';
import { attachTooltip, detachTooltip, hideTooltip, isTooltipVisible } from '../ui/tooltip.js';
import { showToast } from '../ui/toast.js';
import { extractFirstUrl } from '../controller.js';
import { createEdit } from './edit.js';
import { createHome } from './home.js';
import { createResult } from './result.js';
import { createSheets } from './sheet.js';
import { openSettingsSheet } from './settings-sheet.js';
import { h, iconButton, relabel, setText, t } from './dom.js';
import { backAction, historyDepth, historyPlan, instanceKey, screenFor } from './router.js';

const THEME_KEY = 'ytc.theme';
const COLOR_LIGHT = '#F6F6FB';
const COLOR_DARK = '#0E0F14';
const ORDER = { home: 0, edit: 1, result: 2 };

const LOGO = `<svg class="m-logo" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
<rect width="32" height="32" rx="9" fill="var(--primary)"/>
<g stroke="var(--on-primary)" stroke-width="2.4" stroke-linecap="round"><path d="M8 13v6"/><path d="M12.5 9v14"/><path d="M17 12v8"/><path d="M21.5 7v18" stroke="var(--accent)"/></g>
<path d="M25 13v6" stroke="var(--on-primary)" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;

function applyThemeAttr(theme) {
  const ds = document.documentElement.dataset;
  if (theme === 'light' || theme === 'dark') ds.theme = theme;
  else delete ds.theme;
}

/** Keep the browser / status bar colour in step with the chosen theme (index.html has two metas). */
function syncThemeColor(theme) {
  const light = document.getElementById('meta-theme-light');
  const dark = document.getElementById('meta-theme-dark');
  if (!light || !dark) return;
  light.setAttribute('content', theme === 'dark' ? COLOR_DARK : COLOR_LIGHT);
  dark.setAttribute('content', theme === 'light' ? COLOR_LIGHT : COLOR_DARK);
}

export function mount({ controller, platform }) {
  const { store, actions } = controller;
  const shell = document.documentElement.dataset.shell === 'app' ? 'app' : 'mobile';
  const native = shell === 'app' || (platform && platform.kind !== 'web');
  const plat = platform || { kind: 'web' };

  const root = document.getElementById('shell-mobile') || document.body.appendChild(h('div', { id: 'shell-mobile' }));
  root.className = 'shell-mobile';
  root.textContent = '';
  root.hidden = false;

  const ctx = {
    store,
    actions,
    platform: plat,
    shell,
    native,
    lastUrl: '',
    lastKind: '', // 'url' | 'file': what the user last started (Retry / refill follow it)
    sheets: null,
    toast: (msg, opts) => showToast(msg, opts),
    editAgain: () => {
      ui.editAgain = true;
      sync(store.get());
    },
    setTheme(theme) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        /* storage unavailable */
      }
      applyThemeAttr(theme);
      syncThemeColor(theme);
      store.set({ theme });
    },
    setLang(code) {
      if (store.get().lang === code) return;
      setLang(code);
      store.set({ lang: code });
    },
  };
  const ui = { editAgain: false };

  // ---------------------------------------------------------------- app bar
  const backBtn = iconButton({ icon: 'arrow-left', label: 'm.back', cls: 'm-bar__back', onClick: () => back() });
  backBtn.hidden = true;
  const logo = h('span', { class: 'm-bar__logo', html: LOGO });
  const title = h('h1', { class: 'm-title' });
  const gear = iconButton({ icon: 'settings', label: 'nav.settings', cls: 'm-bar__gear', onClick: () => openSettings() });
  const bar = h(
    'header',
    { class: 'm-bar' },
    h('div', { class: 'm-bar__inner' }, h('div', { class: 'm-bar__left' }, backBtn, logo), title, gear),
  );

  const screens = h('main', { class: 'm-screens', id: 'm-main' });
  root.append(bar, screens);

  const sheets = createSheets(root, {
    store,
    onChange: () => syncHistory(),
  });
  ctx.sheets = sheets;

  function openSettings() {
    openSettingsSheet(ctx);
  }

  // ---------------------------------------------------------------- screens
  let key = null; // 'home' | 'edit' | 'result' (instance currently mounted)
  let screen = 'home';
  let inst = null;

  function create(k) {
    if (k === 'edit') return createEdit(ctx);
    if (k === 'result') return createResult(ctx);
    return createHome(ctx);
  }

  function swap(nextKey, s) {
    const prevKey = key;
    const hadFocus = inst && inst.el.contains(document.activeElement);
    if (inst) {
      inst.destroy();
      inst.el.remove();
    }
    inst = create(nextKey);
    key = nextKey;
    const dir = prevKey == null ? 'none' : ORDER[nextKey] >= ORDER[prevKey] ? 'fwd' : 'back';
    inst.el.classList.add(`m-enter--${dir}`);
    inst.el.setAttribute('tabindex', '-1');
    screens.append(inst.el);
    inst.update(s, screen);
    window.scrollTo(0, 0);
    if (prevKey != null && (hadFocus || document.activeElement === document.body)) {
      inst.el.focus({ preventScroll: true });
    }
  }

  function paintBar(s) {
    const home = screen === 'home' || screen === 'loading';
    backBtn.hidden = home;
    logo.hidden = !home;
    let text = 'ToneCut';
    if (screen === 'edit') text = (s.source && s.source.name) || 'ToneCut';
    else if (screen === 'result') text = t('m.result.title');
    setText(title, text);
    title.title = screen === 'edit' ? text : '';
  }

  function sync(s) {
    if (s.status !== 'done') ui.editAgain = false;
    const next = screenFor(s, ui);
    const nextKey = instanceKey(next);
    screen = next;
    if (nextKey !== key) swap(nextKey, s);
    else inst.update(s, next);
    paintBar(s);
    syncHistory();
  }

  const unsubscribe = store.subscribe((s) => sync(s));

  // ---------------------------------------------------------------- back (hardware, bar arrow, browser history)
  function back() {
    const s = store.get();
    const act = backAction({ sheetOpen: sheets.isOpen(), tooltipOpen: isTooltipVisible(), state: s, screen, ui });
    switch (act) {
      case 'close-sheet':
        sheets.closeTop();
        break;
      case 'hide-tooltip':
        hideTooltip();
        break;
      case 'cancel':
        actions.cancel();
        break;
      case 'result-to-edit':
        ui.editAgain = true;
        sync(store.get());
        break;
      case 'edit-to-home':
        ui.editAgain = false;
        actions.reset();
        break;
      default:
        if (typeof plat.minimize === 'function') plat.minimize();
    }
    return act;
  }

  const offBack = typeof plat.onBack === 'function' ? plat.onBack(() => back()) : null;

  // History: only the web phone shell keeps entries, so the browser back gesture follows backAction().
  // The real depth is read from history.state (never counted), the work is deferred to a microtask so the
  // transient states of one action (idle -> fetching in the same task) are skipped, and nothing is changed
  // while our own history.go() is still on its way: its popstate re-runs the sync.
  const useHistory = shell === 'mobile';
  let popping = false;
  let syncQueued = false;
  if (useHistory) {
    try {
      history.replaceState({ tonecut: 0 }, ''); // a reload keeps the old state object: start from 0
    } catch {
      /* ignore */
    }
  }
  function applyHistory() {
    const want = historyDepth(screen, sheets.isOpen());
    const plan = historyPlan({ state: history.state, want, popping });
    if (plan.op === 'push') {
      const have = want - plan.count;
      for (let i = 0; i < plan.count; i++) history.pushState({ tonecut: have + i + 1 }, '');
    } else if (plan.op === 'pop') {
      popping = true;
      history.go(-plan.count);
    }
  }
  function syncHistory() {
    if (!useHistory || syncQueued) return;
    syncQueued = true;
    queueMicrotask(() => {
      syncQueued = false;
      applyHistory();
    });
  }
  const onPop = () => {
    if (popping) {
      popping = false; // our own history.go() landed
      applyHistory();
      return;
    }
    back(); // the browser already stepped back one entry
    applyHistory(); // e.g. a cancelled job stays on Edit: put the entry back
  };
  if (useHistory) window.addEventListener('popstate', onPop);

  // ---------------------------------------------------------------- misc listeners
  const onLang = () => {
    relabel(bar);
    paintBar(store.get());
    if (inst) inst.relabel();
    sheets.relabel();
  };
  window.addEventListener('langchange', onLang);

  // A file dropped anywhere the Home screen does not take it (Edit, Result, sheets, bars) must never make the
  // browser navigate to / open it. Home's own drop handler loads the file and runs first (it is deeper).
  const hasFiles = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const onDragGuard = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.type === 'dragover' && screen !== 'home') e.dataTransfer.dropEffect = 'none'; // show "not here"
  };
  document.addEventListener('dragover', onDragGuard);
  document.addEventListener('drop', onDragGuard);

  const onOpenSettings = () => openSettings();
  window.addEventListener('tonecut:open-settings', onOpenSettings);

  const onKey = (e) => {
    if (e.key === 'Escape' && !sheets.isOpen() && screen === 'loading' && !e.defaultPrevented) actions.cancel();
  };
  document.addEventListener('keydown', onKey);

  // remember a shared link so Retry / "Update engine" can run it again
  const offShare =
    typeof plat.onShareReceived === 'function'
      ? plat.onShareReceived((p) => {
          if (p && p.kind === 'url') {
            ctx.lastUrl = extractFirstUrl(String(p.text ?? '')) || '';
            ctx.lastKind = 'url';
            if (ctx.setLinkField) ctx.setLinkField(ctx.lastUrl);
          } else if (p && p.kind === 'file') {
            ctx.lastKind = 'file';
            if (ctx.setLinkField) ctx.setLinkField('');
          }
        })
      : null;

  const stopTheme = store.subscribe((s, prev) => {
    if (!prev || s.theme !== prev.theme) syncThemeColor(s.theme);
  });
  syncThemeColor(store.get().theme);

  attachTooltip(document);

  // first paint
  const first = store.get();
  screen = screenFor(first, ui);
  swap(instanceKey(screen), first);
  paintBar(first);

  return {
    destroy() {
      unsubscribe();
      stopTheme();
      if (offBack) offBack();
      if (offShare) offShare();
      window.removeEventListener('langchange', onLang);
      window.removeEventListener('tonecut:open-settings', onOpenSettings);
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('dragover', onDragGuard);
      document.removeEventListener('drop', onDragGuard);
      document.removeEventListener('keydown', onKey);
      sheets.destroy();
      if (inst) inst.destroy();
      detachTooltip();
      root.textContent = '';
      root.hidden = true;
    },
  };
}
