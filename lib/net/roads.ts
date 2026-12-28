import { getPlayerPrivateChannel, isValidProtocolMessage } from '@/lib/protocol';
import type { ActionChannelMessage } from '@/lib/protocol';
import { joinChannel, onMessage, send, type RealtimeChannelHandle } from '@/lib/realtime';

/**
 * The TV is the server: once a phone is in, everything between them goes on their direct line.
 * Supabase is only the way in (joining, opening the line, who is here), and the way round for a
 * phone whose line is down. It bills one message for each one sent and one more for everybody
 * who hears it, so what one phone needs is said to that phone only, and never to the room.
 */

/** Everything a phone may say after it joined. */
export const PHONE_EVENTS = [
  'JOIN_REQUEST',
  'PROFILE_UPDATE',
  'PING',
  'BET_REQUEST',
  'GAME_CHOICE',
  'WHEEL_SPIN_REQUEST',
  'AUDIENCE_BET',
  'GAME_VOTE',
  'EVENING_ACTION',
  'BUY_IN_REQUEST',
  'GAME_ACTION',
  'READY_NEXT',
  'REACTION',
  'RTC_OFFER',
  'CLOCK_PING',
  'REMOTE_CONTROL',
] as const;

/**
 * The cheapest way to tell the same thing to `far` phones (those without a direct line) when
 * `listening` phones hear the room channel: one by one it costs two messages each, and on the
 * room channel one, and one for every phone in the room.
 */
export function farRoad(far: number, listening: number): 'none' | 'private' | 'room' {
  if (far <= 0) return 'none';
  return far * 2 <= 1 + listening ? 'private' : 'room';
}

/** A channel that is still opening is waited for this long; then the message goes anyway. */
const OPEN_WAIT_MS = 600;
/** A phone that was removed still has to hear so. */
const CLOSE_AFTER_MS = 2000;

interface Room {
  handle: RealtimeChannelHandle;
  open: Promise<void>;
}

/** The TV's side: one private channel for each phone, both ways. */
export class PrivateRooms {
  private rooms = new Map<string, Room>();

  constructor(private hear: (msg: ActionChannelMessage) => void) {}

  private room(code: string, secret: string): Room {
    const name = getPlayerPrivateChannel(code, secret);
    const known = this.rooms.get(name);
    if (known) return known;
    let opened: () => void = () => undefined;
    const open = new Promise<void>((resolve) => {
      opened = resolve;
      setTimeout(resolve, OPEN_WAIT_MS);
    });
    const handle = joinChannel(name, { onStatus: (s) => s === 'SUBSCRIBED' && opened() });
    for (const event of PHONE_EVENTS)
      onMessage<ActionChannelMessage>(handle, event, (msg) => {
        if (isValidProtocolMessage(msg) && msg.type === event) this.hear(msg);
      });
    const room = { handle, open };
    this.rooms.set(name, room);
    return room;
  }

  /** Listens to exactly these phones. */
  sync(code: string, secrets: readonly string[]) {
    const names = new Set(secrets.map((s) => getPlayerPrivateChannel(code, s)));
    for (const s of secrets) this.room(code, s);
    for (const [name, room] of [...this.rooms])
      if (!names.has(name))
        setTimeout(() => {
          if (this.rooms.get(name) !== room) return;
          this.rooms.delete(name);
          void room.handle.unsubscribe();
        }, CLOSE_AFTER_MS);
  }

  async send(code: string, secret: string, event: string, payload: unknown): Promise<boolean> {
    const room = this.room(code, secret);
    await room.open;
    return send(room.handle, event, payload);
  }

  closeAll() {
    for (const r of this.rooms.values()) void r.handle.unsubscribe();
    this.rooms.clear();
  }
}
