import { pickPlayerColor, type HostPlayer, type HostRoomState } from './room';

/**
 * A newcomer whose direct line to the TV is not open yet. Nobody sees them and no game counts
 * them, but their name and colour are already kept. Only the open line lets them in; a phone
 * that cannot open one leaves nothing behind.
 */
export interface Seat {
  player: HostPlayer;
  until: number;
}
export type Seats = ReadonlyMap<string, Seat>;

/** The room as a newcomer meets it: with those who are still on their way in. */
export function withSeats(room: HostRoomState, seats: Seats): HostRoomState {
  const more = [...seats.values()]
    .map((s) => s.player)
    .filter((p) => !room.players.some((x) => x.id === p.id));
  return more.length ? { ...room, players: [...room.players, ...more] } : room;
}

/** The room as everybody sees it. */
export function withoutSeats(room: HostRoomState, seats: Seats): HostRoomState {
  return { ...room, players: room.players.filter((p) => !seats.has(p.id)) };
}

/** The line is open: in. */
export function takeSeat(room: HostRoomState, seat: Seat, now: number): HostRoomState {
  if (room.players.some((p) => p.id === seat.player.id)) return room;
  return {
    ...room,
    players: [
      ...room.players,
      {
        ...seat.player,
        color: pickPlayerColor(room.players, seat.player.color),
        connected: true,
        lastSeenAt: now,
      },
    ],
  };
}
