import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { gameAction, hostEndGameNow, tick } from '@/lib/evening/evening';
import type { EveningState } from '@/lib/evening/evening';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import type { PokerState } from './engine';
import { pokerModule } from './module';

/** An evening at a poker table right after a hand that left `busted` without chips. */
function bustedEvening(ids: string[], busted: string[], handNo = 2) {
  const { history } = playEvening(ids, 1, 5, {
    config: { chooser: 'host', gamePool: ['poker', 'coin_flip'] },
    vote: () => 'poker',
  });
  const at = history.find((s) => s.phase === 'playing' && s.game?.kind === 'poker')!;
  const g = at.game as unknown as PokerState;
  const all = Object.values(at.table!.buyIns).reduce((a, b) => a + b, 0);
  const winner = ids.find((id) => !busted.includes(id))!;
  const game: PokerState = {
    ...g,
    handNo,
    step: 'showdown',
    stepEndsAt: 1000,
    toAct: null,
    turnEndsAt: null,
    seats: g.seats.map((s) => ({
      ...s,
      bet: 0,
      total: 0,
      allIn: false,
      stack: s.id === winner ? all : 0,
    })),
  };
  return { ...at, game } as unknown as EveningState;
}
const poker = (s: EveningState) => s.game as unknown as PokerState;
const seat = (s: EveningState, id: string) => poker(s).seats.find((x) => x.id === id)!;
const ctx = { rng: seededRng(3), isConnected: () => true };
const act = (s: EveningState, id: string, action: unknown, now: number) =>
  gameAction(s, id, action, now, ctx.rng, ctx.isConnected);
const wallet = (s: EveningState, id: string) => s.economy.wallets[id];

describe('buying in again after losing everything', () => {
  it('two players: the table waits, the chips come from the wallet, the next hand is dealt', () => {
    let s = tick(bustedEvening(['p1', 'p2'], ['p2']), 1000, ctx);
    expect(poker(s).done).toBe(false);
    expect(poker(s).rebuyEndsAt).toBe(21_000);
    expect(pokerModule.publicView(poker(s), 1000).waitingRebuy).toEqual(['p2']);
    expect(pokerModule.privateView(poker(s), 'p2', 1000)!.rebuy).toBe('offer');
    expect(pokerModule.privateView(poker(s), 'p1', 1000)!.rebuy).toBeNull();

    const before = wallet(s, 'p2');
    const brought = s.table!.buyIns.p2;
    s = act(s, 'p2', { type: 'rebuy', amount: 150 }, 5000);
    expect(wallet(s, 'p2')).toBe(before - 150);
    expect(s.table!.buyIns.p2).toBe(brought + 150);
    expect(seat(s, 'p2').stack).toBe(150);
    expect(poker(s).effects ?? []).toEqual([]);
    expect(checkBalance(s.economy).ok).toBe(true);
    // Once is once: with chips on the table there is nothing to add.
    expect(() => act(s, 'p2', { type: 'rebuy', amount: 150 }, 5100)).toThrow();

    s = tick(s, 7000, ctx);
    expect(poker(s).handNo).toBe(3);
    expect(poker(s).rebuyEndsAt).toBeNull();
    const total = poker(s).seats.reduce((a, x) => a + x.stack + x.total, 0);
    expect(total).toBe(Object.values(s.table!.buyIns).reduce((a, b) => a + b, 0));

    // Ending now gives every chip back, the new ones too.
    const ended = hostEndGameNow(s, 8000);
    expect(checkBalance(ended.economy).ok).toBe(true);
    expect(
      Object.values(ended.economy.escrow).every((p) => Object.values(p).every((v) => !v)),
    ).toBe(true);
  });

  it('no thanks, or no answer: the session ends', () => {
    const waiting = tick(bustedEvening(['p1', 'p2'], ['p2']), 1000, ctx);
    const no = tick(act(waiting, 'p2', { type: 'sit_out' }, 3000), 3000, ctx);
    expect(poker(no).done).toBe(true);
    expect(poker(tick(waiting, 20_900, ctx)).done).toBe(false);
    expect(poker(tick(waiting, 21_000, ctx)).done).toBe(true);
  });

  it('others play on meanwhile, and the player may come back later', () => {
    let s = bustedEvening(['p1', 'p2', 'p3'], ['p3']);
    const half = Math.floor(seat(s, 'p1').stack / 2);
    const g = poker(s);
    s = {
      ...s,
      game: {
        ...g,
        seats: g.seats.map((x) =>
          x.id === 'p1'
            ? { ...x, stack: x.stack - half }
            : x.id === 'p2'
              ? { ...x, stack: half }
              : x,
        ),
      },
    } as unknown as EveningState;
    s = tick(s, 1000, ctx);
    expect(poker(s).handNo).toBe(3);
    expect(seat(s, 'p3').out).toBe(true);
    s = act(s, 'p3', { type: 'sit_out' }, 1500);
    expect(pokerModule.privateView(poker(s), 'p3', 1500)!.rebuy).toBe('declined');
    s = act(s, 'p3', { type: 'rebuy', amount: 100 }, 1600);
    expect(seat(s, 'p3')).toMatchObject({ stack: 100, out: false, inHand: false });
    expect(checkBalance(s.economy).ok).toBe(true);
    // The hand already on the table goes on without them.
    expect(poker(s).toAct === null || poker(s).seats[poker(s).toAct!].id !== 'p3').toBe(true);
  });

  it('limits: 100 to 400 like the buy-in, never on the last hand', () => {
    const s = tick(bustedEvening(['p1', 'p2'], ['p2']), 1000, ctx);
    for (const amount of [0, -5, 99, 401, 120.5, '150'])
      expect(() => act(s, 'p2', { type: 'rebuy', amount }, 2000)).toThrow();
    const hands = poker(s).config.handsPerSession;
    const last = tick(bustedEvening(['p1', 'p2'], ['p2'], hands), 1000, ctx);
    expect(poker(last).done).toBe(true);
  });
});
