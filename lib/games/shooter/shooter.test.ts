import { describe, expect, it } from 'vitest';
import { SHOOTER_HP, SHOOTER_TEAM, SHOOTER_TEAM_POINTS } from '@/lib/economy/config';
import { HOST_ID } from '@/lib/games/clue/module';
import { circleRect, dist2, type RtInput, STEP_MS } from '@/lib/minigames/core';
import { seededRng } from '@/lib/random';
import {
  heartsOf,
  newShooterWorld,
  PLAYER_R,
  setMode,
  setRoof,
  type ShooterWorld,
  startShooterWorld,
  stepRoof,
} from './engine';
import { SHOOTER_MAPS, shooterArena, shooterMap, wayTo } from './map';
import { shooterModule as M, type ShooterState } from './module';

const T = 1_800_000_000_000;
const ctx = (now: number) => ({ now, rng: seededRng(5), isConnected: () => true });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const start = (n: number, more: { full?: boolean; duel?: boolean } = {}, seed = 1) =>
  M.start({ playerIds: ids(n), now: T, rng: seededRng(seed), finalGame: false, ...more });
type Pub = {
  teams?: Record<string, 'red' | 'blue'>;
  fight: string;
  picked: boolean;
  board: Array<{ id: string; score: number }>;
};
const pub = (s: ShooterState) => M.publicView(s, T) as unknown as Pub;

describe('the roofs', () => {
  for (const id of SHOOTER_MAPS)
    for (const n of [2, 8]) {
      const arena = shooterArena(n);
      const m = shooterMap(arena, id);
      it(`${id} for ${n}: fair, open in the middle and at every spawn, and all of it can be reached`, () => {
        expect(m.cover.length).toBeGreaterThanOrEqual(10);
        for (const c of m.cover) {
          // Inside the roof, and the same turned around the centre.
          expect(c.x).toBeGreaterThan(0);
          expect(c.y).toBeGreaterThan(0);
          expect(c.x + c.w).toBeLessThan(m.w);
          expect(c.y + c.h).toBeLessThan(m.h);
          expect(
            m.cover.some(
              (d) =>
                d.kind === c.kind &&
                d.x === m.w - c.x - c.w &&
                d.y === m.h - c.y - c.h &&
                d.w === c.w,
            ),
          ).toBe(true);
          expect(circleRect(m.center.x, m.center.y, 90, c)).toBe(false);
        }
        // No slits: two covers touch, or somebody can walk between them.
        m.cover.forEach((a, i) =>
          m.cover.slice(i + 1).forEach((b) => {
            const dx = Math.max(a.x - b.x - b.w, b.x - a.x - a.w, 0);
            const dy = Math.max(a.y - b.y - b.h, b.y - a.y - a.h, 0);
            expect(Math.hypot(dx, dy)).toBeGreaterThan(PLAYER_R * 2 + 4);
          }),
        );
        const spots = [...m.spawns, ...m.teamSpawns.red, ...m.teamSpawns.blue, ...m.waypoints];
        expect(m.waypoints.length).toBeGreaterThanOrEqual(12);
        for (const s of spots) {
          expect(m.cover.some((c) => circleRect(s.x, s.y, PLAYER_R + 8, c))).toBe(false);
          // A walk to the middle, step by step, arrives.
          let at = { x: s.x, y: s.y };
          for (let k = 0; k < 400 && dist2(at.x, at.y, m.center.x, m.center.y) > 900; k++) {
            const to = wayTo(m, at, m.center);
            const d = Math.hypot(to.x - at.x, to.y - at.y) || 1;
            const go = Math.min(d, 12);
            at = { x: at.x + ((to.x - at.x) / d) * go, y: at.y + ((to.y - at.y) / d) * go };
          }
          expect(dist2(at.x, at.y, m.center.x, m.center.y)).toBeLessThanOrEqual(900);
        }
      });
    }

  it('a surprise is any of them, a picked one stays', () => {
    const seen = new Set<string>();
    for (let s = 1; s < 60; s++) seen.add(start(3, {}, s).world.map!);
    expect([...seen].sort()).toEqual([...SHOOTER_MAPS].sort());
    let g = start(3);
    g = M.onAction(g, HOST_ID, { type: 'roof', roof: 'neon' }, ctx(T));
    expect(g.world.map).toBe('neon');
    expect(startShooterWorld(g.world, T).map).toBe('neon');
    expect(() => M.onAction(g, 'p0', { type: 'roof', roof: 'snow' }, ctx(T))).toThrow();
    expect(() => M.onAction(g, HOST_ID, { type: 'roof', roof: 'moon' }, ctx(T))).toThrow();
  });
});

