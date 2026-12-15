// Inline SVG icon set. No CDN, no icon font. Every glyph is drawn on a 24x24 grid with a 2px
// round stroke in currentColor, so colour comes from the surrounding text colour.
//
//   icon('scissors')                         -> decorative (aria-hidden="true"); put the label on the button
//   icon('x', { size: 20, label: 'Close' })  -> standalone image (role="img" + <title>)
//
// The values below are the inner markup only (paths, circles). Shapes that read better filled
// (play, pause, contrast, tiny dots) set fill="currentColor" on that element.

const FILL = 'fill="currentColor"';

const SHAPES = {
  // --- Home / source ---
  link: '<g transform="rotate(-45 12 12)"><path d="M9 8H7a4 4 0 0 0 0 8h2"/><path d="M15 8h2a4 4 0 0 1 0 8h-2"/><path d="M8.5 12h7"/></g>',
  clipboard: '<path d="M8.5 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-1.5"/><rect x="8.5" y="2.5" width="7" height="3.5" rx="1.2"/><path d="M9 12h6M9 16h4"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'folder-music': '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="10.5" cy="16" r="1.6"/><path d="M12.1 16v-4.2l3 1"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><path d="M12 15v2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',

  // --- App chrome / theme ---
  settings: '<path d="M10.08 4.85L10.58 2.51H13.42L13.92 4.85L15.7 5.59L17.71 4.28L19.72 6.29L18.41 8.3L19.15 10.08L21.49 10.58V13.42L19.15 13.92L18.41 15.7L19.72 17.71L17.71 19.72L15.7 18.41L13.92 19.15L13.42 21.49H10.58L10.08 19.15L8.3 18.41L6.29 19.72L4.28 17.71L5.59 15.7L4.85 13.92L2.51 13.42V10.58L4.85 10.08L5.59 8.3L4.28 6.29L6.29 4.28L8.3 5.59z"/><circle cx="12" cy="12" r="2.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  moon: '<path d="M20.5 14.2A8.8 8.8 0 1 1 9.8 3.5 7 7 0 0 0 20.5 14.2z"/>',
  contrast: `<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" ${FILL}/>`,

  // --- Preview / trim ---
  play: `<path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" ${FILL}/>`,
  pause: `<rect x="6" y="4.5" width="4" height="15" rx="1.2" ${FILL}/><rect x="14" y="4.5" width="4" height="15" rx="1.2" ${FILL}/>`,
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'fade-in': '<path d="M3.5 19.5h17v-15z"/><path d="M12 19.5v-7.6"/>',
  'fade-out': '<path d="M20.5 19.5h-17v-15z"/><path d="M12 19.5v-7.6"/>',

  // --- Presets ---
  smartphone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 5.5h3M11 18.5h2"/>',
  bell: '<path d="M5.5 18.5L7 16.5V11a5 5 0 0 1 10 0v5.5l1.5 2z"/><path d="M12 3.5V6M10 21.5h4"/>',
  'message-dot': `<path d="M13 7H5.5A2.5 2.5 0 0 0 3 9.5v7A2.5 2.5 0 0 0 5.5 19H6v3l4-3h6.5a2.5 2.5 0 0 0 2.5-2.5V11"/><circle cx="18" cy="6" r="3" ${FILL}/>`,
  alarm: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M4 5.5l3-2.5M20 5.5l-3-2.5"/>',
  music: '<path d="M9 17.5V5.5l11-2v12M9 9.5l11-2"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/>',

  // --- Options / convert / result ---
  'file-audio': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><circle cx="10.5" cy="16.2" r="1.5"/><path d="M12 16.2v-4l2.5 1"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  'volume-normalize': '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/>',
  scissors: '<circle cx="6" cy="6" r="2.8"/><circle cx="6" cy="18" r="2.8"/><path d="M8.2 7.8L20 19.5M8.2 16.2L20 4.5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  'bell-check': '<path d="M5.5 18.5L7 16.5V11a5 5 0 0 1 10 0v5.5l1.5 2z"/><path d="M12 3.5V6M10 21.5h4M9.5 11.8l1.8 1.8 3.2-3.4"/>',
  pencil: '<path d="M4 20l.8-4L16.2 4.6a2.1 2.1 0 0 1 3 3L7.8 19.2z"/><path d="M14.2 6.6l3 3"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2-5"/><path d="M18 3v4h-4"/>',
  'plus-circle': '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',

  // --- States ---
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16 9.6"/>',
  'alert-triangle': '<path d="M12 3.8a1.8 1.8 0 0 0-1.55.9L3 17.6a1.8 1.8 0 0 0 1.55 2.7h14.9A1.8 1.8 0 0 0 21 17.6L13.55 4.7A1.8 1.8 0 0 0 12 3.8z"/><path d="M12 9.5v4.2M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.7h.01"/>',
  external: '<path d="M13 4h7v7M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
};

export const ICON_NAMES = Object.keys(SHAPES);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function icon(name, { size = 24, label } = {}) {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(SHAPES, name)) {
    throw new Error(`Unknown icon: ${name}`);
  }
  const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Number(size) : 24;
  const a11y = label
    ? `role="img" focusable="false"`
    : `aria-hidden="true" focusable="false"`;
  const title = label ? `<title>${esc(label)}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${a11y} data-icon="${name}">${title}${SHAPES[name]}</svg>`;
}
