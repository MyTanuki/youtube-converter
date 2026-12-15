// Pure ffmpeg argument builder. No DOM, no ffmpeg import.
import { FORMATS } from './formats.js';

const VORBIS_Q = { 128: 4, 192: 6, 256: 8, 320: 9 };

const MIME_EXT = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
  'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
  'audio/webm': 'webm', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/x-matroska': 'mkv', 'video/x-msvideo': 'avi', 'video/ogg': 'ogv', 'video/3gpp': '3gp',
  'video/mpeg': 'mpg', 'video/x-flv': 'flv',
};

function num(n) {
  return Number(n).toFixed(3);
}

export function buildFfmpegArgs({
  inputName, outputName, format, bitrate, sampleRate, start = 0, end,
  fadeIn = 0, fadeOut = 0, normalize = false, title,
}) {
  const fmt = FORMATS[format];
  if (!fmt) throw new Error(`Unknown format: ${format}`);

  const s = Number(start) || 0;
  const dur = Number(end) - s;
  const sr = fmt.id === 'opus' ? 48000 : (sampleRate || fmt.sampleRate);

  const filters = [];
  if (normalize) filters.push('loudnorm=I=-14:TP=-1:LRA=11', `aresample=${sr}`);
  if (fadeIn > 0) filters.push(`afade=t=in:st=0:d=${num(fadeIn)}`);
  if (fadeOut > 0) filters.push(`afade=t=out:st=${num(dur - fadeOut)}:d=${num(fadeOut)}`);

  const args = ['-ss', num(s), '-i', inputName, '-t', num(dur), '-vn', '-map', '0:a:0'];
  if (filters.length) args.push('-af', filters.join(','));
  args.push('-c:a', fmt.codec);

  if (!fmt.lossless) {
    const k = bitrate || fmt.defaultBitrate;
    if (fmt.codec === 'libvorbis') args.push('-q:a', String(VORBIS_Q[k] ?? VORBIS_Q[fmt.defaultBitrate]));
    else args.push('-b:a', `${k}k`);
  }

  args.push('-ar', String(sr), '-ac', '2', '-map_metadata', '-1');
  if (title) args.push('-metadata', `title=${title}`);
  if (fmt.muxer === 'ipod') args.push('-movflags', '+faststart');
  args.push('-f', fmt.muxer, outputName);
  return args;
}

export function inputNameFor(mime, originalName) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  if (MIME_EXT[m]) return `input.${MIME_EXT[m]}`;
  const match = /\.([a-z0-9]{1,5})$/i.exec(String(originalName || ''));
  if (match) return `input.${match[1].toLowerCase()}`;
  return 'input.bin';
}
