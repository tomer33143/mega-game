'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Logo3D } from '@/components/brand/Logo';
import { Button } from '@/components/ui';
import { RECOVERY } from '@/lib/economy/config';
import { askResume, isStaleBuild, nextStep, noteCrash, type RecoveryStep } from '@/lib/recovery';
import styles from './Recovery.module.css';

/**
 * Instead of a dead page: starts it over by itself, from the same moment. Only when it keeps
 * breaking does it stop and ask what to do.
 */
export function Recovery({ error, reset }: { error: Error; reset: () => void }) {
  const [step, setStep] = useState<RecoveryStep>('resume');
  const [tv, setTv] = useState(false);
  const handled = useRef<Error | null>(null);
  const resetRef = useRef(reset);
  resetRef.current = reset;

  const again = (how: 'resume' | 'skip') => {
    askResume(how);
    // In place, so the full screen and the sound stay on.
    if (isStaleBuild(error)) window.location.reload();
    else resetRef.current();
  };
  const againRef = useRef(again);
  againRef.current = again;

  useEffect(() => {
    if (handled.current === error) return;
    handled.current = error;
    const path = window.location.pathname;
    setTv(path.startsWith('/tv'));
    noteCrash(path, error);
    const next = nextStep();
    setStep(next);
    if (next !== 'ask') setTimeout(() => againRef.current(next), RECOVERY.waitMs);
  }, [error]);

  return (
    <main className={styles.root} role="alert">
      <Logo3D className={styles.logo} />
      {step !== 'ask' ? (
        <>
          <h1>רגע, מסדרים את הבמה...</h1>
          <p>הייתה תקלה קטנה. חוזרים לבד, והצ׳יפים שמורים.</p>
        </>
      ) : (
        <>
          <h1>התקלה חוזרת</h1>
          <p>
            {tv
              ? 'הערב שמור במחשב הזה. איך ממשיכים?'
              : 'המקום שלך בחדר שמור. כדאי לנסות שוב עוד רגע.'}
          </p>
          <div className={styles.buttons}>
            {tv && (
              <Button size="lg" variant="primary" onClick={() => again('skip')}>
                ⏭ להמשיך בלי המשחק הזה
              </Button>
            )}
            <Button
              size="lg"
              variant={tv ? 'ghost' : 'primary'}
              onClick={() => window.location.reload()}
            >
              🔄 לטעון את הדף מחדש
            </Button>
          </div>
          <small dir="ltr">{error.message.slice(0, 160)}</small>
        </>
      )}
    </main>
  );
}
