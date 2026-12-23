import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { AIM_CLUE_SECONDS, AIM_GUESS_SECONDS } from '@/lib/economy/config';
import {
  createEvening,
  hostPickGame,
  hostStartGame,
  splitPrizeByRank,
  startEvening,
} from '@/lib/evening/evening';
import { GAME_CATALOG, unavailableReason, type GameId } from '@/lib/evening/games';
import { playEvening } from '@/lib/evening/simulate';
import type { PublicAimState } from '@/lib/protocol';
import { seededRng } from '@/lib/random';
import { HOST_ID } from '../roles/stage';
import type { GameModule } from '../types';
import { SPECTRA, validateSpectra } from './bank';
import {
  cellDistance,
  cellName,
  cellOf,
  colourCueModule,
  COLS,
  GRID,
  ROW_LETTERS,
  ROWS,
} from './colour';
import { AimError, AimState, cleanClue } from './round';
import { autoRounds, clueScore, cueScore, guessScore, waveTooEasy } from './score';
import { wavelengthModule } from './wavelength';
import { COLOUR_BANDS, WAVE_BANDS } from '@/lib/economy/config';

const T0 = 1_700_000_000_000;
const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
type Mod = GameModule<AimState, PublicAimState>;
const GAMES: Array<[string, Mod]> = [
  ['wavelength', wavelengthModule],
  ['colour_cue', colourCueModule],
];

describe('points', () => {
  it('אורך גל: the bands, on both sides of every edge', () => {
    const at = (d: number) => guessScore(d, WAVE_BANDS);
    expect([0, 4, 5, 10, 11, 18, 19, 28, 29, 100].map(at)).toEqual([
      10, 10, 7, 7, 4, 4, 2, 2, 0, 0,
    ]);
  });
  it('רמז הצבע: by squares', () => {
    expect([0, 1, 2, 3, 4, 20].map((d) => guessScore(d, COLOUR_BANDS))).toEqual([
      10, 7, 4, 2, 0, 0,
    ]);
  });
  it('the clue: nobody 0, everybody 0, best at all but one', () => {
    for (let n = 2; n <= 11; n++) {
      const all = Array.from({ length: n + 1 }, (_, hits) => clueScore(hits, n));
      expect(all[0]).toBe(0);
      expect(all[n]).toBe(0);
      expect(all[n - 1]).toBe(15);
      for (let h = 1; h < n; h++) expect(all[h]).toBeGreaterThan(all[h - 1]);
    }
    expect(clueScore(1, 1)).toBe(0);
    expect(clueScore(0, 0)).toBe(0);
  });
  it('too easy means everyone hit', () => {
    expect(waveTooEasy([10, 7, 7])).toBe(true);
    expect(waveTooEasy([10, 7, 4])).toBe(false);
    expect(waveTooEasy([])).toBe(false);
  });
  it('the colour clue only grows, up to 15 for everyone', () => {
    for (let n = 1; n <= 11; n++) {
      const all = Array.from({ length: n + 1 }, (_, h) => cueScore(h, n));
      expect(all[0]).toBe(0);
      expect(all[n]).toBe(15);
      expect([...all].sort((a, b) => a - b)).toEqual(all);
    }
    expect(cueScore(0, 0)).toBe(0);
  });
  it('rounds by the number of players', () => {
    expect([4, 5, 6, 7, 8, 9, 10, 12].map(autoRounds)).toEqual([3, 2, 2, 1, 1, 1, 1, 1]);
  });
});

