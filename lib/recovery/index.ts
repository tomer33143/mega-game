/**
 * When a screen breaks, the page puts itself back together: it starts over in place and goes
 * on from the backup, without asking. What broke is kept on this device (never sent), so it
 * can be read later in the TV's settings.
 */
import { RECOVERY } from '@/lib/economy/config';

export interface Crash {
  at: number;
  /** Which part broke (a page, or the name of an `ErrorBoundary`). */
  where: string;
  text: string;
  stack: string;
}

export const CRASHES_KEY = 'mega_game_crashes_v1';
const TRIES_KEY = 'mega_game_recover_tries_v1';
const RESUME_KEY = 'mega_game_resume_v1';

const read = (s: Storage | null, key: string): unknown => {
  try {
    return JSON.parse(s?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (s: Storage | null, key: string, value: unknown) => {
  try {
    s?.setItem(key, JSON.stringify(value));
  } catch {
    /* full or blocked */
  }
};
const kept = (which: 'localStorage' | 'sessionStorage'): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window[which];
  } catch {
    return null;
  }
};

export function loadCrashes(storage = kept('localStorage')): Crash[] {
  const v = read(storage, CRASHES_KEY);
  return Array.isArray(v) ? (v as Crash[]).filter((c) => c && typeof c.text === 'string') : [];
}

export function noteCrash(
  where: string,
  error: unknown,
  now = Date.now(),
  storage = kept('localStorage'),
): void {
  const e = error as { message?: unknown; stack?: unknown } | null;
  const crash: Crash = {
    at: now,
    where,
    text: String(e?.message ?? error).slice(0, 300),
    stack: String(e?.stack ?? '').slice(0, 1500),
  };
  write(storage, CRASHES_KEY, [...loadCrashes(storage), crash].slice(-RECOVERY.keep));
}

/**
 * What to do about a crash of the whole page, by how many came close together: go on from the
 * same moment, then go on without the game that was running, then stop and ask.
 */
export type RecoveryStep = 'resume' | 'skip' | 'ask';

export function nextStep(now = Date.now(), storage = kept('sessionStorage')): RecoveryStep {
  const v = read(storage, TRIES_KEY);
  const tries = (Array.isArray(v) ? (v as unknown[]) : []).filter(
    (t): t is number => typeof t === 'number' && now - t < RECOVERY.windowMs,
  );
  write(storage, TRIES_KEY, [...tries, now]);
  return tries.length === 0 ? 'resume' : tries.length === 1 ? 'skip' : 'ask';
}

/** The next start of the TV goes on by itself (soon after, and only then). */
export function askResume(
  how: 'resume' | 'skip',
  now = Date.now(),
  storage = kept('sessionStorage'),
): void {
  write(storage, RESUME_KEY, { how, at: now });
}

export function wantedResume(
  now = Date.now(),
  storage = kept('sessionStorage'),
): 'resume' | 'skip' | null {
  const v = read(storage, RESUME_KEY) as { how?: unknown; at?: unknown } | null;
  if (!v || typeof v.at !== 'number' || now - v.at > RECOVERY.resumeMs) return null;
  return v.how === 'resume' || v.how === 'skip' ? v.how : null;
}

/** A file of an older version that is not on the server any more: only a reload helps. */
export const isStaleBuild = (error: unknown): boolean =>
  /loading (css )?chunk|ChunkLoadError|dynamically imported module/i.test(
    `${(error as Error | null)?.name} ${(error as Error | null)?.message}`,
  );
