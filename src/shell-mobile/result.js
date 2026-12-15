// Result: preview card (play/pause, mini waveform, rename, meta), 2x2 actions (Save / Share / Set as… / New),
// "Edit again". Web shows the ringtone how-to where the app offers "Set as…".
import { FORMATS } from '../lib/formats.js';
import { formatBytes, formatTime } from '../lib/download.js';
import { createErrorAlert } from './alert.js';
import { h, icon, iconButton, relabel, setHidden, setText, t } from './dom.js';
import { openSetAsSheet } from './setas-sheet.js';

const BAR_STEP = 4;

function fmtDuration(sec) {
  const s = formatTime(sec);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

export function createResult(ctx) {
  const { store, actions, platform } = ctx;
  let destroyed = false;

  // ---------------------------------------------------------------- audio preview
  const audio = new Audio();
  audio.preload = 'metadata';
  let currentUrl = null;
  let playing = false;
  let raf = 0;

  const playBtn = h('button', { type: 'button', class: 'm-play', 'aria-label': t('trim.play'), 'data-tooltip': t('trim.play') });
  const setPlayIcon = () => {
    playBtn.innerHTML = icon(playing ? 'pause' : 'play', { size: 30 });
    const label = t(playing ? 'trim.pause' : 'trim.play');
    playBtn.setAttribute('aria-label', label);
    playBtn.setAttribute('data-tooltip', label);
    playBtn.setAttribute('aria-pressed', String(playing));
  };
  setPlayIcon();
  playBtn.addEventListener('click', () => {
    if (!currentUrl) return;
    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0;
      audio.play().catch(() => {});
    } else audio.pause();
  });

  const canvas = h('canvas', { class: 'm-wave', 'aria-hidden': 'true' });
  let drawn = { w: 0, h: 0, ratio: -1 };
  let colors = null;

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    colors = { idle: cs.getPropertyValue('--wave-idle').trim() || '#C9CBE0', played: cs.getPropertyValue('--accent').trim() || '#FF4D7E' };
  }

  function drawWave(force = false) {
    const s = store.get();
    const media = s.media;
    const w = canvas.clientWidth;
    const hh = canvas.clientHeight;
    if (!media || !media.peaks || !w || !hh) return;
    const ratio = audio.duration > 0 ? Math.min(1, audio.currentTime / audio.duration) : 0;
    if (!force && drawn.w === w && drawn.h === hh && Math.abs(drawn.ratio - ratio) < 0.002) return;
    if (!colors) readColors();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
    }
    const ctx2 = canvas.getContext('2d');
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2.clearRect(0, 0, w, hh);
    const n = media.peaks.length;
    const dur = media.duration || 1;
    const i0 = Math.max(0, Math.floor((s.trim.start / dur) * n));
    const i1 = Math.min(n, Math.max(i0 + 1, Math.ceil((s.trim.end / dur) * n)));
    const bars = Math.max(1, Math.floor(w / BAR_STEP));
    const span = (i1 - i0) / bars;
    ctx2.lineCap = 'round';
    ctx2.lineWidth = 2.5;
    for (let b = 0; b < bars; b++) {
      const from = i0 + Math.floor(b * span);
      const to = Math.max(from + 1, i0 + Math.floor((b + 1) * span));
      let peak = 0;
      for (let i = from; i < to && i < n; i++) if (media.peaks[i] > peak) peak = media.peaks[i];
      const x = b * BAR_STEP + BAR_STEP / 2;
      const half = Math.max(1.5, Math.min(1, peak * 1.15) * (hh / 2 - 2));
      ctx2.strokeStyle = (b + 0.5) / bars <= ratio ? colors.played : colors.idle;
      ctx2.beginPath();
      ctx2.moveTo(x, hh / 2 - half);
      ctx2.lineTo(x, hh / 2 + half);
      ctx2.stroke();
    }
    drawn = { w, h: hh, ratio };
  }

  const tick = () => {
    raf = 0;
    drawWave();
    if (playing) raf = requestAnimationFrame(tick);
  };
  const onPlay = () => {
    playing = true;
    setPlayIcon();
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const onStop = () => {
    playing = false;
    setPlayIcon();
    drawWave();
  };
  audio.addEventListener('play', onPlay);
  audio.addEventListener('pause', onStop);
  audio.addEventListener('ended', onStop);
  audio.addEventListener('loadedmetadata', () => drawWave(true));

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => drawWave(true)) : null;
  if (ro) ro.observe(canvas);
  const themeObs = new MutationObserver(() => {
    colors = null;
    drawWave(true);
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const onMq = () => {
    colors = null;
    drawWave(true);
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', onMq);

  // ---------------------------------------------------------------- name + meta
  const nameText = h('p', { class: 'm-result__name' });
  const renameBtn = iconButton({ icon: 'pencil', label: 'm.result.rename', cls: 'm-result__rename' });
  const nameInput = h('input', {
    type: 'text',
    class: 'input m-result__input',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    maxlength: '120',
    'data-i18n-attr': 'aria-label:m.result.rename',
    'aria-label': t('m.result.rename'),
  });
  const extEl = h('span', { class: 'm-result__ext tabular', 'aria-hidden': 'true' });
  const doneBtn = iconButton({ icon: 'check-circle', label: 'm.done', cls: 'm-result__done' });
  const nameView = h('div', { class: 'm-result__row' }, nameText, renameBtn);
  const nameEdit = h('div', { class: 'm-result__row m-result__row--edit', hidden: true }, nameInput, extEl, doneBtn);
  const metaEl = h('p', { class: 'm-result__meta tabular' });
  let renaming = false;

  function startRename() {
    const s = store.get();
    renaming = true;
    nameInput.value = s.output.filename || '';
    nameView.hidden = true;
    nameEdit.hidden = false;
    nameInput.focus();
    nameInput.select();
  }
  function endRename(commit) {
    if (!renaming) return;
    renaming = false;
    if (commit) actions.setOutput({ filename: nameInput.value.trim() });
    nameEdit.hidden = true;
    nameView.hidden = false;
    paintMeta(store.get());
    if (commit || document.activeElement === document.body) renameBtn.focus({ preventScroll: true });
  }
  renameBtn.addEventListener('click', startRename);
  doneBtn.addEventListener('click', () => endRename(true));
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      endRename(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endRename(false);
    }
  });
  nameInput.addEventListener('blur', (e) => {
    // tapping the ✓ button commits through its own handler; any other blur keeps the edit
    if (e.relatedTarget === doneBtn) return;
    endRename(true);
  });

  const previewCard = h(
    'div',
    { class: 'm-card m-preview' },
    h('div', { class: 'm-preview__top' }, playBtn, canvas),
    nameView,
    nameEdit,
    metaEl,
  );

  // ---------------------------------------------------------------- actions
  const alertSlot = h('div', { class: 'm-result__alert' });
  let alertSig = '';
  let alertErr = null;
  const showError = (err) => {
    alertErr = err;
    alertSig = '';
    paintAlert(store.get());
  };
  function paintAlert(s) {
    const sig = alertErr ? `${alertErr.code}|${s.lang}` : '';
    if (sig === alertSig) return;
    alertSig = sig;
    alertSlot.textContent = '';
    if (!alertErr) return;
    alertSlot.append(
      createErrorAlert(alertErr, {
        app: ctx.native,
        onAction: (action) => {
          if (action === 'open-settings' && platform.openWriteSettings) platform.openWriteSettings();
          else {
            alertErr = null;
            paintAlert(store.get());
            if (alertSrc === 'share') onShare();
            else onSave();
          }
        },
      }),
    );
  }
  let alertSrc = 'save';

  const action = (glyph, key, cls, onClick) =>
    h(
      'button',
      { type: 'button', class: `m-action ${cls}`, on: { click: onClick } },
      h('span', { class: 'm-action__icon', html: icon(glyph, { size: 28 }) }),
      h('span', { class: 'm-action__label', i18n: key }),
    );

  let saving = false;
  async function onSave() {
    if (saving) return;
    saving = true;
    saveBtn.disabled = true;
    alertErr = null;
    alertSrc = 'save';
    paintAlert(store.get());
    const res = await actions.saveResult();
    saving = false;
    if (destroyed) return;
    saveBtn.disabled = false;
    if (res.ok) {
      const key = platform.kind === 'web' ? 'm.saved.file' : `m.saved.${res.collection}`;
      ctx.toast(t(key), { kind: 'success' });
    } else if (!res.aborted && res.error) {
      showError(res.error);
    }
  }
  async function onShare() {
    alertErr = null;
    alertSrc = 'share';
    paintAlert(store.get());
    const res = await actions.shareResult();
    if (destroyed) return;
    if (!res.ok && !res.aborted && res.error) showError(res.error);
  }

  const saveBtn = action('download', 'm.result.save', 'm-action--primary', onSave);
  const shareBtn = action('share', 'm.result.share', '', onShare);
  const setAsBtn = action('bell-check', 'm.result.setAs', '', () => openSetAsSheet(ctx));
  const newBtn = action('plus-circle', 'm.result.new', '', () => actions.reset());
  const showShare = typeof platform.canShare === 'function' && !!safe(() => platform.canShare());
  const showSetAs = !!platform.canSetSound && typeof platform.setAsSound === 'function';
  const grid = h('div', { class: 'm-actions' }, saveBtn);
  if (showShare) grid.append(shareBtn);
  if (showSetAs) grid.append(setAsBtn);
  grid.append(newBtn);

  // how-to (web only: the app has "Set as…")
  const helpBody = h('p', { class: 'm-help__body' });
  const help = h(
    'details',
    { class: 'm-help', hidden: true },
    h('summary', { class: 'm-help__summary' }, h('span', { html: icon('info', { size: 20 }) }), h('span', { i18n: 'export.help.title' })),
    helpBody,
  );

  const editAgain = h('button', {
    type: 'button',
    class: 'btn btn--ghost m-editagain',
    i18n: 'm.result.editAgain',
    on: { click: () => ctx.editAgain() },
  });

  const content = h('div', { class: 'm-content m-result__content' }, previewCard, alertSlot, grid, showSetAs ? null : help, editAgain);
  const el = h('section', { class: 'm-screen m-result' }, content);

  // ---------------------------------------------------------------- update
  function paintMeta(s) {
    const r = s.result;
    if (!r) return;
    const f = FORMATS[r.format];
    const meta = `${f ? f.id.toUpperCase() : String(r.format || '')} · ${fmtDuration(s.trim.end - s.trim.start)} · ${formatBytes(r.size, s.lang)}`;
    setText(nameText, r.filename);
    setText(metaEl, meta);
    setText(extEl, f ? f.ext : '');
  }

  let waveSig = '';
  function update(s) {
    const r = s.result;
    if (!r) return;
    if (r.url !== currentUrl) {
      currentUrl = r.url;
      audio.src = r.url;
      audio.load();
      playing = false;
      setPlayIcon();
    }
    if (!renaming) paintMeta(s);
    // how-to for the two phone-ringtone presets
    const pid = s.output.presetId;
    const showHelp = !showSetAs && (pid === 'iphone' || pid === 'android');
    setHidden(help, !showHelp);
    if (showHelp) setText(helpBody, t(`export.help.${pid}`));
    paintAlert(s);
    const ws = `${s.media && s.media.duration}|${s.trim.start}|${s.trim.end}`;
    if (ws !== waveSig) {
      waveSig = ws;
      requestAnimationFrame(() => !destroyed && drawWave(true));
    }
  }

  requestAnimationFrame(() => !destroyed && drawWave(true));

  return {
    el,
    update,
    relabel() {
      relabel(el);
      setPlayIcon();
      alertSig = '';
      update(store.get());
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (ro) ro.disconnect();
      themeObs.disconnect();
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq);
    },
  };
}

function safe(fn) {
  try {
    return fn();
  } catch {
    return false;
  }
}
