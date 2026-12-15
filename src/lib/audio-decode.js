// Audio decoding (WebAudio) with an ffmpeg fallback, waveform peaks and WAV encoding.

export class DecodeError extends Error {
  constructor(message, cause) {
    super(message || 'Could not decode audio');
    this.name = 'DecodeError';
    this.code = 'decode';
    if (cause !== undefined) this.cause = cause;
  }
}

// decodeAudioData resamples to the context rate; 44.1 kHz keeps preview/peaks light and is the
// default output rate of most formats.
const DECODE_RATE = 44100;

function decodeWith(ctx, arrayBuffer) {
  // Promise form (modern) + callback form (old Safari) — whichever fires first wins.
  return new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });
}

async function decodeArrayBuffer(arrayBuffer) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  let offlineError = null;
  if (Offline) {
    try {
      // channel count/length here do not constrain the decoded buffer
      const ctx = new Offline(2, 1, DECODE_RATE);
      return await decodeWith(ctx, arrayBuffer);
    } catch (e) {
      offlineError = e;
      // decodeAudioData detaches the buffer; if it was detached we cannot retry with it
      if (arrayBuffer.byteLength === 0) throw e;
    }
  }
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) throw offlineError || new Error('WebAudio is not available');
  const ctx = new Ctx();
  try {
    return await decodeWith(ctx, arrayBuffer);
  } finally {
    if (ctx.close) ctx.close().catch(() => {});
  }
}

/**
 * Decode a media Blob to an AudioBuffer. Tries WebAudio first; on failure, if `fallback` is given,
 * asks it for WAV bytes (e.g. ffmpeg extractWav) and decodes those.
 * Throws DecodeError (code 'decode'); errors that already carry a code (EngineError from the
 * fallback: aborted/memory/engine) are passed through untouched, except an ffmpeg run that
 * exited non-zero on the input (engine error with kind 'exec-failed'), which becomes 'decode'.
 * @param {Blob} blob
 * @param {{fallback?:(u8:Uint8Array)=>Promise<Uint8Array>}} [opts]
 * @returns {Promise<AudioBuffer>}
 */
export async function decodeToBuffer(blob, { fallback } = {}) {
  let firstError;
  try {
    // buffer is consumed (detached) by decodeAudioData, re-read from the blob for the fallback
    return await decodeArrayBuffer(await blob.arrayBuffer());
  } catch (e) {
    firstError = e;
  }
  if (!fallback) throw new DecodeError('Browser could not decode this file', firstError);

  let wav;
  try {
    wav = await fallback(new Uint8Array(await blob.arrayBuffer()));
  } catch (e) {
    // aborted/memory and genuine engine failures (wasm load etc.) keep their code; an ffmpeg run
    // that failed on the input itself (kind 'exec-failed', engine was loaded) means "undecodable file"
    if (e && e.code && !(e.code === 'engine' && e.kind === 'exec-failed')) throw e;
    throw new DecodeError('Fallback decoder failed', e);
  }
  try {
    // copy into a standalone ArrayBuffer (wav may be a view into a larger buffer)
    const ab = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength);
    return await decodeArrayBuffer(ab);
  } catch (e) {
    throw new DecodeError('Could not decode audio, even after conversion', e);
  }
}

/**
 * Per-bucket peak of the mono mix (mean of channels), as max |sample|, 0..1.
 * @param {AudioBuffer} buf
 * @param {number} buckets
 * @returns {Float32Array}
 */
export function computePeaks(buf, buckets) {
  const n = Math.max(0, Math.floor(buckets) || 0);
  const peaks = new Float32Array(n);
  const len = buf.length;
  const nch = buf.numberOfChannels;
  if (!n || !len || !nch) return peaks;
  const chans = [];
  for (let c = 0; c < nch; c++) chans.push(buf.getChannelData(c));
  const inv = 1 / nch;
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * len) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * len) / n));
    let max = 0;
    if (nch === 1) {
      const d = chans[0];
      for (let j = from; j < to && j < len; j++) {
        const v = d[j] < 0 ? -d[j] : d[j];
        if (v > max) max = v;
      }
    } else {
      for (let j = from; j < to && j < len; j++) {
        let s = 0;
        for (let c = 0; c < nch; c++) s += chans[c][j];
        s *= inv;
        if (s < 0) s = -s;
        if (s > max) max = s;
      }
    }
    peaks[i] = max > 1 ? 1 : max;
  }
  return peaks;
}

/**
 * 16-bit PCM WAV. `samples` is either
 *  - a Float32Array (mono, or interleaved when channels > 1), or
 *  - an array of Float32Array, one per channel (planar, channels inferred).
 * Values are clamped to [-1,1].
 * @param {Float32Array|Float32Array[]} samples
 * @param {number} sampleRate
 * @param {number} [channels=1] only used with a single interleaved Float32Array
 * @returns {Blob} audio/wav
 */
export function makeWavBlob(samples, sampleRate, channels = 1) {
  let planar = null;
  let nch;
  let frames;
  if (Array.isArray(samples)) {
    planar = samples;
    nch = planar.length;
    frames = nch ? planar[0].length : 0;
  } else {
    nch = Math.max(1, Math.floor(channels) || 1);
    frames = Math.floor(samples.length / nch);
  }
  if (!nch) throw new Error('makeWavBlob: no channels');
  const bytesPerSample = 2;
  const dataBytes = frames * nch * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const dv = new DataView(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, nch, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * nch * bytesPerSample, true);
  dv.setUint16(32, nch * bytesPerSample, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let s = planar ? planar[c][i] : samples[i * nch + c];
      if (s > 1) s = 1;
      else if (s < -1) s = -1;
      dv.setInt16(off, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
      off += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}
