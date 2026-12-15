// Filename, size/time formatting and blob save helpers. Import-safe in Node:
// the DOM is touched only inside saveBlob().

const MAX_BASE = 80;

export function sanitizeFilename(base) {
  let s = String(base ?? '')
    .normalize('NFC')
    // keep letters (incl. Thai), combining marks (Thai vowels/tones), digits, space - _ . ( )
    .replace(/[^\p{L}\p{M}\p{N} \-_.()]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = Array.from(s).slice(0, MAX_BASE).join('');
  s = s.replace(/^[ .]+|[ .]+$/g, '');
  return s || 'audio';
}

export function withExt(base, ext) {
  const e = String(ext ?? '').replace(/^\.*/, '').toLowerCase();
  let name = sanitizeFilename(base);
  if (!e) return name;
  const suffix = `.${e}`;
  if (name.toLowerCase().endsWith(suffix) && name.length > suffix.length) name = name.slice(0, -suffix.length);
  return name + suffix;
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(n, lang = 'th') {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '0 ' + (lang === 'th' ? 'ไบต์' : 'B');
  if (v < 1024) return `${Math.round(v)} ${lang === 'th' ? 'ไบต์' : 'B'}`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024;
  let i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  const text = x >= 10 ? String(Math.round(x)) : (Math.round(x * 10) / 10).toFixed(1);
  return `${text} ${units[i]}`;
}

// 'm:ss.s' (tenths of a second, rounded). Minutes are not capped at 59.
export function formatTime(sec) {
  const v = Number(sec);
  const tenths = Number.isFinite(v) && v > 0 ? Math.round(v * 10) : 0;
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  const d = tenths % 10;
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}

// Accepts '90', '90.5', '1:30', '1:30.5', '0:01:30.5', comma decimals. Returns seconds or null.
export function parseTime(str) {
  if (str == null) return null;
  const text = String(str).trim().replace(',', '.');
  if (!text) return null;
  const parts = text.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d*)?$|^\.\d+$/ : /^\d+$/).test(p)) return null;
    const val = Number(p);
    if (parts.length > 1 && i > 0 && val >= 60) return null;
    total = total * 60 + val;
  }
  return Number.isFinite(total) ? total : null;
}
