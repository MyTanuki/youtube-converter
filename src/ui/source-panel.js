// Step 1 — Source panel: URL input / dropzone / summary row / progress / inline errors.
// Contract: mount(root, {store, actions, t}) -> {destroy()}
import { formatBytes, formatTime } from '../lib/download.js';
import { wasHelperSeen } from '../lib/helper.js';
import './source-panel.css';

const ERROR_KEYS = {
  cors: 'errors.cors',
  http: 'errors.http',
  'not-media': 'errors.notMedia',
  'unsupported-url': 'errors.unsupportedUrl',
  'no-backend': 'errors.noBackend',
  backend: 'errors.backend',
  'backend-auth': 'errors.backendAuth',
  'helper-ytdlp': 'errors.helperYtdlp',
  'helper-blocked': 'errors.helperBlocked',
  'helper-notfound': 'errors.helperNotFound',
  picker: 'errors.picker',
  decode: 'errors.decode',
  engine: 'errors.engine',
  memory: 'errors.memory',
  'too-large': 'errors.tooLarge',
  aborted: 'errors.aborted',
  generic: 'errors.generic',
};
const DETAIL_CODES = new Set(['http', 'backend', 'engine', 'generic']);

// Windows one-file launcher served from public/ (see public/ToneCut-Helper.cmd).
const HELPER_CMD_FILE = 'ToneCut-Helper.cmd';
// Commands shown (and copied) in the developer/macOS/Linux section of the setup guide. Not translated: they are code.
const HELPER_CMD_INSTALL = 'winget install -e --id OpenJS.NodeJS.LTS; winget install -e --id yt-dlp.yt-dlp';
const HELPER_CMD_RUN =
  'iwr https://raw.githubusercontent.com/MyTanuki/youtube-converter/main/helper/tonecut-helper.mjs -OutFile tonecut-helper.mjs; node tonecut-helper.mjs';

/** Copy text to the clipboard; resolves true on success. Falls back to execCommand for old/insecure contexts. */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* permission denied — try the legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch {
    return false;
  }
}

function selectContents(node) {
  try {
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    /* ignore */
  }
}

const ICONS = {
  upload:
    '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  arrow:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
  clipboard:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2"/></svg>',
  file:
    '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>',
};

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

