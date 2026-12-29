import { isValidAvatar, isValidPlayerColor, PLAYER_PALETTE, snapToPalette } from '@/lib/avatar';
import type { BotProfile } from '@/lib/bots/brain';
import { PublicPlayer, PublicRoomState, RejectReason, RoomPhase } from '@/lib/protocol';

/**
 * Allowed room code alphabet:
 * 6 characters, excluding ambiguous 0, 1, O, I, L, Q, U.
 */
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPRSTVWXYZ';
export const ROOM_CODE_LENGTH = 6;
export const DEFAULT_MIN_PLAYERS = 2;
export const DEFAULT_MAX_PLAYERS = 12;
export const MAX_NAME_LENGTH = 12;

const BLOCKED_CODE_PATTERNS = [
  'FUCK',
  'SHIT',
  'CUNT',
  'DICK',
  'COCK',
  'BITCH',
  'SLUT',
  'WHORE',
  'NAZI',
  'PORN',
  'SEXY',
  'DAMN',
  'HELL',
  'KKK',
  'ASS',
  'SEX',
  'ZAYN',
  'ZUBI',
  'KUS',
  'MANK',
  'TACH',
];

/** The 12 player colors (stage 4.5: a fixed palette, one color per player). */
export const PLAYER_COLORS: readonly string[] = PLAYER_PALETTE.map((p) => p.color);

export const PLAYER_AVATARS = [
  '🦊',
  '🐼',
  '🦁',
  '🐸',
  '🐙',
  '🦄',
  '👾',
  '🤖',
  '🐉',
  '🦈',
  '🦉',
  '🐧',
] as const;

export interface HostPlayer extends PublicPlayer {
  /** Stage 10: how a bot plays (only bots have it). */
  bot?: BotProfile;
  secret: string;
  sessionId: string;
  lastSeenAt: number;
  /** Pressed "יציאה מהחדר" while a game ran: out of the room as soon as that is possible. */
  left?: boolean;
}

export interface PendingTakeoverRequest {
  id: string;
  playerId: string;
  playerName: string;
  sessionId: string;
  handshakeId: string;
  requestedAt: number;
}

export interface HostRoomState {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  minPlayers: number;
  maxPlayers: number;
  players: HostPlayer[];
  pendingTakeovers: PendingTakeoverRequest[];
}

export interface NameValidationResult {
  valid: boolean;
  sanitized: string;
  error?: string;
}

export type AddPlayerOutcome =
  | {
      status: 'accepted';
      room: HostRoomState;
      player: HostPlayer;
      reconnected: boolean;
      replacedSessionId?: string;
    }
  | {
      status: 'pending_approval';
      room: HostRoomState;
      request: PendingTakeoverRequest;
    }
  | {
      status: 'rejected';
      reason: RejectReason;
      message: string;
    };

export function createRandomToken(length = 24): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      result += alphabet[bytes[i] % alphabet.length];
    }
    return result;
  }
  for (let i = 0; i < length; i++) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

export function isRoomCodeSafe(code: string): boolean {
  const upper = code.toUpperCase();
  if (upper.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of upper) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  // Reject 4+ consecutive identical characters (e.g. AAAA23)
  if (/(.)\1{3,}/.test(upper)) return false;
  for (const blocked of BLOCKED_CODE_PATTERNS) {
    if (upper.includes(blocked)) return false;
  }
  return true;
}