describe('the prize by place', () => {
  const split = (scores: number[], total: number) =>
    Object.values(splitPrizeByRank(Object.fromEntries(scores.map((s, i) => [`p${i}`, s])), total));
  it('six players share 1200 in a straight line', () => {
    expect(split([60, 50, 40, 30, 20, 10], 1200)).toEqual([343, 286, 229, 171, 114, 57]);
  });
  it('a tie shares the average of its places', () => {
    const [a, b, c, d] = split([9, 5, 5, 1], 1000);
    expect([a, b, c, d]).toEqual([400, 250, 250, 100]);
    expect(split([0, 0, 0, 0], 800)).toEqual([200, 200, 200, 200]);
  });
  it('gives exactly the total', () => {
    const rng = seededRng(5);
    for (let i = 0; i < 500; i++) {
      const n = 1 + Math.floor(rng() * 12);
      const total = Math.floor(rng() * 3000);
      const out = split(
        Array.from({ length: n }, () => Math.floor(rng() * 6)),
        total,
      );
      expect(out.reduce((x, y) => x + y, 0)).toBe(total);
    }
  });
});

describe('the scales', () => {
  it('are all good, and there are enough', () => {
    expect(validateSpectra(SPECTRA)).toEqual([]);
    expect(SPECTRA.length).toBeGreaterThanOrEqual(200);
  });
  it('a bad row is caught', () => {
    const [r] = SPECTRA;
    const bad = (x: object) => validateSpectra([{ ...r, ...x }]).length;
    expect(bad({ right: r.left })).toBeGreaterThan(0);
    expect(bad({ anchors: r.anchors.slice(1) })).toBeGreaterThan(0);
    expect(bad({ anchors: [r.anchors[0], r.anchors[0], r.anchors[2]] })).toBeGreaterThan(0);
    expect(validateSpectra([r, r]).length).toBeGreaterThan(0);
  });
});

