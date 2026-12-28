import { describe, expect, it } from 'vitest';
import { addOrReconnectPlayer, createRoomState } from './room';
import { takeSeat, withoutSeats, withSeats, type Seat } from './waiting';

const join = (room: ReturnType<typeof createRoomState>, name: string, color?: string) => {
  const r = addOrReconnectPlayer(room, {
    name,
    sessionId: `s-${name}`,
    handshakeId: `h-${name}`,
    preferredColor: color,
    now: 1000,
  });
  if (r.status !== 'accepted') throw new Error(r.status);
  return r;
};

describe('a newcomer without a direct line', () => {
  const room = join(createRoomState('ABCDEF'), 'אבי').room;
  const { player } = join(room, 'בר');
  const seats = new Map<string, Seat>([[player.id, { player, until: 5000 }]]);

  it('is not in the room, but the name and the colour are kept', () => {
    const full = withSeats(room, seats);
    expect(full.players.map((p) => p.name)).toEqual(['אבי', 'בר']);
    expect(withoutSeats(full, seats).players.map((p) => p.name)).toEqual(['אבי']);
    expect(join(full, 'גל', player.color).player.color).not.toBe(player.color);
    // The same phone asks again: the same seat.
    expect(join(full, 'בר').player.id).toBe(player.id);
  });

  it('comes in once, when the line is open', () => {
    const next = takeSeat(room, seats.get(player.id)!, 2000);
    expect(next.players[1]).toMatchObject({ id: player.id, connected: true, lastSeenAt: 2000 });
    expect(takeSeat(next, seats.get(player.id)!, 3000)).toBe(next);
  });

  it('gets another colour if a bot took it meanwhile', () => {
    const taken = { ...room, players: room.players.map((p) => ({ ...p, color: player.color })) };
    const next = takeSeat(taken, seats.get(player.id)!, 2000);
    expect(next.players[1].color).not.toBe(player.color);
  });
});
