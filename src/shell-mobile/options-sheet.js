// Options sheet (opened from the format chip on Edit): 7-format grid, quality, normalize,
// precise fades, file name. Replaces phase-1's Format card.
import { FORMATS } from '../lib/formats.js';
import { h, icon, t, setText } from './dom.js';

const FORMAT_ORDER = ['mp3', 'm4a', 'm4r', 'wav', 'flac', 'ogg', 'opus'];
const FADE_STEP = 0.5;

const fmtFade = (v) => t('m.fade.value', { value: (Math.round(v * 10) / 10).toFixed(1) });

/** "MP3 · 192 kbps" / "WAV · Lossless" for the format chip. */
export function formatSummary(output) {
  const f = FORMATS[output.format];
  if (!f) return '';
  const name = f.id.toUpperCase();
  const quality = f.lossless ? t('format.lossless') : t('m.edit.kbps', { value: output.bitrate });
  return `${name} · ${quality}`;
}

export function openOptionsSheet(ctx) {
  const { sheets, actions, store } = ctx;

  return sheets.open({
    titleKey: 'm.options.title',
    cls: 'm-sheet--options',
    build(body) {
      // ---- format grid
      const fmtBtns = {};
      const grid = h('div', { class: 'm-fmtgrid', role: 'group', 'aria-labelledby': 'm-opt-type' });
      for (const id of FORMAT_ORDER) {
        const f = FORMATS[id];
        const b = h('button', {
          type: 'button',
          class: 'm-fmt',
          'aria-pressed': 'false',
          'aria-label': t(f.labelKey),
          'data-fmt': id,
          text: id.toUpperCase(),
        });
        b.addEventListener('click', () => actions.setOutput({ format: id }));
        fmtBtns[id] = b;
        grid.append(b);
      }
      body.append(
        h('div', { class: 'm-row' }, h('h3', { class: 'm-row__label', id: 'm-opt-type', i18n: 'format.type' }), grid),
      );

      // ---- quality
      const qualityLabel = h('h3', { class: 'm-row__label', id: 'm-opt-quality', i18n: 'format.quality' });
      const qualitySeg = h('div', { class: 'm-seg m-seg--quality', role: 'group', 'aria-labelledby': 'm-opt-quality' });
      const lossless = h('p', { class: 'm-badge', i18n: 'format.lossless' });
      const qualityRow = h('div', { class: 'm-row' }, qualityLabel, qualitySeg, lossless);
      body.append(qualityRow);
      let qualityFor = '';
      const paintQuality = (output) => {
        const f = FORMATS[output.format];
        lossless.hidden = !f.lossless;
        qualitySeg.hidden = f.lossless;
        if (f.lossless) return;
        if (qualityFor !== output.format) {
          qualityFor = output.format;
          qualitySeg.textContent = '';
          for (const br of f.bitrates) {
            const b = h('button', { type: 'button', class: 'm-seg__btn', 'data-br': String(br), 'aria-pressed': 'false' }, h('span', { class: 'm-seg__text', text: String(br) }));
            b.setAttribute('aria-label', t('m.edit.kbps', { value: br }));
            b.addEventListener('click', () => actions.setOutput({ bitrate: br }));
            qualitySeg.append(b);
          }
        }
        for (const b of qualitySeg.children) b.setAttribute('aria-pressed', String(Number(b.dataset.br) === output.bitrate));
      };

      // ---- normalize
      const normBtn = h(
        'button',
        { type: 'button', class: 'switch m-switch', role: 'switch', 'aria-checked': 'false', 'aria-labelledby': 'm-opt-norm', 'aria-describedby': 'm-opt-norm-hint' },
      );
      normBtn.addEventListener('click', () => actions.setOutput({ normalize: normBtn.getAttribute('aria-checked') !== 'true' }));
      body.append(
        h(
          'div',
          { class: 'm-row m-row--switch' },
          h('span', { class: 'm-row__icon', html: icon('volume-normalize', { size: 24 }) }),
          h(
            'div',
            { class: 'm-row__text' },
            h('p', { class: 'm-row__label', id: 'm-opt-norm', i18n: 'format.normalize' }),
            h('p', { class: 'm-row__hint', id: 'm-opt-norm-hint', i18n: 'format.normalizeHint' }),
          ),
          normBtn,
        ),
      );

      // ---- fades (0.5 s steps)
      const fades = {};
      const fadeRow = h('div', { class: 'm-row' }, h('h3', { class: 'm-row__label', i18n: 'm.options.fadeFine' }));
      for (const [key, glyph, labelKey] of [['fadeIn', 'fade-in', 'm.fade.in'], ['fadeOut', 'fade-out', 'm.fade.out']]) {
        const input = h('input', {
          type: 'range',
          class: 'range m-range',
          min: '0',
          max: '5',
          step: String(FADE_STEP),
          value: '0',
          'aria-labelledby': `m-opt-${key}`,
        });
        const out = h('output', { class: 'm-range__value tabular', for: `m-opt-${key}` });
        input.addEventListener('input', () => {
          input.style.setProperty('--range-fill', `${(Number(input.value) / Number(input.max || 1)) * 100}%`);
          setText(out, fmtFade(Number(input.value)));
        });
        input.addEventListener('change', () => actions.setTrim({ [key]: Number(input.value) }));
        fades[key] = { input, out };
        fadeRow.append(
          h(
            'div',
            { class: 'm-range-row' },
            h('span', { class: 'm-range__icon', html: icon(glyph, { size: 20 }) }),
            h('span', { class: 'm-range__label', id: `m-opt-${key}`, i18n: labelKey }),
            out,
          ),
          input,
        );
      }
      body.append(fadeRow);

      // ---- file name (fixed extension)
      const nameInput = h('input', {
        type: 'text',
        class: 'input m-name__input',
        id: 'm-opt-name',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        maxlength: '120',
      });
      const ext = h('span', { class: 'm-name__ext tabular', 'aria-hidden': 'true' });
      const commitName = () => actions.setOutput({ filename: nameInput.value.trim() });
      nameInput.addEventListener('change', commitName);
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitName();
          nameInput.blur();
        } else if (e.key === 'Escape' && nameInput.value !== store.get().output.filename) {
          // Esc discards a half-typed name (the sheet stays open; a second Esc closes it)
          e.preventDefault();
          e.stopPropagation();
          nameInput.value = store.get().output.filename;
        }
      });
      body.append(
        h(
          'div',
          { class: 'm-row' },
          h('label', { class: 'm-row__label', for: 'm-opt-name', i18n: 'format.filename' }),
          h('div', { class: 'm-name' }, nameInput, ext),
        ),
      );

      function paint(s) {
        const busy = s.status === 'loading-engine' || s.status === 'converting';
        for (const [id, b] of Object.entries(fmtBtns)) {
          b.setAttribute('aria-pressed', String(id === s.output.format));
          b.disabled = busy;
        }
        paintQuality(s.output);
        for (const b of qualitySeg.children) b.disabled = busy;
        normBtn.setAttribute('aria-checked', String(!!s.output.normalize));
        normBtn.disabled = busy;

        const dur = s.media ? s.media.duration : 0;
        const half = Math.max(0, Math.min(5, (s.trim.end - s.trim.start) / 2));
        const max = Math.max(0, Math.floor(half / FADE_STEP) * FADE_STEP);
        for (const key of ['fadeIn', 'fadeOut']) {
          const { input, out } = fades[key];
          const v = Math.min(s.trim[key] || 0, max);
          if (input.max !== String(max)) input.max = String(max);
          if (document.activeElement !== input) input.value = String(v);
          input.disabled = busy || !dur || max <= 0;
          input.style.setProperty('--range-fill', `${max ? (Number(input.value) / max) * 100 : 0}%`);
          input.setAttribute('aria-valuetext', fmtFade(Number(input.value)));
          setText(out, fmtFade(Number(input.value)));
        }
        if (document.activeElement !== nameInput && nameInput.value !== s.output.filename) nameInput.value = s.output.filename;
        nameInput.disabled = busy;
        const f = FORMATS[s.output.format];
        setText(ext, f ? f.ext : '');
      }

      return {
        update: paint,
        relabel() {
          for (const [id, b] of Object.entries(fmtBtns)) b.setAttribute('aria-label', t(FORMATS[id].labelKey));
          for (const b of qualitySeg.children) b.setAttribute('aria-label', t('m.edit.kbps', { value: b.dataset.br }));
        },
      };
    },
  });
}
