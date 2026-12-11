import type { GestureLockSettings } from '../types';

export const DEFAULT_GESTURE_LOCK_SETTINGS: GestureLockSettings = {
  enabled: false,
  patternHash: '',
  patternSalt: '',
  patternLength: 0,
  lockPdfReader: true,
  lockSensitiveFolders: true,
  lockedFolderPaths: [],
  autoLockMinutes: 5,
};

const BRIDGE_MIDPOINTS: Record<string, number> = {
  '0-2': 1,
  '2-0': 1,
  '0-6': 3,
  '6-0': 3,
  '0-8': 4,
  '8-0': 4,
  '1-7': 4,
  '7-1': 4,
  '2-6': 4,
  '6-2': 4,
  '2-8': 5,
  '8-2': 5,
  '3-5': 4,
  '5-3': 4,
  '6-8': 7,
  '8-6': 7,
};

export function getMidpointNode(fromNode: number, toNode: number): number | null {
  return BRIDGE_MIDPOINTS[`${fromNode}-${toNode}`] ?? null;
}

export function normalizeFolderPath(folderPath: string): string {
  return (folderPath || '').replace(/^\/+|\/+$/g, '').trim();
}

export function isFolderOrAncestorLocked(folderPath: string, lockedFolderPaths: string[]): boolean {
  const norm = normalizeFolderPath(folderPath).toLowerCase();
  if (!norm || lockedFolderPaths.length === 0) return false;
  return lockedFolderPaths.some((locked) => {
    const clean = normalizeFolderPath(locked).toLowerCase();
    if (!clean) return false;
    return norm === clean || norm.startsWith(`${clean}/`);
  });
}

export function isEntryInLockedFolder(entryFolderPath: string, settings: GestureLockSettings): boolean {
  if (!settings.enabled || !settings.patternHash || !settings.lockSensitiveFolders) return false;
  return isFolderOrAncestorLocked(entryFolderPath, settings.lockedFolderPaths);
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fallbackHashString(input: string): string {
  let h1 = 2166136261;
  let h2 = 33554467;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 16777619);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function hashGesturePattern(
  pattern: number[],
  existingSalt?: string,
): Promise<{ hash: string; salt: string }> {
  const salt = existingSalt || generateSaltHex();
  const payload = `symphony9:${salt}:${pattern.join('-')}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      const hashHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      return { hash: hashHex, salt };
    }
  } catch {
    // Fallback below
  }
  return { hash: fallbackHashString(payload), salt };
}

export async function verifyGesturePattern(pattern: number[], settings: GestureLockSettings): Promise<boolean> {
  if (!settings.patternHash || pattern.length < 4) return false;
  const { hash } = await hashGesturePattern(pattern, settings.patternSalt);
  return hash === settings.patternHash;
}
