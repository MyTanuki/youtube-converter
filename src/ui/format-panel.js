// Step 3 — Format card: preset chips, format radios, quality, normalize, filename.
import { FORMATS, PRESETS } from '../lib/formats.js';
import { sanitizeFilename } from '../lib/download.js';
import './format-panel.css';

const BUSY = new Set(['fetching', 'decoding', 'loading-engine', 'converting']);
const FORMAT_ORDER = ['mp3', 'm4a', 'm4r', 'wav', 'ogg', 'flac', 'opus'];

const SVG_ATTRS =
  'viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
const ICONS = {
  iphone: `<svg ${SVG_ATTRS}><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>`,
  android: `<svg ${SVG_ATTRS}><rect x="4.5" y="2.5" width="10" height="19" rx="2.5"/><path d="M18 8.5a5 5 0 0 1 0 7M20.5 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  notify: `<svg ${SVG_ATTRS}><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/></svg>`,
  full: `<svg ${SVG_ATTRS}><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>`,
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
  let ui = null; // references to live nodes, rebuilt on language change
  let unsub = null;
  let qualityFormat = null;
  let nameDirty = false;
  let lastLang = store.get().lang;

  function build() {
    root.textContent = '';
    qualityFormat = null;
    nameDirty = false;

    // Preset chips
    const chipsLabelId = 'format-presets-label';
    const chips = PRESETS.map((p) => {
      const btn = h(
        'button',
        { type: 'button', class: 'chip format-chip', 'aria-pressed': 'false', 'data-preset': p.id },
        svg(ICONS[p.id] || ICONS.full),
        h('span', { class: 'format-chip__label', text: t(`preset.${p.id}`) }),
      );
      btn.addEventListener('click', () => actions.applyPreset(p.id));
      return btn;
    });
    const presetHint = h('p', { class: 'format-hint', id: 'format-preset-hint', 'aria-live': 'polite' });
    const chipRow = h('div', { class: 'format-chips', role: 'group', 'aria-labelledby': chipsLabelId }, chips);

    // Format radios
    const radios = FORMAT_ORDER.filter((id) => FORMATS[id]).map((id) => {
      const fullName = t(FORMATS[id].labelKey);
      const code = id === 'opus' ? 'Opus' : FORMATS[id].ext.slice(1).toUpperCase();
      const input = h('input', {
        type: 'radio',
        name: 'format-type',
        value: id,
        class: 'format-radio__input',
        'aria-label': fullName,
      });
      input.addEventListener('change', () => {
        if (!input.checked) return;
        const f = FORMATS[id];
        actions.setOutput({ format: id, bitrate: f.defaultBitrate, sampleRate: f.sampleRate });
      });
      const label = h(
        'label',
        { class: 'format-radio', title: fullName },
        input,
        h('span', { class: 'format-radio__text', text: code }),
      );
      return { id, input, label };
    });

    // Quality
    const select = h('select', { id: 'format-quality', class: 'select format-select' });
    select.addEventListener('change', () => {
      const n = Number(select.value);
      if (Number.isFinite(n)) actions.setOutput({ bitrate: n });
    });
    const qualityField = h(
      'div',
      { class: 'field format-field format-quality' },
      h('label', { class: 'label', for: 'format-quality', text: t('format.quality') }),
      select,
    );
    const losslessBadge = h(
      'div',
      { class: 'field format-field format-quality format-quality--lossless', hidden: true },
      h('span', { class: 'label', text: t('format.quality') }),
      h('span', { class: 'badge format-badge', text: t('format.lossless') }),
    );

    // Normalize switch
    const normInput = h('input', {
      type: 'checkbox',
      role: 'switch',
      id: 'format-normalize',
      class: 'format-switch__input',
      'aria-describedby': 'format-normalize-hint',
    });
    normInput.addEventListener('change', () => actions.setOutput({ normalize: normInput.checked }));
    const normalize = h(
      'div',
      { class: 'format-normalize' },
      h(
        'label',
        { class: 'format-switch', for: 'format-normalize' },
        normInput,
        h('span', { class: 'format-switch__track', 'aria-hidden': 'true' }, h('span', { class: 'format-switch__thumb' })),
        h('span', { class: 'format-switch__text', text: t('format.normalize') }),
      ),
      h('p', { class: 'format-hint', id: 'format-normalize-hint', text: t('format.normalizeHint') }),
    );

    // Filename
    const nameInput = h('input', {
      type: 'text',
      id: 'format-filename',
      class: 'input format-filename__input',
      maxlength: '80',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const extSuffix = h('span', { class: 'format-filename__ext', 'aria-hidden': 'true' });
    const commitName = () => {
      if (!nameDirty) return;
      nameDirty = false;
      const clean = sanitizeFilename(nameInput.value);
      nameInput.value = clean;
      if (clean !== store.get().output.filename) actions.setOutput({ filename: clean });
    };
    // Keep state in step with what is typed (unsanitized, so the caret never jumps and a
    // Convert click straight after typing uses the typed name); sanitize on blur/Enter only.
    nameInput.addEventListener('input', () => {
      nameDirty = true;
      if (nameInput.value !== store.get().output.filename) actions.setOutput({ filename: nameInput.value });
    });
    nameInput.addEventListener('change', commitName);
    nameInput.addEventListener('blur', commitName);
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitName();
      }
    });
    const filename = h(
      'div',
      { class: 'field format-field format-filename' },
      h('label', { class: 'label', for: 'format-filename', text: t('format.filename') }),
      h('div', { class: 'format-filename__row' }, nameInput, extSuffix),
    );

    const card = h(
      'div',
      { class: 'card format-card' },
      h('h2', { class: 'card__title', text: t('steps.format') }),
      h(
        'div',
        { class: 'format-section' },
        h('span', { class: 'label', id: chipsLabelId, text: t('format.presets') }),
        chipRow,
        presetHint,
      ),
      h(
        'fieldset',
        { class: 'format-section format-fieldset' },
        h('legend', { class: 'label', text: t('format.type') }),
        h('div', { class: 'radio-grid format-grid' }, radios.map((r) => r.label)),
      ),
      h('div', { class: 'format-row' }, qualityField, losslessBadge, normalize),
      filename,
    );

    root.append(card);
    ui = { card, chips, presetHint, radios, select, qualityField, losslessBadge, normInput, nameInput, extSuffix };
  }

  function fillQuality(format, bitrate) {
    const f = FORMATS[format];
    const { select } = ui;
    if (qualityFormat !== format) {
      qualityFormat = format;
      select.textContent = '';
      for (const b of f.bitrates) select.append(h('option', { value: b, text: `${b} kbps` }));
    }
    const wanted = f.bitrates.includes(bitrate) ? bitrate : f.defaultBitrate;
    if (wanted != null) select.value = String(wanted);
  }

  function update(s) {
    if (!ui) return;
    const locked = !s.media;
    const busy = BUSY.has(s.status);
    const disabled = locked || busy;
    const out = s.output;
    const f = FORMATS[out.format] || FORMATS.mp3;

    if (locked) ui.card.setAttribute('aria-disabled', 'true');
    else ui.card.removeAttribute('aria-disabled');

    for (const btn of ui.chips) {
      const on = btn.dataset.preset === out.presetId;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.disabled = disabled;
    }
    const active = PRESETS.find((p) => p.id === out.presetId);
    ui.presetHint.textContent = active ? t(`preset.${active.id}.hint`) : '';

    for (const r of ui.radios) {
      r.input.checked = r.id === out.format;
      r.input.disabled = disabled;
    }

    ui.qualityField.hidden = f.lossless;
    ui.losslessBadge.hidden = !f.lossless;
    if (!f.lossless) fillQuality(out.format, out.bitrate);
    ui.select.disabled = disabled;

    ui.normInput.checked = !!out.normalize;
    ui.normInput.disabled = disabled;

    ui.extSuffix.textContent = f.ext;
    ui.nameInput.disabled = disabled;
    // never overwrite what the user is typing
    if (document.activeElement !== ui.nameInput && ui.nameInput.value !== out.filename) {
      ui.nameInput.value = out.filename || '';
    }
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
      // i18n may switch just after the store; defer so t() sees the new language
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
      root.textContent = '';
      ui = null;
    },
  };
}
