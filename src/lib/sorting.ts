import type { FileEntry, PdfDocState, SortDirection, SortField, SortState, TrackMetadata } from '../types';

export const DEFAULT_DIRECTION_FOR_FIELD: Record<SortField, SortDirection> = {
  folder: 'asc',
  alpha: 'asc',
  dateAdded: 'desc',
  year: 'desc',
  size: 'desc',
  plays: 'desc',
};

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function compareNatural(a: string, b: string): number {
  const cleanA = (a || '').trim();
  const cleanB = (b || '').trim();
  const cmp = naturalCollator.compare(cleanA, cleanB);
  if (cmp !== 0) return cmp;
  if (cleanA < cleanB) return -1;
  if (cleanA > cleanB) return 1;
  return 0;
}

export function compareFolderPaths(pathA: string, pathB: string): number {
  const normA = !pathA || pathA === 'Internal Storage' ? '' : pathA;
  const normB = !pathB || pathB === 'Internal Storage' ? '' : pathB;
  if (normA === normB) return 0;
  if (!normA) return -1;
  if (!normB) return 1;
  const segsA = normA.split('/').filter(Boolean);
  const segsB = normB.split('/').filter(Boolean);
  const len = Math.min(segsA.length, segsB.length);
  for (let i = 0; i < len; i++) {
    const cmp = compareNatural(segsA[i], segsB[i]);
    if (cmp !== 0) return cmp;
  }
  return segsA.length - segsB.length;
}

export function extractYearFromText(text?: string): number | undefined {
  if (!text) return undefined;
  const regex = /(?:^|[^\dx])((?:19|20)\d{2})(?=$|[^\dpxk])/gi;
  let lastMatch: number | undefined;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const val = Number(m[1]);
    if (val >= 1900 && val <= 2099) lastMatch = val;
  }
  return lastMatch;
}

function resolveValidYear(candidate?: number): number | undefined {
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const rounded = Math.trunc(candidate);
    if (rounded >= 1900 && rounded <= 2099) return rounded;
  }
  return undefined;
}

function resolveFileModifiedYear(lastModified?: number): number {
  if (!lastModified || !Number.isFinite(lastModified) || lastModified <= 0) return 0;
  const y = new Date(lastModified).getFullYear();
  return y >= 1900 && y <= 2099 ? y : 0;
}

export function resolveAudioYear(
  entry: FileEntry,
  meta?: TrackMetadata,
): { year: number; source: 'tag' | 'name' | 'file' | 'none' } {
  const tagYear = resolveValidYear(meta?.year);
  if (tagYear) return { year: tagYear, source: 'tag' };
  const albumYear = extractYearFromText(meta?.album || '');
  if (albumYear) return { year: albumYear, source: 'name' };
  const nameYear = extractYearFromText(entry.name) ?? extractYearFromText(entry.folderPath);
  if (nameYear) return { year: nameYear, source: 'name' };
  const fileYear = resolveFileModifiedYear(entry.lastModified);
  if (fileYear) return { year: fileYear, source: 'file' };
  return { year: 0, source: 'none' };
}

export function resolvePdfYear(
  entry: FileEntry,
  state?: PdfDocState,
): { year: number; source: 'tag' | 'name' | 'file' | 'none' } {
  const stateYear = resolveValidYear(state?.year);
  if (stateYear) return { year: stateYear, source: 'tag' };
  const nameYear = extractYearFromText(entry.name) ?? extractYearFromText(entry.folderPath);
  if (nameYear) return { year: nameYear, source: 'name' };
  const fileYear = resolveFileModifiedYear(entry.lastModified);
  if (fileYear) return { year: fileYear, source: 'file' };
  return { year: 0, source: 'none' };
}