describe('picking the fight', () => {
  it('four or more: the TV picks, and the start waits for it; fewer: no teams', () => {
    let s = start(4);
    expect(pub(s).picked).toBe(false);
    for (const id of ids(4)) s = M.onAction(s, id, { type: 'ready' }, ctx(T));
    expect(M.onTick(s, ctx(T + 100)).phase).toBe('ready');
    expect(() => M.onAction(s, 'p0', { type: 'mode', mode: 'teams' }, ctx(T))).toThrow();
    const teams = M.onAction(s, HOST_ID, { type: 'mode', mode: 'teams' }, ctx(T));
    expect(pub(teams).fight).toBe('teams');
    expect(Object.values(pub(teams).teams!).filter((t) => t === 'red')).toHaveLength(2);
    expect(M.onTick(teams, ctx(T + 100)).phase).toBe('countdown');
    const solo = M.onAction(teams, HOST_ID, { type: 'mode', mode: 'solo' }, ctx(T));
    expect(pub(solo).teams).toBeUndefined();
    expect(solo.world.players.p0.team).toBeUndefined();
    // Nobody picked until the time ran out: everybody for themselves.
    expect(M.onTick(s, ctx(s.readyUntil)).world.mode).toBe('solo');

    const three = start(3);
    expect(pub(three).picked).toBe(true);
    expect(() => M.onAction(three, HOST_ID, { type: 'mode', mode: 'teams' }, ctx(T))).toThrow();
  });

  it('a full evening picks by itself, both kinds; a duel is never in teams', () => {
    const kinds = new Set<string>();
    for (let s = 1; s < 40; s++) {
      const g = start(5, { full: true }, s);
      expect(pub(g).picked).toBe(true);
      kinds.add(g.world.mode!);
      expect(start(2, { full: true, duel: true }, s).world.mode).toBe('solo');
    }
    expect(kinds).toEqual(new Set(['solo', 'teams']));
  });

  it('people move between the teams, and unfair ones are evened out', () => {
    let s = M.onAction(start(6), HOST_ID, { type: 'mode', mode: 'teams' }, ctx(T));
    for (const id of ids(6)) s = M.onAction(s, id, { type: 'team', team: 'red' }, ctx(T));
    expect(M.onTick(s, ctx(T + 50)).phase).toBe('ready');
    s = M.onTick(s, ctx(s.readyUntil));
    expect(s.phase).toBe('countdown');
    const red = Object.values(s.world.players).filter((p) => p.team === 'red');
    expect(red).toHaveLength(3);
    for (const p of red) expect(p.x).toBeLessThan(200);
  });
});

/** A fight in teams, everybody placed and nobody moving: red is p0, p1 and blue p2, p3. */
function fight(): ShooterWorld {
  let w = newShooterWorld(ids(4), T, 3);
  w = setRoof(setMode(w, 'teams', T), 'sunset', T);
  const side = { p0: 'red', p1: 'red', p2: 'blue', p3: 'blue' } as const;
  for (const [id, team] of Object.entries(side)) w.players[id] = { ...w.players[id], team };
  w = startShooterWorld(w, T);
  const spot = { p0: [300, 500], p1: [400, 500], p2: [500, 500], p3: [1500, 800] } as const;
  for (const [id, [x, y]] of Object.entries(spot))
    w.players[id] = { ...w.players[id], x, y, dir: 0 };
  return w;
}
const input = (at: number, more: Partial<RtInput>) =>
  ({ seq: at, x: 0, y: 0, b: 0, at, ...more }) as RtInput;

