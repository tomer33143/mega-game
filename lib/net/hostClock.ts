import { CLOCK_PING_GAP_MS, CLOCK_PINGS } from '@/lib/economy/config';

/**
 * Stage 18: what time is it on the TV? A phone asks a few times and believes the answer
 * that came back fastest, because a fast round trip leaves the least room for error.
 */
export interface ClockSample {
  /** On the phone's clock: asked, and got the answer. */
  sent: number;
  got: number;
  /** On the TV's clock: heard the question, and sent the answer (it answers in batches). */
  heard: number;
  answered: number;
}

export const roundTrip = (s: ClockSample) => s.got - s.sent - (s.answered - s.heard);

/** TV time − phone time, from the sample with the shortest round trip; null with none. */
export function bestOffset(samples: readonly ClockSample[]): number | null {
  let best: ClockSample | null = null;
  for (const s of samples) if (!best || roundTrip(s) < roundTrip(best)) best = s;
  return best && (best.heard - best.sent + (best.answered - best.got)) / 2;
}

/** The phone's side. `PhoneController` gives it a way to ask and passes it the answers. */
class HostClock {
  private ask: ((t: number) => void) | null = null;
  private samples: ClockSample[] = [];
  private timers: Array<ReturnType<typeof setTimeout>> = [];

  connect(ask: ((t: number) => void) | null) {
    this.ask = ask;
  }
  /** Asks a few times; the answers of the last three rounds are kept. */
  sync() {
    this.timers.forEach(clearTimeout);
    const wait = Math.random() * CLOCK_PING_GAP_MS;
    this.timers = Array.from({ length: CLOCK_PINGS }, (_, i) =>
      setTimeout(() => this.ask?.(Date.now()), wait + i * CLOCK_PING_GAP_MS),
    );
  }
  answer(sample: ClockSample) {
    if (sample.got - sample.sent > 5000 || roundTrip(sample) < 0) return;
    this.samples = [...this.samples, sample].slice(-CLOCK_PINGS * 3);
  }
  /** A moment of this phone on the TV's clock, or null when the TV never answered. */
  toHost(local: number): number | null {
    const offset = bestOffset(this.samples);
    return offset === null ? null : local + offset;
  }
  /** After a reconnect it may be another TV. */
  reset() {
    this.samples = [];
  }
}

export const hostClock = new HostClock();
