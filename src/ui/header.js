// Sticky app header: wordmark + logo, TH/EN toggle, theme cycle, settings gear.
// Contract: mount(root, {store, actions, t}) -> {destroy()}
import { setLang, getLang } from '../i18n.js';

const THEME_KEY = 'ytc.theme';
const THEMES = ['system', 'light', 'dark'];
const STYLE_ID = 'header-styles';

const CSS = `
.header-inner{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;max-width:1024px;margin:0 auto;padding:0 16px}
@media (min-width:768px){.header-inner{padding:0 24px}}
.header-brand{display:inline-flex;align-items:center;gap:10px;min-width:0;font-weight:600;font-size:18px;letter-spacing:-0.01em;color:var(--text)}
.header-logo{flex:none;display:block}
.header-wordmark{white-space:nowrap}
.header-actions{display:flex;align-items:center;gap:8px}
.header-lang button{min-width:44px;min-height:44px;font-weight:600}
.header-icon-btn{min-width:44px;min-height:44px}
.header-icon-btn svg{display:block}
`;

const LOGO = `<svg class="header-logo" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
<rect width="32" height="32" rx="9" fill="var(--primary)"/>
<g stroke="var(--on-primary, #fff)" stroke-width="2.4" stroke-linecap="round"><path d="M8 13v6"/><path d="M12.5 9v14"/><path d="M17 12v8"/><path d="M21.5 7v18" stroke="var(--accent)"/></g>
<path d="M25 13v6" stroke="var(--on-primary, #fff)" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;

const ICONS = {
  system:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  light:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>',
  gear:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};

function readStoredTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.includes(v) ? v : null;
  } catch {
    return null;
  }
}

function persistTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage unavailable */
  }
}

function applyTheme(theme) {
  const ds = document.documentElement.dataset;
  // 'system' = no attribute, so the prefers-color-scheme media query decides.
  if (theme === 'light' || theme === 'dark') ds.theme = theme;
  else delete ds.theme;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v; // static constants only
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

export function mount(root, { store, actions, t }) {
  if (!document.getElementById(STYLE_ID)) {
    const style = el('style', { id: STYLE_ID });
    style.textContent = CSS;
    document.head.append(style);
  }

  root.textContent = '';

  // Restore persisted choices into the store before first render.
  const stored = readStoredTheme();
  if (stored && stored !== store.get().theme) store.set({ theme: stored });
  const i18nLang = getLang();
  if (i18nLang && i18nLang !== store.get().lang) store.set({ lang: i18nLang });

  // wordmark: brand name is a proper noun, not a translatable string.
  const brand = el('div', { class: 'header-brand' }, [
    el('span', { html: LOGO }),
    el('span', { class: 'header-wordmark', text: 'ToneCut' }),
  ]);

  const langGroup = el('div', { class: 'segmented header-lang', role: 'group' });
  const langBtns = {};
  for (const [code, label, native] of [['th', 'TH', 'ไทย'], ['en', 'EN', 'English']]) {
    const b = el('button', { type: 'button', lang: code, 'aria-label': native, text: label, 'data-lang': code });
    b.addEventListener('click', () => {
      if (store.get().lang === code && getLang() === code) return;
      setLang(code);
      store.set({ lang: code });
    });
    langBtns[code] = b;
    langGroup.append(b);
  }

  const themeBtn = el('button', { class: 'btn btn--ghost btn--icon header-icon-btn', type: 'button', id: 'header-theme' });
  themeBtn.addEventListener('click', () => {
    const cur = store.get().theme;
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    applyTheme(next);
    persistTheme(next);
    store.set({ theme: next });
  });

  const gearBtn = el('button', { class: 'btn btn--ghost btn--icon header-icon-btn', type: 'button', id: 'header-settings', html: ICONS.gear });
  gearBtn.addEventListener('click', () => actions.openSettings());

  root.append(
    el('div', { class: 'header-inner' }, [brand, el('div', { class: 'header-actions' }, [langGroup, themeBtn, gearBtn])]),
  );

  function render() {
    const s = store.get();
    langGroup.setAttribute('aria-label', t('nav.lang'));
    for (const [code, b] of Object.entries(langBtns)) b.setAttribute('aria-pressed', String(s.lang === code));
    const theme = THEMES.includes(s.theme) ? s.theme : 'system';
    applyTheme(theme);
    themeBtn.innerHTML = ICONS[theme];
    const themeLabel = `${t('nav.theme')}: ${t(`nav.theme.${theme}`)}`;
    themeBtn.setAttribute('aria-label', themeLabel);
    themeBtn.title = themeLabel;
    const settingsLabel = t('nav.settings');
    gearBtn.setAttribute('aria-label', settingsLabel);
    gearBtn.title = settingsLabel;
  }

  const unsubscribe = store.subscribe(render);
  window.addEventListener('langchange', render);
  render();

  return {
    destroy() {
      unsubscribe();
      window.removeEventListener('langchange', render);
      root.textContent = '';
    },
  };
}
