// Generates test fixtures under tests/fixtures/ using only Node built-ins.
//  - tests/fixtures/tone-10s.wav: 10 s, 44.1 kHz, 16-bit stereo, 440 Hz sine
//    with a gentle 2 Hz amplitude wobble.
//  - tests/fixtures/tone-10s.mp4: only when `ffmpeg` is available on PATH.
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'tests', 'fixtures');
const WAV_PATH = join(OUT_DIR, 'tone-10s.wav');
const MP4_PATH = join(OUT_DIR, 'tone-10s.mp4');

const SAMPLE_RATE = 44100;
const CHANNELS = 2;
const BITS = 16;
const DURATION = 10; // seconds
const FREQ = 440;
const WOBBLE_HZ = 2;
const AMPLITUDE = 0.6;

function buildWav() {
  const frames = SAMPLE_RATE * DURATION;
  const blockAlign = CHANNELS * (BITS / 8);
  const dataSize = frames * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);

  // RIFF header
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  // fmt chunk (PCM)
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * blockAlign, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(BITS, 34);
  // data chunk
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    const t = i / SAMPLE_RATE;
    const envelope = AMPLITUDE * (0.85 + 0.15 * Math.sin(2 * Math.PI * WOBBLE_HZ * t));
    const sample = envelope * Math.sin(2 * Math.PI * FREQ * t);
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    for (let c = 0; c < CHANNELS; c++) {
      buf.writeInt16LE(int16, offset);
      offset += 2;
    }
  }
  return buf;
}

function hasFfmpeg() {
  const r = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  return r.status === 0;
}

function makeMp4() {
  const args = [
    '-y',
    '-f', 'lavfi', '-i', `color=c=0x5B3DF5:s=640x360:d=${DURATION}:r=30`,
    '-i', WAV_PATH,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k',
    '-shortest',
    '-movflags', '+faststart',
    MP4_PATH,
  ];
  const r = spawnSync('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  if (r.status !== 0) {
    const tail = String(r.stderr || '').split('\n').slice(-5).join('\n');
    throw new Error(`ffmpeg failed (exit ${r.status})\n${tail}`);
  }
}

mkdirSync(OUT_DIR, { recursive: true });

writeFileSync(WAV_PATH, buildWav());
console.log(`wrote ${WAV_PATH} (${statSync(WAV_PATH).size} bytes)`);

if (hasFfmpeg()) {
  makeMp4();
  console.log(`wrote ${MP4_PATH} (${statSync(MP4_PATH).size} bytes)`);
} else {
  console.log('ffmpeg not found on PATH; skipped tests/fixtures/tone-10s.mp4');
}