describe('the colours', () => {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  it('480 different squares, 16 letters', () => {
    expect(GRID).toHaveLength(COLS * ROWS);
    expect(new Set(GRID).size).toBe(COLS * ROWS);
    expect(GRID.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(new Set(ROW_LETTERS).size).toBe(ROWS);
  });
  it('neighbours differ, and what is far on the board looks further than neighbours', () => {
    const labs = GRID.map(lab);
    const near: number[] = [];
    let far = Infinity;
    for (let i = 0; i < GRID.length; i++)
      for (let j = i + 1; j < GRID.length; j++) {
        const d = Math.hypot(...labs[i].map((v, k) => v - labs[j][k])) * 100;
        const squares = cellDistance(i, j);
        if (squares === 1) near.push(d);
        else if (squares >= 4) far = Math.min(far, d);
      }
    near.sort((a, b) => a - b);
    expect(near[0]).toBeGreaterThan(1.5);
    // Worth nothing (4 squares off) never looks closer than 9 of 10 pairs of neighbours.
    expect(far).toBeGreaterThan(near[Math.floor(near.length * 0.9)]);
  });
  it('distance: corners count one, and the edges meet', () => {
    expect(cellDistance(cellOf(5, 5), cellOf(6, 6))).toBe(1);
    expect(cellDistance(cellOf(5, 5), cellOf(8, 4))).toBe(3);
    expect(cellDistance(cellOf(0, 3), cellOf(29, 3))).toBe(1);
    expect(cellDistance(cellOf(0, 0), cellOf(0, 15))).toBe(15);
    expect(cellName(cellOf(16, 6))).toBe('ט-17');
  });
});

describe('the clue text', () => {
  it('up to three words and 24 characters, trimmed', () => {
    expect(cleanClue('  כביסה   ביום חורף ')).toBe('כביסה ביום חורף');
    expect(cleanClue('ארבע מילים זה יותר')).toBeNull();
    expect(cleanClue('א'.repeat(25))).toBeNull();
    for (const x of ['', '   ', '...', 7, null, undefined]) expect(cleanClue(x)).toBeNull();
  });
});

describe.each(GAMES)('a turn of %s', (id, mod) => {
  const on = () => true;
  const start = (n = 5, isConnected: (x: string) => boolean = on) => {
    const rng = seededRng(3);
    let now = T0;
    let s = mod.start({ playerIds: people(n), now, rng, finalGame: false });
    const ctx = () => ({ now, rng, isConnected });
    return {
      get s() {
        return s;
      },
      act(who: string, action: object) {
        s = mod.onAction(s, who, { turn: s.turn, ...action }, ctx());
      },
      wait(seconds: number) {
        now += seconds * 1000;
        s = mod.onTick(s, ctx());
      },
      view: () => mod.publicView(s, now),
      mine: (p: string) => mod.privateView(s, p, now) as { target: number | null },
    };
  };
  const code = (f: () => void) => {
    try {
      f();
    } catch (e) {
      return (e as AimError).code;
    }
    return null;
  };

  it('clue, guesses, reveal: nothing shows before its time', () => {
    const g = start();
    g.act(HOST_ID, { type: 'next' });
    const giver = g.view().giver;
    const others = g.view().guessers;
    expect(others).toHaveLength(4);
    expect(g.mine(giver).target).toBe(g.s.target);
    for (const p of others) expect(g.mine(p).target).toBeNull();
    expect(code(() => g.act(others[0], { type: 'clue', text: 'רמז' }))).toBe('NOT_YOUR_TURN');
    expect(code(() => g.act(others[0], { type: 'guess', guess: 1 }))).toBe('WRONG_STAGE');
    g.act(giver, { type: 'clue', text: 'רמז טוב' });
    // Sent is sent.
    expect(code(() => g.act(giver, { type: 'clue', text: 'אחר' }))).toBe('WRONG_STAGE');
    expect(g.view().clue).toBe('רמז טוב');
    expect(code(() => g.act(giver, { type: 'guess', guess: g.s.target }))).toBe('NOT_A_GUESSER');
    expect(code(() => g.act(others[0], { type: 'guess', guess: -1 }))).toBe('BAD_GUESS');
    g.act(others[0], { type: 'guess', guess: g.s.target });
    expect(code(() => g.act(others[0], { type: 'guess', guess: 3 }))).toBe('LOCKED');
    const v = g.view();
    expect(v.locked).toEqual([others[0]]);
    expect(v.reveal).toBeNull();
    expect(JSON.stringify(v)).not.toContain('target');
    for (const p of others.slice(1)) g.act(p, { type: 'guess', guess: g.s.target });
    expect(g.s.stage).toBe('reveal');
    expect(g.view().reveal).toMatchObject({ step: 0, target: null, points: null });
    expect(Object.values(g.view().scores)).toEqual([0, 0, 0, 0, 0]);
    g.wait(1.2);
    expect(g.view().reveal).toMatchObject({ step: 1, target: g.s.target, points: null });
    g.wait(2);
    const done = g.view().reveal!;
    expect(done.points![others[0]]).toBe(10);
    expect(done.points![giver]).toBe(id === 'wavelength' ? 0 : 15);
    expect(done.tooEasy).toBe(id === 'wavelength');
    expect(g.view().scores[others[0]]).toBe(10);
    g.act(HOST_ID, { type: 'next' });
    expect(g.s).toMatchObject({ stage: 'clue', turn: 1, clue: null, guesses: {} });
  });

  it('no clue in time: the turn passes, points stay', () => {
    const g = start();
    g.act(HOST_ID, { type: 'next' });
    g.wait(AIM_CLUE_SECONDS + 1);
    expect(g.s.stage).toBe('skip');
    g.wait(10);
    expect(g.s).toMatchObject({ stage: 'clue', turn: 1 });
  });

  it('a sleeping clue giver is skipped sooner, and sleepers are not waited for', () => {
    const asleep = new Set<string>();
    const g = start(5, (p) => !asleep.has(p));
    g.act(HOST_ID, { type: 'next' });
    asleep.add(g.view().giver);
    g.wait(1);
    expect(g.s.stage).toBe('clue');
    g.wait(9);
    expect(g.s.stage).toBe('skip');
    g.wait(5);
    asleep.clear();
    g.act(g.view().giver, { type: 'clue', text: 'רמז' });
    const [away, ...awake] = g.view().guessers;
    asleep.add(away);
    for (const p of awake) g.act(p, { type: 'guess', guess: 9 });
    expect(g.s.stage).toBe('reveal');
  });

  it('nobody guessed: the timer still moves on', () => {
    const g = start();
    g.act(HOST_ID, { type: 'next' });
    g.act(g.view().giver, { type: 'clue', text: 'רמז' });
    g.wait(AIM_GUESS_SECONDS + 1);
    expect(g.s.stage).toBe('reveal');
    expect(Object.values(g.s.scores).every((x) => x === 0)).toBe(true);
  });

  it('the host sets the rounds only before the start', () => {
    const g = start(8);
    expect(g.view()).toMatchObject({ rounds: 1, totalTurns: 8 });
    g.act(HOST_ID, { type: 'rounds', rounds: 2 });
    expect(g.view().totalTurns).toBe(16);
    expect(code(() => g.act(HOST_ID, { type: 'rounds', rounds: 9 }))).toBe('BAD_ROUNDS');
    g.act(HOST_ID, { type: 'next' });
    expect(code(() => g.act(HOST_ID, { type: 'rounds', rounds: 1 }))).toBe('BAD_ACTION');
  });
});

describe('the hidden place', () => {
  it('never at the very end of the scale, and every colour can come up', () => {
    const rng = seededRng(11);
    const wave = new Set<number>();
    const cells = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      const base = { playerIds: people(4), now: T0, rng, finalGame: false };
      const ctx = { now: T0, rng, isConnected: () => true };
      const go = (m: Mod) => m.onAction(m.start(base), HOST_ID, { type: 'next', turn: 0 }, ctx);
      wave.add(go(wavelengthModule).target);
      cells.add(go(colourCueModule).target);
    }
    expect(Math.min(...wave)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...wave)).toBeLessThanOrEqual(92);
    expect(wave.size).toBe(85);
    expect(cells.size).toBeGreaterThan(470);
  });
});

