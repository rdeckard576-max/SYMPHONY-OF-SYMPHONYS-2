import decodeMod, { info as modInfo } from '@audio/decode-mod';
import { FFFSType } from '@ffmpeg/ffmpeg';
import { Midi } from '@tonejs/midi';
import type { FileEntry } from '../types';
import {
  abortSharedFFmpegJob,
  enqueueSharedFFmpegJob,
  getCurrentFFmpegJobId,
  getNextFFmpegJobId,
  getSharedLoadedFFmpeg,
  hasActiveFFmpegWorkerLoadingOrRunning,
  terminateSharedFFmpegWorker,
} from './ffmpegShared';
import { getExtension, resolveEntryFile } from './fileSystem';

export interface UniversalAudioResult {
  blob: Blob;
  codecRaw: string;
  codecLabel: string;
  durationSec: number;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
}

export interface UniversalAudioProbeResult {
  duration: number;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  codecLabel?: string;
}

const TRACKER_MODULE_EXTS = new Set<string>([
  'mod', 's3m', 'it', 'xm', 'mptm', 'stm', 'mtm', '669',
  'med', 'far', 'ult', 'okt', 'umx', 'itp', 'ptm',
]);

const MIDI_EXTS = new Set<string>(['smf', 'mid', 'midi', 'kar', 'rmi']);

const DSD_EXTS = new Set<string>(['dsf', 'dff', 'dsd']);

const TELECOM_AND_RAW_PCM_EXTS = new Set<string>([
  'pcm', 'raw', 'lpcm', 's16le', 's16be', 's24le', 's32le', 'f32le', 'sw', 'sl',
  'ulaw', 'ul', 'mulaw', 'u8', 'alaw', 'al', 'au', 'snd', 'adpcm', 'ima', 'vox',
]);

const UNIVERSAL_AUDIO_DECODE_FIRST_EXTS = new Set<string>([
  'wma', 'mp1', 'mp2', 'm4p', 'aacp', 'heaac', 'fla', 'alac', 'caf',
  'wv', 'wvc', 'ape', 'mac', 'tta', 'aiff', 'aif', 'aifc',
  'ac3', 'eac3', 'ec3', 'dts', 'dtshd', 'dca', 'mlp', 'thd', 'truehd',
  'amr', '3ga', 'awb', 'spx', 'oma', 'aa3', 'at3', 'omg', 'mpc', 'mp+', 'mpp',
  'voc', 'adx', 'sf', 'mka',
  'ra', 'ram', 'rmj', 'ra3', 'lpc', 'cook', 'sipr', 'rmx',
  'f4a', 'nelly', 'nmf',
  ...DSD_EXTS,
  ...TELECOM_AND_RAW_PCM_EXTS,
  ...MIDI_EXTS,
  ...TRACKER_MODULE_EXTS,
]);

export function isTrackerModuleExtension(ext: string): boolean {
  return TRACKER_MODULE_EXTS.has(ext.toLowerCase());
}

export function isMidiExtension(ext: string): boolean {
  return MIDI_EXTS.has(ext.toLowerCase());
}

export function isDsdExtension(ext: string): boolean {
  return DSD_EXTS.has(ext.toLowerCase());
}

export function isDirectJsDecodableExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return (
    TRACKER_MODULE_EXTS.has(lower) ||
    MIDI_EXTS.has(lower) ||
    DSD_EXTS.has(lower) ||
    TELECOM_AND_RAW_PCM_EXTS.has(lower)
  );
}

export function shouldPreferUniversalAudioDecode(entry: FileEntry): boolean {
  return UNIVERSAL_AUDIO_DECODE_FIRST_EXTS.has(getExtension(entry.name));
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) return '';
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

function bytesContainsAscii(haystack: Uint8Array, needle: string, limit = haystack.length): boolean {
  const maxEnd = Math.min(haystack.length, limit) - needle.length;
  if (maxEnd < 0) return false;
  const first = needle.charCodeAt(0);
  for (let i = 0; i <= maxEnd; i++) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function browserCanPlayMimeCodec(mimeCodec: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const a = document.createElement('audio');
    const res = a.canPlayType(mimeCodec);
    return res === 'probably' || res === 'maybe';
  } catch {
    return false;
  }
}

export async function shouldPreferUniversalAudioDecodeAsync(entry: FileEntry): Promise<boolean> {
  if (shouldPreferUniversalAudioDecode(entry)) return true;
  const ext = getExtension(entry.name);
  if (!['wav', 'wave', 'm4a', 'm4b', 'mp4a', 'ogg', 'oga', 'aac', 'adts'].includes(ext)) {
    return false;
  }
  const sourceFile = entry.file ?? (await resolveEntryFile(entry));
  if (!sourceFile) return false;
  try {
    const headLen = Math.min(65536, sourceFile.size);
    const bytes = new Uint8Array(await sourceFile.slice(0, headLen).arrayBuffer());

    if (ext === 'wav' || ext === 'wave') {
      if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') return true;
      let pos = 12;
      while (pos + 8 <= bytes.length) {
        const chunkId = readAscii(bytes, pos, 4);
        const chunkSize =
          bytes[pos + 4] | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | ((bytes[pos + 7] << 24) >>> 0);
        if (chunkId === 'fmt ' && pos + 16 <= bytes.length) {
          const fmtTag = bytes[pos + 8] | (bytes[pos + 9] << 8);
          const bitsPerSample = pos + 22 <= bytes.length ? bytes[pos + 22] | (bytes[pos + 23] << 8) : 16;
          // Native browser <audio> handles uncompressed PCM (0x0001) <= 24-bit and IEEE float (0x0003) 32-bit
          if (fmtTag === 1 && bitsPerSample <= 24) return false;
          if (fmtTag === 3 && bitsPerSample === 32) return false;
          return true;
        }
        if (chunkSize <= 0) break;
        pos += 8 + chunkSize + (chunkSize & 1);
      }
      return false;
    }

    if (ext === 'm4a' || ext === 'm4b' || ext === 'mp4a') {
      if (bytesContainsAscii(bytes, 'alac') && !browserCanPlayMimeCodec('audio/mp4; codecs="alac"')) return true;
      if (bytesContainsAscii(bytes, 'ec-3') && !browserCanPlayMimeCodec('audio/mp4; codecs="ec-3"')) return true;
      if (bytesContainsAscii(bytes, 'ac-3') && !browserCanPlayMimeCodec('audio/mp4; codecs="ac-3"')) return true;
      if (bytesContainsAscii(bytes, 'mlpa')) return true;
      if (bytesContainsAscii(bytes, 'dtsc') || bytesContainsAscii(bytes, 'dtsh') || bytesContainsAscii(bytes, 'dtse')) return true;
      return false;
    }

    if (ext === 'ogg' || ext === 'oga') {
      if (bytesContainsAscii(bytes, 'Speex', 256)) return true;
      if (bytesContainsAscii(bytes, 'fLaC', 256)) return true;
      return false;
    }

    if (ext === 'aac' || ext === 'adts') {
      // Check ADTS header audioObjectType (HE-AAC SBR/PS often uses explicit ADTS profiles or browser fails)
      if (!browserCanPlayMimeCodec('audio/aac')) return true;
      return false;
    }
  } catch {
    return false;
  }
  return false;
}