function run(fn) {
  try {
    return Promise.resolve(fn()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

export function mount(root, { store, actions, t }) {
  root.textContent = '';
  root.classList.add('card', 'source-panel');

  // ---- build static skeleton -------------------------------------------------
  const title = el('h2', { class: 'card__title', id: 'source-title' });

  const errorBox = el('div', { class: 'source-error', hidden: true });

  // form view
  const urlInput = el('input', {
    class: 'input source-url',
    id: 'source-url',
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
  });
  const pasteBtn = el('button', { class: 'btn btn--secondary source-paste', type: 'button' }, [
    el('span', { html: ICONS.clipboard }),
    el('span', { class: 'source-btn-label' }),
  ]);
  const goBtn = el('button', { class: 'btn btn--primary source-go', type: 'submit' }, [
    el('span', { class: 'source-btn-label' }),
    el('span', { html: ICONS.arrow }),
  ]);
  const urlForm = el('form', { class: 'source-urlrow', novalidate: true }, [urlInput, pasteBtn, goBtn]);

  const dividerText = el('span');
  const divider = el('div', { class: 'source-divider', role: 'separator' }, [dividerText]);

  const dropTitle = el('p', { class: 'source-drop__title' });
  const dropHint = el('p', { class: 'source-drop__hint' });
  const browseBtn = el('button', { class: 'btn btn--secondary source-browse', type: 'button' });
  const fileInput = el('input', {
    type: 'file',
    accept: 'video/*,audio/*',
    hidden: true,
    tabindex: '-1',
    id: 'source-file',
  });
  const dropzone = el('div', { class: 'dropzone source-drop', role: 'group' }, [
    el('span', { class: 'source-drop__icon', html: ICONS.upload }),
    dropTitle,
    dropHint,
    browseBtn,
    fileInput,
  ]);
  const supported = el('p', { class: 'source-hint' });
  const formView = el('div', { class: 'source-form' }, [urlForm, divider, dropzone, supported]);

  // progress view
  const progLabel = el('p', { class: 'source-progress__label' });
  const progBar = el('div', { class: 'progress__bar' });
  const progress = el('div', { class: 'progress source-progress__bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, [progBar]);
  const progMeta = el('p', { class: 'source-progress__meta' });
  const skeleton = el('div', { class: 'skeleton source-skeleton', 'aria-hidden': 'true', hidden: true });
  const cancelBtn = el('button', { class: 'btn btn--ghost source-cancel', type: 'button' });
  const progressView = el('div', { class: 'source-progress', hidden: true }, [
    progLabel,
    progress,
    progMeta,
    skeleton,
    el('div', { class: 'source-progress__actions' }, [cancelBtn]),
  ]);

  // summary view
  const sumName = el('span', { class: 'source-summary__name' });
  const sumMeta = el('span', { class: 'source-summary__meta' });
  const changeBtn = el('button', { class: 'btn btn--ghost source-change', type: 'button' });
  const summaryView = el('div', { class: 'source-summary', hidden: true }, [
    el('span', { class: 'source-summary__icon', html: ICONS.file }),
    el('div', { class: 'source-summary__text' }, [sumName, sumMeta]),
    changeBtn,
  ]);

  root.append(title, errorBox, formView, progressView, summaryView);

  // ---- behaviour -------------------------------------------------------------
  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  function submitUrl(raw) {
    const value = (raw ?? urlInput.value).trim();
    if (!value) {
      urlInput.focus();
      return;
    }
    run(() => actions.loadUrl(value));
  }

  function focusPicker() {
    if (!formView.hidden) {
      browseBtn.focus();
      browseBtn.scrollIntoView?.({ block: 'nearest' });
    } else {
      fileInput.click();
    }
  }

  on(urlForm, 'submit', (e) => {
    e.preventDefault();
    submitUrl();
  });

  on(pasteBtn, 'click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        urlInput.value = text.trim();
        urlInput.focus();
        return;
      }
    } catch {
      /* permission denied or unsupported — fall through */
    }
    // Graceful fallback: let the user press Ctrl/Cmd+V themselves.
    urlInput.focus();
    urlInput.select();
  });

  on(browseBtn, 'click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  on(dropzone, 'click', (e) => {
    if (e.target.closest('button')) return;
    fileInput.click();
  });
  on(fileInput, 'change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) run(() => actions.loadFile(f));
  });

  let dragDepth = 0;
  const setDrag = (on_) => dropzone.classList.toggle('is-dragover', on_);
  on(dropzone, 'dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    setDrag(true);
  });
  on(dropzone, 'dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDrag(true);
  });
  on(dropzone, 'dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDrag(false);
  });
  on(dropzone, 'drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    setDrag(false);
    const dt = e.dataTransfer;
    const f = dt && dt.files && dt.files[0];
    if (f) {
      run(() => actions.loadFile(f));
      return;
    }
    const text = dt && (dt.getData('text/uri-list') || dt.getData('text/plain'));
    if (text && text.trim()) {
      const first = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#'));
      if (first) {
        urlInput.value = first.trim();
        submitUrl(first);
      }
    }
  });

  on(cancelBtn, 'click', () => run(() => actions.cancel()));
  on(changeBtn, 'click', () => run(() => actions.reset()));

  // ---- rendering -------------------------------------------------------------
  let lastView = null;
  let lastErrorKey = '';

  function errorText(err) {
    const key = ERROR_KEYS[err.code] || ERROR_KEYS.generic;
    const d = err.detail;
    const vars = { detail: d == null ? '' : String(d), status: d == null ? '' : String(d) };
    return t(key, vars);
  }

  function codeBlock(cmd, live) {
    const code = el('code', { text: cmd });
    const pre = el('pre', { class: 'source-code__pre', tabindex: '0' }, [code]);
    const copyBtn = el('button', { class: 'btn btn--secondary source-code__copy', type: 'button', text: t('source.helper.copy') });
    let timer = 0;
    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(cmd);
      if (!ok) {
        selectContents(code); // let the user press Ctrl/Cmd+C
        return;
      }
      copyBtn.textContent = t('source.helper.copied');
      live.textContent = t('source.helper.copied');
      clearTimeout(timer);
      timer = setTimeout(() => {
        copyBtn.textContent = t('source.helper.copy');
        live.textContent = '';
      }, 2000);
    });
    return el('div', { class: 'source-code' }, [pre, copyBtn]);
  }

  function buildHelperCard() {
    const live = el('span', { class: 'source-sr', role: 'status', 'aria-live': 'polite' });
    // Once a helper has answered in this browser the card becomes a short "Start helper" prompt.
    const seen = wasHelperSeen();
    const connect = el('button', { class: 'btn btn--primary', type: 'button', text: t(seen ? 'source.helper.start' : 'source.helper.connect') });
    const configure = el('button', { class: 'btn btn--secondary', type: 'button', text: t('source.noBackend.configure') });
    const upload = el('button', { class: 'btn btn--secondary', type: 'button', text: t('source.noBackend.upload') });
    connect.addEventListener('click', () => {
      const value = urlInput.value.trim();
      if (!value) {
        urlInput.focus();
        return;
      }
      run(() => actions.connectHelper(value));
    });
    configure.addEventListener('click', () => run(() => actions.openSettings()));
    upload.addEventListener('click', focusPicker);

    // Step 1: one-file Windows launcher served from this site (relative to the page, so it works under any base path).
    // After the first successful connection it is demoted to a small "Set it up again" link.
    const download = el('a', {
      class: seen ? 'source-setup-again' : 'btn btn--primary source-download',
      href: new URL(HELPER_CMD_FILE, document.baseURI).href,
      download: HELPER_CMD_FILE,
      text: t(seen ? 'source.helper.setupAgain' : 'source.helper.download'),
    });

    // Nested, collapsed: the manual route for developers / macOS / Linux.
    const dev = el('details', { class: 'source-dev' }, [
      el('summary', { class: 'source-guide__summary', text: t('source.helper.dev.title') }),
      el('ol', { class: 'source-guide__steps' }, [
        el('li', {}, [el('p', { text: t('source.helper.dev.install') }), codeBlock(HELPER_CMD_INSTALL, live)]),
        el('li', {}, [el('p', { text: t('source.helper.dev.run') }), codeBlock(HELPER_CMD_RUN, live)]),
      ]),
    ]);

    const browserNote = el('p', { class: 'source-guide__note', text: t('source.helper.browserNote') });
    // First time: the full guide (open). After the helper has been seen: only the developer block + browser note.
    const more = seen
      ? el('div', { class: 'source-seen__more' }, [dev, browserNote])
      : el('details', { class: 'source-guide', open: true }, [
          el('summary', { class: 'source-guide__summary', text: t('source.helper.guide') }),
          el('ol', { class: 'source-guide__steps' }, [
            el('li', {}, [el('p', { text: t('source.helper.step1') }), download]),
            el('li', {}, [el('p', { text: t('source.helper.step2') })]),
            el('li', {}, [el('p', { text: t('source.helper.step3') })]),
          ]),
          dev,
          browserNote,
        ]);

    const cardTitle = t(seen ? 'source.helper.titleSeen' : 'source.helper.title');
    return el('div', { class: 'alert--info source-alert source-helper', role: 'group', 'aria-label': cardTitle }, [
      el('p', { class: 'source-alert__title', text: cardTitle }),
      el('p', { class: 'source-alert__text', text: t(seen ? 'source.helper.bodySeen' : 'source.helper.body') }),
      el('div', { class: 'source-alert__actions' }, [connect, configure, upload]),
      seen ? download : null,
      more,
      el('p', { class: 'source-helper__legal', text: t('source.helper.legal') }),
      live,
    ]);
  }

  function buildError(err) {
    const code = err.code;
    if (code === 'no-backend') return buildHelperCard();
    if (code === 'helper-notfound') {
      // Keep the setup card (guide + Connect button) visible and say why Connect failed.
      const card = buildHelperCard();
      card.prepend(el('p', { class: 'source-alert__detail', role: 'alert', text: errorText(err) }));
      return card;
    }

    const level =
      code === 'aborted'
        ? 'alert--info'
        : code === 'cors' || code === 'too-large' || code === 'helper-blocked'
          ? 'alert--warn'
          : 'alert--error';
    const box = el('div', { class: `${level} source-alert`, role: 'alert' }, [el('p', { class: 'source-alert__text', text: errorText(err) })]);
    if (err.reason) {
      // yt-dlp's own reason from the helper (text only, never HTML)
      box.append(el('p', { class: 'source-alert__detail', text: String(err.reason).slice(0, 200) }));
    } else if (DETAIL_CODES.has(code) && err.detail != null && String(err.detail).length < 200 && !String(errorText(err)).includes(String(err.detail))) {
      box.append(el('p', { class: 'source-alert__detail', text: String(err.detail) }));
    }
    let action = null;
    if (code === 'cors' || code === 'helper-blocked' || code === 'helper-ytdlp' || code === 'helper-notfound') {
      action = el('button', { class: 'btn btn--secondary', type: 'button', text: t('source.noBackend.upload') });
      action.addEventListener('click', focusPicker);
    } else if (code === 'backend-auth') {
      action = el('button', { class: 'btn btn--secondary', type: 'button', text: t('settings.title') });
      action.addEventListener('click', () => run(() => actions.openSettings()));
    }
    if (action) box.append(el('div', { class: 'source-alert__actions' }, [action]));
    return box;
  }

  function renderError(s) {
    const err = s.error && (!s.error.where || s.error.where === 'source') ? s.error : null;
    const key = err ? `${err.code}|${err.where || ''}|${err.detail ?? ''}|${err.reason ?? ''}|${t('nav.lang')}|${wasHelperSeen() ? 'seen' : ''}` : '';
    if (key === lastErrorKey) return;
    lastErrorKey = key;
    errorBox.textContent = '';
    if (!err) {
      errorBox.hidden = true;
      return;
    }
    errorBox.append(buildError(err));
    errorBox.hidden = false;
  }

  function renderProgress(s) {
    const fetching = s.status === 'fetching';
    const p = s.progress;
    const label = t(p && p.starting ? 'source.helper.starting' : p && p.connecting ? 'source.helper.working' : fetching ? 'source.fetching' : 'source.decoding');
    const phaseOk = p && p.phase === (fetching ? 'download' : 'decode');
    const ratio = phaseOk && typeof p.ratio === 'number' ? Math.min(1, Math.max(0, p.ratio)) : null;
    progLabel.textContent = label;
    progress.setAttribute('aria-label', label);
    if (ratio == null) {
      progress.classList.add('is-indeterminate');
      progress.removeAttribute('aria-valuenow');
      progBar.style.width = '';
    } else {
      progress.classList.remove('is-indeterminate');
      const pct = Math.round(ratio * 100);
      progress.setAttribute('aria-valuenow', String(pct));
      progBar.style.width = `${pct}%`;
    }
    let meta = '';
    if (phaseOk && fetching && typeof p.loaded === 'number') {
      meta = p.total ? `${formatBytes(p.loaded, s.lang)} / ${formatBytes(p.total, s.lang)}` : formatBytes(p.loaded, s.lang);
      if (ratio != null) meta += ` · ${Math.round(ratio * 100)}%`;
    } else if (ratio != null) {
      meta = `${Math.round(ratio * 100)}%`;
    }
    progMeta.textContent = meta;
    progMeta.hidden = !meta;
    skeleton.hidden = fetching;
  }

  function renderSummary(s) {
    const src = s.source;
    sumName.textContent = src.name || '';
    sumName.title = src.name || '';
    const parts = [formatBytes(src.size, s.lang)];
    if (s.media && Number.isFinite(s.media.duration)) parts.push(formatTime(s.media.duration));
    sumMeta.textContent = parts.join(' · ');
  }

  function render() {
    const s = store.get();
    const hadFocus = root.contains(document.activeElement) && document.activeElement !== document.body;

    // static text (cheap, keeps language switches in sync)
    title.textContent = t('steps.source');
    urlInput.placeholder = t('source.urlPlaceholder');
    urlInput.setAttribute('aria-label', t('source.urlPlaceholder'));
    pasteBtn.querySelector('.source-btn-label').textContent = t('source.paste');
    goBtn.querySelector('.source-btn-label').textContent = t('source.go');
    dividerText.textContent = t('source.or');
    dropzone.setAttribute('aria-label', t('source.dropTitle'));
    dropTitle.textContent = t('source.dropTitle');
    dropHint.textContent = t('source.dropHint');
    browseBtn.textContent = t('source.browse');
    supported.textContent = t('source.supported');
    cancelBtn.textContent = t('export.cancel');
    changeBtn.textContent = t('source.change');
    // keep the (possibly hidden) progress bar's label in the current language
    progress.setAttribute('aria-label', t(s.status === 'fetching' ? 'source.fetching' : 'source.decoding'));

    const busy = s.status === 'fetching' || s.status === 'decoding';
    const view = busy ? 'progress' : s.source ? 'summary' : 'form';

    renderError(s);
    if (busy) renderProgress(s);
    if (view === 'summary') renderSummary(s);

    formView.hidden = view !== 'form';
    progressView.hidden = view !== 'progress';
    summaryView.hidden = view !== 'summary';
    root.setAttribute('aria-busy', busy ? 'true' : 'false');

    if (view !== lastView) {
      // Keep keyboard focus inside the panel when the focused control disappears.
      if (hadFocus || document.activeElement === document.body) {
        if (hadFocus) {
          const target = view === 'progress' ? cancelBtn : view === 'summary' ? changeBtn : urlInput;
          target.focus({ preventScroll: true });
        }
      }
      lastView = view;
    }
  }

  const unsubscribe = store.subscribe(render);
  const onLang = () => {
    lastErrorKey = ''; // rebuild the alert in the new language
    render();
  };
  window.addEventListener('langchange', onLang);
  render();

  return {
    destroy() {
      unsubscribe();
      window.removeEventListener('langchange', onLang);
      cleanups.forEach((fn) => fn());
      root.textContent = '';
      root.classList.remove('source-panel');
    },
  };
}
