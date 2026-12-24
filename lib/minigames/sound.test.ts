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
    expect(miniCues(ring({}, { punch: 6 }), ring({}, { punch: 7 }))).toEqual(['swing']);
    expect(miniCues(ring({}), ring({ events: [{ at: 9 }] }))).toEqual(['ko']);
    expect(miniCues(ring({}), ring({}, { dash: 5 }))).toEqual(['dash']);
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