const AUDIO_CACHE_MAX_ENTRIES = 4;
const AUDIO_CACHE_MAX_BYTES = 0xdc00000;
const decodedAudioCache = new Map<string, UniversalAudioResult>();

function audioCacheKey(entry: FileEntry): string {
  return `${entry.id}:${entry.size}:${entry.lastModified}`;
}

function putAudioCache(key: string, res: UniversalAudioResult): void {
  if (res.blob.size > AUDIO_CACHE_MAX_BYTES) return;
  decodedAudioCache.delete(key);
  decodedAudioCache.set(key, res);
  let total = 0;
  for (const item of decodedAudioCache.values()) total += item.blob.size;
  while (
    (decodedAudioCache.size > AUDIO_CACHE_MAX_ENTRIES || total > AUDIO_CACHE_MAX_BYTES) &&
    decodedAudioCache.size > 1
  ) {
    const oldest = decodedAudioCache.keys().next().value;
    if (!oldest) break;
    const evicted = decodedAudioCache.get(oldest);
    if (evicted) total -= evicted.blob.size;
    decodedAudioCache.delete(oldest);
  }
}

export function getCachedUniversalAudio(entry: FileEntry): UniversalAudioResult | undefined {
  return decodedAudioCache.get(audioCacheKey(entry));
}

function detectAudioCodecLabel(rawCodec: string, rawLine = ''): string {
  const c = rawCodec.toLowerCase().trim();
  const upper = rawLine.toUpperCase();
  if (c === 'mp3' || c === 'mp3float' || c === 'mp2' || c === 'mp1') return 'MP3 / MPEG Audio';
  if (c === 'aac' || c === 'aac_latm') {
    if (upper.includes('HE-AAC') || upper.includes('SBR')) return 'HE-AAC';
    return 'AAC';
  }
  if (c === 'he_aac' || c === 'aac_eld') return 'HE-AAC';
  if (c === 'vorbis') return 'Ogg Vorbis';
  if (c === 'opus') return 'Opus';
  if (c === 'wmav1') return 'WMA 1 (WMA v7)';
  if (c === 'wmav2') return 'WMA 2 (WMA v8)';
  if (c === 'wmapro') return 'WMA Pro (WMA 3)';
  if (c === 'wmalossless') return 'WMA Lossless';
  if (c === 'flac') return 'FLAC Lossless';
  if (c === 'alac') return 'ALAC (Apple Lossless)';
  if (c === 'wavpack' || c === 'wv') return 'WavPack Lossless';
  if (c === 'ape') return "Monkey's Audio (APE)";
  if (c === 'tta') return 'TrueAudio (TTA)';
  if (c === 'ac3') return 'AC-3 (Dolby Digital)';
  if (c === 'eac3') return 'E-AC-3 (Dolby Digital Plus)';
  if (c === 'dca' || c === 'dts') {
    return upper.includes('DTS-HD') || upper.includes('XLL') ? 'DTS-HD' : 'DTS';
  }
  if (c === 'mlp') return 'MLP Lossless';
  if (c === 'truehd') return 'Dolby TrueHD';
  if (c === 'amr_nb' || c === 'amrnb' || c === 'amr_wb' || c === 'amrwb') return 'AMR';
  if (c === 'speex') return 'Speex';
  if (c === 'cook' || c === 'sipr' || c === 'ra_144' || c === 'ra_288' || c === 'ralf' || c === 'dnet') {
    return 'RealAudio';
  }
  if (c === 'nellymoser') return 'NellyMoser';
  if (c === 'atrac1') return 'ATRAC1';
  if (c === 'atrac3') return 'ATRAC3';
  if (c === 'atrac3p' || c === 'atrac3plus') return 'ATRAC3+';
  if (c === 'atrac9') return 'ATRAC9';
  if (c === 'mpc7' || c === 'mpc8') return 'Musepack (MPC)';
  if (c === 'pcm_mulaw' || c === 'mulaw' || c === 'ulaw') return 'G.711 µ-law';
  if (c === 'pcm_alaw' || c === 'alaw') return 'G.711 A-law';
  if (c.startsWith('adpcm_')) return 'ADPCM';
  if (c.startsWith('pcm_')) return 'PCM';
  if (c.startsWith('dsd_') || c === 'dst' || c === 'dsf' || c === 'dff') return 'DSD';
  if (c === 'voc' || upper.includes('CREATIVE')) return 'Creative Voice';
  return c ? c.toUpperCase() : 'Universal Audio';
}

function encodeWavBlob(channelData: Float32Array[], sampleRate: number): Blob {
  const numChannels = Math.max(1, Math.min(2, channelData.length));
  const left = channelData[0];
  const right = numChannels > 1 ? channelData[1] : left;
  const numFrames = left.length;
  const blockAlign = numChannels * 2;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (numChannels === 1) {
    for (let i = 0; i < numFrames; i++) {
      const s = Math.max(-1, Math.min(1, left[i]));
      view.setInt16(offset, s < 0 ? s * 32768 : s * 32767, true);
      offset += 2;
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      const sl = Math.max(-1, Math.min(1, left[i]));
      const sr = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, sl < 0 ? sl * 32768 : sl * 32767, true);
      view.setInt16(offset + 2, sr < 0 ? sr * 32768 : sr * 32767, true);
      offset += 4;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

// ============================================================================
// Pure-TS G.711 µ-law, A-law, Sun .au/.snd, IMA-ADPCM, Dialogic VOX & Raw PCM
// ============================================================================

const MULAW_TO_FLOAT = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff;
    const sign = u & 0x80;
    const exp = (u >> 4) & 0x07;
    const mantissa = u & 0x0f;
    let mag = ((mantissa << 3) + 0x84) << exp;
    mag -= 0x84;
    const sample = sign !== 0 ? -mag : mag;
    lut[i] = sample / 32768;
  }
  return lut;
})();

const ALAW_TO_FLOAT = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = i ^ 0x55;
    const sign = a & 0x80;
    const exp = (a >> 4) & 0x07;
    let mag = (a & 0x0f) << 4;
    if (exp === 0) mag += 8;
    else if (exp === 1) mag += 0x108;
    else mag = (mag + 0x108) << (exp - 1);
    const sample = sign !== 0 ? mag : -mag;
    lut[i] = sample / 32768;
  }
  return lut;
})();

const IMA_INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];
const IMA_STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31,
  34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658,
  724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024,
  3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
  15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

function decodeImaNibble(nibble: number, state: { predictor: number; index: number }): number {
  const step = IMA_STEP_TABLE[state.index];
  let diff = step >> 3;
  if (nibble & 1) diff += step >> 2;
  if (nibble & 2) diff += step >> 1;
  if (nibble & 4) diff += step;
  if (nibble & 8) state.predictor -= diff;
  else state.predictor += diff;
  if (state.predictor > 32767) state.predictor = 32767;
  else if (state.predictor < -32768) state.predictor = -32768;
  state.index = Math.min(88, Math.max(0, state.index + IMA_INDEX_TABLE[nibble & 15]));
  return state.predictor / 32768;
}

const DIALOGIC_STEP_TABLE = [
  16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
  73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
  337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
];

