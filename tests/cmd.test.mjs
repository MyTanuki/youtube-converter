import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ToneCut-Helper.cmd');
const buf = readFileSync(file);
const text = buf.toString('latin1');

test('ToneCut-Helper.cmd is pure ASCII', () => {
  const bad = [...buf].findIndex((b) => b > 127 || (b < 32 && b !== 9 && b !== 10 && b !== 13));
  assert.equal(bad, -1, `non-ASCII or control byte at offset ${bad}`);
});

test('ToneCut-Helper.cmd uses CRLF only (no bare LF or CR)', () => {
  assert.ok(text.includes('\r\n'), 'has CRLF');
  assert.ok(!/(^|[^\r])\n/.test(text), 'bare LF found');
  assert.ok(!/\r(?!\n)/.test(text), 'bare CR found');
  assert.ok(text.endsWith('\r\n'), 'ends with CRLF');
});

test('ToneCut-Helper.cmd pins the Node version and both SHA-256 hashes', () => {
  assert.match(text, /set "NODE_VER=v24\.16\.0"/);
  assert.match(text, /set "NODE_SHA_X64=[0-9a-f]{64}"/);
  assert.match(text, /set "NODE_SHA_ARM64=[0-9a-f]{64}"/);
  const x64 = text.match(/NODE_SHA_X64=([0-9a-f]{64})/)[1];
  const arm = text.match(/NODE_SHA_ARM64=([0-9a-f]{64})/)[1];
  assert.notEqual(x64, arm);
});

test('ToneCut-Helper.cmd does not use PowerShell', () => {
  assert.ok(!/powershell/i.test(text));
  assert.ok(!/\bpwsh\b/i.test(text));
});
