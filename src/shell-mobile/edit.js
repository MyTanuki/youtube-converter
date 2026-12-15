// Edit: compact trim panel, "Use as" preset row, format chip (-> Options sheet) and the fixed bottom
// bar with the ONE primary Convert button (turns into progress + cancel while converting).
import { PRESETS, checkDuration } from '../lib/formats.js';
import { mount as mountTrim } from '../ui/trim-panel.js';
import { createErrorAlert } from './alert.js';
import { h, icon, iconButton, relabel, setHidden, setText, t } from './dom.js';
import { formatSummary, openOptionsSheet } from './options-sheet.js';

const PRESET_ICON = { iphone: 'smartphone', android: 'bell', notify: 'message-dot', alarm: 'alarm', full: 'music' };
const BUSY = new Set(['loading-engine', 'converting']);

/**
 * Accessible name of a preset button. It always CONTAINS the visible short label (WCAG 2.5.3, label in name)
 * and adds the full name after it when that differs: 'Alert – Notification sound'.
 */
export function presetName(id) {
  const short = t(`preset.${id}.short`);
  const full = t(`preset.${id}`);
  return full.toLowerCase().includes(short.toLowerCase()) ? full : `${short} – ${full}`;
}

export function createEdit(ctx) {
  const { store, actions } = ctx;

  // ---------------------------------------------------------------- trim (compact variant)
  const trimHost = h('div', { class: 'm-card m-trim' });
  let trim = null;
  trim = mountTrim(trimHost, { store, actions, t, variant: 'compact' });

  // ---------------------------------------------------------------- presets
  const presetBtns = {};
  const presetRow = h('div', { class: 'm-presets', role: 'group', 'aria-labelledby': 'm-useas' });
  for (const p of PRESETS) {
    const b = h(
      'button',
      {
        type: 'button',
        class: 'm-preset',
        'aria-pressed': 'false',
        'data-preset': p.id,
        'aria-label': presetName(p.id),
      },
      h('span', { class: 'm-preset__icon', html: icon(PRESET_ICON[p.id] || 'music', { size: 26 }) }),
      h('span', { class: 'm-preset__label', i18n: `preset.${p.id}.short` }),
      h('span', { class: 'm-preset__check', html: icon('check-circle', { size: 18 }) }),
    );
    b.addEventListener('click', () => actions.applyPreset(p.id));
    presetBtns[p.id] = b;
    presetRow.append(b);
  }

  // ---------------------------------------------------------------- format chip
  const chipText = h('span', { class: 'm-formatchip__text tabular' });
  const chip = h(
    'button',
    { type: 'button', class: 'm-formatchip', 'aria-haspopup': 'dialog' },
    h('span', { html: icon('file-audio', { size: 24 }) }),
    chipText,
    h('span', { class: 'm-formatchip__chev', html: icon('chevron-down', { size: 22 }) }),
  );
  chip.addEventListener('click', () => openOptionsSheet(ctx));

  const content = h(
    'div',
    { class: 'm-content m-edit__content' },
    trimHost,
    h(
      'div',
      { class: 'm-edit__use' },
      h('h2', { class: 'm-section-title', id: 'm-useas', i18n: 'm.edit.useAs' }),
      presetRow,
    ),
    chip,
  );

  // ---------------------------------------------------------------- bottom bar
  const errorSlot = h('div', { class: 'm-bottom__alert' });
  const convertBtn = h(
    'button',
    { type: 'button', class: 'btn btn--primary btn--lg m-convert' },
    h('span', { html: icon('scissors', { size: 24 }) }),
    h('span', { i18n: 'export.convert' }),
  );
  convertBtn.addEventListener('click', () => actions.convert());

  const phaseEl = h('span', { class: 'm-prog__phase' });
  const pctEl = h('span', { class: 'm-prog__pct tabular' });
  const bar = h('div', { class: 'progress__bar' });
  const track = h('div', { class: 'progress m-prog__track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar);
  const cancelBtn = iconButton({ icon: 'x', label: 'm.cancel', cls: 'm-iconbtn--filled', onClick: () => actions.cancel() });
  const progress = h(
    'div',
    { class: 'm-prog', hidden: true },
    h('div', { class: 'm-prog__main' }, h('div', { class: 'm-prog__head' }, phaseEl, pctEl), track),
    cancelBtn,
  );
  const bottom = h('div', { class: 'm-bottom' }, h('div', { class: 'm-bottom__inner' }, errorSlot, convertBtn, progress));

  const el = h('section', { class: 'm-screen m-edit' }, content, bottom);

  // ---------------------------------------------------------------- update
  let presetSig = '';
  let errorSig = '';
  let progSig = '';
  let wasBusy = false;

  function focusEndHandle() {
    const hd = trimHost.querySelector('.trim-handle--end');
    if (hd) hd.focus({ preventScroll: false });
  }

  function paintError(s) {
    const err = s.error && s.error.where === 'export' ? s.error : null;
    const sig = err ? `${err.code}|${err.detail ?? ''}|${s.lang}` : '';
    if (sig === errorSig) return;
    errorSig = sig;
    errorSlot.textContent = '';
    if (!err) return;
    errorSlot.append(
      createErrorAlert(err, {
        compact: true,
        app: ctx.native && typeof ctx.platform.updateEngine === 'function',
        native: ctx.native,
        onAction: (action) => {
          if (action === 'shorter') focusEndHandle();
          else actions.convert();
        },
      }),
    );
  }

  function paintProgress(s) {
    const p = s.progress;
    const engine = s.status === 'loading-engine' || (p && p.phase === 'engine');
    const ratio = p && typeof p.ratio === 'number' && Number.isFinite(p.ratio) ? Math.min(1, Math.max(0, p.ratio)) : null;
    const pct = ratio == null ? null : Math.round(ratio * 100);
    const label = engine ? t('export.engine') : t('export.encoding');
    const sig = `${label}|${pct}`;
    if (sig === progSig) return;
    progSig = sig;
    setText(phaseEl, label);
    setText(pctEl, pct == null ? '' : t('m.percent', { value: pct }));
    track.setAttribute('aria-label', label);
    track.classList.toggle('is-indeterminate', pct == null);
    if (pct == null) {
      track.removeAttribute('aria-valuenow');
      bar.style.width = '';
    } else {
      track.setAttribute('aria-valuenow', String(pct));
      track.setAttribute('aria-valuetext', `${label} ${pct}%`);
      bar.style.width = `${pct}%`;
    }
  }

  function update(s) {
    const busy = BUSY.has(s.status);

    // presets
    const sig = `${s.output.presetId}|${busy}`;
    if (sig !== presetSig) {
      presetSig = sig;
      for (const [id, b] of Object.entries(presetBtns)) {
        b.setAttribute('aria-pressed', String(id === s.output.presetId));
        b.disabled = busy;
      }
    }
    // format chip
    const summary = formatSummary(s.output);
    setText(chipText, summary);
    chip.setAttribute('aria-label', t('m.edit.formatChip', { value: summary }));
    chip.disabled = busy;

    // bottom bar. Ask about focus BEFORE the progress view is hidden (a hidden node drops focus to <body>).
    const progressHadFocus = progress.contains(document.activeElement);
    const blocked = !busy && s.media && checkDuration(s.output.presetId, s.trim.end - s.trim.start).level === 'block';
    convertBtn.disabled = !!blocked || !s.media;
    setHidden(convertBtn, busy);
    setHidden(progress, !busy);
    if (busy) {
      paintProgress(s);
      if (!wasBusy) cancelBtn.focus({ preventScroll: true });
    } else {
      progSig = '';
      if (wasBusy && (progressHadFocus || document.activeElement === document.body)) convertBtn.focus({ preventScroll: true });
    }
    wasBusy = busy;
    paintError(s);
  }

  return {
    el,
    update,
    relabel() {
      relabel(el);
      for (const [id, b] of Object.entries(presetBtns)) b.setAttribute('aria-label', presetName(id));
      errorSig = '';
      progSig = '';
      presetSig = '';
      update(store.get());
    },
    destroy() {
      if (trim) trim.destroy();
      trim = null;
    },
  };
}
