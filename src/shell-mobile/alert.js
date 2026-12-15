// Error alerts: role="alert", icon + ONE short sentence + ONE action (docs/PHASE2-PLAN.md 3.7).
// The full phase-1 text (errors.*) sits behind a small "Details" toggle where it adds something.
import { h, icon, t, iconButton } from './dom.js';
import { errorInfo } from './router.js';

const ACTION_LABEL = {
  retry: 'm.retry',
  'paste-again': 'm.error.pasteAgain',
  'update-engine': 'm.error.updateEngine',
  'open-settings': 'm.error.openSettings',
  shorter: 'm.error.shorter',
};

// compact (bottom bar) actions: [glyph, label key]
const COMPACT_ICON = {
  retry: ['refresh', 'm.retry'],
  shorter: ['scissors', 'm.error.shorter'],
  'open-settings': ['settings', 'm.error.openSettings'],
};

function actionLabelKey(info) {
  if (info.action === 'choose-file') {
    return info.code === 'decode' || info.code === 'too-large' ? 'm.error.chooseAnother' : 'm.home.openFile';
  }
  return ACTION_LABEL[info.action] || 'm.retry';
}

/**
 * @param {object} error  state.error ({code, where, detail?}) or a {code, where} from an action result
 * @param {{app?:boolean, compact?:boolean, busy?:boolean, onAction:(action:string, btn:HTMLElement)=>void}} opts
 *   compact: "retry" becomes a 48px refresh icon button (export errors above the bottom bar)
 * @returns {HTMLElement}
 */
export function createErrorAlert(error, { app = false, native = app, compact = false, busy = false, onAction }) {
  const info = errorInfo(error, { app, native });
  const message = t(info.msg, info.vars);

  // Flat grid children: icon | message | action on the first row, then Details and its text under the message.
  const msg = h('p', { class: 'm-alert__msg', text: message });
  const extra = [];
  // the compact (bottom bar) variant stays one row: no Details toggle there
  if (info.full && !compact) {
    const full = t(info.full, info.vars);
    const detail = error && error.detail && info.code === 'app-ytdlp' ? String(error.detail) : '';
    const more = h('button', {
      type: 'button',
      class: 'm-alert__more',
      'aria-expanded': 'false',
      i18n: 'm.error.details',
    });
    const body = h('div', { class: 'm-alert__full', hidden: true }, h('p', { text: full }));
    if (detail) body.append(h('code', { class: 'm-alert__code', text: detail }));
    more.addEventListener('click', () => {
      const open = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
    });
    extra.push(more, body);
  }

  let actionEl;
  const compactIcon = compact ? COMPACT_ICON[info.action] : null;
  if (compactIcon) {
    // one row in the bottom bar: the action is an icon button (name + tooltip from its label)
    actionEl = iconButton({ icon: compactIcon[0], label: compactIcon[1], cls: 'm-alert__retry' });
  } else {
    actionEl = h('button', { type: 'button', class: 'btn btn--secondary m-alert__action', i18n: actionLabelKey(info) });
  }
  if (busy) actionEl.disabled = true;
  actionEl.addEventListener('click', () => onAction(info.action, actionEl));

  return h(
    'div',
    { class: `m-alert${compact ? ' m-alert--compact' : ''}`, role: 'alert', 'data-code': info.code },
    h('span', { class: 'm-alert__icon', html: icon('alert-triangle', { size: 22 }) }),
    msg,
    actionEl,
    ...extra,
  );
}

/** Web phone, platform link, no backend: one compact card with two ways forward. */
export function createNoBackendCard({ onOpenFile, getAppUrl }) {
  return h(
    'div',
    { class: 'm-alert m-alert--card', role: 'alert', 'data-code': 'no-backend' },
    h('span', { class: 'm-alert__icon', html: icon('info', { size: 22 }) }),
    h(
      'div',
      { class: 'm-alert__main' },
      h('p', { class: 'm-alert__msg', i18n: 'm.home.noBackend.title' }),
      h('p', { class: 'm-alert__body', i18n: 'm.home.noBackend.body' }),
      h(
        'div',
        { class: 'm-alert__buttons' },
        h('a', {
          class: 'btn btn--primary',
          href: getAppUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          i18n: 'm.home.getApp',
        }),
        h('button', { type: 'button', class: 'btn btn--secondary', i18n: 'm.home.openFile', on: { click: onOpenFile } }),
      ),
    ),
  );
}
