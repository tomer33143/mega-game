/**
 * Every tap counts. A message on the room channel may be lost (a socket that is just
 * reconnecting, a busy moment on the free plan), and before this the phone sent each tap
 * once and hoped. Now each action carries an id, the TV answers "got it" (or why not), and
 * the phone sends it again until it hears that. The TV remembers the ids it has handled, so
 * a tap that arrives twice still counts once.
 */

/**
 * When each repeat leaves, ms from the first send. The first two are for the direct line
 * only, where the answer is back within a few hundredths of a second: a packet the wifi lost
 * costs 60 ms and not a second.
 */
export const RESEND_AT_MS = [60, 150, 350, 800, 1500, 2500, 4000] as const;
/** Repeats before this one stay on the direct line; from here on the room carries it too. */
export const ROOM_FROM_TRY = 2;
/** After this with no answer the tap is given up (it may no longer fit the game). */
export const GIVE_UP_MS = 5500;

export interface OutboxResult {
  ok: boolean;
  code?: string;
}

interface Pending {
  n: string;
  msg: Record<string, unknown>;
  key?: string;
  at: number;
  tries: number;
  giveUpMs: number;
  onResult?: (r: OutboxResult) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export interface PushOptions {
  /** A newer message with the same key takes the place of an older one still on its way. */
  key?: string;
  /** A tap that is only good for a moment (grabbing the statue) is not repeated for long. */
  giveUpMs?: number;
  onResult?: (r: OutboxResult) => void;
}

export class Outbox {
  private pending = new Map<string, Pending>();
  private count = 0;
  private readonly prefix: string;

  constructor(
    /** Sends one message now. `attempt` is 0 for the first time. */
    private transmit: (msg: Record<string, unknown>, attempt: number) => void,
    seed = Math.random().toString(36).slice(2, 8),
  ) {
    this.prefix = seed;
  }

  push(msg: object, opts: PushOptions = {}): string {
    if (opts.key)
      for (const p of [...this.pending.values()]) if (p.key === opts.key) this.drop(p.n);
    const n = `${this.prefix}${(++this.count).toString(36)}`;
    const p: Pending = {
      n,
      msg: { ...msg, n },
      key: opts.key,
      at: Date.now(),
      tries: 0,
      giveUpMs: opts.giveUpMs ?? GIVE_UP_MS,
      onResult: opts.onResult,
    };
    this.pending.set(n, p);
    this.transmit(p.msg, 0);
    this.schedule(p);
    return n;
  }

  private schedule(p: Pending) {
    const next = RESEND_AT_MS[p.tries] ?? Infinity;
    const wait = Math.min(next, p.giveUpMs) - (Date.now() - p.at);
    p.timer = setTimeout(
      () => {
        if (Date.now() - p.at >= p.giveUpMs - 1) {
          this.drop(p.n);
          p.onResult?.({ ok: false, code: 'NO_ANSWER' });
          return;
        }
        p.tries += 1;
        this.transmit(p.msg, p.tries);
        this.schedule(p);
      },
      Math.max(0, wait),
    );
  }

  /** The TV answered. */
  ack(n: string, r: OutboxResult) {
    const p = this.pending.get(n);
    if (!p) return;
    this.drop(n);
    p.onResult?.(r);
  }

  private drop(n: string) {
    const p = this.pending.get(n);
    if (p?.timer) clearTimeout(p.timer);
    this.pending.delete(n);
  }

  /** Everything still without an answer, oldest first. */
  waiting(): Array<Record<string, unknown>> {
    return [...this.pending.values()].map((p) => p.msg);
  }

  clear() {
    for (const n of [...this.pending.keys()]) this.drop(n);
  }

  get size() {
    return this.pending.size;
  }
}

/** The TV's side: what each phone already sent, and what it was told. */
export class Inbox {
  private seen = new Map<string, Map<string, OutboxResult>>();

  /** The answer of an action that was already handled, or null for a new one. */
  answered(playerId: string, n: string): OutboxResult | null {
    return this.seen.get(playerId)?.get(n) ?? null;
  }

  note(playerId: string, n: string, r: OutboxResult) {
    let m = this.seen.get(playerId);
    if (!m) this.seen.set(playerId, (m = new Map()));
    m.set(n, r);
    // Far more than a phone can have on its way at once.
    if (m.size > 120) m.delete(m.keys().next().value as string);
  }
}

/**
 * The TV stamps what it sends (always growing), and the phone keeps the newest: the same
 * state may come on two roads, and a slow old one must not undo a fast new one.
 */
export class Stamper {
  private last = 0;
  next(now = Date.now()) {
    this.last = Math.max(now, this.last + 1);
    return this.last;
  }
}

export class NewestOnly {
  private last = new Map<string, number>();
  /** Whether to take this message. A much older stamp is another TV's clock: taken. */
  take(kind: string, at: number | undefined): boolean {
    if (at === undefined) return true;
    const was = this.last.get(kind);
    if (was !== undefined && at <= was && was - at < 15_000) return false;
    this.last.set(kind, at);
    return true;
  }
  newest(kind: string) {
    return this.last.get(kind) ?? 0;
  }
  reset() {
    this.last.clear();
  }
}
