import type { Rng } from '@/lib/random';
import {
  createRandomToken,
  HostPlayer,
  HostRoomState,
  pickPlayerColor,
  removePlayer,
} from '@/lib/host/room';
import type { BotLevel } from './brain';
import { pickBotAvatar, pickBotName } from './names';
import { makeProfile } from './personality';

export type BotAddResult =
  { ok: true; room: HostRoomState; bot: HostPlayer } | { ok: false; reason: 'ROOM_FULL' };

/**
 * A bot sits down: the host makes it (id, name, color, avatar), never a phone,
 * so two phones tapping at once cannot make two bots with one color. It takes
 * a color from the same pool as people (stage 4.5), so a bot and a person never
 * share a blue. Always "connected": a bot never falls asleep.
 */
export function addBot(room: HostRoomState, level: BotLevel, now: number, rng: Rng): BotAddResult {
  if (room.players.length >= room.maxPlayers) return { ok: false, reason: 'ROOM_FULL' };
  const id = `bot_${createRandomToken(8)}`;
  const bot: HostPlayer = {
    id,
    name: pickBotName(
      room.players.map((p) => p.name),
      rng,
    ),
    color: pickPlayerColor(room.players),
    avatar: pickBotAvatar(
      room.players.map((p) => p.avatar),
      rng,
    ),
    connected: true,
    joinedAt: now,
    isBot: true,
    bot: makeProfile(level, rng),
    secret: createRandomToken(24),
    sessionId: `bot:${id}`,
    lastSeenAt: now,
  };
  return { ok: true, room: { ...room, players: [...room.players, bot] }, bot };
}

/** Any player may remove any bot: they belong to the table, not to whoever added them. */
export function removeBot(room: HostRoomState, botId: string): HostRoomState {
  const p = room.players.find((x) => x.id === botId);
  if (!p?.isBot) return room;
  return removePlayer(room, botId);
}

export const botsOf = (room: HostRoomState | null) => room?.players.filter((p) => p.isBot) ?? [];
