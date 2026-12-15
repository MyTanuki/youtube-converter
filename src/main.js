// ToneCut bootstrap: picks the shell (desktop panels / mobile screens / Android app), builds the
// controller (store + actions live in ./controller.js) and mounts the UI. Also keeps the chrome
// (stepper, theme, language, document title) in sync with state.
import '@fontsource/ibm-plex-sans-thai/400.css';
import '@fontsource/ibm-plex-sans-thai/500.css';
import '@fontsource/ibm-plex-sans-thai/600.css';

import { version as APP_VERSION } from '../package.json';
import { initI18n, applyTranslations, t, getLang } from './i18n.js';
import { createController } from './controller.js';
import { getPlatform } from './platform/index.js';
import { transcode, loadEngine } from './lib/ffmpeg.js';
import { saveBlob } from './lib/download.js';
import { showToast } from './ui/toast.js';
import { mount as mountHeader } from './ui/header.js';
import { mount as mountSource } from './ui/source-panel.js';
import { mount as mountTrim } from './ui/trim-panel.js';
import { mount as mountFormat } from './ui/format-panel.js';
import { mount as mountExport } from './ui/export-panel.js';
import { mount as mountSettings, openSettings } from './ui/settings-dialog.js';

const THEME_KEY = 'ytc.theme';
const THEMES = ['system', 'light', 'dark'];
const STEPS = ['source', 'trim', 'format', 'export'];

// ------------------------------------------------------------------ small helpers
function readTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

function applyThemeAttr(theme) {
  const ds = document.documentElement.dataset;
  if (theme === 'light' || theme === 'dark') ds.theme = theme;
  else delete ds.theme; // 'system' = no attribute, prefers-color-scheme decides
}

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 'app' (Capacitor native) | 'mobile' (phone-width web) | 'desktop'. See docs/PHASE2-PLAN.md 3.2. */
function detectShell(params) {
  try {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return 'app';
  } catch {
    /* ignore */
  }
  const forced = params.get('shell');
  if (forced === 'app' || forced === 'mobile' || forced === 'desktop') return forced; // dev / test override
  if (typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches) return 'mobile';
  return 'desktop';
}

const isDesktopShell = () => document.documentElement.dataset.shell === 'desktop';

// The desktop dialog on desktop; the mobile shell listens for this event and opens its own settings sheet.
function openSettingsForShell() {
  if (isDesktopShell()) openSettings();
  else window.dispatchEvent(new CustomEvent('tonecut:open-settings'));
}