function decodeVoxOkiAdpcm(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length * 2);
  let signal = 0;
  let stepIdx = 0;
  let outIdx = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const nibbles = [(b >> 4) & 0x0f, b & 0x0f];
    for (let k = 0; k < 2; k++) {
      const n = nibbles[k];
      const step = DIALOGIC_STEP_TABLE[stepIdx];
      let delta = step >> 3;
      if (n & 1) delta += step >> 2;
      if (n & 2) delta += step >> 1;
      if (n & 4) delta += step;
      if (n & 8) signal -= delta;
      else signal += delta;
      if (signal > 2047) signal = 2047;
      else if (signal < -2048) signal = -2048;
      stepIdx = Math.min(48, Math.max(0, stepIdx + IMA_INDEX_TABLE[n]));
      out[outIdx++] = signal / 2048;
    }
  }
  return out;
}

function decodeWavSpecialFormatsToAudio(bytes: Uint8Array): {
  channelData: Float32Array[];
  sampleRate: number;
  codecRaw: string;
  codecLabel: string;
} | null {
  if (bytes.length < 44 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmtTag = 0;
  let channels = 1;
  let sampleRate = 8000;
  let blockAlign = 1;
  let bitsPerSample = 8;
  let dataOffset = -1;
  let dataSize = 0;

  while (pos + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    if (chunkId === 'fmt ' && pos + 24 <= bytes.length) {
      fmtTag = view.getUint16(pos + 8, true);
      channels = Math.max(1, Math.min(2, view.getUint16(pos + 10, true)));
      sampleRate = Math.max(4000, view.getUint32(pos + 12, true));
      blockAlign = Math.max(1, view.getUint16(pos + 20, true));
      bitsPerSample = view.getUint16(pos + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = pos + 8;
      dataSize = Math.min(chunkSize, bytes.length - dataOffset);
    }
    if (chunkSize === 0) break;
    pos += 8 + chunkSize + (chunkSize & 1);
  }

  if (dataOffset < 0 || dataSize <= 0) return null;
  const payload = bytes.subarray(dataOffset, dataOffset + dataSize);

  // A-law (0x0006) & µ-law (0x0007)
  if (fmtTag === 6 || fmtTag === 7) {
    const lut = fmtTag === 6 ? ALAW_TO_FLOAT : MULAW_TO_FLOAT;
    const frames = Math.floor(payload.length / channels);
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    let idx = 0;
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = lut[payload[idx++]];
      }
    }
    return {
      channelData: out,
      sampleRate,
      codecRaw: fmtTag === 6 ? 'pcm_alaw' : 'pcm_mulaw',
      codecLabel: fmtTag === 6 ? 'G.711 A-law' : 'G.711 µ-law',
    };
  }

  // IMA/DVI ADPCM (0x0011)
  if (fmtTag === 0x0011) {
    const headerBytes = channels * 4;
    if (blockAlign <= headerBytes) return null;
    const samplesPerBlock = 1 + ((blockAlign - headerBytes) * 2) / channels;
    const numBlocks = Math.floor(payload.length / blockAlign);
    const totalFrames = Math.max(1, numBlocks * samplesPerBlock);
    const out = Array.from({ length: channels }, () => new Float32Array(totalFrames));
    let outFrame = 0;

    for (let b = 0; b < numBlocks; b++) {
      const bStart = b * blockAlign;
      const states: Array<{ predictor: number; index: number }> = [];
      for (let ch = 0; ch < channels; ch++) {
        const pred = view.getInt16(dataOffset + bStart + ch * 4, true);
        const stepIdx = Math.min(88, payload[bStart + ch * 4 + 2]);
        states.push({ predictor: pred, index: stepIdx });
        if (outFrame < totalFrames) out[ch][outFrame] = pred / 32768;
      }
      outFrame++;
      let p = bStart + headerBytes;
      const bEnd = bStart + blockAlign;
      while (p + channels * 4 <= bEnd && outFrame + 8 <= totalFrames) {
        for (let ch = 0; ch < channels; ch++) {
          for (let byteIdx = 0; byteIdx < 4; byteIdx++) {
            const byteVal = payload[p + byteIdx];
            out[ch][outFrame + byteIdx * 2] = decodeImaNibble(byteVal & 0x0f, states[ch]);
            out[ch][outFrame + byteIdx * 2 + 1] = decodeImaNibble((byteVal >> 4) & 0x0f, states[ch]);
          }
          p += 4;
        }
        outFrame += 8;
      }
    }
    return {
      channelData: out,
      sampleRate,
      codecRaw: 'adpcm_ima_wav',
      codecLabel: 'IMA ADPCM',
    };
  }

  // Non-standard PCM inside WAV (e.g. 24-bit / 32-bit int / 64-bit float)
  if (fmtTag === 1 && (bitsPerSample === 24 || bitsPerSample === 32 || bitsPerSample === 8)) {
    const bytesPerSample = bitsPerSample / 8;
    const frames = Math.floor(payload.length / (channels * bytesPerSample));
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        const off = (f * channels + ch) * bytesPerSample;
        if (bitsPerSample === 8) {
          out[ch][f] = (payload[off] - 128) / 128;
        } else if (bitsPerSample === 24) {
          let v = payload[off] | (payload[off + 1] << 8) | (payload[off + 2] << 16);
          if (v & 0x800000) v |= ~0xffffff;
          out[ch][f] = v / 8388608;
        } else {
          const v = view.getInt32(dataOffset + off, true);
          out[ch][f] = v / 2147483648;
        }
      }
    }
    return {
      channelData: out,
      sampleRate,
      codecRaw: `pcm_s${bitsPerSample}le`,
      codecLabel: `PCM ${bitsPerSample}-bit`,
    };
  }

  return null;
}

function decodeAuSndToAudio(bytes: Uint8Array): {
  channelData: Float32Array[];
  sampleRate: number;
  codecRaw: string;
  codecLabel: string;
} | null {
  if (bytes.length < 24 || readAscii(bytes, 0, 4) !== '.snd') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataOffset = Math.max(24, view.getUint32(4, false));
  const rawSize = view.getUint32(8, false);
  const encoding = view.getUint32(12, false);
  const sampleRate = Math.max(4000, view.getUint32(16, false));
  const channels = Math.max(1, Math.min(2, view.getUint32(20, false)));
  if (dataOffset >= bytes.length) return null;
  const avail = bytes.length - dataOffset;
  const dataSize = rawSize === 0xffffffff ? avail : Math.min(avail, rawSize);
  const payload = bytes.subarray(dataOffset, dataOffset + dataSize);

  if (encoding === 1 || encoding === 27) {
    const lut = encoding === 27 ? ALAW_TO_FLOAT : MULAW_TO_FLOAT;
    const frames = Math.floor(payload.length / channels);
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    let idx = 0;
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) out[ch][f] = lut[payload[idx++]];
    }
    return {
      channelData: out,
      sampleRate,
      codecRaw: encoding === 27 ? 'pcm_alaw' : 'pcm_mulaw',
      codecLabel: encoding === 27 ? 'G.711 A-law (.au)' : 'G.711 µ-law (.au)',
    };
  }
  if (encoding === 2) {
    const frames = Math.floor(payload.length / channels);
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    let idx = 0;
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        const s = payload[idx++];
        out[ch][f] = (s < 128 ? s : s - 256) / 128;
      }
    }
    return { channelData: out, sampleRate, codecRaw: 'pcm_s8', codecLabel: 'PCM 8-bit (.au)' };
  }
  if (encoding === 3) {
    const frames = Math.floor(payload.length / (channels * 2));
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = view.getInt16(dataOffset + (f * channels + ch) * 2, false) / 32768;
      }
    }
    return { channelData: out, sampleRate, codecRaw: 'pcm_s16be', codecLabel: 'PCM 16-bit BE (.au)' };
  }
  if (encoding === 5) {
    const frames = Math.floor(payload.length / (channels * 4));
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = view.getInt32(dataOffset + (f * channels + ch) * 4, false) / 2147483648;
      }
    }
    return { channelData: out, sampleRate, codecRaw: 'pcm_s32be', codecLabel: 'PCM 32-bit BE (.au)' };
  }
  if (encoding === 6) {
    const frames = Math.floor(payload.length / (channels * 4));
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let f = 0; f < frames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = view.getFloat32(dataOffset + (f * channels + ch) * 4, false);
      }
    }
    return { channelData: out, sampleRate, codecRaw: 'pcm_f32be', codecLabel: 'PCM Float32 (.au)' };
  }
  return null;
}

