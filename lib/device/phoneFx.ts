/**
 * Stage 2, M7: light effects on weak phones. Decided once per session:
 *  - the user asked the system for reduced motion, or
 *  - the device reports little memory (≤ 2 GB) or few cores (≤ 2), or
 *  - a short frame-rate probe right after load averages under 40 fps.
 * The result is written to <html data-fx="low">; globals.css drops blur/drop-shadow
 * filters there, and components can ask `isLowFx()` to draw less.
 */
const KEY = 'mega_game_phone_fx';
const PROBE_FRAMES = 60;
const LOW_FPS = 40;

export type PhoneFx = 'full' | 'low';

export function isLowFx(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.fx === 'low';
}

function apply(fx: PhoneFx) {
  document.documentElement.dataset.fx = fx;
  try {
    sessionStorage.setItem(KEY, fx);
  } catch {
    /* private mode */
  }
}

function staticHint(): PhoneFx | null {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'low';
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) return 'low';
  if (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency <= 2) return 'low';
  return null;
}

/** Call once on the phone page. Returns a cleanup for the probe. */
export function initPhoneFx(): () => void {
  if (typeof window === 'undefined') return () => {};
  let saved: string | null = null;
  try {
    saved = sessionStorage.getItem(KEY);
  } catch {
    /* ignore */
  }
  if (saved === 'low' || saved === 'full') {
    document.documentElement.dataset.fx = saved;
    return () => {};
  }
  const hint = staticHint();
  if (hint) {
    apply(hint);
    return () => {};
  }
  document.documentElement.dataset.fx = 'full';
  let frames = 0;
  let start = 0;
  let raf = 0;
  const step = (t: number) => {
    if (document.hidden) return; // a background tab is throttled: no verdict
    if (!start) start = t;
    else frames++;
    if (frames >= PROBE_FRAMES) {
      const fps = (frames * 1000) / (t - start);
      apply(fps < LOW_FPS ? 'low' : 'full');
      return;
    }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
