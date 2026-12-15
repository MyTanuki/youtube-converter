// Settings dialog — cobalt backend URL + API key. #settings-dialog is a <dialog>.
// Contract: mount(root, {store, actions, t}) -> {destroy(), openSettings()}; also exports openSettings().
import { getBackendConfig, setBackendConfig, checkBackend } from '../lib/backend-cobalt.js';
import { HELPER_URL } from '../lib/helper.js';
import './settings-dialog.css';

const GEAR_ID = 'header-settings';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';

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

// Module-level handle so the integrator can call openSettings() without a reference.
let active = null; // {dialog, reload}
let opener = null;

export function openSettings() {
  const dialog = (active && active.dialog) || document.getElementById('settings-dialog');
  if (!dialog) return;
  const current = document.activeElement;
  opener = current && current !== document.body && current !== document.documentElement ? current : null;
  if (active) active.reload();
  if (dialog.open) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

export function mount(root, { store, actions, t }) {
  root.textContent = '';
  root.classList.add('settings-dialog');
  root.setAttribute('aria-labelledby', 'settings-title');
  root.setAttribute('aria-describedby', 'settings-intro');

  const title = el('h2', { class: 'card__title settings-title', id: 'settings-title' });
  const closeX = el('button', { class: 'btn btn--ghost btn--icon settings-x', type: 'button', html: CLOSE_ICON });
  const head = el('div', { class: 'settings-head' }, [title, closeX]);
  const intro = el('p', { class: 'settings-intro', id: 'settings-intro' });

  const urlLabel = el('label', { class: 'label', for: 'settings-url' });
  const urlInput = el('input', {
    class: 'input',
    id: 'settings-url',
    type: 'url',
    inputmode: 'url',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    autofocus: true,
    'aria-describedby': 'settings-url-hint',
    placeholder: 'https://',
  });
  const urlHint = el('p', { class: 'settings-hint', id: 'settings-url-hint' });
  const helperHint = el('p', { class: 'settings-hint', id: 'settings-helper-hint' });
  const helperBtn = el('button', {
    class: 'btn btn--secondary settings-helper__btn',
    type: 'button',
    'aria-describedby': 'settings-helper-hint',
  });
  const helperRow = el('div', { class: 'settings-helper' }, [helperHint, helperBtn]);

  const keyLabel = el('label', { class: 'label', for: 'settings-key' });
  const keyInput = el('input', {
    class: 'input',
    id: 'settings-key',
    type: 'password',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-describedby': 'settings-key-hint',
  });
  const keyHint = el('p', { class: 'settings-hint', id: 'settings-key-hint' });

  const status = el('div', { class: 'settings-status', role: 'status', 'aria-live': 'polite' });

  const testBtn = el('button', { class: 'btn btn--secondary', type: 'button' });
  const saveBtn = el('button', { class: 'btn btn--primary', type: 'submit' });
  const clearBtn = el('button', { class: 'btn btn--ghost', type: 'button' });
  const closeBtn = el('button', { class: 'btn btn--ghost', type: 'button' });
  const actionsRow = el('div', { class: 'settings-actions' }, [
    el('div', { class: 'settings-actions__main' }, [saveBtn, testBtn]),
    el('div', { class: 'settings-actions__aux' }, [clearBtn, closeBtn]),
  ]);

  const form = el('form', { class: 'settings-form', novalidate: true }, [
    el('div', { class: 'field' }, [urlLabel, urlInput, urlHint, helperRow]),
    el('div', { class: 'field' }, [keyLabel, keyInput, keyHint]),
    status,
    actionsRow,
  ]);

  root.append(el('div', { class: 'settings-body' }, [head, intro, form]));

  // ---- behaviour -------------------------------------------------------------
  const cleanups = [];
  const on = (target, type, fn) => {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  };

  let testToken = 0;
  let lastStatus = null; // {kind:'ok'|'fail', version?, error?} — re-rendered on language change

  function renderStatus() {
    status.textContent = '';
    if (!lastStatus) return;
    const ok = lastStatus.kind === 'ok';
    const text = ok
      ? t('settings.testOk', { version: lastStatus.version || '' })
      : t('settings.testFail', { error: lastStatus.error || '' });
    status.append(el('div', { class: `${ok ? 'alert--success' : 'alert--error'} settings-alert`, text }));
  }

  function setStatus(s) {
    lastStatus = s;
    renderStatus();
  }

  function renderText() {
    title.textContent = t('settings.title');
    closeX.setAttribute('aria-label', t('settings.close'));
    intro.textContent = t('settings.intro');
    urlLabel.textContent = t('settings.backendUrl');
    urlHint.textContent = t('settings.backendHint');
    helperHint.textContent = t('settings.helperHint');
    helperBtn.textContent = t('settings.useHelper');
    keyLabel.textContent = t('settings.apiKey');
    keyHint.textContent = t('settings.apiKeyHint');
    testBtn.textContent = t('settings.test');
    saveBtn.textContent = t('settings.save');
    clearBtn.textContent = t('settings.clear');
    closeBtn.textContent = t('settings.close');
    renderStatus();
  }

  function reload() {
    const cfg = getBackendConfig() || {};
    urlInput.value = cfg.url || '';
    keyInput.value = cfg.apiKey || '';
    testToken++;
    testBtn.disabled = false;
    testBtn.removeAttribute('aria-busy');
    setStatus(null);
  }

  function values() {
    return { url: urlInput.value.trim(), apiKey: keyInput.value.trim() };
  }

  function closeDialog() {
    // The native 'close' event handler below returns focus to the opener.
    if (typeof root.close === 'function') root.close();
    else {
      root.removeAttribute('open');
      restoreFocus();
    }
  }

  function restoreFocus() {
    const target = opener && opener.isConnected ? opener : document.getElementById(GEAR_ID);
    opener = null;
    if (target && typeof target.focus === 'function') target.focus();
  }

  on(form, 'submit', (e) => {
    e.preventDefault();
    setBackendConfig(values());
    closeDialog();
  });

  on(testBtn, 'click', async () => {
    const token = ++testToken;
    testBtn.disabled = true;
    testBtn.setAttribute('aria-busy', 'true');
    setStatus(null);
    let res;
    try {
      res = await checkBackend(values());
    } catch (err) {
      res = { ok: false, error: err && err.message ? err.message : '' };
    }
    if (token !== testToken) return; // dialog reopened or cleared meanwhile
    testBtn.disabled = false;
    testBtn.removeAttribute('aria-busy');
    if (res && res.ok) setStatus({ kind: 'ok', version: res.version });
    else setStatus({ kind: 'fail', error: res && res.error ? String(res.error) : '' });
  });

  on(helperBtn, 'click', () => {
    urlInput.value = HELPER_URL;
    keyInput.value = '';
    testToken++;
    testBtn.disabled = false;
    testBtn.removeAttribute('aria-busy');
    setStatus(null);
    urlInput.focus();
  });

  on(clearBtn, 'click', () => {
    setBackendConfig({ url: '', apiKey: '' });
    urlInput.value = '';
    keyInput.value = '';
    testToken++;
    testBtn.disabled = false;
    testBtn.removeAttribute('aria-busy');
    setStatus(null);
    urlInput.focus();
  });

  on(closeBtn, 'click', closeDialog);
  on(closeX, 'click', closeDialog);

  // Esc (native cancel) closes the dialog; the close event returns focus to the opener.
  on(root, 'close', () => {
    testToken++;
    restoreFocus();
  });
  // Click on the backdrop (the dialog element itself, outside the padded body) closes.
  on(root, 'click', (e) => {
    if (e.target === root) closeDialog();
  });

  const onLang = () => renderText();
  window.addEventListener('langchange', onLang);
  const unsubscribe = store && store.subscribe ? store.subscribe((s, prev) => {
    if (!prev || s.lang !== prev.lang) renderText();
  }) : () => {};

  renderText();
  reload();
  active = { dialog: root, reload };

  return {
    openSettings,
    destroy() {
      unsubscribe();
      window.removeEventListener('langchange', onLang);
      cleanups.forEach((fn) => fn());
      if (active && active.dialog === root) active = null;
      root.textContent = '';
      root.classList.remove('settings-dialog');
    },
  };
}
