import { describe, expect, it } from 'vitest';
import { createRoomState, setManager, toPublicRoomState, type HostPlayer } from '@/lib/host';
import { nextBox, type Box } from './nav';
import { cleanOps } from './ops';

const box = (x: number, y: number, w = 100, h = 40): Box => ({
  left: x,
  top: y,
  right: x + w,
  bottom: y + h,
});

describe('the arrows', () => {
  // Two rows of three, and one wide button under them.
  const all = [
    box(0, 0),
    box(120, 0),
    box(240, 0),
    box(0, 60),
    box(120, 60),
    box(240, 60),
    box(60, 160, 220, 60),
  ];
  it('go along a row and a column', () => {
    expect(nextBox(all[0], all, 'right')).toBe(1);
    expect(nextBox(all[2], all, 'left')).toBe(1);
    expect(nextBox(all[1], all, 'down')).toBe(4);
    expect(nextBox(all[4], all, 'down')).toBe(6);
    expect(nextBox(all[6], all, 'up')).toBe(4);
  });
  it('stay when nothing is that way', () => {
    expect(nextBox(all[1], all, 'up')).toBe(-1);
    expect(nextBox(all[0], all, 'left')).toBe(-1);
  });
  it('reach every button from every button', () => {
    for (let s = 0; s < all.length; s++) {
      const seen = new Set([s]);
      const todo = [s];
      while (todo.length) {
        const at = todo.pop()!;
        for (const d of ['up', 'down', 'left', 'right'] as const) {
          const n = nextBox(all[at], all, d);
          if (n >= 0 && !seen.has(n)) {
            seen.add(n);
            todo.push(n);
          }
        }
      }
      expect(seen.size).toBe(all.length);
    }
  });
});

describe('what a phone sends', () => {
  it('only real ops get in', () => {
    expect(
      cleanOps([['go', 'up'], ['go', 'x'], ['ok'], 'ok', ['eval', 'x'], ['move', 5, 'a']]),
    ).toEqual([['go', 'up'], ['ok']]);
    expect(cleanOps([['move', 9e9, -3]])).toEqual([['move', 1000, -3]]);
    expect(cleanOps({})).toEqual([]);
    expect(cleanOps(Array(500).fill(['ok']))).toHaveLength(20);
  });
});

describe('the manager', () => {
  const player = (id: string, isBot = false): HostPlayer => ({
    id,
    name: id,
    color: '#fff',
    avatar: '🦊',
    connected: true,
    joinedAt: 0,
    secret: `s-${id}`,
    sessionId: id,
    lastSeenAt: 0,
    ...(isBot ? { isBot } : {}),
  });
  const room = {
    ...createRoomState('ABC234'),
    players: [player('a'), player('b'), player('c', true)],
  };
  const managers = (r: typeof room) =>
    toPublicRoomState(r)
      .players.filter((p) => p.isManager)
      .map((p) => p.id);
  it('is one person, never a bot, and can be taken back', () => {
    const one = setManager(room, 'a');
    expect(managers(one)).toEqual(['a']);
    expect(managers(setManager(one, 'b'))).toEqual(['b']);
    expect(setManager(one, 'c')).toBe(one);
    expect(managers(setManager(one, null))).toEqual([]);
  });
});
