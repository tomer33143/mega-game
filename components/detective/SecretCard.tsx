'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './SecretCard.module.css';

/**
 * Stage 13: the face-down card of the detective games. It is open only while the finger
 * is on it, and the back is the same for everyone: no colour, mark or timing that a
 * neighbour on the couch could read. `children` (the secret side) is not even in the
 * page while the card is closed.
 *
 * `big`: in the middle of the screen, right after the deal. Else: a small card in the
 * corner; holding it opens a big one over the screen.
 */
export function SecretCard({
  big = false,
  children,
  onPeeked,
  label = 'להחזיק כדי להציץ',
}: {
  big?: boolean;
  children: React.ReactNode;
  /** After the first look, when the finger lifts. */
  onPeeked?: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const peekedRef = useRef(onPeeked);
  peekedRef.current = onPeeked;

  const close = useCallback(() => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    peekedRef.current?.();
  }, []);
  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No such pointer (a synthetic event): leaving the card closes it anyway.
    }
    openRef.current = true;
    setOpen(true);
    vibrate(12);
    soundManager.tick(0.1);
  };
  // Anything that takes the finger or the screen away closes it.
  useEffect(() => {
    if (!open) return;
    window.addEventListener('blur', close);
    window.addEventListener('pointerup', close);
    window.addEventListener('pointercancel', close);
    document.addEventListener('visibilitychange', close);
    return () => {
      window.removeEventListener('blur', close);
      window.removeEventListener('pointerup', close);
      window.removeEventListener('pointercancel', close);
      document.removeEventListener('visibilitychange', close);
    };
  }, [open, close]);

  const face = <div className={styles.face}>{children}</div>;
  return (
    <>
      <button
        type="button"
        className={styles.card}
        data-big={big ? '' : undefined}
        data-testid="secret-card"
        aria-label={label}
        onPointerDown={start}
        onContextMenu={(e) => e.preventDefault()}
      >
        {open && big ? face : <Back />}
      </button>
      {big && <p className={styles.label}>{open ? 'משחררים והקלף נסגר' : `👆 ${label}`}</p>}
      {open &&
        !big &&
        createPortal(
          <div className={styles.over}>
            <div className={styles.card} data-big="">
              {face}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The same back for everyone. */
function Back() {
  return (
    <span className={styles.back} aria-hidden>
      <i>🔎</i>
    </span>
  );
}
