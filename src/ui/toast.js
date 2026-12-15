// Toasts rendered into #toast-region (an aria-live="polite" region owned by index.html).
// Styles are injected once with :where() so global CSS can override them.

const MAX_TOASTS = 4;
const STYLE_ID = 'toast-styles';
const KINDS = new Set(['info', 'success', 'error']);

const CSS = `
:where(.toast){display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:min(420px,calc(100vw - 32px));margin-top:8px;padding:12px 16px;border:1px solid var(--border,#E2E4EE);border-inline-start-width:4px;border-radius:12px;background:var(--surface,#fff);color:var(--text,#14151A);box-shadow:0 1px 2px rgb(20 21 26/.04),0 8px 24px rgb(20 21 26/.12);font-size:15px;line-height:1.5;cursor:pointer;pointer-events:auto;overflow-wrap:anywhere}
:where(.toast--info){border-inline-start-color:var(--primary,#5B3DF5)}
:where(.toast--success){border-inline-start-color:var(--success,#0F8A47)}
:where(.toast--error){border-inline-start-color:var(--danger,#C8281C)}
:where(.toast__icon){flex:none;display:inline-flex}
:where(.toast--info .toast__icon){color:var(--primary,#5B3DF5)}
:where(.toast--success .toast__icon){color:var(--success,#0F8A47)}
:where(.toast--error .toast__icon){color:var(--danger,#C8281C)}
@media (prefers-reduced-motion:no-preference){
:where(.toast){animation:toast-in .18s ease-out}
:where(.toast.is-leaving){animation:toast-out .15s ease-out forwards}
}
@keyframes toast-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes toast-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(8px)}}
`;

const A = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
const ICONS = {
  info: `<svg ${A}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>`,
  success: `<svg ${A}><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>`,
  error: `<svg ${A}><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>`,
};

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.append(style);
}

function getRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  return region;
}

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Show a toast. timeout 0 = stays until clicked.
 * @returns {() => void} dismiss function
 */
export function showToast(msg, { kind = 'info', timeout = 4000 } = {}) {
  if (typeof document === 'undefined') return () => {};
  ensureStyles();
  const region = getRegion();
  const k = KINDS.has(kind) ? kind : 'info';

  const el = document.createElement('div');
  el.className = `toast toast--${k}`;
  const icon = document.createElement('span');
  icon.className = 'toast__icon';
  icon.innerHTML = ICONS[k];
  const text = document.createElement('span');
  text.className = 'toast__text';
  text.textContent = String(msg ?? '');
  el.append(icon, text);

  while (region.querySelectorAll('.toast').length >= MAX_TOASTS) {
    region.querySelector('.toast').remove();
  }
  region.append(el);

  let timer = null;
  let removed = false;

  function remove() {
    if (removed) return;
    removed = true;
    clearTimeout(timer);
    el.remove();
  }
  function dismiss() {
    if (removed) return;
    clearTimeout(timer);
    if (reducedMotion()) return remove();
    el.classList.add('is-leaving');
    setTimeout(remove, 180);
  }
  function arm() {
    clearTimeout(timer);
    if (timeout > 0) timer = setTimeout(dismiss, timeout);
  }

  el.addEventListener('click', dismiss);
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', arm);
  arm();
  return dismiss;
}