export function resolveGenericFileYear(
  entry: FileEntry,
  trackMeta?: TrackMetadata,
  pdfState?: PdfDocState,
): { year: number; source: 'tag' | 'name' | 'file' | 'none' } {
  if (entry.category === 'audio') return resolveAudioYear(entry, trackMeta);
  if (entry.category === 'pdf') return resolvePdfYear(entry, pdfState);
  const nameYear = extractYearFromText(entry.name) ?? extractYearFromText(entry.folderPath);
  if (nameYear) return { year: nameYear, source: 'name' };
  const fileYear = resolveFileModifiedYear(entry.lastModified);
  if (fileYear) return { year: fileYear, source: 'file' };
  return { year: 0, source: 'none' };
}

export function resolveEntryAddedAt(entry: FileEntry, trackMeta?: TrackMetadata, pdfState?: PdfDocState): number {
  if (entry.category === 'audio' && trackMeta?.addedAt) return trackMeta.addedAt;
  if (entry.category === 'pdf' && pdfState?.addedAt) return pdfState.addedAt;
  return entry.lastModified || 0;
}

export interface SortExtractors<T> {
  getLabel: (item: T) => string;
  getDateAdded: (item: T) => number;
  getYear: (item: T) => number;
  getSize: (item: T) => number;
  getPlays?: (item: T) => number;
  getFolderPath?: (item: T) => string;
  getFileName?: (item: T) => string;
}

export function sortLibraryItems<T>(items: T[], sort: SortState, extractors: SortExtractors<T>): T[] {
  const dir = sort.direction === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    if (sort.field === 'folder') {
      const fCmp = compareFolderPaths(
        extractors.getFolderPath ? extractors.getFolderPath(a) : '',
        extractors.getFolderPath ? extractors.getFolderPath(b) : '',
      );
      if (fCmp !== 0) return fCmp * dir;
      return (
        compareNatural(
          extractors.getFileName ? extractors.getFileName(a) : extractors.getLabel(a),
          extractors.getFileName ? extractors.getFileName(b) : extractors.getLabel(b),
        ) * dir
      );
    }
    if (sort.field === 'alpha') {
      return compareNatural(extractors.getLabel(a), extractors.getLabel(b)) * dir;
    }
    if (sort.field === 'year') {
      const ya = extractors.getYear(a) || 0;
      const yb = extractors.getYear(b) || 0;
      if (ya === 0 && yb !== 0) return 1;
      if (yb === 0 && ya !== 0) return -1;
      if (ya !== yb) return (ya - yb) * dir;
      return compareNatural(extractors.getLabel(a), extractors.getLabel(b));
    }
    if (sort.field === 'dateAdded') {
      const da = extractors.getDateAdded(a) || 0;
      const db = extractors.getDateAdded(b) || 0;
      if (da !== db) return (da - db) * dir;
      return compareNatural(extractors.getLabel(a), extractors.getLabel(b));
    }
    if (sort.field === 'size') {
      const sa = extractors.getSize(a) || 0;
      const sb = extractors.getSize(b) || 0;
      if (sa !== sb) return (sa - sb) * dir;
      return compareNatural(extractors.getLabel(a), extractors.getLabel(b));
    }
    if (sort.field === 'plays' && extractors.getPlays) {
      const pa = extractors.getPlays(a) || 0;
      const pb = extractors.getPlays(b) || 0;
      if (pa !== pb) return (pa - pb) * dir;
      return compareNatural(extractors.getLabel(a), extractors.getLabel(b));
    }
    return compareNatural(extractors.getLabel(a), extractors.getLabel(b));
  });
}

export function formatShortAddedDate(ms: number): string {
  if (!ms || ms <= 0) return '';
  try {
    return new Date(ms).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

const VALID_FIELDS: SortField[] = ['folder', 'alpha', 'dateAdded', 'year', 'size', 'plays'];

export function loadSortState(storageKey: string, fallback: SortState): SortState {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SortState>;
    const field = VALID_FIELDS.includes(parsed.field as SortField) ? (parsed.field as SortField) : fallback.field;
    return {
      field,
      direction: parsed.direction === 'asc' || parsed.direction === 'desc' ? parsed.direction : DEFAULT_DIRECTION_FOR_FIELD[field],
    };
  } catch {
    return fallback;
  }
}

export function saveSortState(storageKey: string, state: SortState): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
