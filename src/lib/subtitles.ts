import type { SubtitleCue } from '../types';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripSubtitleMarkup(text: string): string {
  return decodeHtmlEntities(
    text
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\\N|\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/<\/?(?:b|i|u|s|font|c|ruby|rt|v|lang)[^>]*>/gi, '')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

function parseTimestampSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const hrs = parseFloat(parts[0]) || 0;
    const mins = parseFloat(parts[1]) || 0;
    const secs = parseFloat(parts[2]) || 0;
    return hrs * 3600 + mins * 60 + secs;
  }
  if (parts.length === 2) {
    const mins = parseFloat(parts[0]) || 0;
    const secs = parseFloat(parts[1]) || 0;
    return mins * 60 + secs;
  }
  return parseFloat(clean) || 0;
}

export function detectSubtitleFormat(rawText: string, fileName = ''): 'ass' | 'vtt' | 'srt' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ass') || lower.endsWith('.ssa')) return 'ass';
  if (lower.endsWith('.vtt')) return 'vtt';
  if (/^\s*WEBVTT/i.test(rawText)) return 'vtt';
  if (/\[Script Info\]|\[Events\]|^Dialogue:/im.test(rawText)) return 'ass';
  return 'srt';
}

function parseAssSubtitles(normalized: string): SubtitleCue[] {
  const lines = normalized.split('\n');
  let formatCols = ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text'];
  let inEvents = false;
  const cues: SubtitleCue[] = [];
  let idx = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('[')) {
      inEvents = /^\[Events\]$/i.test(line);
      continue;
    }
    if (inEvents && /^Format\s*:/i.test(line)) {
      formatCols = line
        .replace(/^Format\s*:/i, '')
        .split(',')
        .map((c) => c.trim());
      continue;
    }
    if (/^Dialogue\s*:/i.test(line)) {
      const payload = line.replace(/^Dialogue\s*:/i, '').trimStart();
      const colCount = formatCols.length;
      const fields: string[] = [];
      let cursor = 0;
      for (let i = 0; i < colCount - 1; i++) {
        const comma = payload.indexOf(',', cursor);
        if (comma === -1) break;
        fields.push(payload.slice(cursor, comma).trim());
        cursor = comma + 1;
      }
      fields.push(payload.slice(cursor));
      const startIdx = formatCols.findIndex((c) => c.toLowerCase() === 'start');
      const endIdx = formatCols.findIndex((c) => c.toLowerCase() === 'end');
      const textIdx = formatCols.findIndex((c) => c.toLowerCase() === 'text');
      const startSec = parseTimestampSec(fields[startIdx >= 0 ? startIdx : 1] || '0');
      const endSec = parseTimestampSec(fields[endIdx >= 0 ? endIdx : 2] || '0');
      const text = stripSubtitleMarkup(fields[textIdx >= 0 ? textIdx : fields.length - 1] || '');
      if (text && endSec > startSec) {
        cues.push({ id: idx++, startSec, endSec, text });
      }
    }
  }
  return cues.sort((a, b) => a.startSec - b.startSec);
}

export function parseSubtitleText(rawText: string, fileName = ''): SubtitleCue[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (detectSubtitleFormat(normalized, fileName) === 'ass') {
    return parseAssSubtitles(normalized);
  }
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let idx = 1;
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;
    const first = lines[0].trim();
    if (/^WEBVTT/i.test(first) || /^NOTE\b/i.test(first) || /^STYLE\b/i.test(first) || /^REGION\b/i.test(first)) {
      continue;
    }
    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx === -1) continue;
    const timingLine = lines[timingLineIdx];
    const arrowIdx = timingLine.indexOf('-->');
    const startRaw = timingLine.slice(0, arrowIdx).trim();
    const endRaw = timingLine.slice(arrowIdx + 3).trim().split(/\s+/)[0] || '';
    const startSec = parseTimestampSec(startRaw);
    const endSec = parseTimestampSec(endRaw);
    const text = stripSubtitleMarkup(lines.slice(timingLineIdx + 1).join('\n'));
    if (text && Number.isFinite(startSec) && Number.isFinite(endSec) && endSec >= startSec) {
      cues.push({ id: idx++, startSec, endSec, text });
    }
  }
  return cues.sort((a, b) => a.startSec - b.startSec);
}

export function findActiveSubtitleCues(cues: SubtitleCue[], videoTimeSec: number, delaySec = 0): SubtitleCue[] {
  if (cues.length === 0) return [];
  const t = videoTimeSec - delaySec;
  return cues.filter((c) => t >= c.startSec && t <= c.endSec);
}

export function formatSubtitleFileLabel(fileName: string): string {
  return fileName.replace(/\.(srt|vtt|ass|ssa)$/i, '').trim() || fileName;
}