function decodePcmTelecomToWav(bytes: Uint8Array, ext: string): UniversalAudioResult | null {
  const lower = ext.toLowerCase();
  const wavSpecial = decodeWavSpecialFormatsToAudio(bytes);
  if (wavSpecial) {
    const blob = encodeWavBlob(wavSpecial.channelData, wavSpecial.sampleRate);
    return {
      blob,
      codecRaw: wavSpecial.codecRaw,
      codecLabel: wavSpecial.codecLabel,
      durationSec: wavSpecial.channelData[0].length / wavSpecial.sampleRate,
    };
  }

  const auDecoded = decodeAuSndToAudio(bytes);
  if (auDecoded) {
    const blob = encodeWavBlob(auDecoded.channelData, auDecoded.sampleRate);
    return {
      blob,
      codecRaw: auDecoded.codecRaw,
      codecLabel: auDecoded.codecLabel,
      durationSec: auDecoded.channelData[0].length / auDecoded.sampleRate,
    };
  }

  // Raw headerless formats (only if no RIFF / .snd magic header matched)
  if (lower === 'ulaw' || lower === 'ul' || lower === 'mulaw') {
    const sr = 8000;
    const ch0 = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) ch0[i] = MULAW_TO_FLOAT[bytes[i]];
    return {
      blob: encodeWavBlob([ch0], sr),
      codecRaw: 'pcm_mulaw',
      codecLabel: 'G.711 µ-law',
      durationSec: ch0.length / sr,
    };
  }

  if (lower === 'alaw' || lower === 'al') {
    const sr = 8000;
    const ch0 = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) ch0[i] = ALAW_TO_FLOAT[bytes[i]];
    return {
      blob: encodeWavBlob([ch0], sr),
      codecRaw: 'pcm_alaw',
      codecLabel: 'G.711 A-law',
      durationSec: ch0.length / sr,
    };
  }

  if (lower === 'u8') {
    const sr = 8000;
    const ch0 = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) ch0[i] = (bytes[i] - 128) / 128;
    return {
      blob: encodeWavBlob([ch0], sr),
      codecRaw: 'pcm_u8',
      codecLabel: 'PCM 8-bit',
      durationSec: ch0.length / sr,
    };
  }

  if (lower === 'vox') {
    const sr = 8000;
    const ch0 = decodeVoxOkiAdpcm(bytes);
    return {
      blob: encodeWavBlob([ch0], sr),
      codecRaw: 'adpcm_oki',
      codecLabel: 'ADPCM (Dialogic VOX)',
      durationSec: ch0.length / sr,
    };
  }

  if (lower === 'ima' || lower === 'adpcm') {
    const sr = 22050;
    const ch0 = new Float32Array(bytes.length * 2);
    const st = { predictor: 0, index: 0 };
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      ch0[i * 2] = decodeImaNibble(b & 0x0f, st);
      ch0[i * 2 + 1] = decodeImaNibble((b >> 4) & 0x0f, st);
    }
    return {
      blob: encodeWavBlob([ch0], sr),
      codecRaw: 'adpcm_ima',
      codecLabel: 'IMA ADPCM',
      durationSec: ch0.length / sr,
    };
  }

  if (
    lower === 'pcm' ||
    lower === 'raw' ||
    lower === 'lpcm' ||
    lower === 's16le' ||
    lower === 's16be' ||
    lower === 'sw' ||
    lower === 'sl' ||
    lower === 's24le' ||
    lower === 's32le' ||
    lower === 'f32le'
  ) {
    const sr = 44100;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const channels = 2;
    if (lower === 's24le') {
      const frames = Math.floor(bytes.length / (channels * 3));
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      for (let f = 0; f < frames; f++) {
        for (let ch = 0; ch < 2; ch++) {
          const off = (f * 2 + ch) * 3;
          let v = bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16);
          if (v & 0x800000) v |= ~0xffffff;
          if (ch === 0) left[f] = v / 8388608;
          else right[f] = v / 8388608;
        }
      }
      return {
        blob: encodeWavBlob([left, right], sr),
        codecRaw: 'pcm_s24le',
        codecLabel: 'PCM 24-bit',
        durationSec: frames / sr,
      };
    }
    if (lower === 's32le' || lower === 'f32le') {
      const frames = Math.floor(bytes.length / (channels * 4));
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      const isFloat = lower === 'f32le';
      for (let f = 0; f < frames; f++) {
        left[f] = isFloat ? view.getFloat32(f * 8, true) : view.getInt32(f * 8, true) / 2147483648;
        right[f] = isFloat ? view.getFloat32(f * 8 + 4, true) : view.getInt32(f * 8 + 4, true) / 2147483648;
      }
      return {
        blob: encodeWavBlob([left, right], sr),
        codecRaw: isFloat ? 'pcm_f32le' : 'pcm_s32le',
        codecLabel: isFloat ? 'PCM Float32' : 'PCM 32-bit',
        durationSec: frames / sr,
      };
    }

    const isBigEndian = lower === 's16be';
    const frames = Math.floor(bytes.length / 4);
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      left[f] = view.getInt16(f * 4, !isBigEndian) / 32768;
      right[f] = view.getInt16(f * 4 + 2, !isBigEndian) / 32768;
    }
    return {
      blob: encodeWavBlob([left, right], sr),
      codecRaw: isBigEndian ? 'pcm_s16be' : 'pcm_s16le',
      codecLabel: isBigEndian ? 'PCM 16-bit BE' : 'PCM 16-bit LE',
      durationSec: frames / sr,
    };
  }

  return null;
}

// ============================================================================
// Pure-TS DSD (Sony DSF & Philips DSDIFF .dff) 1-bit PDM -> 44.1kHz PCM WAV
// ============================================================================

const BYTE_BIPOLAR_SUM = (() => {
  const lut = new Int8Array(256);
  for (let i = 0; i < 256; i++) {
    let ones = 0;
    for (let b = 0; b < 8; b++) if (i & (1 << b)) ones++;
    lut[i] = ones * 2 - 8; // Range: -8 .. +8
  }
  return lut;
})();

