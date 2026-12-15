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

test('ToneCut-Helper.cmd has background and uninstall modes', () => {
  assert.match(text, /\bbackground\b/);
  assert.match(text, /\buninstall\b/);
  assert.match(text, /if \/i "%MODE%"=="uninstall" goto :uninstall/);
  assert.match(text, /reg delete "HKCU\\Software\\Classes\\%PROTO%" \/f/);
  assert.match(text, /--idle-exit %IDLE%/);
  assert.match(text, /set "IDLE=120"/);
  assert.match(text, /forfiles \/p "%TC_HOME%" \/m yt-dlp\.exe \/d -3/);
  assert.match(text, /--max-time 8/);
});

test('ToneCut-Helper.cmd registers a per-user (HKCU) link type and never touches HKLM', () => {
  assert.match(text, /set "PROTO=tonecut"/);
  assert.match(text, /TONECUT_PROTOCOL/);
  assert.match(text, /reg add "%REGKEY%" \/ve \/d "URL:ToneCut Helper" \/f/);
  assert.match(text, /reg add "%REGKEY%" \/v "URL Protocol" \/d "" \/f/);
  assert.match(text, /set "REGKEY=HKCU\\Software\\Classes\\%PROTO%"/);
  assert.ok(!/HKLM|HKEY_LOCAL_MACHINE|runas|-Verb/i.test(text));
});

test('the registered command never carries the link: no %1, %*, %~1 or %2', () => {
  const lines = text.split('\r\n');
  const cmdLines = lines.filter((l) => /REGCMD|shell\\open\\command/.test(l));
  assert.ok(cmdLines.length >= 2, 'found the REGCMD definition and the reg add that uses it');
  for (const l of cmdLines) assert.ok(!/%\*|%~?[0-9]/.test(l), `link data could be forwarded: ${l}`);
  const def = lines.find((l) => l.startsWith('set "REGCMD='));
  assert.ok(def, 'REGCMD is defined');
  assert.match(def, /start "ToneCut Helper" \/min cmd\.exe \/d \/c call "%STABLE%" background$/);
  assert.match(def, /^set "REGCMD=cmd\.exe \/d \/c start /);
});
