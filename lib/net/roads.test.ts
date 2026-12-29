import { describe, expect, it, vi } from 'vitest';
import { KNOCK_EVENTS, PrivateRooms } from './roads';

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
  it('is only the way in: no tap, no joystick, no state', () => {
    expect([...KNOCK_EVENTS]).toEqual(['JOIN_REQUEST', 'RTC_OFFER', 'LEAVE_ROOM']);
  });

  it('has one channel for each phone, which hears only that phone', async () => {
    const heard: unknown[] = [];
    const rooms = new PrivateRooms((m) => heard.push(m));
    rooms.sync('ABCDEF', ['one', 'two']);
    rooms.sync('ABCDEF', ['one', 'two']);
    await rooms.send('ABCDEF', 'one', 'RTC_ANSWER', {});
    expect(channels.map((c) => c.name)).toEqual(['room:ABCDEF:p:one', 'room:ABCDEF:p:two']);
    expect(sent).toEqual(['room:ABCDEF:p:one RTC_ANSWER']);
    expect([...channels[0].on.keys()]).toEqual([...KNOCK_EVENTS]);
    channels[0].on.get('RTC_OFFER')!({ v: 1, type: 'RTC_OFFER' });
    channels[0].on.get('RTC_OFFER')!({ type: 'RTC_OFFER' });
    channels[0].on.get('RTC_OFFER')!({ v: 1, type: 'GAME_ACTION' });
    expect(heard).toEqual([{ v: 1, type: 'RTC_OFFER' }]);
  });

  it('keeps the channel of a phone that is wanted again before it closed', () => {
    vi.useFakeTimers();
    const rooms = new PrivateRooms(() => undefined);
    rooms.sync('BACKAG', ['one']);
    rooms.sync('BACKAG', []);
    rooms.sync('BACKAG', ['one']);
    vi.advanceTimersByTime(3000);
    expect(channels.find((c) => c.name === 'room:BACKAG:p:one')!.closed).toBe(false);
    vi.useRealTimers();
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
