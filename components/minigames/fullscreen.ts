import { useEffect, useState } from 'react';

/** A phone screen that fills the phone and lies sideways (the gamepads, the drawing board). */

export const fsSupported = () =>
  typeof document !== 'undefined' &&
  typeof document.documentElement.requestFullscreen === 'function';

/** Full screen as the phone is held, with no lock of its direction. */
export async function fillScreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Refused (iPhone Safari has no full screen for pages): the CSS layer still fills.
  }
}

export async function goFullscreen() {
  await fillScreen();
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.('landscape');
  } catch {
    // Most browsers only lock in full screen, some never: the rotate sign covers it.
  }
}

export function useLandscape(): boolean {
  const [land, setLand] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape)');
    const on = () => setLand(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    window.addEventListener('resize', on);
    return () => {
      mq.removeEventListener?.('change', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return land;
}

export function useFullscreen(): boolean {
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    on();
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  return fs;
}
