import { BRAWL_PUNCH } from '@/lib/economy/config';
import { describe, expect, it } from 'vitest';
import type { PublicMiniState } from '@/lib/protocol';
import { MiniSound, clockCue, miniCues } from './sound';

const view = (o: Partial<PublicMiniState>): PublicMiniState =>
  ({ kind: 'soccer', phase: 'play', countdownEnds: 0, endsAt: 100_000, ...o }) as PublicMiniState;
const pitch = (o: object = {}) => ({
  events: [],
  bumps: [],
  players: [],
  kickAt: 0,
  moment: 'play',
  ...o,
});

describe('mini game sounds', () => {
  it('hears a kick, a goal and the referee', () => {
    const a = view({ world: pitch() });
    expect(miniCues(a, view({ world: pitch() }))).toEqual([]);
    expect(miniCues(a, view({ world: pitch({ kickAt: 5 }) }))).toEqual(['kick']);
    const goal = view({ world: pitch({ kickAt: 5, moment: 'goal', events: [{ at: 9 }] }) });
    expect(miniCues(a, goal)).toEqual(['goal']);
    const again = view({ world: pitch({ kickAt: 5, moment: 'kickoff', events: [{ at: 9 }] }) });
    expect(miniCues(goal, again)).toEqual(['whistle']);
  });

  it('hears shots, wounds and bites', () => {
    const p = { id: 'a', alive: true, hp: 4, ammo: 5, ability: null };
    const roof = (q: object) =>
      view({
        kind: 'shooter',
        world: { events: [], blasts: [], missiles: [], bombs: [], players: [{ ...p, ...q }] },
      });
    expect(miniCues(roof({}), roof({ ammo: 4 }))).toEqual(['shot']);
    expect(miniCues(roof({}), roof({ hp: 3 }))).toEqual(['hit']);
    const pit = (len: number, alive = true) =>
      view({ kind: 'snake', world: { events: [], snakes: [{ id: 'a', alive, len }] } });
    expect(miniCues(pit(10), pit(11))).toEqual(['eat']);
    expect(miniCues(pit(3, false), pit(10))).toEqual([]);
  });

  it('hears the brawl: the bell, a punch, a miss and a fall', () => {
    const ring = (o: object, p: object = {}) =>
      view({
        kind: 'brawl',
        world: {
          moment: 'fight',
          events: [],
          hits: [],
          players: [{ id: 'a', punch: 0, dash: 0, ...p }],
          ...o,
        },
      });
    expect(miniCues(ring({ moment: 'countdown' }), ring({}))).toEqual(['go', 'bell']);
    expect(miniCues(ring({}), ring({ hits: [{ at: 5, power: 12 }] }))).toEqual(['punch']);
    expect(miniCues(ring({}), ring({ hits: [{ at: 5, power: 40 }] }))).toEqual(['punch', 'blast']);
    const hitting = BRAWL_PUNCH.windup + BRAWL_PUNCH.active;
    expect(miniCues(ring({}, { punch: hitting }), ring({}, { punch: hitting + 1 }))).toEqual([
      'swing',
    ]);
    expect(miniCues(ring({}), ring({ events: [{ at: 9 }] }))).toEqual(['ko']);
    expect(miniCues(ring({}), ring({}, { dash: 5 }))).toEqual(['dash']);
  });

  it('hears the floor break and the ball fly', () => {
    const floor = (o: object) =>
      view({
        kind: 'hexfall',
        world: {
          moment: 'fight',
          round: 1,
          rush: false,
          layers: [3, 3],
          events: [],
          hits: [],
          players: [{ id: 'a', z: 0, push: 0 }],
          ...o,
        },
      });
    expect(miniCues(floor({}), floor({ layers: [3, 2] }))).toEqual(['crumble']);
    expect(miniCues(floor({}), floor({ rush: true }))).toEqual(['siren']);
    // A new round's whole floor is no sound.
    expect(miniCues(floor({ layers: [0, 0] }), floor({ round: 2 }))).toEqual([]);
    const court = (o: object) =>
      view({
        kind: 'volleyball',
        world: { moment: 'rally', plays: [], matchPoint: null, players: [], ...o },
      });
    expect(miniCues(court({}), court({ plays: [{ at: 5, kind: 'set' }] }))).toEqual(['volley']);
    expect(miniCues(court({}), court({ plays: [{ at: 5, kind: 'spike' }] }))).toContain('slam');
    expect(clockCue(court({}), Date.now())).toBeNull();
  });

  it('hears the race: green, a boost, a bump and the finish', () => {
    const road = (o: object, c: object = {}) =>
      view({
        kind: 'race',
        world: {
          moment: 'race',
          momentUntil: 4000,
          laps: 5,
          hits: [],
          cars: [{ id: 'a', lap: 1, charges: 1, boost: 0, finished: null, ...c }],
          ...o,
        } as never,
      });
    expect(miniCues(road({ moment: 'grid' }), road({}))).toEqual(['go']);
    expect(miniCues(road({}), road({}, { charges: 0, boost: 1.5 }))).toEqual(['dash']);
    expect(miniCues(road({}), road({}, { charges: 2 }))).toEqual(['powerup']);
    expect(miniCues(road({}), road({ hits: [{ at: 5 }] }))).toEqual(['tackle']);
    expect(miniCues(road({}, { lap: 3 }), road({}, { lap: 4 }))).toEqual(['bell']);
    expect(miniCues(road({}), road({}, { finished: 1 }))).toEqual(['final', 'cheer']);
    // Three lights, then a silent second.
    const grid = road({ moment: 'grid' });
    expect([500, 1500, 2500, 3500].map((at) => clockCue(grid, at))).toEqual([
      'count',
      'count',
      'count',
      null,
    ]);
  });

  it('counts each second once', () => {
    const heard: string[] = [];
    const s = new MiniSound({ effect: (n) => heard.push(n), tick: () => heard.push('tick') });
    const v = view({ phase: 'countdown', countdownEnds: 3000 });
    for (let now = 0; now < 3000; now += 16) s.frame(v, now);
    expect(heard).toEqual(['count', 'count', 'count']);
    expect(clockCue(view({}), 50_000)).toBeNull();
    expect(clockCue(view({}), 99_500)).toBeGreaterThan(0.8);
  });
});
