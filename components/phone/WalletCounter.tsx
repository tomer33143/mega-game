'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useRef, useState } from 'react';
import styles from './WalletCounter.module.css';

const chips = (n: number) => n.toLocaleString('he-IL');

interface Delta {
  amount: number;
  key: number;
}

/**
 * The wallet balance on the phone. When it changes the number rolls to the new
 * value, flashes green (up) or red (down), and a "+120" / "−50" floats away;
 * a win also sprinkles a few chips into the number.
 */
export function WalletCounter({ balance }: { balance: number }) {
  const [shown, setShown] = useState(balance);
  const [delta, setDelta] = useState<Delta | null>(null);
  const prev = useRef(balance);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    const from = prev.current;
    prev.current = balance;
    if (from === balance) return;
    setDelta((d) => ({ amount: balance - from, key: (d?.key ?? 0) + 1 }));
    const start = performance.now();
    const dur = 900;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setShown(Math.round(from + (balance - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
    const clear = setTimeout(() => setDelta(null), 1800);
    return () => {
      clearTimeout(clear);
      if (raf.current) cancelAnimationFrame(raf.current);
      setShown(balance);
    };
  }, [balance]);

  const dir = delta ? (delta.amount > 0 ? 'up' : 'down') : undefined;
  return (
    <span className={styles.root} data-testid="phone-balance">
      <span key={delta?.key ?? 0} className={styles.value} data-dir={dir}>
        🪙 {chips(shown)}
      </span>
      {delta && (
        <span key={`d${delta.key}`} className={styles.delta} data-dir={dir} aria-hidden>
          {delta.amount > 0 ? ltr(`+${chips(delta.amount)}`) : ltr(`−${chips(-delta.amount)}`)}
        </span>
      )}
      {delta &&
        delta.amount > 0 &&
        Array.from({ length: 5 }, (_, i) => (
          <span
            key={`c${delta.key}-${i}`}
            className={styles.coin}
            style={{
              ['--x' as string]: `${(i - 2) * 16}px`,
              animationDelay: `${i * 0.08}s`,
            }}
            aria-hidden
          />
        ))}
    </span>
  );
}
