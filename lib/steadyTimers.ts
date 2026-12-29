/**
 * The TV's clock keeps going when its window is hidden behind another one. The browser slows
 * the timers of a hidden page to one a second, and after a few minutes to one a minute: phones
 * that asked to come back got their answer a minute late, and gave up. A worker's timers are not
 * slowed, so while the page is hidden a small one knocks, and whatever is due then runs.
 */
type Fn = (...args: unknown[]) => void;
interface Natives {
  setTimeout: (fn: () => void, ms?: number) => number;
  clearTimeout: (id?: number) => void;
  setInterval: (fn: () => void, ms?: number) => number;
  clearInterval: (id?: number) => void;
}

const BEAT_MS = 25;

export class SteadyTimers {
  private due = new Map<number, { at: number; every: number | null; run: () => void }>();

  constructor(
    private native: Natives,
    private now: () => number = () => performance.now(),
  ) {}

  setTimeout = (fn: Fn, ms = 0, ...args: unknown[]): number => {
    const id = this.native.setTimeout(() => {
      this.due.delete(id);
      fn(...args);
    }, ms);
    this.due.set(id, { at: this.now() + ms, every: null, run: () => fn(...args) });
    return id;
  };

  setInterval = (fn: Fn, ms = 0, ...args: unknown[]): number => {
    const every = Math.max(1, ms);
    const id = this.native.setInterval(() => {
      const t = this.due.get(id);
      // (A knock did this round already.)
      if (!t || t.at - this.now() > every / 2) return;
      t.at = this.now() + every;
      fn(...args);
    }, ms);
    this.due.set(id, { at: this.now() + every, every, run: () => fn(...args) });
    return id;
  };

  /** (One list for both kinds, as in the browser.) */
  clear = (id?: number) => {
    if (id === undefined || id === null) return;
    this.due.delete(id);
    this.native.clearTimeout(id);
    this.native.clearInterval(id);
  };

  /** Runs what is late, in its order. */
  knock() {
    const now = this.now();
    const late = [...this.due].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at);
    for (const [id, t] of late) {
      // An earlier one may have cleared it.
      if (this.due.get(id) !== t) continue;
      if (t.every === null) this.clear(id);
      // Rounds that were missed are missed, as with the browser's own.
      else t.at = Math.max(t.at + t.every, now);
      try {
        t.run();
      } catch (e) {
        console.error(e);
      }
    }
  }
}

let on = false;

/** For the TV's page, once, before its other timers. */
export function keepTimersSteady() {
  if (on || typeof window === 'undefined' || typeof Worker !== 'function') return;
  let worker: Worker;
  try {
    const code = `let t=0;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),${BEAT_MS})}`;
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  } catch {
    return;
  }
  on = true;
  const w = window as unknown as Natives;
  const steady = new SteadyTimers({
    setTimeout: w.setTimeout.bind(window),
    clearTimeout: w.clearTimeout.bind(window),
    setInterval: w.setInterval.bind(window),
    clearInterval: w.clearInterval.bind(window),
  });
  Object.assign(window, {
    setTimeout: steady.setTimeout,
    setInterval: steady.setInterval,
    clearTimeout: steady.clear,
    clearInterval: steady.clear,
  });
  worker.onmessage = () => {
    if (document.hidden) steady.knock();
  };
  const look = () => worker.postMessage(document.hidden);
  document.addEventListener('visibilitychange', look);
  look();
  // A page that holds a lock is not frozen altogether.
  void navigator.locks
    ?.request('mega-game-tv', { mode: 'shared' }, () => new Promise(() => undefined))
    .catch(() => undefined);
}
