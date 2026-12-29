import { describe, expect, it } from 'vitest';
import {
  addOrReconnectPlayer,
  colorOwner,
  approveTakeoverRequest,
  canStartGame,
  createRoomState,
  generateRoomCode,
  isRoomCodeSafe,
  markLeft,
  normalizeRoomCodeInput,
  PLAYER_AVATARS,
  PLAYER_COLORS,
  rejectTakeoverRequest,
  removePlayer,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  setPlayerConnection,
  setRoomPhase,
  toPublicRoomState,
  updatePlayerProfile,
  validatePlayerName,
  HostRoomState,
} from './room';

describe('Room Code Generation (M1.3)', () => {
  it('generates 6-character codes excluding ambiguous 0/1/O/I/L/Q/U', () => {
    const forbidden = ['0', '1', 'O', 'I', 'L', 'Q', 'U'];
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const ch of code) {
        expect(ROOM_CODE_ALPHABET).toContain(ch);
        expect(forbidden).not.toContain(ch);
      }
      expect(isRoomCodeSafe(code)).toBe(true);
    }
  });

  it('blocks inappropriate sequences and excessive repeats', () => {
    expect(isRoomCodeSafe('FUCK23')).toBe(false);
    expect(isRoomCodeSafe('SHIT99')).toBe(false);
    expect(isRoomCodeSafe('AAAA23')).toBe(false);
    expect(isRoomCodeSafe('AB23CD')).toBe(true);
  });

  it('normalizes typed room codes safely', () => {
    expect(normalizeRoomCodeInput('ab-23 cd01')).toBe('AB23CD');
    expect(normalizeRoomCodeInput('abcdefgh')).toBe('ABCDEF');
  });
});

describe('Player Name Validation (M1.3 / M3.2)', () => {
  it('accepts Hebrew, English, numbers, and emojis up to 12 chars', () => {
    expect(validatePlayerName('  דני  ')).toEqual({ valid: true, sanitized: 'דני' });
    expect(validatePlayerName('Alex 99')).toEqual({ valid: true, sanitized: 'Alex 99' });
    expect(validatePlayerName('נועה 🔥')).toEqual({ valid: true, sanitized: 'נועה 🔥' });
  });

  it('strips dangerous characters and rejects empty or overly long names', () => {
    expect(validatePlayerName('<script>')).toEqual({ valid: true, sanitized: 'script' });
    expect(validatePlayerName('   ')).toMatchObject({ valid: false });
    expect(validatePlayerName('אבגדהוזחטיכלמ')).toMatchObject({ valid: false });
  });
});

