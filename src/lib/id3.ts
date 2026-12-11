import { FFFSType } from '@ffmpeg/ffmpeg';
import { enqueueSharedFFmpegJob, getSharedLoadedFFmpeg } from './ffmpegShared';

export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  coverBlob?: Blob;
}

export interface AudioTagUpdates {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  coverBytes?: Uint8Array;
  coverMime?: string;
  removeCover?: boolean;
}

const ID3V1_GENRES = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop',
  'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae',
  'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks',
  'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion',
  'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip',
  'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative',
  'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
  'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock',
  'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle',
  'Native American', 'Cabaret', 'New Wave', 'Psychadelic', 'Rave', 'Showtunes',
  'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro',
  'Musical', 'Rock & Roll', 'Hard Rock', 'Folk', 'Folk-Rock', 'National Folk',
  'Swing', 'Fast Fusion', 'Bebop', 'Latin', 'Revival', 'Celtic', 'Bluegrass',
  'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock', 'Symphonic Rock',
  'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic', 'Humour',
  'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony', 'Booty Bass',
  'Primus', 'Porn Groove', 'Satire', 'Slow Jam', 'Club', 'Tango', 'Samba',
  'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle', 'Duet',
  'Punk Rock', 'Drum Solo', 'A capella', 'Euro-House', 'Dance Hall', 'Goa',
  'Drum & Bass', 'Club-House', 'Hardcore', 'Terror', 'Indie', 'BritPop',
  'Negerpunk', 'Polsk Punk', 'Beat', 'Christian Gangsta Rap', 'Heavy Metal',
  'Black Metal', 'Crossover', 'Contemporary Christian', 'Christian Rock',
  'Merengue', 'Salsa', 'Thrash Metal', 'Anime', 'JPop', 'Synthpop',
];

function normalizeGenreTag(raw: string): string {
  const cleaned = raw.replace(/\0/g, '').trim();
  if (!cleaned) return '';
  const parenWithText = cleaned.match(/^\((\d+)\)\s*(.+)$/);
  if (parenWithText) {
    const tail = parenWithText[2].trim();
    if (tail && !/^\(\d+\)/.test(tail)) return tail;
    return ID3V1_GENRES[Number(parenWithText[1])] || cleaned;
  }
  const parenOnly = cleaned.match(/^\((\d+)\)$/);
  if (parenOnly) return ID3V1_GENRES[Number(parenOnly[1])] || cleaned;
  if (/^\d{1,3}$/.test(cleaned)) return ID3V1_GENRES[Number(cleaned)] || cleaned;
  return cleaned;
}

function parseYearValue(raw: string): number | undefined {
  const cleaned = raw.replace(/\0/g, '').trim();
  if (!cleaned) return undefined;
  const match = cleaned.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
  if (!match) return undefined;
  const y = Number(match[1]);
  return y >= 1900 && y <= 2099 ? y : undefined;
}

function syncSafeToInt(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 127) << 21) | ((b1 & 127) << 14) | ((b2 & 127) << 7) | (b3 & 127);
}

function intToSyncSafe(val: number): [number, number, number, number] {
  return [(val >> 21) & 127, (val >> 14) & 127, (val >> 7) & 127, val & 127];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function deUnsync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let j = 0;
  for (let i = 0; i < bytes.length; i++) {
    out[j++] = bytes[i];
    if (bytes[i] === 255 && i + 1 < bytes.length && bytes[i + 1] === 0) i++;
  }
  return out.subarray(0, j);
}

function detectImageMime(bytes: Uint8Array, declaredMime?: string): string | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'image/png';
  if (bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 56) return 'image/gif';
  if (
    bytes.length >= 12 &&
    bytes[0] === 82 &&
    bytes[1] === 73 &&
    bytes[2] === 70 &&
    bytes[3] === 70 &&
    bytes[8] === 87 &&
    bytes[9] === 69 &&
    bytes[10] === 66 &&
    bytes[11] === 80
  ) {
    return 'image/webp';
  }
  if (bytes[0] === 66 && bytes[1] === 77) return 'image/bmp';
  const clean = (declaredMime || '').trim().toLowerCase();
  if (clean === '-->' || clean.startsWith('http')) return null;
  if (clean.startsWith('image/')) return clean === 'image/jpg' ? 'image/jpeg' : clean;
  if (clean.includes('png')) return 'image/png';
  if (clean.includes('webp')) return 'image/webp';
  if (clean.includes('gif')) return 'image/gif';
  if (clean.includes('bmp')) return 'image/bmp';
  return 'image/jpeg';
}

function makeImageBlob(bytes: Uint8Array, declaredMime?: string): Blob | undefined {
  if (bytes.length < 16) return undefined;
  const mime = detectImageMime(bytes, declaredMime);
  if (!mime) return undefined;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mime });
}

