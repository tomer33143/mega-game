'use client';

import React, { useEffect, useRef, useState } from 'react';
import { REACTION_EMOJIS, REACTION_WORDS } from '@/lib/evening/fx';
import { REACTION_COOLDOWN_MS } from '@/lib/economy/config';
import { vibrate } from '@/lib/sound';
import styles from './ReactionButton.module.css';

/**
 * Stage 4.5 M6: a small button in the phone's top bar. A tap opens a row of
 * emojis; the chosen one floats over you on the TV. Rate limited (the host
 * enforces it too).
 */
export function ReactionButton({ onSend }: { onSend: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [coolUntil, setCoolUntil] = useState(0);
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const cooling = Date.now() < coolUntil;
  const send = (e: string) => {
    if (Date.now() < coolUntil) return;
    onSend(e);
    vibrate(12);
    setOpen(false);
    setCoolUntil(Date.now() + REACTION_COOLDOWN_MS);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => tick((n) => n + 1), REACTION_COOLDOWN_MS);
  };
  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={styles.toggle}
        data-open={open ? '' : undefined}
        data-cooling={cooling ? '' : undefined}
        style={{ ['--cool' as string]: `${REACTION_COOLDOWN_MS}ms` }}
        aria-label="תגובה על המסך"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        😀
      </button>
      {open && (
        <div className={styles.row} role="menu">
          {REACTION_EMOJIS.map((e) => (
            <button key={e} type="button" className={styles.emoji} onClick={() => send(e)}>
              {e}
            </button>
          ))}
          {REACTION_WORDS.map((w) => (
            <button
              key={w}
              type="button"
              role="menuitem"
              className={styles.word}
              onClick={() => send(w)}
            >
              {w}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
