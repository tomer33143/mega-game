import { describe, expect, it } from 'vitest';
import {
  TOWN_GONE_SECONDS,
  TOWN_NIGHT_MIN_SECONDS,
  TOWN_NIGHT_SECONDS,
  TOWN_SCENE_SPLIT_SECONDS,
} from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { playEvening } from '@/lib/evening/simulate';
import { TOWN_SCENES } from '@/lib/protocol/town';
import { seededRng } from '@/lib/random';
import { HOST_ID } from '../roles/stage';
import { townModule as mod, townOptions, winnerOf, type TownState } from './module';

const T0 = 1_700_000_000_000;
const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const ctx = (now: number, off: string[] = []) => ({
  now,
  rng: seededRng(now % 991),
  isConnected: (id: string) => !off.includes(id),
});
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};
/** A game with known roles: p1 (and p2) kill, the last one is the cop; the first night. */
function town(n: number, killers = 1): TownState {
  let s = mod.start({ playerIds: people(n), now: T0, rng: seededRng(3), finalGame: false });
  s = mod.onAction(s, HOST_ID, { type: 'deal', count: killers }, ctx(T0));
  s = { ...s, killers: people(killers), cop: `p${n}` };
  s = due(s);
  s = due(s);
  expect(s.stage).toBe('night');
  return s;
}
const due = (s: TownState, off: string[] = []) => mod.onTick(s, ctx(s.endsAt!, off));
const pick = (s: TownState, id: string, target: string) =>
  mod.onAction(s, id, { type: 'pick', night: s.night, target }, ctx(s.stageAt + 1000));
const answer = (s: TownState, id: string, yes: boolean) =>
  mod.onAction(
    s,
    id,
    { type: 'answer', night: s.night, target: s.suggestion, yes },
    ctx(s.stageAt + 1000),
  );
const vote = (s: TownState, ballots: Record<string, string>) =>
  Object.entries(ballots).reduce(
    (st, [id, target]) => mod.onAction(st, id, { type: 'vote', target }, ctx(st.stageAt + 1000)),
    s,
  );
/** To the next stage that waits for people, or the end. */
function on(s: TownState): TownState {
  const from = s.stage;
  let st = s;
  do st = due(st);
  while (st.stage === from || ['morning', 'reveal'].includes(st.stage));
  return st;
}
const everyoneVotes = (s: TownState, target: string, other: string) =>
  vote(s, Object.fromEntries(s.vote!.voters.map((id) => [id, id === target ? other : target])));

describe('roles', () => {
  it('two killers only from seven people', () => {
    expect([5, 6, 7, 10].map((n) => townOptions(n).length)).toEqual([1, 1, 2, 2]);
    const s = mod.start({ playerIds: people(6), now: T0, rng: seededRng(1), finalGame: false });
    expect(code(() => mod.onAction(s, HOST_ID, { type: 'deal', count: 2 }, ctx(T0)))).toBe(
      'BAD_COUNT',
    );
  });
  it('a killer knows the other one; nobody else knows anything', () => {
    const s = town(8, 2);
    expect(mod.privateView(s, 'p1', T0)!.card).toEqual({ role: 'killer', partners: ['p2'] });
    expect(mod.privateView(s, 'p8', T0)!.card).toEqual({ role: 'cop', partners: [] });
    expect(mod.privateView(s, 'p4', T0)!.card).toEqual({ role: 'citizen', partners: [] });
  });
});

describe('the end', () => {
  it.each([
    [5, 1, 3],
    [7, 1, 5],
    [7, 2, 3],
    [10, 1, 8],
    [10, 2, 6],
  ])('%i people, %i killers: lost after %i others are out, not before', (n, k, dead) => {
    const s = { playerIds: people(n), killers: people(k) };
    const others = people(n).slice(k);
    expect(winnerOf({ ...s, out: others.slice(0, dead) })).toBe('killers');
    expect(winnerOf({ ...s, out: others.slice(0, dead - 1) })).toBeNull();
    expect(winnerOf({ ...s, out: people(k) })).toBe('town');
    if (k === 2) expect(winnerOf({ ...s, out: ['p1'] })).toBeNull();
  });
  it('a killer who was voted out wins with the other one', () => {
    let s: TownState = { ...town(7, 2), out: ['p1'], suggester: null };
    for (const target of ['p3', 'p4', 'p5', 'p6'])
      if (s.stage === 'night') {
        s = on(pick(s, 'p2', target));
        if (s.stage === 'talk') s = on(s);
        if (s.stage === 'voting') s = on(s);
      }
    expect(s).toMatchObject({ stage: 'over', winner: 'killers' });
    const o = mod.outcome(s) as { scores: Record<string, number>; share: number };
    expect(o.scores).toMatchObject({ p1: 1, p2: 1, p3: 0, p7: 0 });
    expect(o.share).toBe(0.4);
  });
});