describe('Room State & Player Management (M1.3 / M4.3)', () => {
  it('adds players with distinct colors and avatars', () => {
    let room = createRoomState('AB23CD', { minPlayers: 2, maxPlayers: 4 });
    const res1 = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-1',
      handshakeId: 'h-1',
    });
    expect(res1.status).toBe('accepted');
    if (res1.status !== 'accepted') throw new Error('Expected accepted');
    room = res1.room;

    const res2 = addOrReconnectPlayer(room, {
      name: 'נועה',
      sessionId: 'sess-2',
      handshakeId: 'h-2',
    });
    expect(res2.status).toBe('accepted');
    if (res2.status !== 'accepted') throw new Error('Expected accepted');
    room = res2.room;

    expect(room.players).toHaveLength(2);
    expect(room.players[0].color).toBe(PLAYER_COLORS[0]);
    expect(room.players[1].color).toBe(PLAYER_COLORS[1]);
    expect(room.players[0].avatar).toBe(PLAYER_AVATARS[0]);
    expect(room.players[1].avatar).toBe(PLAYER_AVATARS[1]);
    expect(canStartGame(room)).toBe(true);
  });

  it('rejects duplicate names with wrong token and allows valid token reconnection', () => {
    let room = createRoomState('AB23CD');
    const first = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-1',
      handshakeId: 'h-1',
    });
    if (first.status !== 'accepted') throw new Error('Expected accepted');
    room = first.room;

    // Mark disconnected
    room = setPlayerConnection(room, first.player.id, false);
    expect(room.players[0].connected).toBe(false);

    // Wrong token -> rejected
    const wrong = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-2',
      handshakeId: 'h-2',
      token: 'wrong-secret',
    });
    expect(wrong).toEqual({
      status: 'rejected',
      reason: 'INVALID_TOKEN',
      message: 'שם תפוס',
    });

    // Valid token -> reconnected and replaces old session
    const valid = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-2',
      handshakeId: 'h-2',
      playerId: first.player.id,
      token: first.player.secret,
    });
    expect(valid.status).toBe('accepted');
    if (valid.status !== 'accepted') throw new Error('Expected accepted');
    expect(valid.reconnected).toBe(true);
    expect(valid.replacedSessionId).toBe('sess-1');
    expect(valid.room.players[0].connected).toBe(true);
    expect(valid.room.players[0].sessionId).toBe('sess-2');
  });

  it('handles duplicate name without token via host approval or rejection (M4.3)', () => {
    let room = createRoomState('AB23CD');
    const first = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-1',
      handshakeId: 'h-1',
    });
    if (first.status !== 'accepted') throw new Error('Expected accepted');
    room = first.room;

    // Immediate reject mode
    const directReject = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-2',
      handshakeId: 'h-2',
      allowTakeoverPrompt: false,
    });
    expect(directReject).toEqual({
      status: 'rejected',
      reason: 'NAME_TAKEN',
      message: 'שם תפוס',
    });

    // Pending approval mode
    const pending = addOrReconnectPlayer(room, {
      name: 'דני',
      sessionId: 'sess-2',
      handshakeId: 'h-2',
    });
    expect(pending.status).toBe('pending_approval');
    if (pending.status !== 'pending_approval') throw new Error('Expected pending_approval');
    room = pending.room;
    expect(room.pendingTakeovers).toHaveLength(1);

    // Reject takeover
    const rejected = rejectTakeoverRequest(room, pending.request.id);
    expect(rejected.room.pendingTakeovers).toHaveLength(0);

    // Ask again and approve takeover
    const pending2 = addOrReconnectPlayer(rejected.room, {
      name: 'דני',
      sessionId: 'sess-3',
      handshakeId: 'h-3',
    });
    if (pending2.status !== 'pending_approval') throw new Error('Expected pending_approval');
    const approved = approveTakeoverRequest(pending2.room, pending2.request.id);
    expect(approved.player?.sessionId).toBe('sess-3');
    expect(approved.replacedSessionId).toBe('sess-1');
  });

  it('enforces room capacity, started phase, manual removal, and public projection', () => {
    let room = createRoomState('AB23CD', { minPlayers: 1, maxPlayers: 2 });
    const p1 = addOrReconnectPlayer(room, {
      name: 'שחקן 1',
      sessionId: 's1',
      handshakeId: 'h1',
    });
    if (p1.status !== 'accepted') throw new Error('Expected p1');
    room = p1.room;

    const p2 = addOrReconnectPlayer(room, {
      name: 'שחקן 2',
      sessionId: 's2',
      handshakeId: 'h2',
    });
    if (p2.status !== 'accepted') throw new Error('Expected p2');
    room = p2.room;

    // Room full
    const p3 = addOrReconnectPlayer(room, {
      name: 'שחקן 3',
      sessionId: 's3',
      handshakeId: 'h3',
    });
    expect(p3).toEqual({
      status: 'rejected',
      reason: 'ROOM_FULL',
      message: 'החדר מלא',
    });

    // Public projection hides secrets
    const pub = toPublicRoomState(room);
    expect(pub.players[0]).not.toHaveProperty('secret');
    expect(pub.players[0]).not.toHaveProperty('sessionId');

    // Manual removal
    room = removePlayer(room, p1.player.id);
    expect(room.players).toHaveLength(1);

    // Game started blocks new joins
    room = setRoomPhase(room, 'playing');
    const p4 = addOrReconnectPlayer(room, {
      name: 'שחקן 4',
      sessionId: 's4',
      handshakeId: 'h4',
    });
    expect(p4).toEqual({
      status: 'rejected',
      reason: 'GAME_STARTED',
      message: 'המשחק כבר התחיל',
    });

    // ...unless the evening still accepts late joiners (they wait for the next game).
    const late = addOrReconnectPlayer(room, {
      name: 'שחקן 5',
      sessionId: 's5',
      handshakeId: 'h5',
      allowLateJoin: true,
    });
    expect(late.status).toBe('accepted');
  });
});

describe('player profile (avatar + color)', () => {
  const join = (room: HostRoomState, name: string, extra: Record<string, string> = {}) => {
    const out = addOrReconnectPlayer(room, {
      name,
      sessionId: `s-${name}`,
      handshakeId: `h-${name}`,
      preferredAvatar: extra.avatar,
      preferredColor: extra.color,
    });
    if (out.status !== 'accepted') throw new Error('not accepted');
    return out.room;
  };

  it('accepts a built character and snaps a color to the palette on join', () => {
    const room = join(createRoomState('ABCDEF'), 'דנה', { avatar: 'c:1-2-3-4', color: '#00D26A' });
    expect(room.players[0].avatar).toBe('c:1-2-3-4');
    expect(room.players[0].color).toBe('#00D26A');
  });

  it('ignores an unknown avatar and nudges a taken color', () => {
    let room = join(createRoomState('ABCDEF'), 'דנה', { color: '#FF2E93' });
    room = join(room, 'רוני', { avatar: 'not-an-avatar', color: '#FF2E94' });
    expect(PLAYER_AVATARS as readonly string[]).toContain(room.players[1].avatar);
    expect(room.players[1].color).not.toBe('#FF2E94');
  });

  it('updates the look of a player and keeps others intact', () => {
    let room = join(createRoomState('ABCDEF'), 'דנה');
    room = join(room, 'רוני');
    const id = room.players[1].id;
    const next = updatePlayerProfile(room, id, { avatar: '🍕', color: '#39FF14' });
    expect(next.players[1].avatar).toBe('🍕');
    expect(next.players[0]).toEqual(room.players[0]);
    // Taking the other player's avatar is refused (falls back to a free one).
    const clash = updatePlayerProfile(next, id, { avatar: room.players[0].avatar });
    expect(clash.players[1].avatar).not.toBe(room.players[0].avatar);
    expect(updatePlayerProfile(next, 'nobody', { avatar: '🍕' })).toBe(next);
    expect(updatePlayerProfile(next, id, { avatar: 'bad' })).toBe(next);
  });
});