describe('full evenings', () => {
  it.each(GAMES.flatMap(([g]) => [4, 8, 12].map((n) => [g as GameId, n] as const)))(
    '%s with %i: balanced, everyone paid by place',
    (game, n) => {
      for (let seed = 1; seed <= 3; seed++) {
        const { final, history } = playEvening(people(n), 1, seed, {
          config: { chooser: 'host', gamePool: [game, 'coin_flip'] },
          vote: () => game,
        });
        expect(checkBalance(final.economy).ok).toBe(true);
        const paid = final.economy.ledger.filter((e) => e.type === 'trivia_prize');
        expect(paid.reduce((sum, e) => sum + e.amount, 0)).toBe(200 * n);
        const g = history.filter((s) => s.phase === 'playing').pop()!.game as unknown as AimState;
        expect(g.stage).toBe('over');
        expect(g.turn + 1).toBe(autoRounds(n) * n);
      }
    },
  );
});

describe('bots only watch', () => {
  it('they may stay in the room, but do not count and do not play', () => {
    for (const [id] of GAMES as Array<[GameId, Mod]>) {
      expect(GAME_CATALOG[id].botsSupported).toBeUndefined();
      const ctx = { players: 6, withChips: 6, bots: 3 };
      expect(unavailableReason(id, { ...ctx, people: 3 })).toMatch(/4/);
      expect(unavailableReason(id, { ...ctx, people: 4 })).toBeNull();
      const s = startEvening(createEvening(), [...people(4), 'bot_1'], 0, seededRng(1), {
        chooser: 'host',
        rulesGate: true,
        gamePool: [id, 'liar'],
      });
      const playing = hostStartGame(hostPickGame(s, id, 1), 2, seededRng(1), () => true);
      expect(playing.gamePlayers).toEqual(people(4));
    }
  });
});