describe('the night', () => {
  it('one killer chooses, and the victim is out only when the scene shows it', () => {
    let s = pick(town(5), 'p1', 'p3');
    s = due(s);
    expect(s.stage).toBe('morning');
    expect(mod.publicView(s, s.stageAt)).toMatchObject({
      out: [],
      morning: { victim: 'p3', saved: null },
    });
    s = mod.onTick(s, ctx(s.stageAt + TOWN_SCENE_SPLIT_SECONDS * 1000));
    expect(mod.publicView(s, s.stageAt).out).toEqual(['p3']);
    expect(on(s).stage).toBe('talk');
  });
  it('the cop saves, also themselves, but not the same one twice in a row', () => {
    let s = town(5);
    s = pick(pick(s, 'p1', 'p5'), 'p5', 'p5');
    s = due(s);
    expect(s.morning).toMatchObject({ victim: 'p5', saved: true });
    s = on(s);
    expect(s.out).toEqual([]);
    s = on(on(s));
    expect(s.night).toBe(2);
    expect(code(() => pick(s, 'p5', 'p5'))).toBe('SAME_GUARD');
    expect(mod.privateView(s, 'p5', T0)!.night!.notAgain).toBe('p5');
    s = on(on(on(pick(s, 'p5', 'p2'))));
    expect(code(() => pick(s, 'p5', 'p5'))).toBeNull();
  });
  it('two killers: a suggestion needs a yes, and a no passes the turn', () => {
    let s = town(7, 2);
    expect(s.suggester).toBe('p1');
    expect(code(() => pick(s, 'p2', 'p3'))).toBe('NOT_YOUR_TURN');
    expect(code(() => pick(s, 'p1', 'p2'))).toBe('KILLER_TARGET');
    s = pick(s, 'p1', 'p3');
    expect(mod.privateView(s, 'p2', T0)!.night!.suggestion).toBe('p3');
    expect(code(() => answer(s, 'p1', true))).toBe('WRONG_STAGE');
    s = answer(s, 'p2', false);
    expect(s).toMatchObject({ suggester: 'p2', suggestion: null });
    s = answer(pick(s, 'p2', 'p4'), 'p1', true);
    expect(due(s).morning).toMatchObject({ victim: 'p4' });
    // The other one is first tomorrow.
    s = on(on(on(due(s))));
    expect(s).toMatchObject({ night: 2, suggester: 'p2' });
  });
  it('two killers who did not agree: nobody dies', () => {
    const s = due(pick(town(7, 2), 'p1', 'p3'));
    expect(s.morning!.victim).toBeNull();
    expect(on(s)).toMatchObject({ stage: 'talk', out: [] });
  });
  it('ends early only when everyone chose, and never before its least time', () => {
    let s = town(5);
    for (const [id, t] of [
      ['p1', 'p2'],
      ['p2', 'p1'],
      ['p3', 'p1'],
      ['p4', 'p1'],
    ])
      s = pick(s, id, t);
    const at = (sec: number) => mod.onTick(s, ctx(s.stageAt + sec * 1000)).stage;
    expect(at(TOWN_NIGHT_MIN_SECONDS + 5)).toBe('night');
    s = pick(s, 'p5', 'p4');
    expect(at(TOWN_NIGHT_MIN_SECONDS - 1)).toBe('night');
    expect(at(TOWN_NIGHT_MIN_SECONDS)).toBe('morning');
  });
  it('the public view never moves with who chose, nor with the cop being dead', () => {
    const s = town(7, 2);
    const seen = (x: TownState) => JSON.stringify(mod.publicView(x, T0));
    const before = seen(s);
    let st = pick(s, 'p1', 'p3');
    expect(seen(st)).toBe(before);
    st = answer(st, 'p2', true);
    st = pick(pick(st, 'p7', 'p3'), 'p4', 'p1');
    expect(seen(st)).toBe(before);
    for (const word of ['killer', 'cop', 'pick', 'suggest', 'guard'])
      expect(before.replace(/"(wasKiller)"/g, '')).not.toContain(word);
  });
  it('a sleeping killer does not keep the turn', () => {
    let s = town(7, 2);
    s = mod.onTick(s, ctx(s.stageAt + 7000, ['p1']));
    expect(s.suggester).toBe('p2');
  });
  it('no scene twice until all eight were played', () => {
    expect([...town(5).scenes].sort()).toEqual([...TOWN_SCENES].sort());
    let s = town(12);
    const played: string[] = [];
    for (let i = 0; i < 8; i++) {
      s = due(pick({ ...s, out: [] }, 'p1', 'p3'));
      played.push(s.morning!.scene);
      s = on(on(on(s)));
    }
    expect(new Set(played).size).toBe(8);
  });
});

