'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Stage 6: the host's clock on a phone or the TV page, from the `now` a view was
 * projected at. Re-renders every `tickMs` while `active`, so countdowns stay live.
 * Returns the host time now (approximately: network delay is ignored).
 */
export function useHostClock(viewNow: number, active = true, tickMs = 100): number {
  const offset = useRef(Date.now() - viewNow);
  useEffect(() => {
    offset.current = Date.now() - viewNow;
  }, [viewNow]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((x) => x + 1), tickMs);
    return () => clearInterval(t);
  }, [active, tickMs]);
  return Date.now() - offset.current;
}
