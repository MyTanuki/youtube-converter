// Small DOM helpers shared by the mobile shell.
import { t, applyTranslations } from '../i18n.js';
import { icon } from '../ui/icons.js';

/**
 * h('button', { class: 'btn', i18n: 'm.retry', label: 'm.back', on: { click } }, ...children)
 *   class    className
 *   text     textContent
 *   html     innerHTML (static icon markup only)
 *   i18n     key -> data-i18n + current text (re-translated by relabel())
 *   label    key -> aria-label AND data-tooltip, both re-translated by relabel()  (icon-only buttons)
 *   aria     key -> aria-label only
 *   on       { event: handler }
 *   anything else becomes an attribute (true -> '', false/null skipped)
 */
export function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'i18n') {
      node.setAttribute('data-i18n', v);
      node.textContent = t(v);
    } else if (k === 'label') {
      node.setAttribute('data-i18n-attr', `aria-label:${v};data-tooltip:${v}`);
      node.setAttribute('aria-label', t(v));
      node.setAttribute('data-tooltip', t(v));
    } else if (k === 'aria') {
      node.setAttribute('data-i18n-attr', `aria-label:${v}`);
      node.setAttribute('aria-label', t(v));
    } else if (k === 'on') {
      for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    } else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid);
  }
  return node;
}

/** Icon-only button: 48x48 target, aria-label + tooltip from i18n. */
export function iconButton({ icon: name, label, size = 24, cls = '', onClick, attrs = {} }) {
  const b = h('button', { type: 'button', class: `m-iconbtn ${cls}`.trim(), label, html: icon(name, { size }), ...attrs });
  b.dataset.glyph = name;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/** Swap the glyph of an icon-only button (keeps its label). */
export function setIcon(btn, name, size = 24) {
  if (btn.dataset.glyph === name) return;
  btn.dataset.glyph = name;
  btn.innerHTML = icon(name, { size });
}

/** Re-translate every [data-i18n] / [data-i18n-attr] inside `root` (after a language change). */
export function relabel(root) {
  applyTranslations(root);
}

/** Assign textContent only when it changed (cheap to call on every store tick). */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}

export { icon, t };