function decodeTextBytes(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0+$/g, '').trim();
    }
    if (encoding === 1) {
      if (bytes.length >= 2 && bytes[0] === 255 && bytes[1] === 254) {
        return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
      }
      if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) {
        return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder('utf-16le').decode(bytes).replace(/\0+$/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(bytes).replace(/\0+$/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim();
  } catch {
    return '';
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, encoding: number): number {
  if (encoding === 1 || encoding === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

function isValidFrameId4(bytes: Uint8Array, offset: number): boolean {
  if (offset + 4 > bytes.length) return false;
  for (let i = 0; i < 4; i++) {
    const c = bytes[offset + i];
    if (!((c >= 65 && c <= 90) || (c >= 48 && c <= 57))) return false;
  }
  return true;
}

function parseId3v2(rawBytes: Uint8Array): ParsedAudioTags {
  const result: ParsedAudioTags = {};
  if (rawBytes.length < 10 || rawBytes[0] !== 73 || rawBytes[1] !== 68 || rawBytes[2] !== 51) {
    return result;
  }
  const version = rawBytes[3];
  const flags = rawBytes[5];
  const tagSize = syncSafeToInt(rawBytes[6], rawBytes[7], rawBytes[8], rawBytes[9]);
  const rawEnd = Math.min(rawBytes.length, 10 + tagSize);
  const tagHasUnsync = (flags & 128) !== 0;
  let body = rawBytes.subarray(10, rawEnd);
  if (tagHasUnsync && version < 4) body = deUnsync(body);

  let offset = 0;
  const tagEnd = body.length;
  if ((flags & 64) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      version === 4
        ? syncSafeToInt(body[offset], body[offset + 1], body[offset + 2], body[offset + 3])
        : readUint32BE(body, offset) + 4;
    if (extSize > 0 && offset + extSize <= tagEnd) offset += extSize;
  }

  let hasFrontCover = false;
  if (version === 2) {
    while (offset + 6 <= tagEnd) {
      const frameId = String.fromCharCode(body[offset], body[offset + 1], body[offset + 2]);
      if (frameId === '\0\0\0') break;
      const frameSize = (body[offset + 3] << 16) | (body[offset + 4] << 8) | body[offset + 5];
      offset += 6;
      if (frameSize <= 0 || offset + frameSize > tagEnd) break;
      const data = body.subarray(offset, offset + frameSize);
      offset += frameSize;

      if (frameId === 'TT2' && data.length > 1) {
        const val = decodeTextBytes(data.subarray(1), data[0]);
        if (val) result.title = val;
      } else if (frameId === 'TP1' && data.length > 1) {
        const val = decodeTextBytes(data.subarray(1), data[0]);
        if (val) result.artist = val;
      } else if (frameId === 'TAL' && data.length > 1) {
        const val = decodeTextBytes(data.subarray(1), data[0]);
        if (val) result.album = val;
      } else if (frameId === 'TCO' && data.length > 1) {
        const g = normalizeGenreTag(decodeTextBytes(data.subarray(1), data[0]));
        if (g) result.genre = g;
      } else if ((frameId === 'TYE' || frameId === 'TOR') && data.length > 1) {
        const y = parseYearValue(decodeTextBytes(data.subarray(1), data[0]));
        if (y && (frameId === 'TYE' || !result.year)) result.year = y;
      } else if (frameId === 'ULT' && data.length > 5 && !result.lyrics) {
        const encoding = data[0];
        const descEnd = findNullTerminator(data, 4, encoding);
        const step = encoding === 1 || encoding === 2 ? 2 : 1;
        const txtStart = Math.min(data.length, descEnd + step);
        if (txtStart < data.length) {
          const val = decodeTextBytes(data.subarray(txtStart), encoding);
          if (val) result.lyrics = val;
        }
      } else if (frameId === 'PIC' && data.length > 6 && !hasFrontCover) {
        const encoding = data[0];
        const imgFormat = String.fromCharCode(data[1], data[2], data[3]).toLowerCase();
        const picType = data[4];
        const declaredMime = imgFormat === 'png' ? 'image/png' : 'image/jpeg';
        const descEnd = findNullTerminator(data, 5, encoding);
        const step = encoding === 1 || encoding === 2 ? 2 : 1;
        const imgStart = Math.min(data.length, descEnd + step);
        if (imgStart < data.length) {
          const blob = makeImageBlob(data.subarray(imgStart), declaredMime);
          if (blob && (!result.coverBlob || picType === 3)) {
            result.coverBlob = blob;
            if (picType === 3) hasFrontCover = true;
          }
        }
      }
    }
    return result;
  }

  while (offset + 10 <= tagEnd) {
    if (
      body[offset] === 0 &&
      body[offset + 1] === 0 &&
      body[offset + 2] === 0 &&
      body[offset + 3] === 0
    ) {
      break;
    }
    if (!isValidFrameId4(body, offset)) break;
    const frameId = String.fromCharCode(
      body[offset],
      body[offset + 1],
      body[offset + 2],
      body[offset + 3]
    );
    const b4 = body[offset + 4];
    const b5 = body[offset + 5];
    const b6 = body[offset + 6];
    const b7 = body[offset + 7];
    const frameFlags1 = body[offset + 9];

    let frameSize: number;
    if (version === 4) {
      const ss = syncSafeToInt(b4, b5, b6, b7);
      const be = readUint32BE(body, offset + 4);
      if (ss === be) {
        frameSize = ss;
      } else {
        const ssPos = offset + 10 + ss;
        const bePos = offset + 10 + be;
        const ssPointsValid =
          ssPos === tagEnd ||
          (ssPos + 4 <= tagEnd && (isValidFrameId4(body, ssPos) || body[ssPos] === 0));
        const bePointsValid =
          bePos === tagEnd ||
          (bePos + 4 <= tagEnd && (isValidFrameId4(body, bePos) || body[bePos] === 0));
        frameSize = !ssPointsValid && bePointsValid ? be : ss;
      }
    } else {
      frameSize = readUint32BE(body, offset + 4);
    }

    offset += 10;
    if (frameSize <= 0 || offset + frameSize > tagEnd) break;
    let data = body.subarray(offset, offset + frameSize);
    offset += frameSize;

    if (version === 4) {
      if ((frameFlags1 & 12) !== 0) continue;
      if ((frameFlags1 & 2) !== 0 || tagHasUnsync) data = deUnsync(data);
      if ((frameFlags1 & 1) !== 0 && data.length >= 4) data = data.subarray(4);
    }

    if (frameId === 'TIT2' && data.length > 1) {
      const val = decodeTextBytes(data.subarray(1), data[0]);
      if (val) result.title = val;
    } else if (frameId === 'TPE1' && data.length > 1) {
      const val = decodeTextBytes(data.subarray(1), data[0]);
      if (val) result.artist = val;
    } else if (frameId === 'TALB' && data.length > 1) {
      const val = decodeTextBytes(data.subarray(1), data[0]);
      if (val) result.album = val;
    } else if (frameId === 'TCON' && data.length > 1) {
      const g = normalizeGenreTag(decodeTextBytes(data.subarray(1), data[0]));
      if (g) result.genre = g;
    } else if (
      (frameId === 'TYER' || frameId === 'TDRC' || frameId === 'TDOR' || frameId === 'TORY') &&
      data.length > 1
    ) {
      const y = parseYearValue(decodeTextBytes(data.subarray(1), data[0]));
      if (y && (frameId === 'TYER' || frameId === 'TDRC' || !result.year)) result.year = y;
    } else if (frameId === 'USLT' && data.length > 5 && !result.lyrics) {
      const encoding = data[0];
      const descEnd = findNullTerminator(data, 4, encoding);
      const step = encoding === 1 || encoding === 2 ? 2 : 1;
      const txtStart = Math.min(data.length, descEnd + step);
      if (txtStart < data.length) {
        const val = decodeTextBytes(data.subarray(txtStart), encoding);
        if (val) result.lyrics = val;
      }
    } else if (frameId === 'SYLT' && data.length > 7 && !result.lyrics) {
      const encoding = data[0];
      const tsFormat = data[4];
      const step = encoding === 1 || encoding === 2 ? 2 : 1;
      const descEnd = findNullTerminator(data, 6, encoding);
      let p = Math.min(data.length, descEnd + step);
      if (tsFormat === 2 && p < data.length) {
        const lines: string[] = [];
        let curLine = '';
        let curTs: number | null = null;
        while (p < data.length) {
          const textEnd = findNullTerminator(data, p, encoding);
          const part = decodeTextBytes(data.subarray(p, textEnd), encoding);
          p = Math.min(data.length, textEnd + step);
          if (p + 4 > data.length) break;
          const ms = readUint32BE(data, p);
          p += 4;
          if (curTs === null) curTs = ms;
          curLine += part;
          if (part.includes('\n') || part.includes('\r')) {
            const mins = Math.floor(curTs / 60000);
            const secs = Math.floor((curTs % 60000) / 1000);
            const cs = Math.floor((curTs % 1000) / 10);
            lines.push(
              `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}] ${curLine.trim()}`
            );
            curLine = '';
            curTs = null;
          }
        }
        if (curLine.trim() && curTs !== null) {
          const mins = Math.floor(curTs / 60000);
          const secs = Math.floor((curTs % 60000) / 1000);
          const cs = Math.floor((curTs % 1000) / 10);
          lines.push(
            `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}] ${curLine.trim()}`
          );
        }
        if (lines.length > 0) result.lyrics = lines.join('\n');
      }
    } else if (frameId === 'APIC' && data.length > 4 && !hasFrontCover) {
      const encoding = data[0];
      let mimeEnd = 1;
      while (mimeEnd < data.length && data[mimeEnd] !== 0) mimeEnd++;
      const declaredMime = new TextDecoder('iso-8859-1').decode(data.subarray(1, mimeEnd)).trim();
      const picTypePos = mimeEnd + 1;
      if (picTypePos < data.length) {
        const picType = data[picTypePos];
        const descStart = picTypePos + 1;
        if (descStart < data.length) {
          const descEnd = findNullTerminator(data, descStart, encoding);
          const step = encoding === 1 || encoding === 2 ? 2 : 1;
          const imgStart = Math.min(data.length, descEnd + step);
          if (imgStart < data.length) {
            const blob = makeImageBlob(data.subarray(imgStart), declaredMime);
            if (blob && (!result.coverBlob || picType === 3)) {
              result.coverBlob = blob;
              if (picType === 3) hasFrontCover = true;
            }
          }
        }
      }
    }
  }
  return result;
}

function parseId3v1Tail(bytes: Uint8Array, target: ParsedAudioTags): void {
  if (bytes.length < 128) return;
  const start = bytes.length - 128;
  if (bytes[start] !== 84 || bytes[start + 1] !== 65 || bytes[start + 2] !== 71) return;
  const latin = new TextDecoder('iso-8859-1');
  const title = latin.decode(bytes.subarray(start + 3, start + 33)).replace(/\0+$/g, '').trim();
  const artist = latin.decode(bytes.subarray(start + 33, start + 63)).replace(/\0+$/g, '').trim();
  const album = latin.decode(bytes.subarray(start + 63, start + 93)).replace(/\0+$/g, '').trim();
  const yearStr = latin.decode(bytes.subarray(start + 93, start + 97)).replace(/\0+$/g, '').trim();
  const genreByte = bytes[start + 127];

  if (!target.title && title) target.title = title;
  if (!target.artist && artist) target.artist = artist;
  if (!target.album && album) target.album = album;
  if (!target.year) {
    const y = parseYearValue(yearStr);
    if (y) target.year = y;
  }
  if (!target.genre && genreByte < ID3V1_GENRES.length) {
    target.genre = ID3V1_GENRES[genreByte];
  }
}

function applyVorbisComment(
  comment: string,
  result: ParsedAudioTags,
  hasFrontCoverRef: { value: boolean }
): void {
  const eq = comment.indexOf('=');
  if (eq <= 0) return;
  const key = comment.slice(0, eq).toUpperCase();
  const val = comment.slice(eq + 1).trim();
  if (!val) return;
  if (key === 'TITLE' && !result.title) result.title = val;
  else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && (!result.artist || key === 'ARTIST')) {
    result.artist = val;
  } else if (key === 'ALBUM' && !result.album) {
    result.album = val;
  } else if (key === 'GENRE' && !result.genre) {
    const g = normalizeGenreTag(val);
    if (g) result.genre = g;
  } else if (key === 'YEAR' || key === 'DATE' || key === 'ORIGINALDATE') {
    const y = parseYearValue(val);
    if (y && (key === 'YEAR' || !result.year)) result.year = y;
  } else if (
    (key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'SYNCEDLYRICS') &&
    !result.lyrics
  ) {
    result.lyrics = val;
  } else if (key === 'METADATA_BLOCK_PICTURE' && !hasFrontCoverRef.value) {
    try {
      const bin = atob(val.replace(/\s+/g, ''));
      const picBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) picBytes[i] = bin.charCodeAt(i);
      const parsedPic = parseFlacPictureBlock(picBytes);
      if (parsedPic && (!result.coverBlob || parsedPic.picType === 3)) {
        result.coverBlob = parsedPic.blob;
        if (parsedPic.picType === 3) hasFrontCoverRef.value = true;
      }
    } catch {
      // Skip invalid base64 picture
    }
  } else if (key === 'COVERART' && !result.coverBlob) {
    try {
      const bin = atob(val.replace(/\s+/g, ''));
      const picBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) picBytes[i] = bin.charCodeAt(i);
      const blob = makeImageBlob(picBytes);
      if (blob) result.coverBlob = blob;
    } catch {
      // Skip invalid coverart
    }
  }
}

function parseFlacPictureBlock(block: Uint8Array): { blob: Blob; picType: number } | undefined {
  if (block.length < 32) return undefined;
  const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
  let pos = 0;
  const picType = dv.getUint32(pos, false);
  pos += 4;
  const mimeLen = dv.getUint32(pos, false);
  pos += 4;
  if (pos + mimeLen + 4 > block.length) return undefined;
  const mime = new TextDecoder('ascii').decode(block.subarray(pos, pos + mimeLen));
  pos += mimeLen;
  const descLen = dv.getUint32(pos, false);
  pos += 4 + descLen + 16;
  if (pos + 4 > block.length) return undefined;
  const dataLen = dv.getUint32(pos, false);
  pos += 4;
  if (dataLen <= 0 || pos + dataLen > block.length) return undefined;
  const blob = makeImageBlob(block.subarray(pos, pos + dataLen), mime);
  return blob ? { blob, picType } : undefined;
}

function parseVorbisCommentPayload(
  block: Uint8Array,
  result: ParsedAudioTags,
  hasFrontCoverRef: { value: boolean }
): void {
  if (block.length < 8) return;
  const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
  let pos = 0;
  const vendorLen = dv.getUint32(pos, true);
  pos += 4 + vendorLen;
  if (pos + 4 > block.length) return;
  const count = dv.getUint32(pos, true);
  pos += 4;
  for (let i = 0; i < count && pos + 4 <= block.length; i++) {
    const len = dv.getUint32(pos, true);
    pos += 4;
    if (len > block.length - pos) break;
    const comment = new TextDecoder('utf-8').decode(block.subarray(pos, pos + len));
    pos += len;
    applyVorbisComment(comment, result, hasFrontCoverRef);
  }
}

async function parseFlacFile(file: File): Promise<ParsedAudioTags> {
  const result: ParsedAudioTags = {};
  const hasFrontCoverRef = { value: false };
  let offset = 4;
  while (offset + 4 <= file.size) {
    const hdrBuf = new Uint8Array(await file.slice(offset, offset + 4).arrayBuffer());
    if (hdrBuf.length < 4) break;
    const header = hdrBuf[0];
    const isLast = (header & 128) !== 0;
    const blockType = header & 127;
    const length = (hdrBuf[1] << 16) | (hdrBuf[2] << 8) | hdrBuf[3];
    offset += 4;
    if (length < 0 || offset + length > file.size) break;
    if ((blockType === 4 || blockType === 6) && length <= 16777216) {
      const block = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
      if (blockType === 4) {
        parseVorbisCommentPayload(block, result, hasFrontCoverRef);
      } else if (blockType === 6 && !hasFrontCoverRef.value) {
        const parsedPic = parseFlacPictureBlock(block);
        if (parsedPic && (!result.coverBlob || parsedPic.picType === 3)) {
          result.coverBlob = parsedPic.blob;
          if (parsedPic.picType === 3) hasFrontCoverRef.value = true;
        }
      }
    }
    offset += length;
    if (isLast) break;
  }
  return result;
}

function parseOggVorbisOpus(bytes: Uint8Array): ParsedAudioTags {
  const result: ParsedAudioTags = {};
  const hasFrontCoverRef = { value: false };
  let offset = 0;
  let activeStreamSerial: number | null = null;
  const packetChunks: Uint8Array[] = [];
  let packetsParsed = 0;

  while (offset + 27 <= bytes.length && packetsParsed < 4) {
    if (
      bytes[offset] !== 79 ||
      bytes[offset + 1] !== 103 ||
      bytes[offset + 2] !== 103 ||
      bytes[offset + 3] !== 83
    ) {
      break;
    }
    const serial = readUint32LE(bytes, offset + 14);
    if (activeStreamSerial === null) activeStreamSerial = serial;
    const segCount = bytes[offset + 26];
    const segTableStart = offset + 27;
    if (segTableStart + segCount > bytes.length) break;
    const bodyStart = segTableStart + segCount;
    let bodyLen = 0;
    for (let i = 0; i < segCount; i++) bodyLen += bytes[segTableStart + i];
    if (bodyStart + bodyLen > bytes.length) break;

    if (serial === activeStreamSerial) {
      let curStart = bodyStart;
      let segLenAcc = 0;
      for (let i = 0; i < segCount; i++) {
        const seg = bytes[segTableStart + i];
        segLenAcc += seg;
        if (seg < 255) {
          packetChunks.push(bytes.subarray(curStart, curStart + segLenAcc));
          curStart += segLenAcc;
          segLenAcc = 0;
          const totalLen = packetChunks.reduce((acc, c) => acc + c.length, 0);
          const packet = new Uint8Array(totalLen);
          let p = 0;
          for (const c of packetChunks) {
            packet.set(c, p);
            p += c.length;
          }
          packetChunks.length = 0;
          packetsParsed++;

          if (
            packet.length >= 15 &&
            packet[0] === 3 &&
            String.fromCharCode(...packet.subarray(1, 7)) === 'vorbis'
          ) {
            parseVorbisCommentPayload(packet.subarray(7), result, hasFrontCoverRef);
            return result;
          }
          if (packet.length >= 16 && String.fromCharCode(...packet.subarray(0, 8)) === 'OpusTags') {
            parseVorbisCommentPayload(packet.subarray(8), result, hasFrontCoverRef);
            return result;
          }
        }
      }
      if (segLenAcc > 0) packetChunks.push(bytes.subarray(curStart, curStart + segLenAcc));
    }
    offset = bodyStart + bodyLen;
  }
  return result;
}

function readAtomHeader(bytes: Uint8Array, offset: number, end: number) {
  if (offset + 8 > end) return null;
  const size32 = readUint32BE(bytes, offset);
  const name = String.fromCharCode(
    bytes[offset + 4],
    bytes[offset + 5],
    bytes[offset + 6],
    bytes[offset + 7]
  );
  if (size32 === 1) {
    if (offset + 16 > end) return null;
    const hi = readUint32BE(bytes, offset + 8);
    const lo = readUint32BE(bytes, offset + 12);
    const size64 = hi * 4294967296 + lo;
    if (size64 < 16) return null;
    return { name, dataStart: offset + 16, atomEnd: Math.min(end, offset + size64) };
  }
  if (size32 === 0) return { name, dataStart: offset + 8, atomEnd: end };
  if (size32 < 8) return null;
  return { name, dataStart: offset + 8, atomEnd: Math.min(end, offset + size32) };
}

function extractMp4IlstData(bytes: Uint8Array, start: number, end: number) {
  let pos = start;
  while (pos + 8 <= end) {
    const atom = readAtomHeader(bytes, pos, end);
    if (!atom) break;
    if (atom.name === 'data' && atom.dataStart + 8 <= atom.atomEnd) {
      return {
        typeFlag: readUint32BE(bytes, atom.dataStart) & 0xffffff,
        data: bytes.subarray(atom.dataStart + 8, atom.atomEnd),
      };
    }
    pos = atom.atomEnd;
  }
  return null;
}

function parseMp4Ilst(
  bytes: Uint8Array,
  start: number,
  end: number,
  result: ParsedAudioTags
): void {
  let pos = start;
  while (pos + 8 <= end) {
    const atom = readAtomHeader(bytes, pos, end);
    if (!atom) break;
    const item = extractMp4IlstData(bytes, atom.dataStart, atom.atomEnd);
    if (item && item.data.length > 0) {
      const tag = atom.name;
      if (tag === '©nam') {
        const val = new TextDecoder('utf-8').decode(item.data).trim();
        if (val) result.title = val;
      } else if (tag === '©ART' || (tag === 'aART' && !result.artist)) {
        const val = new TextDecoder('utf-8').decode(item.data).trim();
        if (val) result.artist = val;
      } else if (tag === '©alb') {
        const val = new TextDecoder('utf-8').decode(item.data).trim();
        if (val) result.album = val;
      } else if (tag === '©gen') {
        const g = normalizeGenreTag(new TextDecoder('utf-8').decode(item.data));
        if (g) result.genre = g;
      } else if (tag === 'gnre' && !result.genre && item.data.length >= 2) {
        const idx = ((item.data[0] << 8) | item.data[1]) - 1;
        if (idx >= 0 && idx < ID3V1_GENRES.length) result.genre = ID3V1_GENRES[idx];
      } else if (tag === '©day') {
        const y = parseYearValue(new TextDecoder('utf-8').decode(item.data));
        if (y) result.year = y;
      } else if (tag === '©lyr' && !result.lyrics) {
        const val = new TextDecoder('utf-8').decode(item.data).replace(/\0+$/g, '').trim();
        if (val) result.lyrics = val;
      } else if (tag === 'covr' && !result.coverBlob) {
        const declaredMime =
          item.typeFlag === 14 ? 'image/png' : item.typeFlag === 27 ? 'image/bmp' : 'image/jpeg';
        const blob = makeImageBlob(item.data, declaredMime);
        if (blob) result.coverBlob = blob;
      }
    }
    pos = atom.atomEnd;
  }
}

function scanMp4MoovBytes(
  bytes: Uint8Array,
  start: number,
  end: number,
  result: ParsedAudioTags
): void {
  let pos = start;
  while (pos + 8 <= end) {
    const atom = readAtomHeader(bytes, pos, end);
    if (!atom) break;
    if (atom.name === 'udta') {
      scanMp4MoovBytes(bytes, atom.dataStart, atom.atomEnd, result);
    } else if (atom.name === 'meta') {
      const childStart = atom.dataStart + 4;
      if (childStart < atom.atomEnd) scanMp4MoovBytes(bytes, childStart, atom.atomEnd, result);
    } else if (atom.name === 'ilst') {
      parseMp4Ilst(bytes, atom.dataStart, atom.atomEnd, result);
    }
    pos = atom.atomEnd;
  }
}

async function parseMp4File(file: File): Promise<ParsedAudioTags> {
  const result: ParsedAudioTags = {};
  let pos = 0;
  while (pos + 8 <= file.size) {
    const hdr = new Uint8Array(await file.slice(pos, Math.min(file.size, pos + 16)).arrayBuffer());
    if (hdr.length < 8) break;
    const size32 = readUint32BE(hdr, 0);
    const name = String.fromCharCode(hdr[4], hdr[5], hdr[6], hdr[7]);
    let boxSize = size32;
    if (size32 === 1 && hdr.length >= 16) {
      const hi = readUint32BE(hdr, 8);
      const lo = readUint32BE(hdr, 12);
      boxSize = hi * 4294967296 + lo;
    } else if (size32 === 0) {
      boxSize = file.size - pos;
    }
    if (boxSize < 8 || pos + boxSize > file.size) break;
    if (name === 'moov' && boxSize <= 20971520) {
      const moovBytes = new Uint8Array(await file.slice(pos, pos + boxSize).arrayBuffer());
      scanMp4MoovBytes(moovBytes, size32 === 1 ? 16 : 8, moovBytes.length, result);
      break;
    }
    pos += boxSize;
  }
  return result;
}

async function parseWavFile(file: File): Promise<ParsedAudioTags> {
  const result: ParsedAudioTags = {};
  let pos = 12;
  while (pos + 8 <= file.size) {
    const hdr = new Uint8Array(await file.slice(pos, pos + 8).arrayBuffer());
    if (hdr.length < 8) break;
    const chunkId = String.fromCharCode(hdr[0], hdr[1], hdr[2], hdr[3]);
    const chunkSize = readUint32LE(hdr, 4);
    const dataStart = pos + 8;
    const paddedEnd = dataStart + chunkSize + (chunkSize % 2);
    if (chunkSize < 0 || dataStart + chunkSize > file.size) break;
    if ((chunkId === 'id3 ' || chunkId === 'ID3 ') && chunkSize <= 16777216) {
      const id3Parsed = parseId3v2(
        new Uint8Array(await file.slice(dataStart, dataStart + chunkSize).arrayBuffer())
      );
      return { ...result, ...id3Parsed };
    }
    if (chunkId === 'LIST' && chunkSize >= 4 && chunkSize <= 524288) {
      const listBytes = new Uint8Array(
        await file.slice(dataStart, dataStart + chunkSize).arrayBuffer()
      );
      if (String.fromCharCode(listBytes[0], listBytes[1], listBytes[2], listBytes[3]) === 'INFO') {
        let lp = 4;
        while (lp + 8 <= listBytes.length) {
          const subId = String.fromCharCode(
            listBytes[lp],
            listBytes[lp + 1],
            listBytes[lp + 2],
            listBytes[lp + 3]
          );
          const subLen = readUint32LE(listBytes, lp + 4);
          lp += 8;
          if (lp + subLen > listBytes.length) break;
          const val = new TextDecoder('utf-8')
            .decode(listBytes.subarray(lp, lp + subLen))
            .replace(/\0+$/g, '')
            .trim();
          if (val) {
            if (subId === 'INAM' && !result.title) result.title = val;
            else if (subId === 'IART' && !result.artist) result.artist = val;
            else if (subId === 'IPRD' && !result.album) result.album = val;
            else if (subId === 'IGNR' && !result.genre) result.genre = normalizeGenreTag(val);
            else if (subId === 'ICRD' && !result.year) {
              const y = parseYearValue(val);
              if (y) result.year = y;
            }
          }
          lp += subLen + (subLen % 2);
        }
      }
    }
    pos = paddedEnd;
  }
  return result;
}

export async function parseAudioFileTags(file: File): Promise<ParsedAudioTags> {
  try {
    const headSize = Math.min(file.size, 65536);
    const headBytes = new Uint8Array(await file.slice(0, headSize).arrayBuffer());
    if (headBytes.length < 4) return {};

    let id3Offset = -1;
    if (headBytes[0] === 73 && headBytes[1] === 68 && headBytes[2] === 51) {
      id3Offset = 0;
    } else {
      const scanLimit = Math.min(headBytes.length - 10, 4096);
      for (let i = 1; i < scanLimit; i++) {
        if (headBytes[i] === 73 && headBytes[i + 1] === 68 && headBytes[i + 2] === 51) {
          id3Offset = i;
          break;
        }
      }
    }

    if (id3Offset >= 0 && id3Offset + 10 <= headBytes.length) {
      const declaredTagSize =
        syncSafeToInt(
          headBytes[id3Offset + 6],
          headBytes[id3Offset + 7],
          headBytes[id3Offset + 8],
          headBytes[id3Offset + 9]
        ) + 10;
      const readSize = Math.min(file.size - id3Offset, Math.max(declaredTagSize, 65536));
      if (readSize <= 20971520) {
        const res = parseId3v2(
          new Uint8Array(await file.slice(id3Offset, id3Offset + readSize).arrayBuffer())
        );
        if (file.size >= 128) {
          parseId3v1Tail(
            new Uint8Array(await file.slice(file.size - 128, file.size).arrayBuffer()),
            res
          );
        }
        return res;
      }
    }

    if (headBytes[0] === 102 && headBytes[1] === 76 && headBytes[2] === 97 && headBytes[3] === 67) {
      return await parseFlacFile(file);
    }
    if (
      headBytes.length >= 12 &&
      headBytes[4] === 102 &&
      headBytes[5] === 116 &&
      headBytes[6] === 121 &&
      headBytes[7] === 112
    ) {
      return await parseMp4File(file);
    }
    if (headBytes[0] === 79 && headBytes[1] === 103 && headBytes[2] === 103 && headBytes[3] === 83) {
      return parseOggVorbisOpus(
        new Uint8Array(await file.slice(0, Math.min(file.size, 6291456)).arrayBuffer())
      );
    }
    if (
      headBytes.length >= 12 &&
      headBytes[0] === 82 &&
      headBytes[1] === 73 &&
      headBytes[2] === 70 &&
      headBytes[3] === 70 &&
      headBytes[8] === 87 &&
      headBytes[9] === 65 &&
      headBytes[10] === 86 &&
      headBytes[11] === 69
    ) {
      return await parseWavFile(file);
    }

    const tailRead = Math.min(file.size, 138);
    if (tailRead >= 128) {
      const tailBytes = new Uint8Array(
        await file.slice(file.size - tailRead, file.size).arrayBuffer()
      );
      const res: ParsedAudioTags = {};
      for (const footerEnd of [tailBytes.length, tailBytes.length - 128]) {
        if (
          footerEnd >= 10 &&
          tailBytes[footerEnd - 10] === 51 &&
          tailBytes[footerEnd - 9] === 68 &&
          tailBytes[footerEnd - 8] === 73
        ) {
          const footerSize =
            syncSafeToInt(
              tailBytes[footerEnd - 4],
              tailBytes[footerEnd - 3],
              tailBytes[footerEnd - 2],
              tailBytes[footerEnd - 1]
            ) + 10;
          const absFooterEnd = file.size - (tailBytes.length - footerEnd);
          const tagStart = absFooterEnd - footerSize - 10;
          if (tagStart >= 0 && footerSize <= 16777216) {
            const appended = new Uint8Array(await file.slice(tagStart, absFooterEnd).arrayBuffer());
            Object.assign(res, parseId3v2(appended));
          }
        }
      }
      parseId3v1Tail(tailBytes, res);
      return res;
    }

    return {};
  } catch {
    return {};
  }
}

function encodeUtf16LeWithBom(value: string): Uint8Array {
  const utf16 = new Uint8Array(2 + value.length * 2);
  utf16[0] = 255;
  utf16[1] = 254;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    utf16[2 + i * 2] = code & 255;
    utf16[2 + i * 2 + 1] = (code >> 8) & 255;
  }
  return utf16;
}

