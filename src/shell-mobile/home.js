// Home: paste-link input, Link / File tiles, share hint, privacy chip. The Loading overlay sits on top of
// it (same instance, so the typed link survives a cancel). Source errors show under the input.
import { classifyInput } from '../lib/source.js';
import { createErrorAlert, createNoBackendCard } from './alert.js';
import { makeLinkSubmitHandler, retryIntent, shouldRefillLink } from './router.js';
import { h, icon, iconButton, relabel, setHidden, setText, t } from './dom.js';

const APP_URL = 'https://github.com/MyTanuki/youtube-converter/releases/latest';
const CARD_KEY = 'ytc.appcard';
const RING = 2 * Math.PI * 38;

function cardDismissed() {
  try {
    return localStorage.getItem(CARD_KEY) === '1';
  } catch {
    return false;
  }
}

export function createHome(ctx) {
  const { store, actions, platform } = ctx;
  let destroyed = false;

  // ---------------------------------------------------------------- link input
  const input = h('input', {
    class: 'm-link__input',
    type: 'text',
    inputmode: 'url',
    enterkeyhint: 'go',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    'data-i18n-attr': 'placeholder:source.urlPlaceholder;aria-label:m.home.inputLabel',
    placeholder: t('source.urlPlaceholder'),
    'aria-label': t('m.home.inputLabel'),
  });
  const pasteBtn = iconButton({ icon: 'clipboard', label: 'm.home.paste', cls: 'm-link__btn' });
  // a real submit button: the tap goes through the form's submit handler, same as Enter
const goBtn = iconButton({ icon: 'arrow-right', label: 'm.home.go', cls: 'm-link__btn m-link__go', attrs: { type: 'submit' } });
  goBtn.hidden = true;
  const form = h('form', { class: 'm-link', novalidate: true }, input, pasteBtn, goBtn);

  const syncGo = () => setHidden(goBtn, !input.value.trim());
  input.addEventListener('input', syncGo);
  form.addEventListener(
    'submit',
    makeLinkSubmitHandler({
      getValue: () => input.value,
      paste: () => pasteFromClipboard(),
      remember: (url) => {
        ctx.lastUrl = url;
        ctx.lastKind = 'url';
      },
      loadUrl: (url) => {
        input.blur();
        actions.loadUrl(url);
      },
    }),
  );

  // the shell calls this when a link or file is shared in: the field must show what is being loaded
  ctx.setLinkField = (value) => {
    input.value = value || '';
    syncGo();
  };

  // start loading a file: the link field no longer describes what was loaded
  function startFile(f) {
    ctx.lastKind = 'file';
    input.value = '';
    syncGo();
    actions.loadFile(f);
  }

  async function pasteFromClipboard({ focus = true } = {}) {
    let text = null;
    try {
      text = typeof platform.readClipboard === 'function' ? await platform.readClipboard() : null;
    } catch {
      text = null;
    }
    if (destroyed) return;
    if (text && text.trim()) {
      input.value = text.trim();
      syncGo();
      if (classifyInput(input.value).kind !== 'invalid') {
        goBtn.focus({ preventScroll: true });
        return;
      }
    }
    if (focus) input.focus({ preventScroll: true });
  }
  pasteBtn.addEventListener('click', () => pasteFromClipboard());

  // ---------------------------------------------------------------- tiles
  const fileInput = h('input', { type: 'file', accept: 'video/*,audio/*', hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) startFile(f);
  });
  const pickFile = () => fileInput.click();

  const tile = (glyph, key, onClick, cls) =>
    h(
      'button',
      { type: 'button', class: `m-tile ${cls}`, on: { click: onClick } },
      h('span', { class: 'm-tile__icon', html: icon(glyph, { size: 28 }) }),
      h('span', { class: 'm-tile__label', i18n: key }),
    );
  const linkTile = tile('link', 'm.home.tile.link', () => pasteFromClipboard(), 'm-tile--link');
  const fileTile = tile('folder-music', 'm.home.tile.file', pickFile, 'm-tile--file');
  const tiles = h('div', { class: 'm-tiles' }, linkTile, fileTile);

  // ---------------------------------------------------------------- hints
  const hint = ctx.native
    ? h('p', { class: 'm-hint' }, h('span', { html: icon('share', { size: 20 }) }), h('span', { i18n: 'm.home.shareHint' }))
    : h('p', { class: 'm-hint m-hint--drop' }, h('span', { i18n: 'm.home.dropHint' }));
  const privacy = h('p', { class: 'm-chip m-chip--lock' }, h('span', { html: icon('lock', { size: 16 }) }), h('span', { i18n: 'm.home.privacy' }));
  const services = h('p', { class: 'm-services', i18n: 'm.home.services' });
  const footer = h('div', { class: 'm-home__foot' }, privacy, services);

  // ---------------------------------------------------------------- install-app card (web on Android phones)
  let appCard = null;
  if (ctx.shell === 'mobile' && platform.kind === 'web' && /Android/i.test(navigator.userAgent || '') && !cardDismissed()) {
    appCard = h(
      'aside',
      { class: 'm-appcard' },
      h('span', { class: 'm-appcard__icon', html: icon('download', { size: 24 }) }),
      h(
        'div',
        { class: 'm-appcard__text' },
        h('p', { class: 'm-appcard__title', i18n: 'm.app.card.title' }),
        h('p', { class: 'm-appcard__body', i18n: 'm.app.card.body' }),
      ),
      h('a', { class: 'btn btn--primary m-appcard__get', href: APP_URL, target: '_blank', rel: 'noopener noreferrer', i18n: 'm.app.card.get' }),
      iconButton({
        icon: 'x',
        label: 'm.app.card.dismiss',
        cls: 'm-appcard__x',
        onClick: () => {
          try {
            localStorage.setItem(CARD_KEY, '1');
          } catch {
            /* ignore */
          }
          appCard.remove();
          appCard = null;
        },
      }),
    );
  }

  // ---------------------------------------------------------------- error slot
  const errorSlot = h('div', { class: 'm-home__error' });
  let errorSig = '';
  let updating = false;

  async function runEngineUpdate(btn) {
    if (updating || typeof platform.updateEngine !== 'function') return;
    updating = true;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    const label = btn.textContent;
    btn.textContent = t('m.settings.engineUpdating');
    try {
      const res = await platform.updateEngine();
      ctx.toast(t('m.settings.engineUpdated', { version: (res && res.ytdlp) || '' }), { kind: 'success' });
      if (!destroyed && ctx.lastKind === 'url' && ctx.lastUrl) actions.loadUrl(ctx.lastUrl); // one retry with the fresh engine
    } catch {
      ctx.toast(t('m.settings.engineFailed'), { kind: 'error' });
      if (!destroyed) {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
        btn.textContent = label;
      }
    }
    updating = false;
  }

  function onErrorAction(action, btn) {
    switch (action) {
      case 'paste-again':
        input.select();
        pasteFromClipboard();
        break;
      case 'choose-file':
        pickFile();
        break;
      case 'update-engine':
        runEngineUpdate(btn);
        break;
      case 'retry': {
        const r = retryIntent({ lastKind: ctx.lastKind, typed: input.value, lastUrl: ctx.lastUrl });
        if (r.type === 'file') pickFile();
        else if (r.type === 'url') {
          ctx.lastUrl = r.url;
          ctx.lastKind = 'url';
          input.blur();
          actions.loadUrl(r.url);
        } else input.focus();
        break;
      }
      default:
        break;
    }
  }

  function renderError(s) {
    const err = s.status === 'error' && s.error && s.error.where === 'source' ? s.error : null;
    const sig = err ? `${err.code}|${err.detail ?? ''}|${s.lang}` : '';
    if (sig === errorSig) return;
    errorSig = sig;
    errorSlot.textContent = '';
    if (!err) return;
    if (shouldRefillLink({ lastKind: ctx.lastKind, typed: input.value, lastUrl: ctx.lastUrl })) {
      input.value = ctx.lastUrl;
      syncGo();
    }
    // the local helper cannot exist on a phone: every helper outcome means "links need the app or a computer"
    const noBackendCard = !ctx.native && (err.code === 'no-backend' || err.code.startsWith('helper-'));
    errorSlot.append(
      noBackendCard
        ? createNoBackendCard({ onOpenFile: pickFile, getAppUrl: APP_URL })
        : createErrorAlert(err, {
            app: ctx.native && typeof platform.updateEngine === 'function',
            native: ctx.native,
            onAction: onErrorAction,
          }),
    );
  }

  // ---------------------------------------------------------------- loading overlay
  const ring = h('span', {
    class: 'm-ring',
    html: `<svg viewBox="0 0 88 88" width="112" height="112" aria-hidden="true" focusable="false"><circle class="m-ring__track" cx="44" cy="44" r="38" fill="none" stroke-width="7"/><circle class="m-ring__arc" cx="44" cy="44" r="38" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="${RING.toFixed(2)}" stroke-dashoffset="${RING.toFixed(2)}" transform="rotate(-90 44 44)"/></svg>`,
  });
  const arc = ring.querySelector('.m-ring__arc');
  const pctEl = h('span', { class: 'm-ring__pct tabular' });
  const phaseEl = h('p', { class: 'm-overlay__phase', 'aria-live': 'polite' });
  const cancelBtn = iconButton({ icon: 'x', label: 'm.cancel', cls: 'm-overlay__cancel m-iconbtn--filled', onClick: () => actions.cancel() });
  const progressbar = h('div', { class: 'm-ring-wrap', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, ring, pctEl);
  const overlay = h('div', { class: 'm-overlay', hidden: true }, h('div', { class: 'm-overlay__card' }, progressbar, phaseEl, cancelBtn));

  let overlaySig = '';
  function paintOverlay(s) {
    const p = s.progress;
    const engine = p && p.phase === 'engine';
    const ratio = p && typeof p.ratio === 'number' && Number.isFinite(p.ratio) ? Math.min(1, Math.max(0, p.ratio)) : null;
    const pct = ratio == null ? null : Math.round(ratio * 100);
    let label;
    if (engine) label = t('export.engine');
    else if (s.status === 'decoding') label = t('m.loading.decoding');
    else label = t('m.loading.fetching');
    const sig = `${label}|${pct}`;
    if (sig === overlaySig) return;
    overlaySig = sig;
    setText(phaseEl, label);
    progressbar.setAttribute('aria-label', label);
    progressbar.classList.toggle('is-indeterminate', pct == null);
    if (pct == null) {
      progressbar.removeAttribute('aria-valuenow');
      setText(pctEl, '');
      arc.style.strokeDashoffset = '';
    } else {
      progressbar.setAttribute('aria-valuenow', String(pct));
      setText(pctEl, t('m.percent', { value: pct }));
      arc.style.strokeDashoffset = String(RING * (1 - pct / 100));
    }
  }

  // ---------------------------------------------------------------- layout
  const content = h(
    'div',
    { class: 'm-content m-home__content' },
    form,
    errorSlot,
    tiles,
    hint,
    appCard,
    footer,
  );
  const el = h('section', { class: 'm-screen m-home' }, content, overlay, fileInput);

  // drag & drop a file onto the page (web, pointer devices)
  const onDragOver = (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    el.classList.add('is-dragover');
  };
  const onDragLeave = (e) => {
    if (e.target === el || !el.contains(e.relatedTarget)) el.classList.remove('is-dragover');
  };
  const onDrop = (e) => {
    el.classList.remove('is-dragover');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    if (!overlay.hidden) return;
    startFile(f);
  };
  el.addEventListener('dragover', onDragOver);
  el.addEventListener('dragleave', onDragLeave);
  el.addEventListener('drop', onDrop);

  let loading = false;
  function update(s, screen) {
    renderError(s);
    const nowLoading = screen === 'loading';
    if (nowLoading) paintOverlay(s);
    if (nowLoading !== loading) {
      const overlayHadFocus = overlay.contains(document.activeElement); // before it is hidden
      loading = nowLoading;
      overlay.hidden = !loading;
      content.inert = loading;
      if (loading) {
        overlaySig = '';
        paintOverlay(s);
        cancelBtn.focus({ preventScroll: true });
      } else if (overlayHadFocus || document.activeElement === document.body) {
        input.focus({ preventScroll: true }); // cancelled or failed: back to the link field
      }
    }
  }

  return {
    el,
    update,
    relabel() {
      relabel(el);
      errorSig = '';
      overlaySig = '';
      update(store.get(), loading ? 'loading' : 'home');
    },
    destroy() {
      destroyed = true;
      if (ctx.setLinkField) ctx.setLinkField = null;
      el.removeEventListener('dragover', onDragOver);
      el.removeEventListener('dragleave', onDragLeave);
      el.removeEventListener('drop', onDrop);
    },
  };
}
