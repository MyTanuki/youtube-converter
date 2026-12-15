// Output formats and ringtone presets. Pure data + helpers, no DOM.

export const FORMATS = {
  mp3: {
    id: 'mp3', labelKey: 'format.mp3', ext: '.mp3', mime: 'audio/mpeg', muxer: 'mp3', codec: 'libmp3lame',
    lossless: false, bitrates: [128, 192, 256, 320], defaultBitrate: 192, sampleRate: 44100,
  },
  m4a: {
    id: 'm4a', labelKey: 'format.m4a', ext: '.m4a', mime: 'audio/mp4', muxer: 'ipod', codec: 'aac',
    lossless: false, bitrates: [128, 192, 256], defaultBitrate: 192, sampleRate: 44100,
  },
  m4r: {
    id: 'm4r', labelKey: 'format.m4r', ext: '.m4r', mime: 'audio/mp4', muxer: 'ipod', codec: 'aac',
    lossless: false, bitrates: [128, 192, 256], defaultBitrate: 256, sampleRate: 44100,
  },
  wav: {
    id: 'wav', labelKey: 'format.wav', ext: '.wav', mime: 'audio/wav', muxer: 'wav', codec: 'pcm_s16le',
    lossless: true, bitrates: [], defaultBitrate: null, sampleRate: 44100,
  },
  flac: {
    id: 'flac', labelKey: 'format.flac', ext: '.flac', mime: 'audio/flac', muxer: 'flac', codec: 'flac',
    lossless: true, bitrates: [], defaultBitrate: null, sampleRate: 44100,
  },
  ogg: {
    id: 'ogg', labelKey: 'format.ogg', ext: '.ogg', mime: 'audio/ogg', muxer: 'ogg', codec: 'libvorbis',
    lossless: false, bitrates: [128, 192, 256, 320], defaultBitrate: 192, sampleRate: 44100,
  },
  opus: {
    id: 'opus', labelKey: 'format.opus', ext: '.opus', mime: 'audio/ogg; codecs=opus', muxer: 'ogg', codec: 'libopus',
    lossless: false, bitrates: [64, 96, 128, 160], defaultBitrate: 128, sampleRate: 48000,
  },
};

export const PRESETS = [
  { id: 'iphone', format: 'm4r', bitrate: 256, defaultDuration: 30, maxDuration: 40, fadeIn: 0, fadeOut: 1 },
  { id: 'android', format: 'mp3', bitrate: 192, defaultDuration: 30, maxDuration: 40, fadeIn: 0, fadeOut: 1 },
  { id: 'notify', format: 'ogg', bitrate: 128, defaultDuration: 3, maxDuration: 10, fadeIn: 0, fadeOut: 0.3 },
  { id: 'alarm', format: 'mp3', bitrate: 192, defaultDuration: 30, maxDuration: 60, fadeIn: 0, fadeOut: 1 },
  { id: 'full', format: 'mp3', bitrate: 192, defaultDuration: null, maxDuration: null, fadeIn: 0, fadeOut: 0 },
];

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

// iPhone: >30s warn, >40s block. Android: >40s warn. Notification: >10s warn. Alarm: >60s warn.
// Full / custom / unknown presets have no limit.
export function checkDuration(presetId, seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s)) return { ok: true, level: 'ok' };
  if (presetId === 'iphone') {
    if (s > 40) return { ok: false, level: 'block', messageKey: 'trim.overLimitHard' };
    if (s > 30) return { ok: false, level: 'warn', messageKey: 'trim.overLimitSoft' };
  } else if (presetId === 'android') {
    if (s > 40) return { ok: false, level: 'warn', messageKey: 'trim.overLimitSoft' };
  } else if (presetId === 'alarm') {
    if (s > 60) return { ok: false, level: 'warn', messageKey: 'trim.overLimitSoft' };
  } else if (presetId === 'notify') {
    if (s > 10) return { ok: false, level: 'warn', messageKey: 'trim.overLimitSoft' };
  }
  return { ok: true, level: 'ok' };
}