function buildTextFrame(id: string, value: string): Uint8Array {
  const idBytes = new TextEncoder().encode(id);
  const textBytes = new TextEncoder().encode(value);
  const isAscii = /^[\x20-\x7e]*$/.test(value);
  const utf16 = isAscii ? null : encodeUtf16LeWithBom(value);
  const payload = isAscii
    ? new Uint8Array(1 + textBytes.length)
    : new Uint8Array(1 + (utf16 ? utf16.length : 0));
  if (isAscii) {
    payload[0] = 0;
    payload.set(textBytes, 1);
  } else if (utf16) {
    payload[0] = 1;
    payload.set(utf16, 1);
  }
  const frame = new Uint8Array(10 + payload.length);
  frame.set(idBytes, 0);
  const size = payload.length;
  frame[4] = (size >> 24) & 255;
  frame[5] = (size >> 16) & 255;
  frame[6] = (size >> 8) & 255;
  frame[7] = size & 255;
  frame[8] = 0;
  frame[9] = 0;
  frame.set(payload, 10);
  return frame;
}

function buildUsltFrame(lyrics: string): Uint8Array {
  const clean = lyrics.trim();
  const isAscii = /^[\x20-\x7e\r\n\t]*$/.test(clean);
  const bodyBytes = isAscii ? new TextEncoder().encode(clean) : encodeUtf16LeWithBom(clean);
  const payloadLen = 4 + (isAscii ? 1 : 2) + bodyBytes.length;
  const frame = new Uint8Array(10 + payloadLen);
  frame.set(new TextEncoder().encode('USLT'), 0);
  frame[4] = (payloadLen >> 24) & 255;
  frame[5] = (payloadLen >> 16) & 255;
  frame[6] = (payloadLen >> 8) & 255;
  frame[7] = payloadLen & 255;
  frame[8] = 0;
  frame[9] = 0;
  let p = 10;
  frame[p++] = isAscii ? 0 : 1;
  frame[p++] = 101;
  frame[p++] = 110;
  frame[p++] = 103;
  frame[p++] = 0;
  if (!isAscii) frame[p++] = 0;
  frame.set(bodyBytes, p);
  return frame;
}