export function generateRoomCode(rng: () => number = Math.random): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
      code += ROOM_CODE_ALPHABET[idx];
    }
    if (isRoomCodeSafe(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate safe room code');
}

export function normalizeRoomCodeInput(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .split('')
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join('');
  return cleaned.slice(0, ROOM_CODE_LENGTH);
}

/**
 * Sanitizes and validates player display name.
 * Supports Hebrew, English, numbers, spaces, and emojis while removing control/HTML chars.
 */
export function validatePlayerName(raw: string): NameValidationResult {
  const stripped = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E]/g, '')
    .replace(/[<>`"'\\/{}[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) {
    return {
      valid: false,
      sanitized: '',
      error: 'יש להזין שם שחקן',
    };
  }

  const chars = Array.from(stripped);
  if (chars.length > MAX_NAME_LENGTH) {
    return {
      valid: false,
      sanitized: chars.slice(0, MAX_NAME_LENGTH).join(''),
      error: `השם יכול להכיל עד ${MAX_NAME_LENGTH} תווים`,
    };
  }

  return {
    valid: true,
    sanitized: stripped,
  };
}

export function normalizeNameForCompare(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('he');
}

export function createRoomState(
  code: string = generateRoomCode(),
  options?: { minPlayers?: number; maxPlayers?: number; createdAt?: number },
): HostRoomState {
  return {
    code: code.toUpperCase(),
    phase: 'lobby',
    createdAt: options?.createdAt ?? Date.now(),
    minPlayers: options?.minPlayers ?? DEFAULT_MIN_PLAYERS,
    maxPlayers: options?.maxPlayers ?? DEFAULT_MAX_PLAYERS,
    players: [],
    pendingTakeovers: [],
  };
}

/**
 * A palette color for a player: the one they asked for if it is free, otherwise
 * the first free one. Colors are unique in a room (stage 4.5).
 */
export function pickPlayerColor(players: HostPlayer[], preferred?: string): string {
  const taken = new Set(players.map((p) => p.color.toUpperCase()));
  if (isValidPlayerColor(preferred)) {
    const want = snapToPalette(preferred);
    if (!taken.has(want)) return want;
  }
  const available = PLAYER_COLORS.find((c) => !taken.has(c));
  return available ?? PLAYER_COLORS[players.length % PLAYER_COLORS.length];
}

/** Who already has this color (another player), or null when it is free. */
export function colorOwner(
  room: HostRoomState,
  playerId: string,
  color: string,
): HostPlayer | null {
  if (!isValidPlayerColor(color)) return null;
  const want = snapToPalette(color);
  return room.players.find((p) => p.id !== playerId && p.color.toUpperCase() === want) ?? null;
}

export function pickPlayerAvatar(players: HostPlayer[], preferred?: string): string {
  if (isValidAvatar(preferred)) {
    const used = players.some((p) => p.avatar === preferred);
    if (!used) return preferred;
  }
  const usedAvatars = new Set(players.map((p) => p.avatar));
  const available = PLAYER_AVATARS.find((a) => !usedAvatars.has(a));
  return available ?? PLAYER_AVATARS[players.length % PLAYER_AVATARS.length];
}

/**
 * A player changes their look (avatar and/or neon color) from the phone.
 * Invalid values are ignored; a color too close to another player's is nudged to a free hue.
 */
export function updatePlayerProfile(
  room: HostRoomState,
  playerId: string,
  change: { avatar?: string; color?: string },
): HostRoomState {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return room;
  const others = room.players.filter((p) => p.id !== playerId);
  const avatar =
    change.avatar !== undefined && change.avatar !== player.avatar && isValidAvatar(change.avatar)
      ? pickPlayerAvatar(others, change.avatar)
      : player.avatar;
  // A taken color is refused (the first one to pick it keeps it); the phone is told.
  const wanted =
    change.color !== undefined && isValidPlayerColor(change.color)
      ? snapToPalette(change.color)
      : player.color;
  const color =
    wanted !== player.color.toUpperCase() && !others.some((p) => p.color.toUpperCase() === wanted)
      ? wanted
      : player.color;
  if (avatar === player.avatar && color === player.color) return room;
  return {
    ...room,
    players: room.players.map((p) => (p.id === playerId ? { ...p, avatar, color } : p)),
  };
}

export function addOrReconnectPlayer(
  room: HostRoomState,
  input: {
    name: string;
    sessionId: string;
    handshakeId: string;
    playerId?: string;
    token?: string;
    preferredColor?: string;
    preferredAvatar?: string;
    now?: number;
    allowTakeoverPrompt?: boolean;
    /** The evening is running but still accepts newcomers (they wait for the next game). */
    allowLateJoin?: boolean;
  },
): AddPlayerOutcome {
  const now = input.now ?? Date.now();
  const validation = validatePlayerName(input.name);
  if (!validation.valid) {
    return {
      status: 'rejected',
      reason: 'INVALID_NAME',
      message: validation.error ?? 'שם לא תקין',
    };
  }

  const cleanName = validation.sanitized;
  const normalizedTarget = normalizeNameForCompare(cleanName);

  // 1. Check matching player by ID + token first, or by normalized name.
  // Stage 4.5: a valid token always brings back its player (whatever the name),
  // and a repeat request from the same phone session is the same player too.
  const byToken = input.token ? room.players.find((p) => p.secret === input.token) : undefined;
  const bySession = room.players.find((p) => p.sessionId === input.sessionId);
  if (byToken || (bySession && !input.token)) {
    const same = (byToken ?? bySession)!;
    const replacedSessionId = same.sessionId !== input.sessionId ? same.sessionId : undefined;
    const updatedPlayer: HostPlayer = {
      ...same,
      sessionId: input.sessionId,
      connected: true,
      lastSeenAt: now,
    };
    return {
      status: 'accepted',
      room: {
        ...room,
        players: room.players.map((p) => (p.id === same.id ? updatedPlayer : p)),
        pendingTakeovers: room.pendingTakeovers.filter((req) => req.playerId !== same.id),
      },
      player: updatedPlayer,
      reconnected: true,
      replacedSessionId,
    };
  }
  const existingById = input.playerId
    ? room.players.find((p) => p.id === input.playerId)
    : undefined;
  const existingByName = room.players.find(
    (p) => normalizeNameForCompare(p.name) === normalizedTarget,
  );

  const existing = existingById ?? existingByName;

  if (existing) {
    // Player sent a token -> must match secret
    if (input.token) {
      if (input.token === existing.secret) {
        const replacedSessionId =
          existing.sessionId !== input.sessionId ? existing.sessionId : undefined;
        const updatedPlayer: HostPlayer = {
          ...existing,
          sessionId: input.sessionId,
          connected: true,
          lastSeenAt: now,
        };
        const updatedRoom: HostRoomState = {
          ...room,
          players: room.players.map((p) => (p.id === existing.id ? updatedPlayer : p)),
          pendingTakeovers: room.pendingTakeovers.filter((req) => req.playerId !== existing.id),
        };
        return {
          status: 'accepted',
          room: updatedRoom,
          player: updatedPlayer,
          reconnected: true,
          replacedSessionId,
        };
      }

      return {
        status: 'rejected',
        reason: 'INVALID_TOKEN',
        message: 'שם תפוס',
      };
    }

    // No token provided for an existing name -> M4.3 host approval or immediate reject
    if (input.allowTakeoverPrompt !== false) {
      const pending: PendingTakeoverRequest = {
        id: createRandomToken(12),
        playerId: existing.id,
        playerName: existing.name,
        sessionId: input.sessionId,
        handshakeId: input.handshakeId,
        requestedAt: now,
      };
      const filteredPending = room.pendingTakeovers.filter(
        (req) => req.playerId !== existing.id || req.sessionId !== input.sessionId,
      );
      return {
        status: 'pending_approval',
        room: {
          ...room,
          pendingTakeovers: [...filteredPending, pending],
        },
        request: pending,
      };
    }

    return {
      status: 'rejected',
      reason: 'NAME_TAKEN',
      message: 'שם תפוס',
    };
  }

  // 2. Brand new player checks
  if (room.phase !== 'lobby' && !input.allowLateJoin) {
    return {
      status: 'rejected',
      reason: 'GAME_STARTED',
      message: 'המשחק כבר התחיל',
    };
  }

  if (room.players.length >= room.maxPlayers) {
    return {
      status: 'rejected',
      reason: 'ROOM_FULL',
      message: 'החדר מלא',
    };
  }

  const newPlayer: HostPlayer = {
    id: `p_${createRandomToken(10)}`,
    name: cleanName,
    color: pickPlayerColor(room.players, input.preferredColor),
    avatar: pickPlayerAvatar(room.players, input.preferredAvatar),
    connected: true,
    joinedAt: now,
    secret: createRandomToken(28),
    sessionId: input.sessionId,
    lastSeenAt: now,
  };

  return {
    status: 'accepted',
    room: {
      ...room,
      players: [...room.players, newPlayer],
    },
    player: newPlayer,
    reconnected: false,
  };
}

export function approveTakeoverRequest(
  room: HostRoomState,
  requestId: string,
  now: number = Date.now(),
): {
  room: HostRoomState;
  player?: HostPlayer;
  request?: PendingTakeoverRequest;
  replacedSessionId?: string;
} {
  const request = room.pendingTakeovers.find((r) => r.id === requestId);
  if (!request) {
    return { room };
  }

  const target = room.players.find((p) => p.id === request.playerId);
  if (!target) {
    return {
      room: {
        ...room,
        pendingTakeovers: room.pendingTakeovers.filter((r) => r.id !== requestId),
      },
    };
  }

  const replacedSessionId = target.sessionId !== request.sessionId ? target.sessionId : undefined;

  const updatedPlayer: HostPlayer = {
    ...target,
    sessionId: request.sessionId,
    connected: true,
    lastSeenAt: now,
  };

  return {
    room: {
      ...room,
      players: room.players.map((p) => (p.id === target.id ? updatedPlayer : p)),
      pendingTakeovers: room.pendingTakeovers.filter((r) => r.playerId !== target.id),
    },
    player: updatedPlayer,
    request,
    replacedSessionId,
  };
}

export function rejectTakeoverRequest(
  room: HostRoomState,
  requestId: string,
): { room: HostRoomState; request?: PendingTakeoverRequest } {
  const request = room.pendingTakeovers.find((r) => r.id === requestId);
  return {
    room: {
      ...room,
      pendingTakeovers: room.pendingTakeovers.filter((r) => r.id !== requestId),
    },
    request,
  };
}

export function setPlayerConnection(
  room: HostRoomState,
  playerId: string,
  connected: boolean,
  now: number = Date.now(),
): HostRoomState {
  let changed = false;
  const players = room.players.map((p) => {
    if (p.id !== playerId) return p;
    if (p.connected === connected && !connected) return p;
    changed = true;
    return {
      ...p,
      connected,
      lastSeenAt: connected ? now : p.lastSeenAt,
    };
  });

  if (!changed) return room;
  return { ...room, players };
}

export function removePlayer(room: HostRoomState, playerId: string): HostRoomState {
  const exists = room.players.some((p) => p.id === playerId);
  if (!exists) return room;
  return {
    ...room,
    players: room.players.filter((p) => p.id !== playerId),
    pendingTakeovers: room.pendingTakeovers.filter((r) => r.playerId !== playerId),
  };
}

/** Gone for good, or (`false`) back after all. */
export function markLeft(room: HostRoomState, playerId: string, left: boolean): HostRoomState {
  const p = room.players.find((x) => x.id === playerId);
  if (!p || !!p.left === left) return room;
  const { left: _was, ...rest } = p;
  const next: HostPlayer = left ? { ...rest, connected: false, left } : rest;
  return { ...room, players: room.players.map((x) => (x.id === playerId ? next : x)) };
}

export function canStartGame(room: HostRoomState): boolean {
  return room.phase === 'lobby' && room.players.length >= room.minPlayers;
}

export function setRoomPhase(room: HostRoomState, phase: RoomPhase): HostRoomState {
  if (room.phase === phase) return room;
  return { ...room, phase };
}

/** The one person whose phone may drive the TV (null: nobody). Never a bot. */
export function setManager(room: HostRoomState, playerId: string | null): HostRoomState {
  if (playerId && !room.players.some((p) => p.id === playerId && !p.isBot)) return room;
  return {
    ...room,
    players: room.players.map((p) =>
      !!p.isManager === (p.id === playerId) ? p : { ...p, isManager: p.id === playerId },
    ),
  };
}

export function toPublicRoomState(room: HostRoomState): PublicRoomState {
  return {
    code: room.code,
    phase: room.phase,
    createdAt: room.createdAt,
    minPlayers: room.minPlayers,
    maxPlayers: room.maxPlayers,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      avatar: p.avatar,
      connected: p.connected,
      joinedAt: p.joinedAt,
      ...(p.isBot ? { isBot: true } : {}),
      ...(p.isManager ? { isManager: true } : {}),
    })),
  };
}