function readUint64LE(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true);
  const hi = view.getUint32(offset + 4, true);
  return hi * 4294967296 + lo;
}

function readUint64BE(view: DataView, offset: number): number {
  const hi = view.getUint32(offset, false);
  const lo = view.getUint32(offset + 4, false);
  return hi * 4294967296 + lo;
}

function decodeDsfToAudio(bytes: Uint8Array): {
  channelData: Float32Array[];
  sampleRate: number;
  codecLabel: string;
} | null {
  if (bytes.length < 92 || readAscii(bytes, 0, 4) !== 'DSD ') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dsdChunkSize = readUint64LE(view, 4);
  if (dsdChunkSize < 28) return null;
  const fmtOffset = dsdChunkSize;
  if (fmtOffset + 52 > bytes.length || readAscii(bytes, fmtOffset, 4) !== 'fmt ') return null;

  const fmtSize = readUint64LE(view, fmtOffset + 4);
  const fmtId = view.getUint32(fmtOffset + 16, true);
  if (fmtId !== 0) return null; // Not raw DSD
  const channels = Math.max(1, Math.min(2, view.getUint32(fmtOffset + 24, true)));
  const dsdSampleRate = view.getUint32(fmtOffset + 28, true);
  const sampleCount = readUint64LE(view, fmtOffset + 36);
  const blockSize = Math.max(1, view.getUint32(fmtOffset + 44, true));

  const dataOffset = fmtOffset + fmtSize;
  if (dataOffset + 12 > bytes.length || readAscii(bytes, dataOffset, 4) !== 'data') return null;

  const dataHeaderSize = readUint64LE(view, dataOffset + 4);
  const pcmPayloadStart = dataOffset + 12;
  const payloadEnd = Math.min(bytes.length, dataOffset + dataHeaderSize);
  if (pcmPayloadStart >= payloadEnd) return null;

  const targetRate = 44100;
  const bitsPerOutSample = Math.max(8, Math.round(dsdSampleRate / targetRate));
  const bytesPerOutSample = Math.max(1, Math.round(bitsPerOutSample / 8));
  const outSamplesTotal = Math.max(
    1,
    Math.min(
      Math.floor(sampleCount / (bytesPerOutSample * 8)) || 0,
      Math.floor((payloadEnd - pcmPayloadStart) / (channels * bytesPerOutSample))
    )
  );

  const out = Array.from({ length: channels }, () => new Float32Array(outSamplesTotal));
  const invScale = 1 / (bytesPerOutSample * 8);

  // De-block and decimate each channel with a gentle lowpass + DC blocker
  for (let ch = 0; ch < channels; ch++) {
    const chBuf = out[ch];
    let blockIdx = 0;
    let byteInBlock = 0;
    let lp = 0;
    let prevIn = 0;
    let hp = 0;

    for (let f = 0; f < outSamplesTotal; f++) {
      let acc = 0;
      for (let k = 0; k < bytesPerOutSample; k++) {
        const ptr = pcmPayloadStart + (blockIdx * channels + ch) * blockSize + byteInBlock;
        if (ptr < payloadEnd) acc += BYTE_BIPOLAR_SUM[bytes[ptr]];
        byteInBlock++;
        if (byteInBlock >= blockSize) {
          byteInBlock = 0;
          blockIdx++;
        }
      }
      const raw = acc * invScale;
      lp += 0.42 * (raw - lp);
      hp = lp - prevIn + 0.996 * hp;
      prevIn = lp;
      chBuf[f] = Math.tanh(hp * 1.4);
    }
  }

  const dsdMult = Math.max(64, Math.round(dsdSampleRate / 44100));
  return {
    channelData: out,
    sampleRate: targetRate,
    codecLabel: `DSD${dsdMult} (DSF)`,
  };
}

