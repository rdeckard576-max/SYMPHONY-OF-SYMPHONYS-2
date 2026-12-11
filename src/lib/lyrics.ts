import type { LyricLine, ParsedLyrics } from '../types';

const TIMESTAMP_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_WORD_TAG_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_RE = /^\[(ti|ar|al|au|by|re|ve|length):.*\]$/i;

export function parseLyricsText(raw?: string): ParsedLyrics {
  const cleaned = (raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) {
    return { hasTimestamps: false, lines: [], rawText: '' };
  }

  let offsetSec = 0;
  const timedLines: LyricLine[] = [];
  const rawLines = cleaned.split('\n');

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (timedLines.length > 0) timedLines.push({ timeSec: null, text: '' });
      continue;
    }

    const offsetMatch = trimmed.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      offsetSec = (parseInt(offsetMatch[1], 10) || 0) / 1000;
      continue;
    }

    if (META_TAG_RE.test(trimmed)) continue;

    TIMESTAMP_TAG_RE.lastIndex = 0;
    const matches: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_TAG_RE.exec(trimmed)) !== null) {
      const mins = parseInt(match[1], 10) || 0;
      const secs = parseInt(match[2], 10) || 0;
      const fracStr = match[3] || '';
      const frac =
        fracStr.length === 3
          ? parseInt(fracStr, 10) / 1000
          : fracStr.length === 2
            ? parseInt(fracStr, 10) / 100
            : fracStr.length === 1
              ? parseInt(fracStr, 10) / 10
              : 0;
      matches.push(Math.max(0, mins * 60 + secs + frac + offsetSec));
    }

    const lyricBody = trimmed
      .replace(TIMESTAMP_TAG_RE, '')
      .replace(ENHANCED_WORD_TAG_RE, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (matches.length > 0) {
      for (const ts of matches) {
        timedLines.push({ timeSec: ts, text: lyricBody || '♪' });
      }
    } else {
      timedLines.push({ timeSec: null, text: lyricBody });
    }
  }

  const synced = timedLines.filter((l) => l.timeSec !== null);
  if (synced.length > 0) {
    return {
      hasTimestamps: true,
      lines: synced.sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0)),
      rawText: cleaned,
    };
  }

  return {
    hasTimestamps: false,
    lines: rawLines.map((text) => ({
      timeSec: null,
      text: text.replace(ENHANCED_WORD_TAG_RE, '').trim(),
    })),
    rawText: cleaned,
  };
}

export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetSec = 0
): number {
  const effectiveTime = currentTimeSec + offsetSec;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeSec;
    if (t !== null && effectiveTime + 0.15 >= t) active = i;
  }
  return active;
}

export function getLyricTimingSpan(
  lines: LyricLine[],
  activeIndex: number,
  totalDurationSec: number
): { startSec: number; endSec: number } | null {
  if (activeIndex < 0 || activeIndex >= lines.length) return null;
  const startSec = lines[activeIndex].timeSec;
  if (startSec === null) return null;
  let endSec: number | null = null;
  for (let i = activeIndex + 1; i < lines.length; i++) {
    const nextT = lines[i].timeSec;
    if (nextT !== null && nextT > startSec) {
      endSec = nextT;
      break;
    }
  }
  if (endSec === null) {
    endSec = totalDurationSec > startSec ? totalDurationSec : startSec + 5;
  }
  return { startSec, endSec: Math.max(startSec + 0.4, endSec) };
}
