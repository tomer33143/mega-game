import type { EveningState } from '@/lib/evening';
import { HostRoomState } from '@/lib/host';

export const HOST_BACKUP_KEY = 'mega_game_host_room_v1';
export const PLAYER_SESSION_KEY = 'mega_game_player_session_v1';
export const BACKUP_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface HostBackupRecord {
  savedAt: number;
  room: HostRoomState;
  /** Evening economy: wallets, locked bets, pots and the ledger (stage 2). */
  evening?: EveningState;
}

export interface PlayerSessionRecord {
  code: string;
  name: string;
  playerId: string;
  secret: string;
  /** The page that wrote it (each tab has its own). */
  sessionId?: string;
  avatar?: string;
  color?: string;
  updatedAt: number;
}

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveHostRoomBackup(
  room: HostRoomState,
  now: number = Date.now(),
  storage: Storage | null = getLocalStorage(),
  evening?: EveningState,
): void {
  if (!storage) return;
  const record: HostBackupRecord = {
    savedAt: now,
    evening,
    room: {
      ...room,
      // Do not persist transient pending takeovers across hard reloads
      pendingTakeovers: [],
    },
  };
  try {
    storage.setItem(HOST_BACKUP_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHostRoomBackup(
  now: number = Date.now(),
  storage: Storage | null = getLocalStorage(),
): HostBackupRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(HOST_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HostBackupRecord;
    if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.room?.code) {
      return null;
    }
    if (now - parsed.savedAt > BACKUP_TTL_MS) {
      storage.removeItem(HOST_BACKUP_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearHostRoomBackup(storage: Storage | null = getLocalStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(HOST_BACKUP_KEY);
  } catch {
    // Ignore
  }
}

export function savePlayerSession(
  session: Omit<PlayerSessionRecord, 'updatedAt'>,
  now: number = Date.now(),
  storage: Storage | null = getLocalStorage(),
): void {
  if (!storage) return;
  const record: PlayerSessionRecord = {
    ...session,
    code: session.code.toUpperCase(),
    updatedAt: now,
  };
  try {
    storage.setItem(PLAYER_SESSION_KEY, JSON.stringify(record));
  } catch {
    // Ignore
  }
}

export function loadPlayerSession(
  expectedCode?: string,
  now: number = Date.now(),
  storage: Storage | null = getLocalStorage(),
): PlayerSessionRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAYER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayerSessionRecord;
    if (!parsed || !parsed.code || !parsed.playerId || !parsed.secret) {
      return null;
    }
    if (now - parsed.updatedAt > BACKUP_TTL_MS) {
      storage.removeItem(PLAYER_SESSION_KEY);
      return null;
    }
    if (expectedCode && parsed.code.toUpperCase() !== expectedCode.toUpperCase()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPlayerSession(storage: Storage | null = getLocalStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(PLAYER_SESSION_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Trivia (stage 4): ids of questions already asked on this TV, so the next
 * evenings prefer fresh ones. Kept without expiry (unlike the backups).
 */
export const TRIVIA_ASKED_KEY = 'mega_game_trivia_asked_v1';

export function loadTriviaAsked(storage: Storage | null = getLocalStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(TRIVIA_ASKED_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTriviaAsked(ids: string[], storage: Storage | null = getLocalStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(TRIVIA_ASKED_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage full or blocked: trivia still works, it may just repeat questions.
  }
}

/** Stage 4.5 M6: questions the host reported from the TV (to fix in the bank). */
export const TRIVIA_REPORTS_KEY = 'mega_game_trivia_reports_v1';

export interface TriviaReport {
  id: string;
  text: string;
  category: string;
  at: number;
}

export function loadTriviaReports(storage: Storage | null = getLocalStorage()): TriviaReport[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(TRIVIA_REPORTS_KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((r) => r && typeof r.id === 'string' && typeof r.text === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Adds a report (once per question). Returns the updated list. */
export function addTriviaReport(
  report: TriviaReport,
  storage: Storage | null = getLocalStorage(),
): TriviaReport[] {
  const list = loadTriviaReports(storage);
  if (list.some((r) => r.id === report.id)) return list;
  const next = [...list, report];
  try {
    storage?.setItem(TRIVIA_REPORTS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the report is lost, nothing else breaks.
  }
  return next;
}

/**
 * Stage 5.5: players rate a question from the phone after its reveal ("too easy",
 * "too hard", "mistake"). Kept on the TV, downloaded from the final board, so the
 * levels can be tuned from real evenings and not guesses.
 */
export const TRIVIA_FEEDBACK_KEY = 'mega_game_trivia_feedback_v1';

export type TriviaFeedbackKind = 'easy' | 'hard' | 'wrong';

export interface TriviaFeedback {
  id: string;
  text: string;
  category: string;
  level: number;
  kind: TriviaFeedbackKind;
  by: string;
  at: number;
}

export function loadTriviaFeedback(storage: Storage | null = getLocalStorage()): TriviaFeedback[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(TRIVIA_FEEDBACK_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string') : [];
  } catch {
    return [];
  }
}

/** Adds one rating (one per player and question: a second tap replaces the first). */
export function addTriviaFeedback(
  entry: TriviaFeedback,
  storage: Storage | null = getLocalStorage(),
): TriviaFeedback[] {
  const list = loadTriviaFeedback(storage).filter((r) => !(r.id === entry.id && r.by === entry.by));
  // Bounded: the oldest go first.
  const next = [...list, entry].slice(-2000);
  try {
    storage?.setItem(TRIVIA_FEEDBACK_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the rating is lost, nothing else breaks.
  }
  return next;
}
