// In-browser self test: `?selftest=1`. Exercises the real ffmpeg.wasm core for all 7 formats.
import { FORMATS } from './lib/formats.js';
import { buildFfmpegArgs, inputNameFor } from './lib/args.js';
import { transcode, extractWav, loadEngine, onLog } from './lib/ffmpeg.js';
import { decodeToBuffer, makeWavBlob } from './lib/audio-decode.js';

const SRC_SECONDS = 5;
const SRC_RATE = 44100;
const CUT_START = 1.0;
const CUT_END = 3.5;
const FADE_OUT = 0.5;
const EXPECT_DURATION = CUT_END - CUT_START; // 2.5
const TOLERANCE = 0.1;

// ---------------------------------------------------------------- signal generation
function makeToneWav() {
  const frames = SRC_SECONDS * SRC_RATE;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const v = 0.5 * Math.sin((2 * Math.PI * 440 * i) / SRC_RATE);
    left[i] = v;
    right[i] = v;
  }
  return makeWavBlob([left, right], SRC_RATE);
}

// ---------------------------------------------------------------- magic byte checks
const ascii = (u8, off, len) => String.fromCharCode(...u8.subarray(off, off + len));

function indexOfAscii(u8, text, limit) {
  const end = Math.min(u8.length, limit) - text.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < text.length; j++) if (u8[i + j] !== text.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

const MAGIC = {
  mp3: (u8) => ascii(u8, 0, 3) === 'ID3' || (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0),
  m4a: (u8) => ascii(u8, 4, 4) === 'ftyp',
  m4r: (u8) => ascii(u8, 4, 4) === 'ftyp',
  wav: (u8) => ascii(u8, 0, 4) === 'RIFF' && ascii(u8, 8, 4) === 'WAVE',
  ogg: (u8) => ascii(u8, 0, 4) === 'OggS' && indexOfAscii(u8, 'vorbis', 64) >= 0,
  opus: (u8) => ascii(u8, 0, 4) === 'OggS' && ascii(u8, 28, 8) === 'OpusHead',
  flac: (u8) => ascii(u8, 0, 4) === 'fLaC',
};

// ---------------------------------------------------------------- checks
async function checkOutput(id, out, ext, mime, inputExt) {
  const notes = [];
  const magicOk = !!(MAGIC[id] && out.length > 44 && MAGIC[id](out));
  if (!magicOk) notes.push('bad magic bytes');

  // Decode back: native WebAudio first, ffmpeg (extractWav) when the browser cannot.
  let via = 'native';
  let duration = null;
  let durOk = false;
  try {
    const buf = await decodeToBuffer(new Blob([out], { type: mime }), {
      fallback: (u8) => {
        via = 'ffmpeg';
        return extractWav(u8, `check${inputExt || ext}`);
      },
    });
    duration = buf.duration;
    durOk = Math.abs(duration - EXPECT_DURATION) <= TOLERANCE;
    if (!durOk) notes.push(`duration ${duration.toFixed(3)}s, expected ${EXPECT_DURATION}±${TOLERANCE}`);
  } catch (e) {
    notes.push(`decode failed: ${e && e.message ? e.message : e}`);
  }
  return { ok: magicOk && durOk, magicOk, durOk, duration, via, notes };
}

// ---------------------------------------------------------------- UI
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

function renderRow(tbody, r) {
  const tr = el('tr', { 'data-id': r.id });
  const cell = (text, style = '') => el('td', { style: `padding:4px 10px;border-bottom:1px solid currentColor;${style}` }, text);
  tr.append(
    cell(r.label),
    cell(r.ok ? 'PASS' : 'FAIL', `font-weight:600;color:${r.ok ? 'var(--success,green)' : 'var(--danger,red)'}`),
    cell(r.bytes != null ? String(r.bytes) : '-'),
    cell(r.duration != null ? r.duration.toFixed(3) : '-'),
    cell(r.message || ''),
  );
  tbody.append(tr);
}

// ---------------------------------------------------------------- runner
export async function run(rootEl) {
  const host = rootEl || document.body;
  const section = el('section', { id: 'selftest', style: 'padding:16px;font-variant-numeric:tabular-nums' });
  const title = el('h2', { style: 'margin:0 0 8px' }, 'ToneCut self test');
  const status = el('p', { role: 'status', style: 'margin:0 0 12px' }, 'Loading ffmpeg engine…');
  const table = el('table', { style: 'border-collapse:collapse;width:100%;font-size:14px' });
  const tbody = el('tbody');
  const head = el('tr');
  for (const h of ['Test', 'Result', 'Bytes', 'Duration (s)', 'Notes']) {
    head.append(el('th', { style: 'text-align:left;padding:4px 10px' }, h));
  }
  table.append(el('thead', {}, head), tbody);
  section.append(title, status, table);
  host.prepend(section);
  host.dataset.selftest = 'running';

  const results = [];
  const record = (r) => {
    results.push(r);
    renderRow(tbody, r);
  };

  // per-test ffmpeg log capture (to notice encoder fallbacks)
  let logLines = [];
  const offLog = onLog((m) => logLines.push(m));

  try {
    try {
      await loadEngine({
        onProgress: (loaded, total) => {
          status.textContent = `Loading ffmpeg engine… ${total ? Math.round((loaded / total) * 100) : 0}%`;
        },
      });
    } catch (e) {
      record({ id: 'engine', label: 'Load engine', ok: false, message: `${e.code || ''} ${e.message || e}`.trim() });
      throw e;
    }
    record({ id: 'engine', label: 'Load engine', ok: true });

    const wav = new Uint8Array(await makeToneWav().arrayBuffer());
    const inputName = inputNameFor('audio/wav', 'tone.wav');
    let m4aOut = null;

    for (const fmt of Object.values(FORMATS)) {
      status.textContent = `Testing ${fmt.id}…`;
      const row = { id: fmt.id, label: `${fmt.id.toUpperCase()} (${fmt.codec})`, ok: false };
      logLines = [];
      try {
        const args = buildFfmpegArgs({
          inputName,
          outputName: `out${fmt.ext}`,
          format: fmt.id,
          bitrate: fmt.defaultBitrate,
          sampleRate: fmt.sampleRate,
          start: CUT_START,
          end: CUT_END,
          fadeIn: 0,
          fadeOut: FADE_OUT,
          normalize: false,
          title: 'selftest',
        });
        const out = await transcode({ data: wav, inputName, args, outputName: `out${fmt.ext}` });
        const c = await checkOutput(fmt.id, out, fmt.ext, fmt.mime);
        row.ok = c.ok;
        row.bytes = out.length;
        row.duration = c.duration;
        const notes = [`decoded via ${c.via}`, ...c.notes];
        if (logLines.some((l) => /falling back to native vorbis/.test(l))) notes.push('libvorbis missing: used native vorbis');
        row.message = notes.join('; ');
        if (fmt.id === 'm4a') m4aOut = out;
      } catch (e) {
        row.message = `${e.code ? e.code + ': ' : ''}${e.message || e}${e.detail ? ' | ' + String(e.detail).split('\n').slice(-3).join(' / ') : ''}`;
      }
      record(row);
    }

    // Round trip: M4A output as input -> MP3
    status.textContent = 'Testing M4A → MP3 round trip…';
    const rt = { id: 'roundtrip', label: 'M4A → MP3 round trip', ok: false };
    try {
      if (!m4aOut) throw new Error('no M4A output from the previous step');
      const rtIn = inputNameFor('audio/mp4', 'x.m4a');
      const mp3 = FORMATS.mp3;
      const args = buildFfmpegArgs({
        inputName: rtIn,
        outputName: 'rt.mp3',
        format: 'mp3',
        bitrate: mp3.defaultBitrate,
        sampleRate: mp3.sampleRate,
        start: 0,
        end: EXPECT_DURATION,
        fadeIn: 0,
        fadeOut: 0,
        normalize: false,
      });
      const out = await transcode({ data: m4aOut, inputName: rtIn, args, outputName: 'rt.mp3' });
      const c = await checkOutput('mp3', out, mp3.ext, mp3.mime);
      rt.ok = c.ok;
      rt.bytes = out.length;
      rt.duration = c.duration;
      rt.message = [`decoded via ${c.via}`, ...c.notes].join('; ');
    } catch (e) {
      rt.message = `${e.code ? e.code + ': ' : ''}${e.message || e}`;
    }
    record(rt);
  } catch (e) {
    console.error('selftest aborted', e);
  } finally {
    offLog();
  }

  const passed = results.length > 1 && results.every((r) => r.ok);
  window.__selftest = { passed, results };
  host.dataset.selftest = passed ? 'pass' : 'fail';
  status.textContent = passed ? 'SELFTEST PASS' : 'SELFTEST FAIL';
  status.style.fontWeight = '600';
  console.log(passed ? 'SELFTEST PASS' : 'SELFTEST FAIL', results);
  return window.__selftest;
}