function decodeDsdiffToAudio(bytes: Uint8Array): {
  channelData: Float32Array[];
  sampleRate: number;
  codecLabel: string;
} | null {
  if (bytes.length < 32 || readAscii(bytes, 0, 4) !== 'FRM8' || readAscii(bytes, 12, 4) !== 'DSD ') {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 16;
  let dsdSampleRate = 2822400;
  let channels = 2;
  let dsdStart = -1;
  let dsdDataLen = 0;

  while (pos + 12 <= bytes.length) {
    const ckId = readAscii(bytes, pos, 4);
    const ckSize = readUint64BE(view, pos + 4);
    const ckData = pos + 12;
    if (ckId === 'PROP' && ckSize >= 4 && readAscii(bytes, ckData, 4) === 'SND ') {
      let sp = ckData + 4;
      const propEnd = Math.min(bytes.length, ckData + ckSize);
      while (sp + 12 <= propEnd) {
        const subId = readAscii(bytes, sp, 4);
        const subSize = readUint64BE(view, sp + 4);
        const subData = sp + 12;
        if (subId === 'FS  ' && subData + 4 <= propEnd) {
          dsdSampleRate = view.getUint32(subData, false) || 2822400;
        } else if (subId === 'CHNL' && subData + 2 <= propEnd) {
          channels = Math.max(1, Math.min(2, view.getUint16(subData, false)));
        }
        sp = subData + subSize + (subSize & 1);
      }
    } else if (ckId === 'DST ') {
      // DST lossless compression inside DFF — defer to FFmpeg if supported
      return null;
    } else if (ckId === 'DSD ') {
      dsdStart = ckData;
      dsdDataLen = Math.min(ckSize, bytes.length - ckData);
      break;
    }
    if (ckSize <= 0) break;
    pos = ckData + ckSize + (ckSize & 1);
  }

  if (dsdStart < 0 || dsdDataLen <= 0) return null;

  const targetRate = 44100;
  const bitsPerOutSample = Math.max(8, Math.round(dsdSampleRate / targetRate));
  const bytesPerOutSample = Math.max(1, Math.round(bitsPerOutSample / 8));
  const outSamplesTotal = Math.max(1, Math.floor(dsdDataLen / (channels * bytesPerOutSample)));
  const out = Array.from({ length: channels }, () => new Float32Array(outSamplesTotal));
  const invScale = 1 / (bytesPerOutSample * 8);

  for (let ch = 0; ch < channels; ch++) {
    const chBuf = out[ch];
    let lp = 0;
    let prevIn = 0;
    let hp = 0;
    for (let f = 0; f < outSamplesTotal; f++) {
      let acc = 0;
      const base = dsdStart + f * bytesPerOutSample * channels + ch;
      for (let k = 0; k < bytesPerOutSample; k++) {
        const ptr = base + k * channels;
        if (ptr < dsdStart + dsdDataLen) acc += BYTE_BIPOLAR_SUM[bytes[ptr]];
      }
      const raw = acc * invScale;
      lp += 0.42 * (raw - lp);
      hp = lp - prevIn + 0.996 * hp;
      prevIn = lp;
      chBuf[f] = Math.tanh(hp * 1.4);
    }
  }

  const dsdMult = Math.max(64, Math.round(dsdSampleRate / 44100));
  return {
    channelData: out,
    sampleRate: targetRate,
    codecLabel: `DSD${dsdMult} (DSDIFF)`,
  };
}

function decodeDsdToWav(bytes: Uint8Array): UniversalAudioResult | null {
  const dsf = decodeDsfToAudio(bytes);
  if (dsf) {
    return {
      blob: encodeWavBlob(dsf.channelData, dsf.sampleRate),
      codecRaw: 'dsd_lsbf',
      codecLabel: dsf.codecLabel,
      durationSec: dsf.channelData[0].length / dsf.sampleRate,
    };
  }
  const dff = decodeDsdiffToAudio(bytes);
  if (dff) {
    return {
      blob: encodeWavBlob(dff.channelData, dff.sampleRate),
      codecRaw: 'dsd_msbf',
      codecLabel: dff.codecLabel,
      durationSec: dff.channelData[0].length / dff.sampleRate,
    };
  }
  return null;
}

// ============================================================================
// MIDI (SMF) Polyphonic Synthesizer
// ============================================================================

function extractMidiBytes(raw: Uint8Array): Uint8Array {
  if (raw.length > 20 && raw[0] === 82 && raw[1] === 73 && raw[2] === 70 && raw[3] === 70) {
    for (let i = 8; i < Math.min(raw.length - 8, 256); i++) {
      if (raw[i] === 77 && raw[i + 1] === 84 && raw[i + 2] === 104 && raw[i + 3] === 100) {
        return raw.subarray(i);
      }
    }
  }
  return raw;
}

function midiNoteToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function renderMidiToWav(midiBytes: Uint8Array): {
  blob: Blob;
  durationSec: number;
  title?: string;
} {
  const smfBytes = extractMidiBytes(midiBytes);
  const midi = new Midi(smfBytes);
  const sampleRate = 44100;
  const rawDur = Math.max(0.5, midi.duration || 1);
  const totalSec = Math.min(900, rawDur + 1.2);
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const twoPi = Math.PI * 2;
  let noiseState = 324508639;
  const fastNoise = () => {
    noiseState = (noiseState * 1664525 + 0x3c6ef35f) >>> 0;
    return (noiseState / 0xffffffff) * 2 - 1;
  };

  for (let tIdx = 0; tIdx < midi.tracks.length; tIdx++) {
    const track = midi.tracks[tIdx];
    const isPerc = Boolean(track.instrument?.percussion) || track.channel === 9;
    const prog = track.instrument?.number ?? 0;
    const pan = isPerc ? 0 : ((tIdx % 5) - 2) * 0.14;
    const panL = Math.cos(((pan + 1) * Math.PI) / 4);
    const panR = Math.sin(((pan + 1) * Math.PI) / 4);

    for (const note of track.notes) {
      if (note.time >= totalSec) continue;
      const vel = Math.max(0.05, Math.min(1, note.velocity));

      if (isPerc) {
        const startSample = Math.max(0, Math.floor(note.time * sampleRate));
        const m = note.midi;
        const isKick = m === 35 || m === 36;
        const isSnare = m === 38 || m === 40 || m === 39;
        const isOpenHat = m === 46 || m === 49 || m === 51 || m === 55 || m === 57 || m === 59;
        const endSample = Math.min(
          totalSamples,
          startSample + Math.ceil((isKick ? 0.24 : isSnare ? 0.18 : isOpenHat ? 0.35 : 0.08) * sampleRate)
        );
        const amp = vel * 0.22;
        let phase = 0;
        for (let i = startSample; i < endSample; i++) {
          const dt = (i - startSample) / sampleRate;
          let sample = 0;
          if (isKick) {
            const freq = 44 + 125 * Math.exp(-dt * 28);
            phase += (twoPi * freq) / sampleRate;
            sample = Math.sin(phase) * Math.exp(-dt * 12);
          } else if (isSnare) {
            const body = Math.sin(twoPi * 185 * dt) * Math.exp(-dt * 26);
            const snap = fastNoise() * Math.exp(-dt * 19);
            sample = body * 0.55 + snap * 0.65;
          } else if (isOpenHat) {
            sample = fastNoise() * Math.exp(-dt * 8.5) * 0.45;
          } else {
            sample = fastNoise() * Math.exp(-dt * 38) * 0.4;
          }
          const v = sample * amp;
          left[i] += v * 0.707;
          right[i] += v * 0.707;
        }
        continue;
      }

      const freq = midiNoteToHz(note.midi);
      const isBass = prog >= 32 && prog <= 39;
      const isOrganOrWind = (prog >= 16 && prog <= 23) || (prog >= 40 && prog <= 79);
      const isPad = prog >= 88 && prog <= 103;
      const isBell = prog >= 8 && prog <= 15;
      const noteDur = Math.max(0.06, Math.min(note.duration, 8));
      const releaseSec = isPad ? 0.35 : isOrganOrWind ? 0.14 : 0.18;
      const attackSec = isPad ? 0.09 : isOrganOrWind ? 0.03 : 0.006;
      const startSample = Math.max(0, Math.floor(note.time * sampleRate));
      const endSample = Math.min(
        totalSamples,
        startSample + Math.ceil((noteDur + releaseSec) * sampleRate)
      );
      const amp = vel * (isBass ? 0.22 : 0.14);
      const omega = (twoPi * freq) / sampleRate;
      const omega2 = omega * (isBell ? 2.756 : 2);
      const omega3 = omega * (isPad ? 1.004 : 3);
      const attackSamples = Math.max(1, Math.floor(attackSec * sampleRate));
      const holdSamples = Math.floor(noteDur * sampleRate);

      for (let i = startSample; i < endSample; i++) {
        const relIdx = i - startSample;
        let env = 1;
        if (relIdx < attackSamples) {
          env = relIdx / attackSamples;
        } else if (relIdx < holdSamples) {
          const dt = (relIdx - attackSamples) / sampleRate;
          env =
            isOrganOrWind || isPad
              ? 0.88 + 0.12 * Math.exp(-dt * 4)
              : Math.exp(-dt * (isBell ? 3.2 : 1.7));
        } else {
          const rIdx = relIdx - holdSamples;
          const relFactor = Math.max(0, 1 - rIdx / Math.max(1, releaseSec * sampleRate));
          const dtHold = Math.max(0, (holdSamples - attackSamples) / sampleRate);
          env =
            (isOrganOrWind || isPad ? 0.88 : Math.exp(-dtHold * (isBell ? 3.2 : 1.7))) *
            relFactor *
            relFactor;
        }
        const s1 = Math.sin(omega * relIdx);
        const s2 = Math.sin(omega2 * relIdx) * (isBass ? 0.32 : isBell ? 0.45 : 0.25);
        const s3 = Math.sin(omega3 * relIdx) * (isPad ? 0.35 : isOrganOrWind ? 0.16 : 0.1);
        const v = (s1 + s2 + s3) * env * amp;
        left[i] += v * panL;
        right[i] += v * panR;
      }
    }
  }

  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    const al = Math.abs(left[i]);
    const ar = Math.abs(right[i]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
  }
  if (peak > 0.92) {
    const scale = 0.9 / peak;
    for (let i = 0; i < totalSamples; i++) {
      left[i] *= scale;
      right[i] *= scale;
    }
  }

  const resolvedTitle =
    midi.name?.trim() ||
    midi.tracks.find((t) => t.name && t.name.trim().length > 1)?.name?.trim() ||
    undefined;

  return {
    blob: encodeWavBlob([left, right], sampleRate),
    durationSec: rawDur,
    title: resolvedTitle,
  };
}

function parseHmsToSeconds(hms: string): number {
  const parts = hms.trim().split(':');
  if (parts.length !== 3) return 0;
  const h = parseFloat(parts[0]) || 0;
  const m = parseFloat(parts[1]) || 0;
  const s = parseFloat(parts[2]) || 0;
  return h * 3600 + m * 60 + s;
}

function parseFFmpegAudioLogs(logs: string[]) {
  let durationSec = 0;
  let codecRaw = '';
  let audioLine = '';
  let title: string | undefined;
  let artist: string | undefined;
  let album: string | undefined;
  let genre: string | undefined;
  let year: number | undefined;

  for (const line of logs) {
    if (durationSec <= 0) {
      const durMatch = line.match(/Duration:\s*(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/i);
      if (durMatch) durationSec = parseHmsToSeconds(durMatch[1]);
    }
    if (!codecRaw && /Stream\s+#\d+:\d+.*Audio:/i.test(line)) {
      audioLine = line;
      const m = line.match(/Audio:\s*([a-zA-Z0-9_-]+)/i);
      if (m) codecRaw = m[1].toLowerCase();
    }
    const kv = line.match(/^\s*(title|artist|album_artist|album|genre|date|year)\s*:\s*(.+)$/i);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (!v) continue;
      if (k === 'title' && !title) title = v;
      else if ((k === 'artist' || k === 'album_artist') && !artist) artist = v;
      else if (k === 'album' && !album) album = v;
      else if (k === 'genre' && !genre) genre = v;
      else if ((k === 'date' || k === 'year') && year === undefined) {
        const ym = v.match(/(19\d{2}|20\d{2})/);
        if (ym) year = Number(ym[1]);
      }
    }
  }

  return {
    durationSec,
    codecRaw,
    codecLabel: detectAudioCodecLabel(codecRaw, audioLine),
    title,
    artist,
    album,
    genre,
    year,
  };
}

function getRawFFmpegInputArgs(ext: string, headerBytes?: Uint8Array): string[] {
  const lower = ext.toLowerCase();
  if (lower === 'ulaw' || lower === 'ul' || lower === 'mulaw') return ['-f', 'mulaw', '-ar', '8000', '-ac', '1'];
  if (lower === 'alaw' || lower === 'al') return ['-f', 'alaw', '-ar', '8000', '-ac', '1'];
  if (lower === 'u8') return ['-f', 'u8', '-ar', '8000', '-ac', '1'];
  if (lower === 'pcm' || lower === 'raw' || lower === 'lpcm' || lower === 's16le' || lower === 'sw') {
    return ['-f', 's16le', '-ar', '44100', '-ac', '2'];
  }
  if (lower === 's16be') return ['-f', 's16be', '-ar', '44100', '-ac', '2'];
  if (lower === 's24le') return ['-f', 's24le', '-ar', '44100', '-ac', '2'];
  if (lower === 's32le') return ['-f', 's32le', '-ar', '44100', '-ac', '2'];
  if (lower === 'f32le') return ['-f', 'f32le', '-ar', '44100', '-ac', '2'];
  if ((lower === 'nelly' || lower === 'nmf' || lower === 'f4a') && headerBytes && readAscii(headerBytes, 0, 3) === 'FLV') {
    return ['-f', 'flv'];
  }
  return [];
}

export async function prepareUniversalAudioPlayback(
  entry: FileEntry,
  options?: { signal?: AbortSignal }
): Promise<UniversalAudioResult> {
  const key = audioCacheKey(entry);
  const cached = decodedAudioCache.get(key);
  if (cached) return cached;

  const sourceFile = entry.file ?? (await resolveEntryFile(entry));
  if (!sourceFile) throw new Error('Could not read audio file from storage.');
  if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

  const ext = getExtension(entry.name);

  if (isTrackerModuleExtension(ext)) {
    const bytes = new Uint8Array(await sourceFile.arrayBuffer());
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const [meta, pcm] = await Promise.all([
      modInfo(bytes).catch(() => null),
      decodeMod(bytes, { sampleRate: 44100, channels: 2 }),
    ]);
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (!pcm || !pcm.channelData || pcm.channelData.length === 0 || pcm.channelData[0].length === 0) {
      throw new Error('Unable to decode tracker module audio.');
    }
    const blob = encodeWavBlob(pcm.channelData, pcm.sampleRate || 44100);
    const dur =
      meta?.duration && meta.duration > 0
        ? meta.duration
        : pcm.channelData[0].length / (pcm.sampleRate || 44100);
    const res: UniversalAudioResult = {
      blob,
      codecRaw: ext,
      codecLabel: meta?.typeLong || `${ext.toUpperCase()} Tracker`,
      durationSec: dur,
      title: meta?.title?.trim() || undefined,
      artist: meta?.artist?.trim() || undefined,
    };
    putAudioCache(key, res);
    return res;
  }

  if (isMidiExtension(ext)) {
    const bytes = new Uint8Array(await sourceFile.arrayBuffer());
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const rendered = renderMidiToWav(bytes);
    const res: UniversalAudioResult = {
      blob: rendered.blob,
      codecRaw: ext,
      codecLabel: 'MIDI (SMF) Synthesizer',
      durationSec: rendered.durationSec,
      title: rendered.title,
    };
    putAudioCache(key, res);
    return res;
  }

  // Pure-TS DSD (DSF & DSDIFF) decoder
  if (isDsdExtension(ext)) {
    const bytes = new Uint8Array(await sourceFile.arrayBuffer());
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const dsdRes = decodeDsdToWav(bytes);
    if (dsdRes) {
      putAudioCache(key, dsdRes);
      return dsdRes;
    }
  }

  // Pure-TS Telecom / PCM / G.711 (µ-law, A-law) / Sun .au/.snd / Special WAV / ADPCM
  if (TELECOM_AND_RAW_PCM_EXTS.has(ext) || ext === 'wav' || ext === 'wave') {
    const bytes = new Uint8Array(await sourceFile.arrayBuffer());
    if (options?.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const pcmRes = decodePcmTelecomToWav(bytes, ext);
    if (pcmRes) {
      putAudioCache(key, pcmRes);
      return pcmRes;
    }
  }

  const headBytes = new Uint8Array(await sourceFile.slice(0, 16).arrayBuffer());
  const myJobId = getNextFFmpegJobId();
  terminateSharedFFmpegWorker();
  const onAbort = () => {
    if (getCurrentFFmpegJobId() === myJobId) abortSharedFFmpegJob();
  };
  options?.signal?.addEventListener('abort', onAbort, { once: true });

  return enqueueSharedFFmpegJob(async () => {
    if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const ffmpeg = await getSharedLoadedFFmpeg();
    if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const safeExt = (ext || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
    const mountDir = `/aud_in_${myJobId}`;
    const inputName = `input.${safeExt}`;
    const inputPath = `${mountDir}/${inputName}`;
    const logs: string[] = [];
    const handleLog = ({ message }: { message: string }) => {
      logs.push(message);
    };
    ffmpeg.on('log', handleLog);

    let outPath = `/aud_out_${myJobId}.wav`;
    let outMime = 'audio/wav';

    try {
      await ffmpeg.createDir(mountDir).catch(() => {});
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        { blobs: [{ name: inputName, data: sourceFile }] },
        mountDir
      );
      await ffmpeg.exec(['-hide_banner', '-i', inputPath]);
      if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      let probed = parseFFmpegAudioLogs(logs);
      let inputFormatArgs: string[] = [];
      if (!probed.codecRaw) {
        const rawArgs = getRawFFmpegInputArgs(ext, headBytes);
        if (rawArgs.length > 0) {
          logs.length = 0;
          await ffmpeg.exec(['-hide_banner', ...rawArgs, '-i', inputPath]);
          probed = parseFFmpegAudioLogs(logs);
          if (probed.codecRaw) inputFormatArgs = rawArgs;
        }
      }
      if (!probed.codecRaw) throw new Error('No playable audio stream found in this file.');

      const useCompactAac = probed.durationSec > 2400;
      if (useCompactAac) {
        outPath = `/aud_out_${myJobId}.m4a`;
        outMime = 'audio/mp4';
      }

      const args = useCompactAac
        ? [
            '-hide_banner',
            ...inputFormatArgs,
            '-i',
            inputPath,
            '-vn',
            '-ac',
            '2',
            '-c:a',
            'aac',
            '-b:a',
            '256k',
            '-movflags',
            '+faststart',
            outPath,
          ]
        : [
            '-hide_banner',
            ...inputFormatArgs,
            '-i',
            inputPath,
            '-vn',
            '-ac',
            '2',
            '-ar',
            '44100',
            '-c:a',
            'pcm_s16le',
            '-f',
            'wav',
            outPath,
          ];

      const exitCode = await ffmpeg.exec(args);
      if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      if (exitCode !== 0) throw new Error(`Could not decode ${probed.codecLabel} stream.`);

      const rawOut = await ffmpeg.readFile(outPath);
      if (!(rawOut instanceof Uint8Array) || rawOut.byteLength < 44) {
        throw new Error('Decoded audio output was empty.');
      }
      const copy = new Uint8Array(rawOut.byteLength);
      copy.set(rawOut);

      const result: UniversalAudioResult = {
        blob: new Blob([copy.buffer], { type: outMime }),
        codecRaw: probed.codecRaw,
        codecLabel: probed.codecLabel,
        durationSec: probed.durationSec,
        title: probed.title,
        artist: probed.artist,
        album: probed.album,
        genre: probed.genre,
        year: probed.year,
      };
      putAudioCache(key, result);
      return result;
    } finally {
      ffmpeg.off('log', handleLog);
      options?.signal?.removeEventListener('abort', onAbort);
      await ffmpeg.deleteFile(outPath).catch(() => {});
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
  });
}

export async function probeUniversalAudioMetaAndTags(
  entry: FileEntry,
  preloadedFile?: File
): Promise<UniversalAudioProbeResult | null> {
  const ext = getExtension(entry.name);
  const file = preloadedFile ?? entry.file ?? (await resolveEntryFile(entry));
  if (!file) return null;

  if (isTrackerModuleExtension(ext)) {
    try {
      const trackerMeta = await modInfo(new Uint8Array(await file.arrayBuffer()));
      return {
        duration: trackerMeta.duration > 0 ? trackerMeta.duration : 0,
        title: trackerMeta.title?.trim() || undefined,
        artist: trackerMeta.artist?.trim() || undefined,
        codecLabel: trackerMeta.typeLong || `${ext.toUpperCase()} Tracker`,
      };
    } catch {
      return null;
    }
  }

  if (isMidiExtension(ext)) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const midi = new Midi(extractMidiBytes(bytes));
      const title =
        midi.name?.trim() ||
        midi.tracks.find((t) => t.name && t.name.trim().length > 1)?.name?.trim() ||
        undefined;
      return {
        duration: midi.duration > 0 ? midi.duration : 0,
        title,
        codecLabel: 'MIDI (SMF) Synthesizer',
      };
    } catch {
      return null;
    }
  }

  if (isDsdExtension(ext) || TELECOM_AND_RAW_PCM_EXTS.has(ext)) {
    // Fast header probe without invoking FFmpeg
    try {
      const headerSlice = new Uint8Array(await file.slice(0, Math.min(file.size, 65536)).arrayBuffer());
      if (isDsdExtension(ext)) {
        if (readAscii(headerSlice, 0, 4) === 'DSD ' && headerSlice.length >= 92) {
          const v = new DataView(headerSlice.buffer);
          const fmtOff = readUint64LE(v, 4);
          if (fmtOff + 48 <= headerSlice.length) {
            const sr = v.getUint32(fmtOff + 28, true) || 2822400;
            const sc = readUint64LE(v, fmtOff + 36);
            return {
              duration: sr > 0 && sc > 0 ? sc / sr : 0,
              codecLabel: `DSD${Math.max(64, Math.round(sr / 44100))} (DSF)`,
            };
          }
        }
        return { duration: 0, codecLabel: 'DSD' };
      }
      if (readAscii(headerSlice, 0, 4) === '.snd' && headerSlice.length >= 24) {
        const v = new DataView(headerSlice.buffer);
        const off = v.getUint32(4, false);
        const size = v.getUint32(8, false);
        const enc = v.getUint32(12, false);
        const sr = v.getUint32(16, false) || 8000;
        const ch = Math.max(1, v.getUint32(20, false));
        const bytesPerSample = enc === 1 || enc === 2 || enc === 27 ? 1 : enc === 3 ? 2 : 4;
        const actualBytes = size === 0xffffffff ? Math.max(0, file.size - off) : size;
        return {
          duration: actualBytes / (sr * ch * bytesPerSample),
          codecLabel: enc === 27 ? 'G.711 A-law' : enc === 1 ? 'G.711 µ-law' : 'PCM (.au)',
        };
      }
      return { duration: 0, codecLabel: detectAudioCodecLabel(ext) };
    } catch {
      return null;
    }
  }

  if (!shouldPreferUniversalAudioDecode(entry) || hasActiveFFmpegWorkerLoadingOrRunning()) {
    return null;
  }

  return enqueueSharedFFmpegJob(async () => {
    const stamp = Date.now() + Math.floor(Math.random() * 1000);
    let ffmpeg;
    try {
      ffmpeg = await getSharedLoadedFFmpeg();
    } catch {
      return null;
    }

    const safeExt = (ext || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
    const mountDir = `/aud_probe_${stamp}`;
    const inputName = `input.${safeExt}`;
    const inputPath = `${mountDir}/${inputName}`;
    const logs: string[] = [];
    const handleLog = ({ message }: { message: string }) => {
      logs.push(message);
    };
    ffmpeg.on('log', handleLog);

    try {
      await ffmpeg.createDir(mountDir).catch(() => {});
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        { blobs: [{ name: inputName, data: file }] },
        mountDir
      );
      await ffmpeg.exec(['-hide_banner', '-i', inputPath]);
      const parsed = parseFFmpegAudioLogs(logs);
      if (parsed.durationSec <= 0 && !parsed.title && !parsed.artist) return null;
      return {
        duration: parsed.durationSec,
        title: parsed.title,
        artist: parsed.artist,
        album: parsed.album,
        genre: parsed.genre,
        year: parsed.year,
        codecLabel: parsed.codecLabel,
      };
    } catch {
      return null;
    } finally {
      ffmpeg.off('log', handleLog);
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
  });
}