function buildApicFrame(imageBytes: Uint8Array, mime: string): Uint8Array {
  const safeMime = mime || 'image/jpeg';
  const mimeBytes = new TextEncoder().encode(safeMime);
  const payloadLen = 1 + mimeBytes.length + 1 + 1 + 1 + imageBytes.length;
  const frame = new Uint8Array(10 + payloadLen);
  frame.set(new TextEncoder().encode('APIC'), 0);
  frame[4] = (payloadLen >> 24) & 255;
  frame[5] = (payloadLen >> 16) & 255;
  frame[6] = (payloadLen >> 8) & 255;
  frame[7] = payloadLen & 255;
  frame[8] = 0;
  frame[9] = 0;
  let p = 10;
  frame[p++] = 0;
  frame.set(mimeBytes, p);
  p += mimeBytes.length;
  frame[p++] = 0;
  frame[p++] = 3;
  frame[p++] = 0;
  frame.set(imageBytes, p);
  return frame;
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function buildId3v2TagSection(
  existingTags: ParsedAudioTags,
  updates: AudioTagUpdates,
  existingCoverBytes?: Uint8Array,
  existingCoverMime?: string
): Uint8Array {
  const frames: Uint8Array[] = [];
  const finalTitle = updates.title ?? existingTags.title;
  const finalArtist = updates.artist ?? existingTags.artist;
  const finalAlbum = updates.album ?? existingTags.album;
  const finalGenre = updates.genre ?? existingTags.genre;
  const finalYear = updates.year !== undefined ? updates.year : existingTags.year;
  const finalLyrics = updates.lyrics !== undefined ? updates.lyrics.trim() : existingTags.lyrics;

  if (finalTitle) frames.push(buildTextFrame('TIT2', finalTitle));
  if (finalArtist && finalArtist !== '<unknown>') frames.push(buildTextFrame('TPE1', finalArtist));
  if (finalAlbum) frames.push(buildTextFrame('TALB', finalAlbum));
  if (finalGenre) frames.push(buildTextFrame('TCON', finalGenre));
  if (finalYear && finalYear >= 1900 && finalYear <= 2099) {
    frames.push(buildTextFrame('TYER', String(finalYear)));
  }
  if (finalLyrics) frames.push(buildUsltFrame(finalLyrics));
  if (!updates.removeCover) {
    if (updates.coverBytes && updates.coverBytes.length > 0) {
      frames.push(buildApicFrame(updates.coverBytes, updates.coverMime || 'image/jpeg'));
    } else if (existingCoverBytes && existingCoverBytes.length > 0) {
      frames.push(buildApicFrame(existingCoverBytes, existingCoverMime || 'image/jpeg'));
    }
  }

  const id3Size = frames.reduce((acc, f) => acc + f.length, 0) + 256;
  const [s0, s1, s2, s3] = intToSyncSafe(id3Size);
  const out = new Uint8Array(10 + id3Size);
  out[0] = 73;
  out[1] = 68;
  out[2] = 51;
  out[3] = 3;
  out[4] = 0;
  out[5] = 0;
  out[6] = s0;
  out[7] = s1;
  out[8] = s2;
  out[9] = s3;
  let pos = 10;
  for (const f of frames) {
    out.set(f, pos);
    pos += f.length;
  }
  return out;
}

function buildUpdatedMp3Buffer(
  originalBuffer: ArrayBuffer,
  updates: AudioTagUpdates,
  existingCoverBytes?: Uint8Array,
  existingCoverMime?: string
): Uint8Array {
  const origBytes = new Uint8Array(originalBuffer);
  let audioStart = 0;
  let existingTags: ParsedAudioTags = {};
  if (origBytes.length >= 10 && origBytes[0] === 73 && origBytes[1] === 68 && origBytes[2] === 51) {
    const tagSize = syncSafeToInt(origBytes[6], origBytes[7], origBytes[8], origBytes[9]);
    audioStart = Math.min(origBytes.length, 10 + tagSize);
    existingTags = parseId3v2(origBytes);
  }
  const tagSection = buildId3v2TagSection(
    existingTags,
    updates,
    existingCoverBytes,
    existingCoverMime
  );
  const audioBody = origBytes.subarray(audioStart);
  const out = new Uint8Array(tagSection.length + audioBody.length);
  out.set(tagSection, 0);
  out.set(audioBody, tagSection.length);
  return out;
}

function buildFlacVorbisCommentBlock(
  comments: Map<string, string[]>,
  vendor = 'Fang of Justice'
): Uint8Array {
  const te = new TextEncoder();
  const vendorBytes = te.encode(vendor);
  const encodedComments: Uint8Array[] = [];
  for (const [k, vals] of comments.entries()) {
    for (const v of vals) {
      if (!v) continue;
      encodedComments.push(te.encode(`${k}=${v}`));
    }
  }
  const totalLen =
    4 + vendorBytes.length + 4 + encodedComments.reduce((acc, c) => acc + 4 + c.length, 0);
  const buf = new Uint8Array(totalLen);
  const dv = new DataView(buf.buffer);
  let p = 0;
  dv.setUint32(p, vendorBytes.length, true);
  p += 4;
  buf.set(vendorBytes, p);
  p += vendorBytes.length;
  dv.setUint32(p, encodedComments.length, true);
  p += 4;
  for (const c of encodedComments) {
    dv.setUint32(p, c.length, true);
    p += 4;
    buf.set(c, p);
    p += c.length;
  }
  return buf;
}

function buildFlacPictureBlock(imageBytes: Uint8Array, mime: string): Uint8Array {
  const mimeBytes = new TextEncoder().encode(mime || 'image/jpeg');
  const buf = new Uint8Array(32 + mimeBytes.length + imageBytes.length);
  const dv = new DataView(buf.buffer);
  let p = 0;
  dv.setUint32(p, 3, false);
  p += 4;
  dv.setUint32(p, mimeBytes.length, false);
  p += 4;
  buf.set(mimeBytes, p);
  p += mimeBytes.length;
  dv.setUint32(p, 0, false);
  p += 4;
  dv.setUint32(p, 0, false);
  p += 4;
  dv.setUint32(p, 0, false);
  p += 4;
  dv.setUint32(p, 0, false);
  p += 4;
  dv.setUint32(p, 0, false);
  p += 4;
  dv.setUint32(p, imageBytes.length, false);
  p += 4;
  buf.set(imageBytes, p);
  return buf;
}

function buildUpdatedFlacBuffer(
  originalBuffer: ArrayBuffer,
  updates: AudioTagUpdates
): Uint8Array | null {
  const bytes = new Uint8Array(originalBuffer);
  if (bytes.length < 8 || bytes[0] !== 102 || bytes[1] !== 76 || bytes[2] !== 97 || bytes[3] !== 67) {
    return null;
  }
  let offset = 4;
  const keptBlocks: Array<{ type: number; data: Uint8Array }> = [];
  let existingPictureBlock: Uint8Array | null = null;
  const existingComments = new Map<string, string[]>();
  let vendor = 'Fang of Justice';

  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 128) !== 0;
    const blockType = header & 127;
    const len = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    offset += 4;
    if (len < 0 || offset + len > bytes.length) return null;
    const payload = bytes.subarray(offset, offset + len);
    offset += len;

    if (blockType === 4) {
      if (payload.length >= 8) {
        const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        let p = 0;
        const vLen = dv.getUint32(p, true);
        p += 4;
        if (p + vLen <= payload.length) {
          vendor = new TextDecoder('utf-8').decode(payload.subarray(p, p + vLen)) || vendor;
          p += vLen;
          if (p + 4 <= payload.length) {
            const count = dv.getUint32(p, true);
            p += 4;
            for (let i = 0; i < count && p + 4 <= payload.length; i++) {
              const cLen = dv.getUint32(p, true);
              p += 4;
              if (cLen > payload.length - p) break;
              const entry = new TextDecoder('utf-8').decode(payload.subarray(p, p + cLen));
              p += cLen;
              const eq = entry.indexOf('=');
              if (eq > 0) {
                const k = entry.slice(0, eq).toUpperCase();
                const v = entry.slice(eq + 1);
                const list = existingComments.get(k) || [];
                list.push(v);
                existingComments.set(k, list);
              }
            }
          }
        }
      }
    } else if (blockType === 6) {
      if (!existingPictureBlock) existingPictureBlock = payload;
    } else if (blockType !== 1) {
      keptBlocks.push({ type: blockType, data: payload });
    }
    if (isLast) break;
  }

  const audioFrames = bytes.subarray(offset);
  if (updates.title !== undefined) {
    if (updates.title) existingComments.set('TITLE', [updates.title]);
    else existingComments.delete('TITLE');
  }
  if (updates.artist !== undefined) {
    if (updates.artist && updates.artist !== '<unknown>') {
      existingComments.set('ARTIST', [updates.artist]);
    } else {
      existingComments.delete('ARTIST');
    }
  }
  if (updates.album !== undefined) {
    if (updates.album) existingComments.set('ALBUM', [updates.album]);
    else existingComments.delete('ALBUM');
  }
  if (updates.genre !== undefined) {
    if (updates.genre) existingComments.set('GENRE', [updates.genre]);
    else existingComments.delete('GENRE');
  }
  if (updates.year !== undefined) {
    if (updates.year >= 1900 && updates.year <= 2099) {
      existingComments.set('DATE', [String(updates.year)]);
    } else {
      existingComments.delete('DATE');
    }
  }
  if (updates.lyrics !== undefined) {
    const cleanLyrics = updates.lyrics.trim();
    existingComments.delete('UNSYNCEDLYRICS');
    if (cleanLyrics) existingComments.set('LYRICS', [cleanLyrics]);
    else existingComments.delete('LYRICS');
  }

  const finalBlocks = [...keptBlocks];
  finalBlocks.push({
    type: 4,
    data: buildFlacVorbisCommentBlock(existingComments, vendor),
  });
  if (!updates.removeCover) {
    if (updates.coverBytes && updates.coverBytes.length > 0) {
      finalBlocks.push({
        type: 6,
        data: buildFlacPictureBlock(updates.coverBytes, updates.coverMime || 'image/jpeg'),
      });
    } else if (existingPictureBlock) {
      finalBlocks.push({ type: 6, data: existingPictureBlock });
    }
  }
  finalBlocks.push({ type: 1, data: new Uint8Array(256) });

  const totalMetaSize = finalBlocks.reduce((acc, b) => acc + 4 + b.data.length, 0);
  const out = new Uint8Array(4 + totalMetaSize + audioFrames.length);
  out[0] = 102;
  out[1] = 76;
  out[2] = 97;
  out[3] = 67;
  let p = 4;
  for (let i = 0; i < finalBlocks.length; i++) {
    const blk = finalBlocks[i];
    const isLast = i === finalBlocks.length - 1;
    const len = blk.data.length;
    out[p++] = (isLast ? 128 : 0) | (blk.type & 127);
    out[p++] = (len >> 16) & 255;
    out[p++] = (len >> 8) & 255;
    out[p++] = len & 255;
    out.set(blk.data, p);
    p += len;
  }
  out.set(audioFrames, p);
  return out;
}

