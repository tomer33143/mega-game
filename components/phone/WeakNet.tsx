'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { WeakWifiIcon } from '@/components/ui/WeakWifi';
import { WEAK_NET } from '@/lib/economy/config';
import type { PhoneLink } from '@/lib/minigames/net/rtc';
import styles from './WeakNet.module.css';

/**
 * "Your wifi is weak", on the phone it is about: the internet is off, the evening's direct
 * line fell, or the TV's pings on it come late or not at all (`LinkMeter`). A phone whose
 * network never allowed a direct line is not judged: that says nothing about its wifi.
 */
function useWeakNet(
  lineRef: React.MutableRefObject<React.MutableRefObject<PhoneLink | null> | null>,
) {
  const [weak, setWeak] = useState(false);
  useEffect(() => {
    let had = false;
    let changedAt = 0;
    let was = false;
    const t = setInterval(() => {
      const now = Date.now();
      const l = lineRef.current?.current;
      const up = l?.alive() ?? false;
      had = had || up;
      const bad = !navigator.onLine || (had && !up) || (up && l!.weak());
      if (bad !== was) {
        was = bad;
        changedAt = now;
      }
      if (now - changedAt >= (bad ? WEAK_NET.onMs : WEAK_NET.offMs)) setWeak(bad);
    }, 300);
    return () => clearInterval(t);
  }, [lineRef]);
  return weak;
}

export function WeakNet({
  lineRef,
  floating,
  instead = null,
}: {
  lineRef: React.MutableRefObject<React.MutableRefObject<PhoneLink | null> | null>;
  /** A game covers the whole phone: the sign floats over it. */
  floating: boolean;
  /** What stands in its place in the bar while the wifi is good: nothing else has to move. */
  instead?: React.ReactNode;
}) {
  const weak = useWeakNet(lineRef);
  // The words leave after a moment; the icon stays as long as it is true.
  const [words, setWords] = useState(true);
  useEffect(() => {
    setWords(true);
    if (!weak) return;
    const t = setTimeout(() => setWords(false), 5000);
    return () => clearTimeout(t);
  }, [weak]);
  if (!weak) return <>{instead}</>;
  const sign = (
    <span
      className={styles.sign}
      data-floating={floating ? '' : undefined}
      data-weak-net=""
      role="status"
      aria-label="הווייפיי חלש"
    >
      <WeakWifiIcon size="1.5em" />
      {words && <span>ווייפיי חלש</span>}
    </span>
  );
  if (!floating) return sign;
  return (
    <>
      {instead}
      {createPortal(sign, document.body)}
    </>
  );
}
