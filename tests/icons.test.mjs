import test from 'node:test';
import assert from 'node:assert/strict';
import { icon, ICON_NAMES } from '../src/ui/icons.js';

// Every icon from docs/PHASE2-PLAN.md section 3.4.
const PLAN_NAMES = [
  'link', 'clipboard', 'arrow-right', 'folder-music', 'share', 'lock', 'x', 'arrow-left', 'settings',
  'sun', 'moon', 'contrast', 'play', 'pause', 'minus', 'plus', 'fade-in', 'fade-out',
  'smartphone', 'bell', 'message-dot', 'alarm', 'music', 'file-audio', 'chevron-down', 'volume-normalize',
  'scissors', 'download', 'bell-check', 'pencil', 'refresh', 'plus-circle', 'check-circle', 'alert-triangle', 'info', 'external',
];

// Minimal well-formedness check: every opening tag is closed or self-closed, in order.
function assertBalanced(svg, name) {
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, , selfClose] = m;
    if (selfClose) continue;
    if (closing) assert.equal(stack.pop(), tag, `${name}: unbalanced </${tag}>`);
    else stack.push(tag);
  }
  assert.deepEqual(stack, [], `${name}: unclosed tags`);
}

test('ICON_NAMES covers every icon in the plan table, with no duplicates', () => {
  for (const n of PLAN_NAMES) assert.ok(ICON_NAMES.includes(n), `missing icon: ${n}`);
  assert.equal(new Set(ICON_NAMES).size, ICON_NAMES.length);
});

test('every icon renders a balanced 24x24 stroke SVG that is decorative by default', () => {
  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'), name);
    assertBalanced(svg, name);
    assert.match(svg, /viewBox="0 0 24 24"/, name);
    assert.match(svg, /fill="none"/, name);
    assert.match(svg, /stroke="currentColor"/, name);
    assert.match(svg, /stroke-width="2"/, name);
    assert.match(svg, /stroke-linecap="round"/, name);
    assert.match(svg, /stroke-linejoin="round"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
    assert.match(svg, /focusable="false"/, name);
    assert.ok(!svg.includes('role='), `${name}: decorative icon must not have a role`);
    assert.ok(!svg.includes('<title'), name);
    assert.match(svg, /<(path|circle|rect|g)\b/, `${name}: has no shapes`);
  }
});

test('size option sets width and height; invalid sizes fall back to 24', () => {
  assert.match(icon('x', { size: 20 }), /width="20" height="20"/);
  assert.match(icon('x'), /width="24" height="24"/);
  assert.match(icon('x', { size: 0 }), /width="24" height="24"/);
  assert.match(icon('x', { size: 'abc' }), /width="24" height="24"/);
});

test('label makes the icon a named image: role="img" + <title>, no aria-hidden', () => {
  const svg = icon('settings', { label: 'Settings' });
  assertBalanced(svg, 'settings');
  assert.match(svg, /role="img"/);
  assert.match(svg, /<title>Settings<\/title>/);
  assert.ok(!svg.includes('aria-hidden'));
});

test('label text is escaped', () => {
  const svg = icon('info', { label: 'A & B <"x">' });
  assert.match(svg, /<title>A &amp; B &lt;&quot;x&quot;&gt;<\/title>/);
  assert.ok(!svg.includes('<"x">'));
});

test('unknown icon name throws', () => {
  assert.throws(() => icon('nope'), /Unknown icon/);
  assert.throws(() => icon(''), /Unknown icon/);
  assert.throws(() => icon(undefined), /Unknown icon/);
  assert.throws(() => icon('constructor'), /Unknown icon/);
  assert.throws(() => icon('toString'), /Unknown icon/);
});
