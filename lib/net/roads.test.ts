import { describe, expect, it, vi } from 'vitest';
import { farRoad, PHONE_EVENTS, PrivateRooms } from './roads';

const channels: Array<{ name: string; closed: boolean; on: Map<string, (p: unknown) => void> }> =
  [];
const sent: string[] = [];
vi.mock('@/lib/realtime', () => ({
  joinChannel: (name: string, o: { onStatus?: (s: string) => void }) => {
    const c = {
      name,
      closed: false,
      on: new Map(),
      unsubscribe: async () => {
        c.closed = true;
      },
    };
    channels.push(c);
    queueMicrotask(() => o.onStatus?.('SUBSCRIBED'));
    return c;
  },
  onMessage: (c: (typeof channels)[number], event: string, fn: (p: unknown) => void) =>
    c.on.set(event, fn),
  send: async (c: (typeof channels)[number], event: string) => {
    sent.push(`${c.name} ${event}`);
    return true;
  },
}));

describe('what goes through Supabase', () => {
  it('is nothing at all when every phone has a direct line', () => {
    for (let n = 0; n <= 12; n++) expect(farRoad(0, n)).toBe('none');
  });

  it('never costs more than telling the whole room', () => {
    for (let n = 1; n <= 12; n++)
      for (let far = 1; far <= n; far++) {
        const cost = farRoad(far, n) === 'private' ? far * 2 : 1 + n;
        expect(cost).toBe(Math.min(far * 2, 1 + n));
      }
  });

  it('has one channel for each phone, which hears only that phone', async () => {
    const heard: unknown[] = [];
    const rooms = new PrivateRooms((m) => heard.push(m));
    rooms.sync('ABCDEF', ['one', 'two']);
    rooms.sync('ABCDEF', ['one', 'two']);
    await rooms.send('ABCDEF', 'one', 'WALLET_STATE', {});
    expect(channels.map((c) => c.name)).toEqual(['room:ABCDEF:p:one', 'room:ABCDEF:p:two']);
    expect(sent).toEqual(['room:ABCDEF:p:one WALLET_STATE']);
    expect([...channels[0].on.keys()]).toEqual([...PHONE_EVENTS]);
    channels[0].on.get('PING')!({ v: 1, type: 'PING' });
    channels[0].on.get('PING')!({ type: 'PING' });
    channels[0].on.get('PING')!({ v: 1, type: 'GAME_ACTION' });
    expect(heard).toEqual([{ v: 1, type: 'PING' }]);
  });

  it('closes the channel of a player who left, after telling so', async () => {
    vi.useFakeTimers();
    const rooms = new PrivateRooms(() => undefined);
    const from = channels.length;
    rooms.sync('ABCDEF', ['a', 'b']);
    rooms.sync('ABCDEF', ['b']);
    expect(channels[from].closed).toBe(false);
    vi.advanceTimersByTime(2100);
    expect(channels.slice(from).map((c) => c.closed)).toEqual([true, false]);
    vi.useRealTimers();
  });
});