describe('in teams', () => {
  it('ten hearts, no coming back, bullets go through friends, and the last team standing takes the round', () => {
    let w = fight();
    expect(w.players.p0.hp).toBe(10);
    let at = T;
    const run = (until: () => boolean, max = 4000) => {
      for (let i = 0; i < max && !until(); i++) {
        at += STEP_MS;
        w = stepRoof(w, { p0: input(at, { b: 1, f: 1, ax: 1, ay: 0 }) }, at, T);
      }
    };
    run(() => !w.players.p2.alive);
    expect(w.players.p2.alive).toBe(false);
    expect(w.players.p1.hp).toBe(10);
    expect(w.players.p0.hits).toBe(10);
    expect(w.players.p2.respawnAt).toBeNull();
    // Only one of the two is down: the round goes on, and nobody comes back.
    for (let i = 0; i < 150; i++) stepOnce();
    function stepOnce() {
      at += STEP_MS;
      w = stepRoof(w, {}, at, T);
    }
    expect(w.players.p2.alive).toBe(false);
    expect(w.moment).toBe('fight');
    w.players.p3 = { ...w.players.p3, hp: 1, x: 500, y: 500 };
    run(() => w.moment !== 'fight');
    expect(w).toMatchObject({ moment: 'table', roundWon: 'red', score: { red: 1, blue: 0 } });
    expect(w.winner).toBeNull();
    // The next round: everybody is back with all their hearts, after a countdown.
    while (w.moment === 'table') stepOnce();
    expect(w).toMatchObject({ round: 2, moment: 'countdown' });
    for (const p of Object.values(w.players)) expect(p).toMatchObject({ alive: true, hp: 10 });
    const f = w.players.p0.fDone + 5;
    while (w.moment === 'countdown') {
      at += STEP_MS;
      w = stepRoof(w, { p0: input(at, { f }) }, at, T);
    }
    // Presses during the countdown are not shots later.
    at += STEP_MS;
    w = stepRoof(w, { p0: input(at, { f }) }, at, T);
    expect(w.bullets).toHaveLength(0);
  });

  it('three rounds win: there is no fourth', () => {
    let w: ShooterWorld = { ...fight(), score: { red: 2, blue: 0 }, round: 3 };
    for (const id of ['p2', 'p3']) w.players[id] = { ...w.players[id], alive: false, hp: 0 };
    let at = T + STEP_MS;
    w = stepRoof(w, {}, at, T);
    expect(w).toMatchObject({ winner: 'red', score: { red: 3, blue: 0 }, moment: 'table' });
    while (!w.done) {
      at += STEP_MS;
      w = stepRoof(w, {}, at, T);
    }
    expect(w.round).toBe(3);
  });

  it('a round nobody ends is ended by the storm, and both down together still has a winner', () => {
    let w = fight();
    w.players.p0 = { ...w.players.p0, hits: 3 };
    let at = T;
    while (w.moment === 'fight' && at < T + 400_000) {
      at += STEP_MS;
      w = stepRoof(w, {}, at, T);
    }
    expect((at - T) / 1000).toBeLessThan(
      SHOOTER_TEAM.stormAfter + SHOOTER_TEAM.stormEvery * SHOOTER_TEAM.hearts + 1,
    );
    expect(w.roundWon).toBe('red');
  });

  it('the short team has more hearts', () => {
    const w = setMode(newShooterWorld(ids(5), T, 3), 'teams', T);
    const count = (t: string) => Object.values(w.players).filter((p) => p.team === t).length;
    const short = count('red') < count('blue') ? 'red' : 'blue';
    const big = short === 'red' ? 'blue' : 'red';
    expect(heartsOf(w, big)).toBe(10);
    expect(heartsOf(w, short)).toBeGreaterThan(10);
    for (const p of Object.values(startShooterWorld(w, T).players))
      expect(p.hp).toBe(heartsOf(w, p.team!));
  });

  it('the winners get most of the prize, and everybody gets something', () => {
    const s = start(4);
    const w: ShooterWorld = { ...fight(), score: { red: 3, blue: 1 }, winner: 'red', done: true };
    w.players.p2 = { ...w.players.p2, kills: 2 };
    const out = M.outcome({ ...s, phase: 'over', world: w });
    const P = SHOOTER_TEAM_POINTS;
    expect(out).toMatchObject({
      split: 'side',
      share: 1,
      scores: { p0: P.win + 3 * P.round, p2: P.round + 2 * P.ko, p3: P.round },
    });
    // Everybody for themselves stays as it was.
    const solo = M.outcome({ ...s, phase: 'over', world: newShooterWorld(ids(4), T, 3) });
    expect('split' in solo).toBe(false);
  });

  it('somebody taken out: the game goes on, and a team left empty ends it', () => {
    let s = M.onAction(start(4), HOST_ID, { type: 'mode', mode: 'teams' }, ctx(T));
    s = M.onTick(s, ctx(s.readyUntil));
    s = M.onTick(s, ctx(s.countdownEnds + 40));
    expect(s.phase).toBe('play');
    const red = ids(4).filter((id) => s.world.players[id].team === 'red');
    s = M.leave!(s, red[0], ctx(s.startedAt + 100));
    expect(s.phase).toBe('play');
    s = M.leave!(s, red[1], ctx(s.startedAt + 200));
    expect(s.phase).toBe('over');
  });

  it('an old backup without any of this still plays', () => {
    const w = newShooterWorld(ids(3), T, 3);
    for (const k of ['map', 'maps', 'roof', 'mode', 'picked', 'round'] as const) delete w[k];
    const n = stepRoof(w, {}, T + STEP_MS, T);
    expect(n.players.p0.hp).toBe(SHOOTER_HP);
    expect(M.publicView({ ...start(3), world: n }, T)).toMatchObject({ fight: 'solo' });
  });
});