function buildUpdatedWavBuffer(
  originalBuffer: ArrayBuffer,
  updates: AudioTagUpdates,
  existingTags: ParsedAudioTags,
  existingCoverBytes?: Uint8Array,
  existingCoverMime?: string
): Uint8Array | null {
  const bytes = new Uint8Array(originalBuffer);
  if (
    bytes.length < 12 ||
    bytes[0] !== 82 ||
    bytes[1] !== 73 ||
    bytes[2] !== 70 ||
    bytes[3] !== 70 ||
    bytes[8] !== 87 ||
    bytes[9] !== 65 ||
    bytes[10] !== 86 ||
    bytes[11] !== 69
  ) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[pos],
      bytes[pos + 1],
      bytes[pos + 2],
      bytes[pos + 3]
    );
    const chunkSize = readUint32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const paddedEnd = Math.min(bytes.length, dataStart + chunkSize + (chunkSize % 2));
    if (chunkSize < 0 || dataStart + chunkSize > bytes.length) break;
    if (chunkId !== 'id3 ' && chunkId !== 'ID3 ') chunks.push(bytes.subarray(pos, paddedEnd));
    pos = paddedEnd;
  }

  const tagSection = buildId3v2TagSection(
    existingTags,
    updates,
    existingCoverBytes,
    existingCoverMime
  );
  const padByte = tagSection.length % 2;
  const id3Chunk = new Uint8Array(8 + tagSection.length + padByte);
  id3Chunk[0] = 105;
  id3Chunk[1] = 100;
  id3Chunk[2] = 51;
  id3Chunk[3] = 32;
  new DataView(id3Chunk.buffer).setUint32(4, tagSection.length, true);
  id3Chunk.set(tagSection, 8);
  chunks.push(id3Chunk);

  const bodyLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(12 + bodyLen);
  out.set(bytes.subarray(0, 12), 0);
  new DataView(out.buffer).setUint32(4, 4 + bodyLen, true);
  let p = 12;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

