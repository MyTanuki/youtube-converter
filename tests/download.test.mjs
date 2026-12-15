import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFilename, withExt, saveBlob, formatBytes, formatTime, parseTime,
} from '../src/lib/download.js';

test('sanitizeFilename keeps Thai and strips illegal chars', () => {
  assert.equal(sanitizeFilename('ริงโทน เพลง:1?'), 'ริงโทน เพลง1');
  assert.equal(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j'), 'abcdefghij');
  assert.equal(sanitizeFilename('my-song_v2 (live).final'), 'my-song_v2 (live).final');
});

test('sanitizeFilename strips control chars, collapses and trims spaces', () => {
  assert.equal(sanitizeFilename('  a\u0000\u001f\t\n b   c  '), 'a b c');
  assert.equal(sanitizeFilename('...hidden.'), 'hidden');
});

test('sanitizeFilename fallback is "audio"', () => {
  assert.equal(sanitizeFilename(''), 'audio');
  assert.equal(sanitizeFilename('   '), 'audio');
  assert.equal(sanitizeFilename('???***'), 'audio');
  assert.equal(sanitizeFilename(null), 'audio');
  assert.equal(sanitizeFilename(undefined), 'audio');
});

test('sanitizeFilename caps at 80 chars', () => {
  assert.equal(sanitizeFilename('a'.repeat(200)).length, 80);
  assert.equal(Array.from(sanitizeFilename('ก'.repeat(100))).length, 80);
  assert.equal(sanitizeFilename('a'.repeat(80)), 'a'.repeat(80));
});

test('withExt', () => {
  assert.equal(withExt('song', '.mp3'), 'song.mp3');
  assert.equal(withExt('song', 'mp3'), 'song.mp3');
  assert.equal(withExt('ริงโทน:1', '.m4r'), 'ริงโทน1.m4r');
  assert.equal(withExt('', '.wav'), 'audio.wav');
  assert.equal(withExt('song.mp3', '.mp3'), 'song.mp3'); // no double ext
  assert.equal(withExt('song.v2', '.mp3'), 'song.v2.mp3');
});

test('formatBytes', () => {
  assert.equal(formatBytes(0, 'en'), '0 B');
  assert.equal(formatBytes(500, 'en'), '500 B');
  assert.equal(formatBytes(1024, 'en'), '1.0 KB');
  assert.equal(formatBytes(1536, 'en'), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 * 1024, 'en'), '5.0 MB');
  assert.equal(formatBytes(32232419, 'en'), '31 MB');
  assert.equal(formatBytes(1.5 * 1024 ** 3, 'en'), '1.5 GB');
  assert.equal(formatBytes(500, 'th'), '500 ไบต์');
  assert.equal(formatBytes(2048, 'th'), '2.0 KB');
  assert.equal(formatBytes(NaN, 'en'), '0 B');
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00.0');
  assert.equal(formatTime(5.25), '0:05.3');
  assert.equal(formatTime(59.96), '1:00.0');
  assert.equal(formatTime(65.4), '1:05.4');
  assert.equal(formatTime(600), '10:00.0');
  assert.equal(formatTime(-3), '0:00.0');
  assert.equal(formatTime(NaN), '0:00.0');
});

test('parseTime', () => {
  assert.equal(parseTime('0:05.3'), 5.3);
  assert.equal(parseTime('1:05.4'), 65.4);
  assert.equal(parseTime('1:30'), 90);
  assert.equal(parseTime('90'), 90);
  assert.equal(parseTime('7.5'), 7.5);
  assert.equal(parseTime('7,5'), 7.5);
  assert.equal(parseTime(' 0:10 '), 10);
  assert.equal(parseTime('1:02:03.5'), 3723.5);
  assert.equal(parseTime(''), null);
  assert.equal(parseTime('abc'), null);
  assert.equal(parseTime('1:75'), null);
  assert.equal(parseTime('-5'), null);
  assert.equal(parseTime('1:2:3:4'), null);
  assert.equal(parseTime(null), null);
});

test('formatTime / parseTime round trip', () => {
  for (const v of [0, 0.1, 5.3, 29.9, 30, 59.9, 60, 65.4, 600.7, 3599.9]) {
    assert.ok(Math.abs(parseTime(formatTime(v)) - v) < 1e-9, String(v));
  }
  for (const v of [0.04, 12.345, 100.049]) {
    assert.ok(Math.abs(parseTime(formatTime(v)) - v) <= 0.05 + 1e-9, String(v));
  }
  for (const s of ['0:00.0', '0:05.3', '1:05.4', '12:34.5']) assert.equal(formatTime(parseTime(s)), s);
});

test('saveBlob creates a download link, clicks it, revokes after 1s', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const calls = { click: 0, removed: 0, appended: [], revoked: [], timeouts: [] };
  const anchor = { style: {}, click() { calls.click++; }, remove() { calls.removed++; } };
  const prevDoc = globalThis.document;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  globalThis.document = {
    createElement: (tag) => { assert.equal(tag, 'a'); return anchor; },
    body: { appendChild: (el) => calls.appended.push(el) },
  };
  URL.createObjectURL = () => 'blob:fake';
  URL.revokeObjectURL = (u) => calls.revoked.push(u);
  try {
    saveBlob(new Blob(['x']), 'tone.m4r');
    assert.equal(anchor.href, 'blob:fake');
    assert.equal(anchor.download, 'tone.m4r');
    assert.equal(calls.click, 1);
    assert.equal(calls.removed, 1);
    assert.deepEqual(calls.appended, [anchor]);
    assert.deepEqual(calls.revoked, []);
    mock.timers.tick(999);
    assert.deepEqual(calls.revoked, []);
    mock.timers.tick(1);
    assert.deepEqual(calls.revoked, ['blob:fake']);
  } finally {
    mock.timers.reset();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});
