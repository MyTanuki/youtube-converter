import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prepareAppDist, HELPER_FILES } from '../scripts/prepare-app-dist.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));

function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'tonecut-dist-'));
  mkdirSync(join(dir, 'ffmpeg'));
  writeFileSync(join(dir, 'index.html'), '<html></html>');
  writeFileSync(join(dir, 'favicon.svg'), '<svg/>');
  writeFileSync(join(dir, 'ffmpeg', 'ffmpeg-core.wasm'), 'x');
  return dir;
}

test('prepare-app-dist removes the helper files and keeps everything else', () => {
  const dir = makeDist();
  try {
    for (const f of HELPER_FILES) writeFileSync(join(dir, f), 'helper');
    const removed = prepareAppDist(dir);
    assert.deepEqual(removed.sort(), [...HELPER_FILES].sort());
    for (const f of HELPER_FILES) assert.equal(existsSync(join(dir, f)), false, f);
    for (const f of ['index.html', 'favicon.svg', 'ffmpeg/ffmpeg-core.wasm']) {
      assert.equal(existsSync(join(dir, f)), true, f);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepare-app-dist is a no-op (no error) when the helper files are absent', () => {
  const dir = makeDist();
  try {
    assert.deepEqual(prepareAppDist(dir), []);
    assert.equal(existsSync(join(dir, 'index.html')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepare-app-dist CLI takes the dist dir as an argument', () => {
  const dir = makeDist();
  try {
    writeFileSync(join(dir, 'ToneCut-Helper.cmd'), 'x');
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'prepare-app-dist.mjs'), dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(dir, 'ToneCut-Helper.cmd')), false);
    assert.equal(existsSync(join(dir, 'index.html')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepare-app-dist CLI fails clearly when the dist dir is missing', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'prepare-app-dist.mjs'), join(tmpdir(), 'tonecut-no-such-dist')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not exist/);
});

test('capacitor.config.json: local bundle only, no remote loading', () => {
  const cfg = readJson('capacitor.config.json');
  assert.equal(cfg.appId, 'io.github.mytanuki.tonecut');
  assert.equal(cfg.appName, 'ToneCut');
  assert.equal(cfg.webDir, 'dist');
  assert.equal(cfg.server?.url, undefined);
  assert.equal(cfg.server?.allowNavigation, undefined);
  assert.equal(cfg.server?.cleartext, undefined);
  assert.equal(cfg.server?.androidScheme, 'https');
  assert.equal(cfg.android?.allowMixedContent, false);
});

test('package.json pins the four Capacitor packages exactly', () => {
  const pkg = readJson('package.json');
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const expected = {
    '@capacitor/core': '9.2.0',
    '@capacitor/android': '9.2.0',
    '@capacitor/cli': '9.2.0',
    '@capacitor/app': '9.0.2',
  };
  for (const [name, version] of Object.entries(expected)) {
    assert.equal(deps[name], version, name);
  }
});

test('package.json build:app builds in app mode, strips helper files, then syncs', () => {
  const cmd = readJson('package.json').scripts['build:app'];
  const i = (s) => cmd.indexOf(s);
  assert.ok(i('copy-ffmpeg-core.mjs') >= 0 && i('copy-ffmpeg-core.mjs') < i('vite build --mode app'));
  assert.ok(i('vite build --mode app') < i('prepare-app-dist.mjs'));
  assert.ok(i('prepare-app-dist.mjs') < i('cap sync android'));
});

test('Android project: identity, hardening and release rules are in place', () => {
  const gradle = readFileSync(join(root, 'android/app/build.gradle'), 'utf8');
  assert.match(gradle, /applicationId "io\.github\.mytanuki\.tonecut"/);
  assert.match(gradle, /useLegacyPackaging = true/);
  assert.match(gradle, /youtubedl-android:library:0\.18\.1/);
  assert.doesNotMatch(gradle, /jitpack/i);
  const manifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.doesNotMatch(manifest, /android:extractNativeLibs/); // set via useLegacyPackaging in build.gradle
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  const nsc = readFileSync(join(root, 'android/app/src/main/res/xml/network_security_config.xml'), 'utf8');
  assert.doesNotMatch(nsc, /src="user"/);
  const pro = readFileSync(join(root, 'android/app/proguard-rules.pro'), 'utf8');
  assert.match(pro, /-keep class com\.yausername\.\*\* \{ \*; \}/);
  assert.match(pro, /-keep class io\.github\.mytanuki\.tonecut\.\*\* \{ \*; \}/);
});
