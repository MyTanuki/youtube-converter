// Settings sheet (the one gear icon): theme, language, [app: download engine], About.
import { version as APP_VERSION } from '../../package.json';
import { h, icon, t, setText } from './dom.js';

const THEMES = [
  ['system', 'contrast', 'm.theme.system'],
  ['light', 'sun', 'm.theme.light'],
  ['dark', 'moon', 'm.theme.dark'],
];
const LANGS = [
  ['th', 'TH', 'm.lang.th'],
  ['en', 'EN', 'm.lang.en'],
];
const REPO = 'https://github.com/MyTanuki/youtube-converter';

function sourceUrl() {
  const host = location.hostname;
  const repo = location.pathname.split('/').filter(Boolean)[0];
  if (host.endsWith('.github.io') && repo) return `https://github.com/${host.split('.')[0]}/${repo}`;
  return REPO;
}

export function openSettingsSheet(ctx) {
  const { sheets, store, platform, toast } = ctx;
  const hasEngine = ctx.native && typeof platform.engineInfo === 'function';

  return sheets.open({
    titleKey: 'nav.settings',
    cls: 'm-sheet--settings',
    build(body) {
      // ---- theme
      const themeBtns = {};
      const themeGroup = h('div', { class: 'm-seg', role: 'group', 'aria-labelledby': 'm-set-theme' });
      for (const [id, glyph, key] of THEMES) {
        const b = h(
          'button',
          { type: 'button', class: 'm-seg__btn', 'data-theme-id': id },
          h('span', { html: icon(glyph, { size: 22 }) }),
          h('span', { class: 'm-seg__text', i18n: key }),
        );
        b.addEventListener('click', () => ctx.setTheme(id));
        themeBtns[id] = b;
        themeGroup.append(b);
      }
      // ---- language
      const langBtns = {};
      const langGroup = h('div', { class: 'm-seg', role: 'group', 'aria-labelledby': 'm-set-lang' });
      for (const [code, short, key] of LANGS) {
        const b = h('button', { type: 'button', class: 'm-seg__btn', lang: code, 'data-lang': code, 'aria-label': t(key), 'data-i18n-attr': `aria-label:${key}` }, h('span', { class: 'm-seg__text', text: short }));
        b.addEventListener('click', () => ctx.setLang(code));
        langBtns[code] = b;
        langGroup.append(b);
      }

      body.append(
        h('div', { class: 'm-row' }, h('h3', { class: 'm-row__label', id: 'm-set-theme', i18n: 'm.settings.theme' }), themeGroup),
        h('div', { class: 'm-row' }, h('h3', { class: 'm-row__label', id: 'm-set-lang', i18n: 'm.settings.language' }), langGroup),
      );

      // ---- download engine (app only)
      let engineVersion = null;
      let engineBusy = false;
      let engineMsg = null; // {kind:'ok'|'fail', version?}
      let engineVerEl = null;
      let engineBtn = null;
      let engineStatus = null;
      const paintEngine = () => {
        if (!engineVerEl) return;
        setText(engineVerEl, engineVersion ? t('m.settings.engineVersion', { version: engineVersion }) : '');
        engineBtn.disabled = engineBusy || typeof platform.updateEngine !== 'function';
        engineBtn.querySelector('[data-label]').textContent = engineBusy ? t('m.settings.engineUpdating') : t('m.settings.engineUpdate');
        engineBtn.setAttribute('aria-busy', String(engineBusy));
        engineStatus.textContent = engineMsg
          ? engineMsg.kind === 'ok' ? t('m.settings.engineUpdated', { version: engineMsg.version }) : t('m.settings.engineFailed')
          : '';
        engineStatus.className = `m-row__status${engineMsg ? ` is-${engineMsg.kind}` : ''}`;
      };
      let destroyed = false;
      if (hasEngine) {
        engineVerEl = h('p', { class: 'm-row__value tabular' });
        engineStatus = h('p', { class: 'm-row__status', role: 'status' });
        engineBtn = h(
          'button',
          { type: 'button', class: 'btn btn--secondary m-engine-btn' },
          h('span', { html: icon('refresh', { size: 20 }) }),
          h('span', { 'data-label': '' }),
        );
        engineBtn.addEventListener('click', async () => {
          if (engineBusy) return;
          engineBusy = true;
          engineMsg = null;
          paintEngine();
          try {
            const res = await platform.updateEngine();
            engineVersion = (res && res.ytdlp) || engineVersion;
            engineMsg = { kind: 'ok', version: engineVersion || '' };
          } catch {
            engineMsg = { kind: 'fail' };
          }
          engineBusy = false;
          if (!destroyed) paintEngine();
        });
        body.append(
          h(
            'div',
            { class: 'm-row' },
            h('h3', { class: 'm-row__label', i18n: 'm.settings.engine' }),
            h('div', { class: 'm-row__line' }, engineVerEl, engineBtn),
            engineStatus,
          ),
        );
        paintEngine();
        Promise.resolve()
          .then(() => platform.engineInfo())
          .then((info) => {
            engineVersion = (info && info.ytdlp) || null;
            if (!destroyed) paintEngine();
          })
          .catch(() => {});
      }

      // ---- about
      const link = h(
        'a',
        { class: 'm-link-row', href: sourceUrl(), target: '_blank', rel: 'noopener noreferrer' },
        h('span', { i18n: 'footer.source' }),
        h('span', { html: icon('external', { size: 20 }) }),
      );
      const versionEl = h('p', { class: 'm-row__value tabular' });
      body.append(
        h(
          'div',
          { class: 'm-row m-about' },
          h('h3', { class: 'm-row__label', i18n: 'm.settings.about' }),
          versionEl,
          h('p', { class: 'm-about__text', i18n: 'disclaimer.short' }),
          h('p', { class: 'm-about__text', i18n: 'm.settings.privacyBody' }),
          link,
        ),
      );

      function paint(s) {
        const theme = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system';
        for (const [id, b] of Object.entries(themeBtns)) b.setAttribute('aria-pressed', String(id === theme));
        for (const [code, b] of Object.entries(langBtns)) b.setAttribute('aria-pressed', String(code === s.lang));
        setText(versionEl, t('m.settings.version', { version: `v${APP_VERSION}` }));
      }
      return {
        update: paint,
        relabel() {
          paintEngine();
        },
        destroy() {
          destroyed = true;
        },
      };
    },
  });
}