describe('stage 4.5: joining never throws a phone out, one color per player', () => {
  const base = { handshakeId: 'h' };
  const accept = (room: HostRoomState, input: Parameters<typeof addOrReconnectPlayer>[1]) => {
    const out = addOrReconnectPlayer(room, input);
    if (out.status !== 'accepted') throw new Error(`not accepted: ${out.status}`);
    return out;
  };

  it('a repeated join request from the same phone (no token yet) is the same player', () => {
    const first = accept(createRoomState('ABCDEF'), { ...base, name: 'דנה', sessionId: 's1' });
    // The answer got lost on a slow network: the phone asks again, same session.
    const again = accept(first.room, { ...base, name: 'דנה', sessionId: 's1' });
    expect(again.player.id).toBe(first.player.id);
    expect(again.room.players).toHaveLength(1);
    expect(again.replacedSessionId).toBeUndefined();
    expect(again.room.pendingTakeovers).toHaveLength(0);
  });

  it('a valid token always returns its player, whatever name or id comes with it', () => {
    const first = accept(createRoomState('ABCDEF'), { ...base, name: 'דנה', sessionId: 's1' });
    const back = accept(first.room, {
      ...base,
      name: 'דנה2',
      sessionId: 's2',
      token: first.player.secret,
    });
    expect(back.player.id).toBe(first.player.id);
    expect(back.player.name).toBe('דנה');
    expect(back.replacedSessionId).toBe('s1');
  });

  it('a quick reconnect after a disconnect keeps the player, color and name', () => {
    const first = accept(createRoomState('ABCDEF'), { ...base, name: 'דנה', sessionId: 's1' });
    const offline = setPlayerConnection(first.room, first.player.id, false);
    const back = accept(offline, {
      ...base,
      name: 'דנה',
      sessionId: 's1',
      playerId: first.player.id,
      token: first.player.secret,
    });
    expect(back.player.connected).toBe(true);
    expect(back.player.color).toBe(first.player.color);
  });

  it('12 players get 12 different palette colors, even when all ask for the same one', () => {
    let room = createRoomState('ABCDEF');
    for (let i = 0; i < 12; i++)
      room = accept(room, {
        ...base,
        name: `שחקן${i}`,
        sessionId: `s${i}`,
        preferredColor: '#FF3B3B',
      }).room;
    const colors = room.players.map((p) => p.color);
    expect(new Set(colors).size).toBe(12);
    expect(colors.every((c) => PLAYER_COLORS.includes(c))).toBe(true);
    expect(colors[0]).toBe('#FF3B3B');
  });

  it('two players picking the same color at once: the first keeps it, the second is refused', () => {
    let room = accept(createRoomState('ABCDEF'), { ...base, name: 'א', sessionId: 'a' }).room;
    room = accept(room, { ...base, name: 'ב', sessionId: 'b' }).room;
    const [a, b] = room.players;
    const target = PLAYER_COLORS[5];
    room = updatePlayerProfile(room, a.id, { color: target });
    expect(colorOwner(room, b.id, target)?.id).toBe(a.id);
    const refused = updatePlayerProfile(room, b.id, { color: target });
    expect(refused.players[1].color).toBe(b.color);
    expect(colorOwner(room, a.id, target)).toBeNull();
  });
});

describe('leaving the room in the middle of a game', () => {
  it('is remembered, public nowhere, and undone when they come back', () => {
    const joined = addOrReconnectPlayer(createRoomState('ABCDEF'), {
      name: 'נועה',
      sessionId: 's',
      handshakeId: 'h',
    });
    if (joined.status !== 'accepted') throw new Error('not in');
    const { id } = joined.player;
    const gone = markLeft(joined.room, id, true);
    expect(gone.players[0]).toMatchObject({ left: true, connected: false });
    expect(markLeft(gone, id, true)).toBe(gone);
    expect('left' in toPublicRoomState(gone).players[0]).toBe(false);
    expect('left' in markLeft(gone, id, false).players[0]).toBe(false);
    expect(removePlayer(gone, id).players).toEqual([]);
  });
});
