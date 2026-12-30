'use client';

import React, { useEffect, useState } from 'react';
import { useHostClock } from '@/components/ui/useHostClock';
import { CUPS_REVEAL } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import { CUP_COUNT, type PrivateCupsState, type PublicCupsState } from '@/lib/protocol/cups';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './CupsPhone.module.css';

/**
 * Stage 23, הכוסות של הקוסם on the phone: the same five cups, in the order of the screen.
 * They wake up when the shuffle ends; a second touch changes the choice until time is up.
 */
export function CupsPhone({
  meId,
  view,
  me,
  onAction,
}: {
  meId: string;
  view: PublicCupsState;
  me: PrivateCupsState | null;
  onAction: (action: unknown) => void;
}) {
  const { stage, round, results } = view;
  const now = useHostClock(view.now, true, 100);
  const open = stage === 'pick';
  const [touched, setTouched] = useState<{ round: number; cup: number } | null>(null);
  const confirmed = me?.round === round ? me.pick : null;
  // The TV has it (or never got it): what it says counts.
  useEffect(() => {
    if (!touched) return;
    const t = setTimeout(() => setTouched(null), 1500);
    return () => clearTimeout(t);
  }, [touched, confirmed]);
  const mine = touched?.round === round ? touched.cup : confirmed;

  useEffect(() => {
    if (open) vibrate(40);
  }, [open, round]);

  // The TV tells the story first.
  const result = results?.find((r) => r.id === meId) ?? null;
  const shown = stage === 'reveal' && now >= view.stageStartedAt + (CUPS_REVEAL.ball + 0.5) * 1000;
  useEffect(() => {
    if (!shown || !result) return;
    if (result.right) {
      triggerSuccessHaptic();
      soundManager.effect(view.gold ? 'jackpot' : 'correct');
    } else vibrate(25);
    // Once per reveal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (stage === 'over') {
    const place = view.playerIds.filter((id) => view.scores[id] > view.scores[meId]).length + 1;
    return (
      <div className={styles.root}>
        <span className={styles.emoji}>{place === 1 ? '🏆' : '🪄'}</span>
        <h2>מקום {place}</h2>
        <p>
          {view.scores[meId]} נקודות, מצאת {view.hits[meId]} מתוך {view.rounds}
        </p>
      </div>
    );
  }

  const left = Math.max(0, Math.ceil((view.stageEndsAt - now) / 1000));
  const title =
    stage === 'show'
      ? 'הביטו בטלוויזיה: איפה הכדור?'
      : stage === 'shuffle'
        ? 'עוקבים אחרי הכוס!'
        : open
          ? 'באיזו כוס הכדור?'
          : !shown || !result
            ? 'ומה יש בכוס שלך?'
            : result.right
              ? view.gold
                ? 'מצאת את כדור הזהב!'
                : 'מצאת!'
              : result.pick === null
                ? 'לא בחרת הפעם'
                : 'הכדור ברח...';
  return (
    <div className={styles.root} data-gold={view.gold ? '' : undefined}>
      <h2>{title}</h2>
      <div className={styles.row} dir="ltr" data-open={open ? '' : undefined}>
        {Array.from({ length: CUP_COUNT }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`כוס ${i + 1}`}
            disabled={!open}
            data-mine={mine === i ? '' : undefined}
            data-up={shown && view.answer === i ? '' : undefined}
            onClick={() => {
              if (mine === i) return;
              setTouched({ round, cup: i });
              onAction({ type: 'pick', round, cup: i });
              vibrate(25);
            }}
          >
            <Cup />
            {shown && view.answer === i && <i data-gold={view.gold ? '' : undefined} />}
            <b>{i + 1}</b>
          </button>
        ))}
      </div>
      <p className={styles.note}>
        {open
          ? mine === null
            ? `${left} שניות`
            : 'אפשר עוד לשנות, עד שכולם בוחרים'
          : shown && result
            ? result.right
              ? ltr(`+${result.points}`)
              : `יש לך ${view.scores[meId]} נקודות`
            : `סיבוב ${round} מתוך ${view.rounds}, שווה ${view.points} נקודות`}
      </p>
    </div>
  );
}

/** One of the magician's cups, mouth down. */
export function Cup() {
  return (
    <svg viewBox="0 0 60 78" aria-hidden>
      <path d="M13 6 Q30 0 47 6 L56 70 Q30 80 4 70 Z" fill="#2257d8" />
      <path d="M13 6 Q30 0 47 6 L48.4 16 Q30 10 11.6 16 Z" fill="#4d7ff0" />
      <path d="M17 8 L11 70 Q14 72 20 73 L24 7 Z" fill="#fff" opacity="0.22" />
      <path d="M5.4 60 Q30 70 54.6 60 L56 70 Q30 80 4 70 Z" fill="#f2c14e" />
      <path d="M8.4 40 Q30 49 51.6 40 L52.1 44 Q30 53 7.9 44 Z" fill="#f2c14e" />
    </svg>
  );
}
