// "Set as…" sheet (Result, app only): Ringtone / Notification / Alarm, preselected from the preset.
// A tap applies immediately. 'needs-permission' swaps the body for the permission explainer.
import { soundTypeForPreset } from '../controller.js';
import { createErrorAlert } from './alert.js';
import { h, icon, t } from './dom.js';

const TYPES = [
  ['ringtone', 'bell', 'm.setAs.ringtone'],
  ['notification', 'message-dot', 'm.setAs.notification'],
  ['alarm', 'alarm', 'm.setAs.alarm'],
];

export function openSetAsSheet(ctx) {
  const { sheets, actions, platform, store, toast } = ctx;
  const suggested = soundTypeForPreset(store.get().output.presetId);

  return sheets.open({
    titleKey: 'm.setAs.title',
    cls: 'm-sheet--setas',
    build(body, api) {
      let busy = false;
      let destroyed = false;
      let view = 'choose'; // 'choose' | 'permission' | 'unsupported'
      let pending = suggested;
      let error = null;
      const rows = {};
      const alertSlot = h('div', { class: 'm-setas__alert' });

      async function apply(type) {
        if (busy) return;
        busy = true;
        pending = type;
        error = null;
        view = 'choose';
        render();
        let res;
        try {
          res = await actions.setAsSound(type);
        } catch {
          res = { ok: false, error: { code: 'generic', where: 'export' } };
        }
        busy = false;
        if (destroyed) return;
        if (res.ok) {
          api.close();
          toast(t(`m.setAs.done.${type}`), { kind: 'success' });
          return;
        }
        if (res.status === 'needs-permission') view = 'permission';
        else if (res.status === 'unsupported' || res.unsupported) view = 'unsupported';
        else if (!res.aborted) error = res.error || { code: 'generic', where: 'export' };
        render(view !== 'choose');
      }

      const list = h('div', { class: 'm-setas' });
      for (const [type, glyph, key] of TYPES) {
        const b = h(
          'button',
          { type: 'button', class: `m-setas__row${type === suggested ? ' is-suggested' : ''}`, 'data-type': type },
          h('span', { class: 'm-setas__icon', html: icon(glyph, { size: 26 }) }),
          h('span', { class: 'm-setas__label', i18n: key }),
          h('span', { class: 'm-setas__go', html: icon('arrow-right', { size: 20 }) }),
        );
        b.addEventListener('click', () => apply(type));
        rows[type] = b;
        list.append(b);
      }

      const explain = h('div', { class: 'm-explain' });

      function buildExplain() {
        explain.textContent = '';
        if (view === 'permission') {
          explain.append(
            h('span', { class: 'm-explain__icon', html: icon('bell-check', { size: 32 }) }),
            h('h3', { class: 'm-explain__title', i18n: 'm.setAs.permission.title' }),
            h('p', { class: 'm-explain__body', i18n: 'm.setAs.permission.body' }),
            h(
              'div',
              { class: 'm-explain__buttons' },
              h('button', {
                type: 'button',
                class: 'btn btn--primary',
                i18n: 'm.setAs.permission.open',
                on: { click: () => platform.openWriteSettings && platform.openWriteSettings() },
              }),
              h('button', { type: 'button', class: 'btn btn--secondary', i18n: 'm.retry', on: { click: () => apply(pending) } }),
            ),
          );
        } else {
          explain.append(
            h('span', { class: 'm-explain__icon', html: icon('info', { size: 32 }) }),
            h('p', { class: 'm-explain__body', i18n: 'm.setAs.unsupported' }),
          );
          if (typeof platform.openSoundSettings === 'function') {
            explain.append(
              h(
                'div',
                { class: 'm-explain__buttons' },
                h('button', { type: 'button', class: 'btn btn--primary', i18n: 'm.setAs.openSound', on: { click: () => platform.openSoundSettings() } }),
              ),
            );
          }
        }
      }

      function render(focusFirst = false) {
        const choose = view === 'choose';
        list.hidden = !choose;
        explain.hidden = choose;
        for (const [type, b] of Object.entries(rows)) {
          b.disabled = busy;
          if (busy && type === pending) b.setAttribute('aria-busy', 'true');
          else b.removeAttribute('aria-busy');
          b.querySelector('.m-setas__go').innerHTML = icon(busy && type === pending ? 'refresh' : 'arrow-right', { size: 20 });
        }
        alertSlot.textContent = '';
        if (error && choose) {
          alertSlot.append(
            createErrorAlert(error, {
              app: true,
              onAction: (action) => {
                if (action === 'open-settings' && platform.openWriteSettings) platform.openWriteSettings();
                else apply(pending);
              },
            }),
          );
        }
        if (!choose) buildExplain();
        if (focusFirst) {
          const el = (choose ? list : explain).querySelector('button, a');
          if (el) el.focus({ preventScroll: true });
        }
      }

      body.append(list, explain, alertSlot);
      render();
      return {
        relabel: () => render(),
        destroy() {
          destroyed = true;
        },
      };
    },
  });
}
