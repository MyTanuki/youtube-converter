// Step 4 — Export card: convert, progress, error, result (preview + download), ringtone how-to.
import { FORMATS, checkDuration } from '../lib/formats.js';
import { saveBlob, formatBytes } from '../lib/download.js';
import { showToast } from './toast.js';
import './export-panel.css';

const BUSY = new Set(['loading-engine', 'converting']);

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
  picker: 'errors.picker',
  decode: 'errors.decode',
  engine: 'errors.engine',
  memory: 'errors.memory',
  'too-large': 'errors.tooLarge',
  aborted: 'errors.aborted',
  generic: 'errors.generic',
};

const SVG_ATTRS =
  'viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
const ICONS = {
  convert: `<svg ${SVG_ATTRS}><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20v-4.5h4.5"/></svg>`,
  download: `<svg ${SVG_ATTRS}><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5.5 12.5l4.5 4.5 8.5-10"/></svg>`,
  cancel: `<svg ${SVG_ATTRS}><path d="M6 6l12 12M18 6L6 18"/></svg>`,
};

function svg(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup;
  return tpl.content.firstElementChild;
}

function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid != null) node.append(kid);
  return node;
}

export function mount(root, { store, actions, t }) {
  let ui = null;
  let unsub = null;
  let currentUrl = null; // result.url currently loaded into <audio>
  let errorSig = '';
  let lastLang = store.get().lang;
  let prevStatus = store.get().status;

  function build() {
    root.textContent = '';
    currentUrl = null;
    errorSig = '';

    const limitSlot = h('div', { class: 'export-slot' });
    const errorSlot = h('div', { class: 'export-slot' });

    // Convert
    const convertBtn = h(
      'button',
      { type: 'button', class: 'btn btn--primary export-convert' },
      svg(ICONS.convert),
      h('span', { text: t('export.convert') }),
    );
    convertBtn.addEventListener('click', () => actions.convert());

    // Progress
    const phase = h('span', { class: 'export-phase', id: 'export-phase' });
    const percent = h('span', { class: 'export-percent' });
    const bar = h('div', { class: 'progress__bar export-bar' });
    const track = h(
      'div',
      {
        class: 'progress export-track',
        role: 'progressbar',
        'aria-labelledby': 'export-phase',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      },
      bar,
    );
    const engineNote = h('p', { class: 'export-note', hidden: true });
    const cancelBtn = h(
      'button',
      { type: 'button', class: 'btn btn--secondary export-cancel' },
      svg(ICONS.cancel),
      h('span', { text: t('export.cancel') }),
    );
    cancelBtn.addEventListener('click', () => actions.cancel());
    const progress = h(
      'div',
      { class: 'export-progress', hidden: true },
      h('div', { class: 'export-progress__head' }, phase, percent),
      track,
      engineNote,
      h('div', { class: 'export-progress__actions' }, cancelBtn),
    );

    // Done
    const audio = h('audio', { class: 'export-audio', controls: true, preload: 'metadata' });
    const metaName = h('span');
    const metaFormat = h('span');
    const metaSize = h('span');
    const head = h(
      'div',
      { class: 'export-done__head' },
      h('span', { class: 'export-done__icon' }, svg(ICONS.check)),
      h(
        'div',
        { class: 'export-done__text' },
        h('p', { class: 'export-done__title', text: t('export.done') }),
        h('p', { class: 'export-done__name' }, metaName),
        h('p', { class: 'export-done__meta' }, metaFormat, h('span', { 'aria-hidden': 'true', text: ' · ' }), metaSize),
      ),
    );
    const downloadBtn = h(
      'button',
      { type: 'button', class: 'btn btn--primary export-download' },
      svg(ICONS.download),
      h('span', { text: t('export.download') }),
    );
    downloadBtn.addEventListener('click', () => {
      const r = store.get().result;
      if (r) saveBlob(r.blob, r.filename);
    });
    const againBtn = h('button', { type: 'button', class: 'btn btn--secondary', text: t('export.again') });
    againBtn.addEventListener('click', () => actions.goToStep('format'));
    const startOverBtn = h('button', { type: 'button', class: 'btn btn--ghost', text: t('export.startOver') });
    startOverBtn.addEventListener('click', () => actions.reset());
    const done = h(
      'div',
      { class: 'export-done', hidden: true },
      head,
      audio,
      downloadBtn,
      h('div', { class: 'export-done__more' }, againBtn, startOverBtn),
    );

    // Help
    const helpBody = h('p', { class: 'export-help__body' });
    const help = h(
      'details',
      { class: 'export-help', hidden: true },
      h('summary', { class: 'export-help__summary', text: t('export.help.title') }),
      helpBody,
    );

    const card = h(
      'div',
      { class: 'card export-card' },
      h('h2', { class: 'card__title', text: t('steps.export') }),
      limitSlot,
      convertBtn,
      progress,
      errorSlot,
      done,
      help,
    );
    root.append(card);

    ui = {
      card, limitSlot, errorSlot, convertBtn, progress, phase, percent, track, bar, engineNote,
      cancelBtn, done, audio, metaName, metaFormat, metaSize, downloadBtn, help, helpBody,
    };
  }

  function setAlert(slot, kind, role, message, sig) {
    // Replace the node only when content changes so live regions announce once.
    if (slot.dataset.sig === sig) return;
    slot.dataset.sig = sig;
    slot.textContent = '';
    if (!message) return;
    slot.append(h('div', { class: `alert alert--${kind} export-alert`, role }, h('p', { class: 'export-alert__text', text: message })));
  }

  function errorMessage(err) {
    const key = ERROR_KEYS[err.code] || 'errors.generic';
    return t(key, { detail: err.detail ?? '', status: err.detail ?? '' });
  }

  function updateProgress(s) {
    const p = s.progress;
    const engineLoading = s.status === 'loading-engine' || (p && p.phase === 'engine');
    const ratio = p && typeof p.ratio === 'number' && Number.isFinite(p.ratio) ? Math.min(1, Math.max(0, p.ratio)) : null;
    const label = engineLoading ? t('export.engine') : t('export.encoding');
    const pct = ratio == null ? null : Math.round(ratio * 100);

    ui.phase.textContent = label;
    ui.percent.textContent = pct == null ? '' : `${pct}%`;
    ui.track.classList.toggle('is-indeterminate', pct == null);
    if (pct == null) {
      ui.track.removeAttribute('aria-valuenow');
      ui.track.removeAttribute('aria-valuetext');
      ui.bar.style.width = '';
    } else {
      ui.track.setAttribute('aria-valuenow', String(pct));
      ui.track.setAttribute('aria-valuetext', `${label} ${pct}%`);
      ui.bar.style.width = `${pct}%`;
    }

    if (engineLoading) {
      const lang = s.lang;
      let text = t('export.engineSize', { size: '31 MB' });
      if (p && p.total) text += ` · ${formatBytes(p.loaded || 0, lang)} / ${formatBytes(p.total, lang)}`;
      ui.engineNote.textContent = text;
      ui.engineNote.hidden = false;
    } else {
      ui.engineNote.hidden = true;
    }
  }

  function updateResult(s) {
    const r = s.result;
    const show = s.status === 'done' && !!r;
    ui.done.hidden = !show;
    if (show) {
      if (r.url !== currentUrl) {
        currentUrl = r.url;
        ui.audio.src = r.url;
      }
      const f = FORMATS[r.format];
      ui.audio.setAttribute('aria-label', r.filename);
      ui.metaName.textContent = r.filename;
      ui.metaFormat.textContent = f ? t(f.labelKey) : String(r.format || '');
      ui.metaSize.textContent = formatBytes(r.size, s.lang);
    } else if (currentUrl !== null) {
      ui.audio.pause();
      ui.audio.removeAttribute('src');
      ui.audio.load();
      currentUrl = null;
    }
  }

  function update(s) {
    if (!ui) return;
    const locked = !s.media;
    const busy = BUSY.has(s.status);
    const isDone = s.status === 'done' && !!s.result;

    if (locked) ui.card.setAttribute('aria-disabled', 'true');
    else ui.card.removeAttribute('aria-disabled');

    // Duration limit (iPhone > 40s is blocked)
    let blocked = false;
    let limitMsg = '';
    if (s.media && !isDone) {
      const check = checkDuration(s.output.presetId, s.trim.end - s.trim.start);
      if (check.level === 'block' && check.messageKey) {
        blocked = true;
        limitMsg = t(check.messageKey);
      }
    }
    setAlert(ui.limitSlot, 'warn', 'status', limitMsg, `limit:${limitMsg}`);

    // Convert button
    ui.convertBtn.hidden = busy || isDone;
    ui.convertBtn.disabled = locked || blocked;

    // Progress
    ui.progress.hidden = !busy;
    if (busy) updateProgress(s);

    // Error
    const err = s.error && s.error.where === 'export' ? s.error : null;
    if (err) {
      const msg = errorMessage(err);
      setAlert(ui.errorSlot, err.code === 'aborted' ? 'info' : 'error', 'alert', msg, `err:${err.code}:${msg}`);
    } else {
      setAlert(ui.errorSlot, 'error', 'alert', '', 'none');
    }

    updateResult(s);

    // Ringtone how-to (iphone / android presets only)
    const pid = s.output.presetId;
    const showHelp = pid === 'iphone' || pid === 'android';
    ui.help.hidden = !showHelp || locked;
    if (showHelp) ui.helpBody.textContent = t(`export.help.${pid}`);

    if (s.status === 'done' && prevStatus !== 'done' && s.result) {
      showToast(t('export.done'), { kind: 'success' });
    }
    prevStatus = s.status;
  }

  function rebuild() {
    build();
    update(store.get());
  }

  build();
  update(store.get());

  unsub = store.subscribe((s) => {
    if (s.lang !== lastLang) {
      lastLang = s.lang;
      queueMicrotask(rebuild);
      return;
    }
    update(s);
  });
  const onLang = () => rebuild();
  window.addEventListener('langchange', onLang);

  return {
    destroy() {
      if (unsub) unsub();
      window.removeEventListener('langchange', onLang);
      if (ui) {
        ui.audio.pause();
        ui.audio.removeAttribute('src');
      }
      root.textContent = '';
      ui = null;
    },
  };
}
