import { getPlayerPrivateChannel, isValidProtocolMessage } from '@/lib/protocol';
import type { ActionChannelMessage } from '@/lib/protocol';
import { joinChannel, onMessage, send, type RealtimeChannelHandle } from '@/lib/realtime';

/**
 * The TV is the server: everything between it and the phones goes on their direct lines.
 * Supabase is only the way in: asking to join, and opening the line. It bills one message for
 * each one sent and one more for everybody who hears it, so nothing of a game goes there, not
 * even for a phone whose line is down: that one waits outside until its line is open again.
 */

/** All that a phone may say to the TV on its private channel. */
export const KNOCK_EVENTS = ['JOIN_REQUEST', 'RTC_OFFER', 'LEAVE_ROOM'] as const;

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
  private wanted = new Set<string>();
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
    for (const event of KNOCK_EVENTS)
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
    this.wanted = names;
    for (const s of secrets) this.room(code, s);
    for (const [name, room] of [...this.rooms])
      if (!names.has(name))
        setTimeout(() => {
          if (this.rooms.get(name) !== room || this.wanted.has(name)) return;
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
