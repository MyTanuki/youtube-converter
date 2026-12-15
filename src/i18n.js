import th from './locales/th.js';
import en from './locales/en.js';

const LOCALES = { th, en };
const DEFAULT_LANG = 'th';
const LANG_KEY = 'ytc.lang';

let currentLang = DEFAULT_LANG;

function isSupported(lang) {
  return typeof lang === 'string' && Object.prototype.hasOwnProperty.call(LOCALES, lang);
}

function readStoredLang() {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(LANG_KEY);
      if (isSupported(v)) return v;
    }
  } catch {
    // storage blocked (private mode etc.)
  }
  return null;
}

function detectLang() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const l = nav && typeof nav.language === 'string' ? nav.language.toLowerCase() : '';
  return l.startsWith('th') ? 'th' : 'en';
}

function applyHtmlLang(lang) {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang;
  }
}

export function initI18n(lang) {
  const chosen = isSupported(lang) ? lang : readStoredLang() || detectLang();
  currentLang = chosen;
  applyHtmlLang(chosen);
  return chosen;
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (!isSupported(lang)) return currentLang;
  currentLang = lang;
  applyHtmlLang(lang);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore persistence failures
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
  }
  return currentLang;
}

export function t(key, vars) {
  const dict = LOCALES[currentLang];
  const str = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
  if (typeof str !== 'string') {
    if (typeof console !== 'undefined') console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) && vars[name] != null ? String(vars[name]) : match
  );
}

export function applyTranslations(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return;

  scope.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });

  scope.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    const spec = el.getAttribute('data-i18n-attr') || '';
    spec.split(';').forEach((pair) => {
      const idx = pair.indexOf(':');
      if (idx < 1) return;
      const attr = pair.slice(0, idx).trim();
      const key = pair.slice(idx + 1).trim();
      if (attr && key) el.setAttribute(attr, t(key));
    });
  });
}
