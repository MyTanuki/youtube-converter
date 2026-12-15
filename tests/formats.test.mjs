import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMATS, PRESETS, getPreset, checkDuration } from '../src/lib/formats.js';

test('FORMATS has exactly the 7 specified formats with contract fields', () => {
  assert.deepEqual(Object.keys(FORMATS).sort(), ['flac', 'm4a', 'm4r', 'mp3', 'ogg', 'opus', 'wav']);
  for (const [id, f] of Object.entries(FORMATS)) {
    assert.equal(f.id, id);
    assert.equal(f.labelKey, `format.${id}`);
    assert.equal(f.ext, `.${id}`);
    for (const k of ['mime', 'muxer', 'codec', 'lossless', 'bitrates', 'defaultBitrate', 'sampleRate']) assert.ok(k in f, `${id}.${k}`);
  }
});

test('format table values', () => {
  const pick = (id) => { const f = FORMATS[id]; return [f.ext, f.mime, f.muxer, f.codec, f.lossless, f.bitrates, f.defaultBitrate, f.sampleRate]; };
  assert.deepEqual(pick('mp3'), ['.mp3', 'audio/mpeg', 'mp3', 'libmp3lame', false, [128, 192, 256, 320], 192, 44100]);
  assert.deepEqual(pick('m4a'), ['.m4a', 'audio/mp4', 'ipod', 'aac', false, [128, 192, 256], 192, 44100]);
  assert.deepEqual(pick('m4r'), ['.m4r', 'audio/mp4', 'ipod', 'aac', false, [128, 192, 256], 256, 44100]);
  assert.deepEqual(pick('wav'), ['.wav', 'audio/wav', 'wav', 'pcm_s16le', true, [], null, 44100]);
  assert.deepEqual(pick('flac'), ['.flac', 'audio/flac', 'flac', 'flac', true, [], null, 44100]);
  assert.deepEqual(pick('ogg'), ['.ogg', 'audio/ogg', 'ogg', 'libvorbis', false, [128, 192, 256, 320], 192, 44100]);
  assert.deepEqual(pick('opus'), ['.opus', 'audio/ogg; codecs=opus', 'ogg', 'libopus', false, [64, 96, 128, 160], 128, 48000]);
});

test('every lossy default bitrate is in its bitrate list', () => {
  for (const f of Object.values(FORMATS)) {
    if (f.lossless) assert.equal(f.defaultBitrate, null);
    else assert.ok(f.bitrates.includes(f.defaultBitrate), f.id);
  }
});

test('PRESETS match spec and reference valid formats/bitrates', () => {
  assert.deepEqual(PRESETS, [
    { id: 'iphone', format: 'm4r', bitrate: 256, defaultDuration: 30, maxDuration: 40, fadeIn: 0, fadeOut: 1 },
    { id: 'android', format: 'mp3', bitrate: 192, defaultDuration: 30, maxDuration: 40, fadeIn: 0, fadeOut: 1 },
    { id: 'notify', format: 'ogg', bitrate: 128, defaultDuration: 3, maxDuration: 10, fadeIn: 0, fadeOut: 0.3 },
    { id: 'alarm', format: 'mp3', bitrate: 192, defaultDuration: 30, maxDuration: 60, fadeIn: 0, fadeOut: 1 },
    { id: 'full', format: 'mp3', bitrate: 192, defaultDuration: null, maxDuration: null, fadeIn: 0, fadeOut: 0 },
  ]);
  for (const p of PRESETS) assert.ok(FORMATS[p.format].bitrates.includes(p.bitrate), p.id);
});

test('preset order is iphone, android, notify, alarm, full', () => {
  assert.deepEqual(PRESETS.map((p) => p.id), ['iphone', 'android', 'notify', 'alarm', 'full']);
});

test('getPreset', () => {
  assert.equal(getPreset('alarm').format, 'mp3');
  assert.equal(getPreset('alarm').maxDuration, 60);
  assert.equal(getPreset('iphone').format, 'm4r');
  assert.equal(getPreset('full').defaultDuration, null);
  assert.equal(getPreset('custom'), null);
  assert.equal(getPreset(undefined), null);
});

test('checkDuration iphone thresholds', () => {
  assert.deepEqual(checkDuration('iphone', 30), { ok: true, level: 'ok' });
  assert.equal(checkDuration('iphone', 0.5).level, 'ok');
  const warn = checkDuration('iphone', 30.1);
  assert.deepEqual([warn.ok, warn.level, warn.messageKey], [false, 'warn', 'trim.overLimitSoft']);
  assert.equal(checkDuration('iphone', 40).level, 'warn');
  const block = checkDuration('iphone', 40.1);
  assert.deepEqual([block.ok, block.level, block.messageKey], [false, 'block', 'trim.overLimitHard']);
});

test('checkDuration android / notify / full / custom', () => {
  assert.equal(checkDuration('android', 40).level, 'ok');
  assert.equal(checkDuration('android', 40.1).level, 'warn');
  assert.equal(checkDuration('android', 600).level, 'warn'); // never blocks
  assert.equal(checkDuration('notify', 10).level, 'ok');
  assert.equal(checkDuration('notify', 10.5).level, 'warn');
  assert.deepEqual(checkDuration('full', 99999), { ok: true, level: 'ok' });
  assert.deepEqual(checkDuration('custom', 99999), { ok: true, level: 'ok' });
});

test('checkDuration alarm: warns above 60 s, never blocks', () => {
  assert.deepEqual(checkDuration('alarm', 60), { ok: true, level: 'ok' });
  const warn = checkDuration('alarm', 60.1);
  assert.deepEqual([warn.ok, warn.level, warn.messageKey], [false, 'warn', 'trim.overLimitSoft']);
  assert.equal(checkDuration('alarm', 3600).level, 'warn');
  assert.equal(checkDuration('alarm', 45).level, 'ok');
});
