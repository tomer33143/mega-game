import { describe, expect, it } from 'vitest';
import {
  HEX_CRACK_TICKS,
  HEX_JUMP,
  HEX_LAYERS,
  HEX_ROUNDS,
  HEX_RUSH,
  HEX_SIZE,
  HEX_SPEED,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import { driveBotsOnly } from '@/lib/bots/drive';
import { type RtInput, STEP_MS } from '@/lib/minigames/core';
import {
  floorOf,
  hexPoints,
  HexPlayer,
  HexWorld,
  newHexWorld,
  startHexWorld,
  stepHex,
} from './engine';
import { hexModule } from './module';
import { HEX_SHAPES, HEX_WIDTH, hexFloor, ringsFor, tileAt } from './tiles';

const T0 = 1_700_000_000_000;
const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const open = (n = 3) => startHexWorld(newHexWorld(names(n), T0, 4), T0);
const put = (w: HexWorld, id: string, o: Partial<HexPlayer>): HexWorld => ({
  ...w,
  players: { ...w.players, [id]: { ...w.players[id], ...o } },
});
type Say = Partial<Pick<RtInput, 'x' | 'y' | 'f' | 'u'>>;
function run(w: HexWorld, at: number, ticks: number, say: Record<string, Say> = {}) {
  for (let i = 0; i < ticks; i++) {
    at += STEP_MS;
    const inputs = Object.fromEntries(
      Object.keys(w.players).map((id) => [
        id,
        { seq: 1, x: 0, y: 0, b: 0, f: 0, u: 0, ...say[id], at } as RtInput,
      ]),
    );
    w = stepHex(w, inputs, at, T0);
  }
  return [w, at] as const;
}
const middle = (w: HexWorld) => tileAt(floorOf(w), 0, 0);

describe('the floor', () => {
  it('every shape is one piece, and every tile finds itself', () => {
    for (const shape of HEX_SHAPES)
      for (const n of [2, 5, 8, 12]) {
        const f = hexFloor(shape, ringsFor(n));
        f.tiles.forEach((t, i) => {
          expect(tileAt(f, t.x, t.y)).toBe(i);
          expect(tileAt(f, t.x + HEX_WIDTH * 0.45, t.y)).toBe(i);
          expect(tileAt(f, t.x, t.y - HEX_SIZE * 0.9)).toBe(i);
        });
        const seen = new Set([0]);
        const queue = [0];
        while (queue.length)
          for (const k of f.near[queue.pop()!])
            if (!seen.has(k)) {
              seen.add(k);
              queue.push(k);
            }
        expect(seen.size).toBe(f.tiles.length);
        // Room for everybody to start on a tile of their own.
        expect(f.tiles.length).toBeGreaterThan(n * 6);
      }
  });
});

describe('breaking', () => {
  it('a layer goes 1 to 2 seconds after a foot, even when the foot is gone', () => {
    expect(HEX_CRACK_TICKS / MINI_TICK_HZ).toBeGreaterThanOrEqual(1);
    expect(HEX_CRACK_TICKS / MINI_TICK_HZ).toBeLessThanOrEqual(2);
    let w = put(open(), 'p0', { x: 0, y: 0 });
    let at = T0;
    const m = middle(w);
    [w, at] = run(w, at, 1);
    expect(w.crack[m]).toBeGreaterThan(0);
    w = put(w, 'p0', { x: HEX_WIDTH * 2, y: 0 });
    [w, at] = run(w, at, HEX_CRACK_TICKS - 1);
    expect(w.layers[m]).toBe(HEX_LAYERS);
    [w, at] = run(w, at, 2);
    expect(w.layers[m]).toBe(HEX_LAYERS - 1);
    expect(w.crack[m]).toBe(0);
  });
  it('standing still, three layers and down', () => {
    let w = put(open(), 'p0', { x: 0, y: 0 });
    let at = T0;
    [w, at] = run(w, at, HEX_CRACK_TICKS * 3);
    expect(w.players.p0.alive).toBe(true);
    [w, at] = run(w, at, 20);
    expect(w.players.p0.alive).toBe(false);
    expect(w.players.p0.place).toBeGreaterThan(1);
    expect(w.events.map((e) => e.victim)).toContain('p0');
  });
});

describe('moving', () => {
  it('a jump clears one tile that is a hole', () => {
    expect((HEX_SPEED * HEX_JUMP.speed * HEX_JUMP.ticks) / MINI_TICK_HZ).toBeGreaterThan(HEX_WIDTH);
    let w = open();
    const f = floorOf(w);
    const hole = tileAt(f, HEX_WIDTH, 0);
    w = { ...w, layers: w.layers.map((l, i) => (i === hole ? 0 : l)) };
    // Standing in the middle of the tile, and running and jumping a little late.
    for (const x of [HEX_WIDTH * 0.2, HEX_WIDTH * 0.45]) {
      const [a] = run(put(w, 'p0', { x, y: 0 }), T0, HEX_JUMP.ticks + 3, { p0: { x: 1, f: 1 } });
      expect(a.players.p0.alive).toBe(true);
      expect(tileAt(f, a.players.p0.x, a.players.p0.y)).toBe(tileAt(f, HEX_WIDTH * 2, 0));
      expect(a.crack[hole]).toBe(0);
    }
    const [b] = run(put(w, 'p0', { x: 0, y: 0 }), T0, 30, { p0: { x: 1 } });
    expect(b.players.p0.alive).toBe(false);
  });
  it('a stick that is a little off bends round a hole instead of into it', () => {
    let w = open();
    const f = floorOf(w);
    const hole = tileAt(f, HEX_WIDTH, 0);
    w = { ...w, layers: w.layers.map((_, i) => (i === hole ? 0 : 99)) };
    for (const a of [-0.55, 0.55]) {
      const say = { p0: { x: Math.cos(a), y: Math.sin(a) } };
      const [b] = run(put(w, 'p0', { x: 0, y: 0 }), T0, 26, say);
      expect(b.players.p0.alive).toBe(true);
      expect(Math.hypot(b.players.p0.x, b.players.p0.y)).toBeGreaterThan(HEX_WIDTH);
    }
  });
  it('a jump that lands a little short is pulled onto the tile', () => {
    let w = open();
    const f = floorOf(w);
    const keep = tileAt(f, 0, 0);
    w = { ...w, layers: w.layers.map((_, i) => (i === keep ? 99 : 0)) };
    const [a] = run(put(w, 'p0', { x: HEX_WIDTH / 2 + 0.95, y: 0, air: 1 }), T0, 30);
    expect(a.players.p0.alive).toBe(true);
    const [b] = run(put(w, 'p0', { x: HEX_WIDTH / 2 + 1.5, y: 0, air: 1 }), T0, 30);
    expect(b.players.p0.alive).toBe(false);
  });
  it('nobody walks off the rim', () => {
    for (const a of [0, 0.7, 2, 3.3, 5]) {
      let w = put(open(), 'p0', { x: 0, y: 0 });
      let at = T0;
      w = { ...w, layers: w.layers.map(() => 99) };
      [w, at] = run(w, at, 150, { p0: { x: Math.cos(a), y: Math.sin(a) } });
      expect(w.players.p0.alive).toBe(true);
    }
  });
});

describe('pushing', () => {
  it('slides somebody a step, and a fall right after counts for the one who pushed', () => {
    let w = open(3);
    const f = floorOf(w);
    const hole = tileAt(f, HEX_WIDTH, 0);
    w = put(w, 'p0', { x: -HEX_WIDTH * 0.45, y: 0, dir: 0 });
    w = put(w, 'p1', { x: HEX_WIDTH * 0.2, y: 0 });
    w = put(w, 'p2', { x: 0, y: HEX_SIZE * 6 });
    const [a] = run(w, T0, 12, { p0: { u: 1 } });
    const went = a.players.p1.x - w.players.p1.x;
    expect(went).toBeGreaterThan(1.2);
    expect(went).toBeLessThan(HEX_WIDTH);
    expect(a.hits).toHaveLength(1);
    const [b] = run({ ...w, layers: w.layers.map((l, i) => (i === hole ? 0 : l)) }, T0, 40, {
      p0: { u: 1 },
    });
    expect(b.players.p1.alive).toBe(false);
    expect(b.players.p0.kos).toBe(1);
  });
  it('somebody in the air is not pushed', () => {
    let w = put(open(), 'p0', { x: -1, y: 0, dir: 0 });
    w = put(w, 'p1', { x: 1, y: 0, air: 12 });
    const [a] = run(w, T0, 5, { p0: { u: 1 } });
    expect(a.hits).toHaveLength(0);
  });
});

describe('a round and a game', () => {
  it('points: how many were outlasted, and one for a push', () => {
    expect(hexPoints(6, 1, 0)).toBe(5);
    expect(hexPoints(6, 6, 2)).toBe(2);
  });
  it('always ends, even when nobody moves off endless tiles', () => {
    let w = open(2);
    let at = T0;
    // Hopping between safe tiles for ever is not possible: the floor goes by itself.
    for (let i = 0; i < (HEX_RUSH.max + 12) * MINI_TICK_HZ && w.moment === 'fight'; i++) {
      w = { ...w, layers: w.tick < HEX_RUSH.max * MINI_TICK_HZ ? w.layers.map(() => 3) : w.layers };
      [w, at] = run(w, at, 1);
    }
    expect(w.moment).toBe('table');
  });
  it('shows no player more than the others: the view has no inputs', () => {
    const s = hexModule.start({
      playerIds: names(3),
      rng: () => 0.4,
      now: T0,
    } as unknown as Parameters<typeof hexModule.start>[0]);
    expect(JSON.stringify(hexModule.publicView(s, T0))).not.toMatch(/fDone|wantJump|lastPushBy/);
  });
  it('bots play all the rounds in under five minutes, and sharks beat easy ones', () => {
    let shark = 0;
    let easy = 0;
    for (const seed of [1, 2, 3]) {
      const r = driveBotsOnly('hexfall', 6, seed, {
        levels: ['shark', 'easy'],
        onStep(s) {
          const g = s.game as { done?: boolean; world?: HexWorld } | null;
          if (!g?.done || !g.world) return;
          expect(g.world.finished).toBe(HEX_ROUNDS);
        },
      });
      expect(r.stuck).toBe(false);
      expect(r.simMs).toBeLessThan(300_000);
      const pay = r.final.lastResult!.payouts;
      for (const [id, v] of Object.entries(pay))
        if (Number(id.split('_')[1]) % 2) shark += v;
        else easy += v;
    }
    expect(shark).toBeGreaterThan(easy);
  });
});
