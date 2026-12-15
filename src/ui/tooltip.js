// One shared tooltip bubble for every element that carries [data-tooltip="text"].
// Callers fill data-tooltip from i18n (the same string as aria-label); this module only shows it.
//
//   attachTooltip(document)  // once, at startup; uses event delegation, so later DOM changes just work
//   detachTooltip()          // removes listeners and the bubble
//   hideTooltip()            // e.g. from the back-button handler; returns true if a tooltip was open
//
// Triggers: keyboard focus (:focus-visible) immediately; mouse/pen hover after 400 ms
// (only on hover-capable fine pointers); touch long-press after 500 ms (cancelled by movement,
// release, cancel or scroll). Hidden on blur, leave, pointer press, Escape, scroll, resize.
// While visible the anchor gets aria-describedby -> the bubble (role="tooltip").

import './tooltip.css';

const HOVER_DELAY = 400;
const LONG_PRESS = 500;
const TOUCH_AUTOHIDE = 2500;
const MOVE_TOLERANCE = 10;
const GAP = 8;
const EDGE = 8;
const ID = 'tonecut-tooltip';

let cur = null; // active attachment state, or null

function anchorOf(node) {
  const el = node && node.nodeType === 1 ? node : node && node.parentElement;
  const a = el && el.closest ? el.closest('[data-tooltip]') : null;
  return a && a.getAttribute('data-tooltip') ? a : null;
}

function focusVisible(el) {
  try { return el.matches(':focus-visible'); } catch { return true; }
}

function canHover(win) {
  try { return win.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; }
}

export function isTooltipVisible() {
  return !!(cur && cur.anchor);
}

export function hideTooltip() {
  if (!cur || !cur.anchor) return false;
  const s = cur;
  const a = s.anchor;
  s.anchor = null;
  clearTimeout(s.autoHide);
  clearInterval(s.watch);
  const prev = s.prevDescribed;
  if (prev) a.setAttribute('aria-describedby', prev);
  else if (a.getAttribute('aria-describedby') === ID) a.removeAttribute('aria-describedby');
  s.prevDescribed = null;
  s.bubble.removeAttribute('data-open');
  if (s.usePopover) {
    try { s.bubble.hidePopover(); } catch { /* already closed */ }
  }
  return true;
}

function place(s, anchor) {
  const doc = s.doc;
  const root = doc.documentElement;
  const vw = root.clientWidth;
  const vh = root.clientHeight;
  const b = s.bubble;
  b.style.left = '0px';
  b.style.top = '0px';
  const r = anchor.getBoundingClientRect();
  const w = b.offsetWidth;
  const h = b.offsetHeight;
  const cx = r.left + r.width / 2;
  let left = cx - w / 2;
  left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
  let top = r.top - h - GAP;
  let placement = 'top';
  if (top < EDGE) {
    top = r.bottom + GAP;
    placement = 'bottom';
    if (top + h > vh - EDGE) top = Math.max(EDGE, r.top - h - GAP); // no room either way: stay above
  }
  b.style.left = `${Math.round(left)}px`;
  b.style.top = `${Math.round(top)}px`;
  b.setAttribute('data-placement', placement);
  const arrow = Math.max(12, Math.min(cx - left, w - 12));
  b.style.setProperty('--tt-arrow-x', `${Math.round(arrow)}px`);
}

function show(s, anchor, { autoHide = 0 } = {}) {
  if (!anchor.isConnected) return;
  const text = anchor.getAttribute('data-tooltip');
  if (!text) return;
  if (s.anchor === anchor) {
    place(s, anchor);
    return;
  }
  // aria-describedby may already list other ids; the previous value is restored verbatim on hide.
  hideTooltip();
  s.anchor = anchor;
  s.bubble.textContent = text;
  s.prevDescribed = anchor.getAttribute('aria-describedby');
  anchor.setAttribute('aria-describedby', s.prevDescribed ? `${s.prevDescribed} ${ID}` : ID);
  if (s.usePopover) {
    try { s.bubble.showPopover(); } catch { s.usePopover = false; s.bubble.removeAttribute('popover'); }
  }
  place(s, anchor);
  s.bubble.setAttribute('data-open', '');
  // The anchor can disappear (screen change, disabled) without any event we listen to.
  s.watch = setInterval(() => {
    if (!s.anchor || !s.anchor.isConnected || s.anchor.disabled) hideTooltip();
  }, 400);
  if (autoHide) s.autoHide = setTimeout(hideTooltip, autoHide);
}

