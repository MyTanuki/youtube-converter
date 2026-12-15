// Bottom sheets on a native <dialog>: drag handle, scrim, Esc / back / scrim / drag-down close,
// focus kept inside (showModal), focus returned to the opener. One sheet at a time.
import { h, iconButton, relabel, t } from './dom.js';

let seq = 0;

/**
 * @param {HTMLElement} host   element the dialog is appended to (the shell root)
 * @param {{store:object, onChange?:()=>void}} deps
 */
export function createSheets(host, { store, onChange = () => {} }) {
  let current = null;

  function isOpen() {
    return !!current;
  }

  function closeTop() {
    if (!current) return false;
    current.close();
    return true;
  }

  /**
   * @param {{titleKey:string, build:(body:HTMLElement, api:{close:()=>void, setTitle:(key:string)=>void})=>({update?:(s:object)=>void, relabel?:()=>void, destroy?:()=>void}|void), cls?:string}} spec
   */
  function open({ titleKey, build, cls = '' }) {
    if (current) current.close();
    const id = `m-sheet-${++seq}`;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const title = h('h2', { class: 'm-sheet__title', id: `${id}-t`, tabindex: '-1', i18n: titleKey });
    const closeBtn = iconButton({ icon: 'x', label: 'm.close' });
    const grab = h('div', { class: 'm-sheet__grab', 'aria-hidden': 'true' }, h('span', { class: 'm-sheet__handle' }));
    const head = h('div', { class: 'm-sheet__head' }, title, closeBtn);
    const body = h('div', { class: 'm-sheet__body' });
    const panel = h('div', { class: 'm-sheet__panel' }, grab, head, body);
    const dlg = h('dialog', { class: `m-sheet ${cls}`.trim(), 'aria-labelledby': `${id}-t` }, panel);
    host.append(dlg);

    let content = null;
    let closed = false;
    const cleanups = [];
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      cleanups.push(() => target.removeEventListener(type, fn, opts));
    };

    const api = {
      close: () => close(),
      setTitle: (key) => {
        title.setAttribute('data-i18n', key);
        title.textContent = t(key);
      },
    };
    content = build(body, api) || {};
    if (content.update) {
      content.update(store.get());
      cleanups.push(store.subscribe((s) => content.update(s)));
    }

    function close() {
      if (closed) return;
      if (dlg.open) dlg.close();
      finish();
    }

    function finish() {
      if (closed) return;
      closed = true;
      for (const fn of cleanups.splice(0)) fn();
      if (content && content.destroy) content.destroy();
      dlg.remove();
      if (current && current.dlg === dlg) current = null;
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
      onChange();
    }

    on(dlg, 'close', finish);
    on(dlg, 'cancel', () => {}); // Esc: the dialog closes itself, the 'close' event cleans up
    on(dlg, 'click', (e) => {
      if (e.target === dlg) close(); // scrim
    });
    closeBtn.addEventListener('click', () => close());

    // Drag the handle / header down to dismiss.
    let drag = null;
    const onDown = (e) => {
      if (e.target.closest('button')) return;
      drag = { y: e.clientY, dy: 0, t: performance.now() };
      panel.classList.add('is-dragging');
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
      if (!drag) return;
      drag.dy = Math.max(0, e.clientY - drag.y);
      panel.style.transform = `translateY(${drag.dy}px)`;
    };
    const onUp = () => {
      if (!drag) return;
      const { dy, t } = drag;
      drag = null;
      panel.classList.remove('is-dragging');
      const fast = dy > 30 && performance.now() - t < 220;
      if (dy > 96 || fast) close();
      else panel.style.transform = '';
    };
    for (const el of [grab, head]) {
      on(el, 'pointerdown', onDown);
      on(el, 'pointermove', onMove);
      on(el, 'pointerup', onUp);
      on(el, 'pointercancel', onUp);
    }

    current = {
      dlg,
      close,
      relabel() {
        relabel(dlg);
        if (content && content.relabel) content.relabel();
        if (content && content.update) content.update(store.get());
      },
    };
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    title.focus({ preventScroll: true });
    onChange();
    return current;
  }

  return {
    open,
    isOpen,
    closeTop,
    relabel() {
      if (current) current.relabel();
    },
    destroy() {
      if (current) current.close();
    },
  };
}
