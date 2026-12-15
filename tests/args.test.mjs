import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFfmpegArgs, inputNameFor } from '../src/lib/args.js';

const base = { inputName: 'input.wav', start: 1, end: 11, fadeIn: 0, fadeOut: 0, normalize: false };

test('mp3 192k exact args, no -af without filters', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'output.mp3', format: 'mp3', bitrate: 192, sampleRate: 44100 });
  assert.deepEqual(args, [
    '-ss', '1.000', '-i', 'input.wav', '-t', '10.000', '-vn', '-map', '0:a:0',
    '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-map_metadata', '-1',
    '-f', 'mp3', 'output.mp3',
  ]);
  assert.ok(!args.includes('-af'));
});

test('m4r 256k with fadeIn+fadeOut, faststart, ipod muxer', () => {
  const args = buildFfmpegArgs({
    inputName: 'input.mp4', outputName: 'output.m4r', format: 'm4r', bitrate: 256, sampleRate: 44100,
    start: 0, end: 30, fadeIn: 0.5, fadeOut: 1, normalize: false,
  });
  assert.deepEqual(args, [
    '-ss', '0.000', '-i', 'input.mp4', '-t', '30.000', '-vn', '-map', '0:a:0',
    '-af', 'afade=t=in:st=0:d=0.500,afade=t=out:st=29.000:d=1.000',
    '-c:a', 'aac', '-b:a', '256k', '-ar', '44100', '-ac', '2', '-map_metadata', '-1',
    '-movflags', '+faststart', '-f', 'ipod', 'output.m4r',
  ]);
});

test('m4a also uses ipod muxer + faststart; mp3 does not', () => {
  const m4a = buildFfmpegArgs({ ...base, outputName: 'o.m4a', format: 'm4a', bitrate: 192, sampleRate: 44100 });
  assert.ok(m4a.includes('+faststart'));
  assert.equal(m4a[m4a.indexOf('-f') + 1], 'ipod');
  const mp3 = buildFfmpegArgs({ ...base, outputName: 'o.mp3', format: 'mp3', bitrate: 192, sampleRate: 44100 });
  assert.ok(!mp3.includes('-movflags'));
});

test('opus forces 48000 Hz, libopus, -b:a', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'output.opus', format: 'opus', bitrate: 128, sampleRate: 44100 });
  assert.deepEqual(args, [
    '-ss', '1.000', '-i', 'input.wav', '-t', '10.000', '-vn', '-map', '0:a:0',
    '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-map_metadata', '-1',
    '-f', 'ogg', 'output.opus',
  ]);
});

test('wav has no -b:a / -q:a', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'output.wav', format: 'wav', bitrate: null, sampleRate: 44100 });
  assert.deepEqual(args, [
    '-ss', '1.000', '-i', 'input.wav', '-t', '10.000', '-vn', '-map', '0:a:0',
    '-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2', '-map_metadata', '-1',
    '-f', 'wav', 'output.wav',
  ]);
  assert.ok(!args.includes('-b:a'));
});

test('flac has no bitrate flags', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'o.flac', format: 'flac', bitrate: 192, sampleRate: 44100 });
  assert.ok(!args.includes('-b:a') && !args.includes('-q:a'));
  assert.equal(args[args.indexOf('-c:a') + 1], 'flac');
});

test('ogg uses -q:a mapping 128->4, 192->6, 256->8, 320->9', () => {
  const map = { 128: '4', 192: '6', 256: '8', 320: '9' };
  for (const [kbps, q] of Object.entries(map)) {
    const args = buildFfmpegArgs({ ...base, outputName: 'o.ogg', format: 'ogg', bitrate: Number(kbps), sampleRate: 44100 });
    assert.deepEqual(args, [
      '-ss', '1.000', '-i', 'input.wav', '-t', '10.000', '-vn', '-map', '0:a:0',
      '-c:a', 'libvorbis', '-q:a', q, '-ar', '44100', '-ac', '2', '-map_metadata', '-1',
      '-f', 'ogg', 'o.ogg',
    ]);
    assert.ok(!args.includes('-b:a'));
  }
});

test('normalize: loudnorm + aresample come before afade', () => {
  const args = buildFfmpegArgs({
    ...base, outputName: 'o.mp3', format: 'mp3', bitrate: 192, sampleRate: 44100,
    normalize: true, fadeIn: 1, fadeOut: 2,
  });
  const af = args[args.indexOf('-af') + 1];
  assert.equal(
    af,
    'loudnorm=I=-14:TP=-1:LRA=11,aresample=44100,afade=t=in:st=0:d=1.000,afade=t=out:st=8.000:d=2.000',
  );
  assert.ok(af.indexOf('loudnorm') < af.indexOf('afade'));
});

test('normalize only (no fades) still emits -af', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'o.opus', format: 'opus', bitrate: 96, sampleRate: 44100, normalize: true });
  assert.equal(args[args.indexOf('-af') + 1], 'loudnorm=I=-14:TP=-1:LRA=11,aresample=48000');
});

test('fadeOut start = duration - fadeOut (duration is end-start)', () => {
  const args = buildFfmpegArgs({
    ...base, start: 5, end: 12.5, outputName: 'o.mp3', format: 'mp3', bitrate: 192, sampleRate: 44100, fadeOut: 1.5,
  });
  assert.equal(args[args.indexOf('-af') + 1], 'afade=t=out:st=6.000:d=1.500');
  assert.equal(args[args.indexOf('-t') + 1], '7.500');
});

test('numbers use 3 decimals', () => {
  const args = buildFfmpegArgs({
    ...base, start: 1.23456, end: 4.5, outputName: 'o.mp3', format: 'mp3', bitrate: 192, sampleRate: 44100, fadeIn: 0.3333,
  });
  assert.equal(args[args.indexOf('-ss') + 1], '1.235');
  assert.equal(args[args.indexOf('-t') + 1], '3.265');
  assert.match(args[args.indexOf('-af') + 1], /^afade=t=in:st=0:d=0\.333$/);
});

test('title adds -metadata title=..., placed before faststart/-f', () => {
  const args = buildFfmpegArgs({ ...base, outputName: 'o.m4r', format: 'm4r', bitrate: 256, sampleRate: 44100, title: 'My Tone' });
  const i = args.indexOf('-metadata');
  assert.equal(args[i + 1], 'title=My Tone');
  assert.ok(i > args.indexOf('-map_metadata') && i < args.indexOf('-movflags'));
});

test('unknown format throws', () => {
  assert.throws(() => buildFfmpegArgs({ ...base, outputName: 'o.xyz', format: 'xyz' }));
});

test('inputNameFor', () => {
  assert.equal(inputNameFor('audio/mpeg', 'a.mp3'), 'input.mp3');
  assert.equal(inputNameFor('video/mp4', 'clip.mov'), 'input.mp4');
  assert.equal(inputNameFor('video/quicktime', ''), 'input.mov');
  assert.equal(inputNameFor('audio/mp4; codecs=mp4a', undefined), 'input.m4a');
  assert.equal(inputNameFor('', 'Song.FLAC'), 'input.flac');
  assert.equal(inputNameFor('application/octet-stream', 'noext'), 'input.bin');
  assert.equal(inputNameFor(undefined, undefined), 'input.bin');
});