const FFMPEG_TAGGABLE_EXTS = new Map<
  string,
  { muxer: string; mime: string; supportsCover: boolean }
>([
  ['m4a', { muxer: 'ipod', mime: 'audio/mp4', supportsCover: true }],
  ['m4b', { muxer: 'ipod', mime: 'audio/mp4', supportsCover: true }],
  ['mp4', { muxer: 'mp4', mime: 'audio/mp4', supportsCover: true }],
  ['alac', { muxer: 'ipod', mime: 'audio/mp4', supportsCover: true }],
  ['ogg', { muxer: 'ogg', mime: 'audio/ogg', supportsCover: false }],
  ['oga', { muxer: 'ogg', mime: 'audio/ogg', supportsCover: false }],
  ['opus', { muxer: 'opus', mime: 'audio/opus', supportsCover: false }],
  ['wma', { muxer: 'asf', mime: 'audio/x-ms-wma', supportsCover: false }],
]);

export async function buildUpdatedAudioFileBuffer(
  sourceFile: File,
  extension: string,
  updates: AudioTagUpdates
): Promise<{
  bytes: Uint8Array;
  mime: string;
  embeddedCover: boolean;
  embeddedTags: boolean;
} | null> {
  const ext = extension.toLowerCase().trim();
  const existingTags = await parseAudioFileTags(sourceFile).catch(() => ({} as ParsedAudioTags));
  let existingCoverBytes: Uint8Array | undefined;
  let existingCoverMime: string | undefined;

  if (!updates.removeCover && !updates.coverBytes && existingTags.coverBlob) {
    existingCoverBytes = await blobToUint8Array(existingTags.coverBlob);
    existingCoverMime = existingTags.coverBlob.type || 'image/jpeg';
  }

  if (ext === 'mp3') {
    return {
      bytes: buildUpdatedMp3Buffer(
        await sourceFile.arrayBuffer(),
        updates,
        existingCoverBytes,
        existingCoverMime
      ),
      mime: 'audio/mpeg',
      embeddedCover: Boolean(
        !updates.removeCover && (updates.coverBytes?.length || existingCoverBytes?.length)
      ),
      embeddedTags: true,
    };
  }

  if (ext === 'flac' || ext === 'fla') {
    const bytes = buildUpdatedFlacBuffer(await sourceFile.arrayBuffer(), updates);
    if (bytes) {
      return {
        bytes,
        mime: 'audio/flac',
        embeddedCover: Boolean(
          !updates.removeCover && (updates.coverBytes?.length || existingCoverBytes?.length)
        ),
        embeddedTags: true,
      };
    }
  }

  if (ext === 'wav') {
    const bytes = buildUpdatedWavBuffer(
      await sourceFile.arrayBuffer(),
      updates,
      existingTags,
      existingCoverBytes,
      existingCoverMime
    );
    if (bytes) {
      return {
        bytes,
        mime: 'audio/wav',
        embeddedCover: Boolean(
          !updates.removeCover && (updates.coverBytes?.length || existingCoverBytes?.length)
        ),
        embeddedTags: true,
      };
    }
  }

  const ffMeta = FFMPEG_TAGGABLE_EXTS.get(ext);
  if (!ffMeta) return null;

  return enqueueSharedFFmpegJob(async () => {
    const ffmpeg = await getSharedLoadedFFmpeg();
    const stamp = Date.now() + Math.floor(Math.random() * 1000);
    const mountDir = `/tag_in_${stamp}`;
    const inputName = `input.${ext}`;
    const inputPath = `${mountDir}/${inputName}`;
    const coverPath = `/tag_cover_${stamp}.${
      (updates.coverMime || '').includes('png') ? 'png' : 'jpg'
    }`;
    const outPath = `/tag_out_${stamp}.${ext}`;
    const hasNewCover = Boolean(
      ffMeta.supportsCover && !updates.removeCover && updates.coverBytes && updates.coverBytes.length > 0
    );

    try {
      await ffmpeg.createDir(mountDir).catch(() => {});
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        { blobs: [{ name: inputName, data: sourceFile }] },
        mountDir
      );
      const args = ['-hide_banner', '-y', '-i', inputPath];
      if (hasNewCover && updates.coverBytes) {
        const coverCopy = new Uint8Array(updates.coverBytes.byteLength);
        coverCopy.set(updates.coverBytes);
        await ffmpeg.writeFile(coverPath, coverCopy);
        args.push(
          '-i',
          coverPath,
          '-map',
          '0:a',
          '-map',
          '1:v',
          '-c:a',
          'copy',
          '-c:v',
          'copy',
          '-disposition:v:0',
          'attached_pic'
        );
      } else if (updates.removeCover) {
        args.push('-map', '0:a', '-vn', '-c:a', 'copy');
      } else {
        args.push('-map', '0', '-c', 'copy');
      }

      const finalTitle = updates.title ?? existingTags.title;
      const finalArtist = updates.artist ?? existingTags.artist;
      const finalAlbum = updates.album ?? existingTags.album;
      const finalGenre = updates.genre ?? existingTags.genre;
      const finalYear = updates.year !== undefined ? updates.year : existingTags.year;
      const finalLyrics =
        updates.lyrics !== undefined ? updates.lyrics.trim() : existingTags.lyrics;

      if (finalTitle) args.push('-metadata', `title=${finalTitle}`);
      if (finalArtist && finalArtist !== '<unknown>') args.push('-metadata', `artist=${finalArtist}`);
      if (finalAlbum) args.push('-metadata', `album=${finalAlbum}`);
      if (finalGenre) args.push('-metadata', `genre=${finalGenre}`);
      if (finalYear && finalYear >= 1900 && finalYear <= 2099) {
        args.push('-metadata', `date=${String(finalYear)}`);
      }
      if (finalLyrics) args.push('-metadata', `lyrics=${finalLyrics}`);
      else if (updates.lyrics !== undefined) args.push('-metadata', 'lyrics=');
      if (ffMeta.muxer === 'ipod' || ffMeta.muxer === 'mp4') args.push('-movflags', '+faststart');
      args.push('-f', ffMeta.muxer, outPath);

      if ((await ffmpeg.exec(args)) !== 0) return null;
      const rawOut = await ffmpeg.readFile(outPath);
      if (!(rawOut instanceof Uint8Array) || rawOut.byteLength < 64) return null;
      const copy = new Uint8Array(rawOut.byteLength);
      copy.set(rawOut);
      return {
        bytes: copy,
        mime: ffMeta.mime,
        embeddedCover: Boolean(
          ffMeta.supportsCover && !updates.removeCover && (hasNewCover || existingTags.coverBlob)
        ),
        embeddedTags: true,
      };
    } catch {
      return null;
    } finally {
      await ffmpeg.deleteFile(outPath).catch(() => {});
      await ffmpeg.deleteFile(coverPath).catch(() => {});
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
  });
}

export async function prepareCoverBytesForEmbedding(
  blob: Blob,
  maxSize = 2048
): Promise<{ bytes: Uint8Array; mime: string }> {
  const standardMime = /^image\/(jpeg|jpg|png|gif|bmp)$/i.test(blob.type || '');
  if (blob.size <= 6291456 && standardMime) {
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mime: blob.type === 'image/jpg' ? 'image/jpeg' : blob.type || 'image/jpeg',
    };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const w = img.naturalWidth || img.width || 800;
    const h = img.naturalHeight || img.height || 800;
    const scale = Math.min(1, maxSize / Math.max(w, h));
    const outW = Math.max(1, Math.round(w * scale));
    const outH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        bytes: new Uint8Array(await blob.arrayBuffer()),
        mime: blob.type || 'image/jpeg',
      };
    }
    ctx.drawImage(img, 0, 0, outW, outH);
    const outBlob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b || blob), 'image/jpeg', 0.92)
    );
    return {
      bytes: new Uint8Array(await outBlob.arrayBuffer()),
      mime: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