// ------------------------------------------------------------------ desktop navigation / chrome
function scrollToStep(step) {
  if (!isDesktopShell()) return;
  const el = document.getElementById(`panel-${step}`);
  if (!el) return;
  requestAnimationFrame(() => {
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
}

function focusSource() {
  if (!isDesktopShell()) return;
  const urlInput = document.querySelector('#panel-source #source-url');
  if (urlInput) urlInput.focus({ preventScroll: true });
}

const REVEAL_PANELS = ['panel-trim', 'panel-format', 'panel-export'];

/** One-shot fade/rise on the panels that just unlocked (CSS: .panel.is-revealing). */
function revealPanels() {
  for (const id of REVEAL_PANELS) {
    const panel = document.getElementById(id);
    if (!panel) continue;
    if (panel._revealTimer) clearTimeout(panel._revealTimer);
    panel.classList.remove('is-revealing');
    void panel.offsetWidth; // restart the animation if it was mid-run
    panel.classList.add('is-revealing');
    const done = () => {
      clearTimeout(panel._revealTimer);
      panel._revealTimer = 0;
      panel.classList.remove('is-revealing');
      panel.removeEventListener('animationend', onEnd);
    };
    const onEnd = (e) => {
      if (e.animationName === 'panel-reveal') done();
    };
    panel.addEventListener('animationend', onEnd);
    panel._revealTimer = setTimeout(done, 300); // fallback: reduced motion / no animation fires
  }
}

function createChromeSync(actions) {
  const stepperEl = document.getElementById('stepper');
  const stepperItems = stepperEl ? [...stepperEl.querySelectorAll('.stepper__item')] : [];
  const srStatusEl = document.getElementById('sr-status');
  let prevHasMedia = false;

  if (stepperEl) {
    stepperEl.addEventListener('click', (e) => {
      const link = e.target.closest && e.target.closest('.stepper__link');
      if (!link) return;
      e.preventDefault();
      if (link.getAttribute('aria-disabled') === 'true') return;
      actions.goToStep(link.dataset.step);
    });
  }

  return function syncChrome(s) {
    const hasMedia = !!s.media;
    if (stepperEl) stepperEl.hidden = !hasMedia;
    if (hasMedia !== prevHasMedia) {
      if (hasMedia) {
        revealPanels();
        if (srStatusEl) srStatusEl.textContent = t('steps.unlocked');
      } else if (srStatusEl) {
        srStatusEl.textContent = '';
      }
      prevHasMedia = hasMedia;
    }
    const cur = STEPS.indexOf(s.step);
    for (const item of stepperItems) {
      const step = item.dataset.step;
      const idx = STEPS.indexOf(step);
      const link = item.querySelector('.stepper__link');
      if (!link) continue;
      const disabled = step !== 'source' && !hasMedia;
      const done =
        step === 'source' ? hasMedia : step === 'export' ? s.status === 'done' && !!s.result : hasMedia && cur > idx;
      item.classList.toggle('is-done', done);
      if (step === s.step) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
      if (disabled) {
        link.setAttribute('aria-disabled', 'true');
        link.setAttribute('tabindex', '-1');
      } else {
        link.removeAttribute('aria-disabled');
        link.removeAttribute('tabindex');
      }
    }
    // The trim card is a static skeleton that trim-panel mounts into: dim it until a file is loaded.
    const trimCard = document.querySelector('#panel-trim > .card');
    if (trimCard) {
      if (hasMedia) trimCard.removeAttribute('aria-disabled');
      else trimCard.setAttribute('aria-disabled', 'true');
    }
    document.documentElement.dataset.status = s.status;
  };
}

function syncDocumentTitle() {
  document.title = `ToneCut — ${t('app.title')}`;
}

function mountDesktop({ store, actions }) {
  const syncChrome = createChromeSync(actions);
  store.subscribe(syncChrome); // before the panels subscribe, as before the refactor
  const ctx = { store, actions, t };
  const mounts = [
    ['app-header', mountHeader],
    ['panel-source', mountSource],
    ['panel-trim', mountTrim],
    ['panel-format', mountFormat],
    ['panel-export', mountExport],
    ['settings-dialog', mountSettings],
  ];
  for (const [id, mount] of mounts) {
    const root = document.getElementById(id);
    if (!root) {
      console.warn(`[tonecut] missing mount point #${id}`);
      continue;
    }
    try {
      mount(root, ctx);
    } catch (e) {
      console.error(`[tonecut] failed to mount #${id}`, e);
    }
  }

  // footer: version + source link
  const ver = document.getElementById('app-version');
  if (ver) ver.textContent = `v${APP_VERSION}`;
  const gh = document.getElementById('github-link');
  if (gh) {
    const host = location.hostname;
    const repo = location.pathname.split('/').filter(Boolean)[0];
    if (host.endsWith('.github.io') && repo) gh.href = `https://github.com/${host.split('.')[0]}/${repo}`;
  }

  syncChrome(store.get());
}

// shell-mobile/index.js is created by a later task; the glob keeps the build green while it is missing
// (and bundles it as a lazy chunk once it exists). Loaded only for the 'app' and 'mobile' shells.
const shellLoaders = import.meta.glob('./shell-mobile/index.js');

async function mountMobile(ctx) {
  const load = shellLoaders['./shell-mobile/index.js'];
  if (!load) throw new Error('src/shell-mobile/index.js not found');
  const { mount } = await load();
  mount(ctx);
}

/** Minimal Platform used only when src/platform fails to load: behaves like the plain web build. */
const FALLBACK_PLATFORM = {
  kind: 'web',
  canResolvePlatformUrls: false,
  canShare: () => false,
  canSetSound: false,
  onShareReceived: () => () => {},
  onBack: () => () => {},
};

// ------------------------------------------------------------------ boot
async function boot() {
  const params = new URLSearchParams(location.search);
  const startLang = initI18n();
  const startTheme = readTheme();
  applyThemeAttr(startTheme);

  const shell = detectShell(params);
  document.documentElement.dataset.shell = shell; // set before the first await: CSS can key off it from the start

  let platform;
  try {
    platform = await getPlatform();
  } catch (e) {
    console.warn('[tonecut] platform failed to load, using the web fallback', e);
    platform = FALLBACK_PLATFORM;
  }

  const { store, actions } = createController({
    platform,
    initial: { lang: startLang, theme: startTheme },
    hooks: { scrollToStep, focusSource, toast: showToast, openSettings: openSettingsForShell, saveBlob },
  });

  window.addEventListener('langchange', () => {
    applyTranslations(document);
    syncDocumentTitle();
    const lang = getLang();
    if (store.get().lang !== lang) store.set({ lang });
  });

  applyTranslations(document);
  syncDocumentTitle();

  let mountedMobile = false;
  if (shell !== 'desktop') {
    try {
      await mountMobile({ controller: { store, actions }, platform });
      mountedMobile = true;
      store.subscribe((s) => {
        document.documentElement.dataset.status = s.status;
      });
      document.documentElement.dataset.status = store.get().status;
    } catch (e) {
      console.warn('[tonecut] mobile shell unavailable, falling back to the desktop panels', e);
      document.documentElement.dataset.shell = 'desktop';
    }
  }
  if (!mountedMobile) mountDesktop({ store, actions });

  // keep the theme attribute honest if the store theme changes (header persists + applies it too)
  store.subscribe((s, prev) => {
    if (!prev || s.theme !== prev.theme) applyThemeAttr(s.theme);
  });

  // share-sheet intake (Android app / mock): text with a link, or a shared audio/video file
  if (typeof platform.onShareReceived === 'function') {
    platform.onShareReceived((p) => actions.receiveShare(p));
  }

  if (params.get('selftest')) {
    import('./selftest.js').then((m) => m.run(document.querySelector('main')));
  }
  if (params.get('debug') || import.meta.env.DEV) {
    window.__tonecut = { store, actions, platform, lib: { transcode, loadEngine } };
  }
}

boot().catch((e) => console.error('[tonecut] boot failed', e));