export function attachTooltip(root = document) {
  detachTooltip();
  const doc = root.nodeType === 9 ? root : root.ownerDocument;
  const win = doc.defaultView;
  if (!doc || !win) return detachTooltip;

  const bubble = doc.createElement('div');
  bubble.id = ID;
  bubble.className = 'tt';
  bubble.setAttribute('role', 'tooltip');
  const usePopover = typeof bubble.showPopover === 'function';
  if (usePopover) bubble.setAttribute('popover', 'manual');
  doc.body.appendChild(bubble);

  const s = {
    root, doc, win, bubble, usePopover,
    anchor: null, prevDescribed: null,
    hoverTimer: 0, pressTimer: 0, autoHide: 0, watch: 0,
    press: null,            // { x, y, anchor } while a touch press is pending
    swallow: null,          // anchor whose next click is swallowed after a long-press
    swallowUntil: 0,
    lastTouch: 0,
    cleanup: [],
  };
  cur = s;

  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    s.cleanup.push(() => target.removeEventListener(type, fn, opts));
  };
  const cancelHover = () => { clearTimeout(s.hoverTimer); s.hoverTimer = 0; };
  const cancelPress = () => { clearTimeout(s.pressTimer); s.pressTimer = 0; s.press = null; };

  on(root, 'focusin', (e) => {
    const a = anchorOf(e.target);
    if (a && focusVisible(a)) show(s, a);
  });
  on(root, 'focusout', (e) => {
    const a = anchorOf(e.target);
    if (a && a === s.anchor) hideTooltip();
  });

  on(root, 'pointerover', (e) => {
    if (e.pointerType === 'touch' || !canHover(win)) return;
    const a = anchorOf(e.target);
    if (!a || a === s.anchor) return;
    cancelHover();
    s.hoverTimer = setTimeout(() => { if (a.isConnected && a.matches(':hover')) show(s, a); }, HOVER_DELAY);
  });
  on(root, 'pointerout', (e) => {
    if (e.pointerType === 'touch') return;
    const a = anchorOf(e.target);
    if (!a) return;
    if (e.relatedTarget && a.contains(e.relatedTarget)) return;
    cancelHover();
    // Keyboard focus keeps its own tooltip open.
    if (a === s.anchor && !(doc.activeElement === a && focusVisible(a))) hideTooltip();
  });

  on(root, 'pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      s.lastTouch = Date.now();
      hideTooltip();
      const a = anchorOf(e.target);
      cancelPress();
      if (!a) return;
      s.press = { x: e.clientX, y: e.clientY, anchor: a };
      s.pressTimer = setTimeout(() => {
        const p = s.press;
        s.pressTimer = 0;
        if (!p || !p.anchor.isConnected) return;
        s.swallow = p.anchor;
        s.swallowUntil = Number.POSITIVE_INFINITY; // cleared on pointerup + a short grace period
        show(s, p.anchor, { autoHide: TOUCH_AUTOHIDE });
      }, LONG_PRESS);
    } else {
      cancelHover();
      hideTooltip(); // pressing a control acts; the label is no longer needed
    }
  }, true);
  on(root, 'pointermove', (e) => {
    if (!s.press) return;
    if (Math.hypot(e.clientX - s.press.x, e.clientY - s.press.y) > MOVE_TOLERANCE) cancelPress();
  }, { passive: true });
  const release = () => {
    cancelPress();
    if (s.swallow) s.swallowUntil = Date.now() + 700; // swallow the click that follows a long-press
  };
  on(root, 'pointerup', release, true);
  on(root, 'pointercancel', () => { cancelPress(); s.swallow = null; }, true);

  // A long-press must not also activate the button or open the OS context menu.
  on(root, 'click', (e) => {
    if (s.swallow && Date.now() < s.swallowUntil && s.swallow.contains(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    if (s.swallow && Date.now() >= s.swallowUntil) s.swallow = null;
  }, true);
  on(root, 'contextmenu', (e) => {
    if (Date.now() - s.lastTouch < 1500 && anchorOf(e.target)) e.preventDefault();
  });

  on(doc, 'keydown', (e) => {
    if (e.key === 'Escape') hideTooltip(); // no stopPropagation: Escape still reaches sheets/dialogs
  }, true);
  // A keyboard-focused control can scroll into view right after focus: follow it instead of hiding.
  const reflow = () => {
    const a = s.anchor;
    if (a && a.isConnected && doc.activeElement === a && focusVisible(a)) place(s, a);
    else hideTooltip();
  };
  on(doc, 'scroll', () => { cancelPress(); cancelHover(); reflow(); }, true);
  on(win, 'resize', reflow);
  on(win, 'blur', () => { cancelHover(); hideTooltip(); });
  on(doc, 'visibilitychange', () => { if (doc.hidden) hideTooltip(); });

  return detachTooltip;
}

export function detachTooltip() {
  const s = cur;
  if (!s) return;
  hideTooltip();
  clearTimeout(s.hoverTimer);
  clearTimeout(s.pressTimer);
  for (const off of s.cleanup) off();
  s.bubble.remove();
  cur = null;
}