describe('the vote', () => {
  const voting = (n = 7) => on(on(due(town(n))));
  it('most votes leave; the card says killer or not, never cop', () => {
    let s = everyoneVotes(voting(), 'p7', 'p1');
    expect(s.stage).toBe('reveal');
    expect(mod.publicView(s, T0).reveal).toMatchObject({ out: null, wasKiller: null });
    s = due(due(s));
    expect(mod.publicView(s, T0).reveal).toMatchObject({ out: 'p7', wasKiller: false });
    expect(JSON.stringify(mod.publicView(s, T0))).not.toContain('cop');
    expect(mod.privateView(s, 'p7', T0)).toMatchObject({ card: null, night: null });
    expect(on(everyoneVotes(voting(), 'p1', 'p7'))).toMatchObject({ winner: 'town' });
  });
  it('not for yourself, not by the dead, and silence is allowed', () => {
    const s = voting();
    expect(code(() => vote(s, { p2: 'p2' }))).toBe('SELF_VOTE');
    expect(code(() => vote({ ...s, out: ['p2'] }, { p2: 'p3' }))).toBe('OUT');
    const quiet = due(s);
    expect(quiet.closed).toMatchObject({ out: null, again: false });
    expect(on(s).stage).toBe('night');
    // One vote is the most votes.
    expect(due(vote(s, { p2: 'p3' })).closed!.out).toBe('p3');
  });
  it('a tie: again between the tied; another tie: nobody', () => {
    let s = due(vote(voting(), { p1: 'p2', p2: 'p1', p3: 'p1', p4: 'p2' }));
    expect(s.closed).toMatchObject({ out: null, tied: ['p1', 'p2'], again: true });
    s = on(s);
    expect(s).toMatchObject({ stage: 'runoff' });
    expect(s.vote!.candidates).toEqual(['p1', 'p2']);
    expect(code(() => vote(s, { p3: 'p4' }))).toBe('BAD_TARGET');
    s = due(vote(s, { p3: 'p1', p4: 'p2' }));
    expect(s.closed).toMatchObject({ out: null, again: false });
    s = on(s);
    expect(s).toMatchObject({ stage: 'night', out: [] });
  });
  it('the talk: half a minute, and more when the TV asks', () => {
    const s = on(due(town(5)));
    expect(s.stage).toBe('talk');
    const more = mod.onAction(s, HOST_ID, { type: 'more' }, ctx(s.stageAt + 10_000));
    expect(more.endsAt! - s.endsAt!).toBe(30_000);
    expect(mod.onAction(s, HOST_ID, { type: 'vote' }, ctx(s.stageAt)).stage).toBe('voting');
  });
});

describe('a phone that is gone', () => {
  it('comes back to its card; after 90 seconds it leaves the town', () => {
    let s = town(7);
    s = mod.onTick(s, ctx(s.stageAt + 100, ['p4']));
    const since = s.away.p4;
    expect(mod.onTick(s, ctx(since + 5000)).away).toEqual({});
    expect(mod.privateView(s, 'p4', T0)!.card!.role).toBe('citizen');
    let now = since;
    while (!s.out.length) {
      now += 250;
      s = mod.onTick(s, ctx(now, ['p4']));
      if (now > since + 200_000) throw new Error('never left');
    }
    expect(now - since).toBeGreaterThanOrEqual(TOWN_GONE_SECONDS * 1000);
    expect(s.gone).toMatchObject({ id: 'p4', wasKiller: false });
  });
  it('the only killer is gone: the town won', () => {
    const s = town(5);
    const st = mod.onTick({ ...s, away: { p1: T0 - 91_000 } }, ctx(s.stageAt + 1, ['p1']));
    expect(st).toMatchObject({ stage: 'over', winner: 'town' });
  });
  it('one of two killers is gone at night: the other decides alone', () => {
    const s = pick(town(8, 2), 'p1', 'p3');
    let st = mod.onTick({ ...s, away: { p2: T0 - 91_000 } }, ctx(s.stageAt + 1, ['p2']));
    expect(st).toMatchObject({ stage: 'night', suggester: null, suggestion: null });
    st = pick(st, 'p1', 'p3');
    expect(due(st).morning!.victim).toBe('p3');
  });
});

describe('full evenings', () => {
  it.each([5, 7, 10, 12])('%i people: balanced, and paid by side', (n) => {
    const winners = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const { final, history } = playEvening(people(n), 1, seed, {
        config: { chooser: 'host', gamePool: ['town', 'coin_flip'] },
        vote: () => 'town',
      });
      expect(checkBalance(final.economy).ok).toBe(true);
      const g = history.filter((s) => s.phase === 'playing').pop()!.game as unknown as TownState;
      winners.add(g.winner!);
      const prize = final.economy.ledger
        .filter((e) => e.type === 'trivia_prize')
        .reduce((sum, e) => sum + e.amount, 0);
      expect(Math.abs(prize - 200 * n * (g.winner === 'town' ? 1 : 0.4))).toBeLessThan(1);
    }
    expect(winners.size).toBe(2);
  });
  it('a night is never longer than its clock', () => {
    const s = town(6);
    expect(s.endsAt! - s.stageAt).toBe(TOWN_NIGHT_SECONDS * 1000);
  });
});
