'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useHostClock } from '@/components/ui/useHostClock';
import { STOP_REVEAL } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import { hostClock } from '@/lib/net/hostClock';
import type { PrivateStopState, PublicStopState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './StopPhone.module.css';

/** The nearest press of this phone, in hundredths of a second. */
const BEST_KEY = 'mega_game_stop_best_v1';

/**
 * Stage 18, עצירה מושלמת on the phone: one giant button and no timer. The touch is timed
 * here, on the TV's clock (`hostClock`), so the network never costs a hundredth.
 */
export function StopPhone({
  meId,
  view,
  me,
  onAction,
}: {
  meId: string;
  view: PublicStopState;
  me: PrivateStopState | null;
  onAction: (action: unknown) => void;
}) {
  const { stage, round } = view;
  const playing = stage === 'lead' || stage === 'wait';
  const now = useHostClock(view.now, true, 100);

  // A new round: ask the TV what time it is, while the target is still on the screen.
  useEffect(() => {
    if (stage === 'lead') hostClock.sync();
  }, [stage, round]);

  const [sent, setSent] = useState(0);
  const confirmed = me?.round === round && me.pressed;
  const sentAt = useRef(0);
  // The press never reached the TV (or came a breath too early): the button is back.
  useEffect(() => {
    if (sent !== round || confirmed) return;
    const t = setTimeout(() => setSent(0), 1500);
    return () => clearTimeout(t);
  }, [sent, round, confirmed]);

  const open = (stage === 'wait' || (stage === 'lead' && now >= view.hiddenAt)) && playing;
  const pressed = confirmed || sent === round;
  const press = (e: React.PointerEvent) => {
    if (!open || pressed) return;
    // When the finger landed, not when the browser got around to telling us.
    const lag = Math.max(0, Math.min(250, performance.now() - e.timeStamp));
    const local = Date.now() - lag;
    sentAt.current = local;
    setSent(round);
    onAction({ type: 'stop', round, t: hostClock.toHost(local) });
    vibrate(35);
  };

  // The TV tells the story first; the phone only then.
  /** This round beat everything this phone has done before. */
  const [record, setRecord] = useState(false);
  const mine = view.results?.findIndex((r) => r.id === meId) ?? -1;
  const result = mine >= 0 ? view.results![mine] : null;
  const shown =
    stage === 'reveal' &&
    !!result &&
    now >=
      view.stageStartedAt +
        (STOP_REVEAL.start + (view.playerIds.length - 1 - mine) * STOP_REVEAL.each + 0.5) * 1000;
  useEffect(() => {
    if (!shown || !result) return;
    const off = result.diff === null ? null : Math.abs(result.diff);
    const best = Number(localStorage.getItem(BEST_KEY) ?? NaN);
    if (off !== null && !(off >= best)) {
      localStorage.setItem(BEST_KEY, String(off));
      // The first press ever is not a record yet.
      setRecord(!Number.isNaN(best));
    } else setRecord(false);
    if (result.bull) {
      triggerSuccessHaptic();
      soundManager.effect('bull');
    } else vibrate(25);
    // Once per reveal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (playing)
    return (
      <div className={styles.root}>
        <p className={styles.target}>
          עוצרים ב-<b>{ltr((view.target / 100).toFixed(2))}</b>
        </p>
        <button
          type="button"
          className={styles.stop}
          data-open={open && !pressed ? '' : undefined}
          data-done={pressed ? '' : undefined}
          onPointerDown={press}
          onContextMenu={(e) => e.preventDefault()}
        >
          {pressed ? '✓ נרשם' : open ? 'עצור' : 'רגע...'}
        </button>
        <p className={styles.note}>
          {pressed ? 'מחכים לכולם' : open ? 'לחיצה אחת בלבד!' : 'הביטו בטלוויזיה, השעון עוד נראה'}
        </p>
      </div>
    );

  const place =
    view.playerIds.filter(
      (id) =>
        view.scores[id] > view.scores[meId] ||
        (view.scores[id] === view.scores[meId] && view.off[id] < view.off[meId]),
    ).length + 1;
  if (stage === 'over')
    return (
      <div className={styles.root} data-center="">
        <span className={styles.emoji}>{place === 1 ? '🏆' : '⏱️'}</span>
        <h2>מקום {place}</h2>
        <p className={styles.note}>{view.scores[meId]} נקודות</p>
      </div>
    );
  return (
    <div className={styles.root} data-center="">
      {!shown || !result ? (
        <>
          <span className={styles.emoji}>📺</span>
          <h2>ומי הכי קרוב?</h2>
        </>
      ) : result.diff === null ? (
        <>
          <span className={styles.emoji}>🫥</span>
          <h2>לא לחצת הפעם</h2>
        </>
      ) : (
        <>
          <span className={styles.emoji}>
            {result.bull ? '🎯' : result.place === 1 ? '🥇' : '⏱️'}
          </span>
          <h2>{result.bull ? 'בול!' : ltr((result.time! / 100).toFixed(2))}</h2>
          <p className={styles.note}>
            {result.diff === 0
              ? 'מדויק לגמרי!'
              : `${(Math.abs(result.diff) / 100).toFixed(2)} שניות ${result.diff < 0 ? 'מוקדם' : 'מאוחר'} מדי`}
          </p>
          {record && <p className={styles.record}>🏅 שיא אישי חדש!</p>}
          <p className={styles.gain}>
            {ltr(`+${result.points}`)} <small>מקום {result.place} בסיבוב</small>
          </p>
        </>
      )}
    </div>
  );
}
