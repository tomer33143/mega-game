'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TriplesCard } from '@/components/triples/TriplesCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { PrivateTriplesState, PublicPlayer, PublicTriplesState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './TriplesPhone.module.css';

/**
 * Stage 6, "שלישייה" on the phone: every card on the table (no scrolling), tap
 * three to pick them (they lift and glow in my colour), and the big "שלישייה!" button.
 * Stage 6.5, real time: pressing "שלישייה!" marks the three cards as sent at once
 * (no waiting for the host), and when one of my picked cards is taken by someone
 * else the whole pick resets, with a short note and no penalty.
 */
export function TriplesPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicTriplesState;
  me: PrivateTriplesState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const [picked, setPicked] = useState<number[]>([]);
  /** Cards I sent, until the host answers or the table changes. */
  const [sent, setSent] = useState<number[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const hostNow = useHostClock(view.now, view.stage === 'play');

  // Cards that left the table leave my picks too.
  const onBoard = useMemo(() => new Set(view.board), [view.board]);
  useEffect(() => {
    setPicked((p) => {
      if (p.every((c) => onBoard.has(c))) return p;
      // Someone took one of my cards: start over, no harm done.
      if (!sent) setNote('הקלף נלקח, בוחרים מחדש');
      return [];
    });
    setSent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onBoard]);
  // A lost answer never leaves the phone stuck on "sent".
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), 2500);
    return () => clearTimeout(t);
  }, [sent]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 1400);
    return () => clearTimeout(t);
  }, [note]);

  // Feedback from the host on my last claim.
  const fb = me?.feedback ?? null;
  const fbKey = fb ? `${fb.kind}:${fb.at}` : '';
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  const firstFb = useRef(fbKey);
  useEffect(() => {
    if (!fb || fbKey === firstFb.current) return;
    firstFb.current = '';
    setSent(null);
    if (fb.kind === 'ok') {
      triggerSuccessHaptic();
      soundManager.effect('correct');
      setBanner({ kind: 'ok', text: 'שלישייה! +1' });
      setPicked([]);
    } else if (fb.kind === 'wrong') {
      vibrate([60, 40, 60]);
      soundManager.effect('wrong');
      setBanner({ kind: 'wrong', text: 'טעות! מחכים 4 שניות' });
      setPicked([]);
    } else {
      vibrate(25);
      const name = fb.by ? (byId.get(fb.by)?.name ?? 'מישהו') : 'מישהו';
      setBanner({ kind: 'taken', text: `אופס! ${name} הקדים/ה אותך` });
      setPicked([]);
    }
    const t = setTimeout(() => setBanner(null), 1800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbKey]);

  const lockedMs = me?.lockedUntil ? Math.max(0, me.lockedUntil - hostNow) : 0;
  const locked = lockedMs > 0;
  const ready = picked.length === 3 && !locked && !sent && view.stage === 'play';

  const tap = (c: number) => {
    if (view.stage !== 'play' || locked || sent) return;
    vibrate(8);
    setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length >= 3 ? p : [...p, c]));
  };
  const claim = () => {
    if (!ready) return;
    vibrate(20);
    setSent(picked);
    onAction({ type: 'claim', cards: picked, v: view.boardVersion });
  };

  const mySets = view.sets[meId] ?? 0;
  const ranking = [...view.playerIds].sort((a, b) => (view.scores[b] ?? 0) - (view.scores[a] ?? 0));
  const myPlace = ranking.indexOf(meId) + 1;

  if (view.stage === 'intro' || view.stage === 'setup')
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>🔺 שלישייה</h2>
        <p className={styles.rule}>
          שלושה קלפים שבכל תכונה (צורה, צבע, כמות, מילוי) <b>כולם זהים</b> או <b>כולם שונים</b>.
        </p>
        <p className={styles.rule}>
          מסמנים שלושה ולוחצים &quot;שלישייה!&quot;. טעות נועלת ל-4 שניות.
        </p>
        <div className={styles.introCards}>
          {[0, 40, 80].map((c) => (
            <div key={c} className={styles.introCard}>
              <TriplesCard id={c} />
            </div>
          ))}
        </div>
        <p className={styles.small}>
          {view.stage === 'setup'
            ? 'בוחרים בטלוויזיה: משחק קצר, או כל החבילה'
            : 'דוגמה: הכל שונה. מתחילים עוד רגע...'}
        </p>
      </div>
    );

  if (view.stage === 'over')
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>🏁 נגמר!</h2>
        <div className={styles.over}>
          <span className={styles.place}>מקום {myPlace}</span>
          <span className={styles.mine}>{mySets} שלישיות</span>
        </div>
        <p className={styles.small}>הפרס מתחלק לפי הנקודות</p>
      </div>
    );

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        <span className={styles.score}>
          <b>{mySets}</b> שלישיות
        </span>
        <span className={styles.left}>
          נשארו {Math.max(0, view.target - view.totalSets)} · בחפיסה {view.deckLeft}
        </span>
      </div>

      <div className={styles.grid} data-n={view.board.length} data-locked={locked ? '' : undefined}>
        {view.board.map((c) => (
          <button
            key={c}
            type="button"
            className={styles.card}
            data-on={picked.includes(c) ? '' : undefined}
            data-sent={sent?.includes(c) ? '' : undefined}
            onPointerDown={(e) => {
              e.preventDefault();
              tap(c);
            }}
          >
            <TriplesCard id={c} />
          </button>
        ))}
      </div>

      <div className={styles.foot}>
        {locked ? (
          <div className={styles.lock}>
            🔒 טעות! עוד <b>{Math.ceil(lockedMs / 1000)}</b> שניות
            <i style={{ width: `${(lockedMs / 4000) * 100}%` }} />
          </div>
        ) : (
          <button
            type="button"
            className={styles.claim}
            data-ready={ready ? '' : undefined}
            onPointerDown={(e) => {
              e.preventDefault();
              claim();
            }}
          >
            {sent
              ? '⏳ נשלח...'
              : picked.length === 3
                ? 'שלישייה!'
                : `שלישייה! (${picked.length}/3)`}
          </button>
        )}
      </div>

      {note && !banner && (
        <div className={styles.banner} data-kind="taken">
          {note}
        </div>
      )}
      {banner && (
        <div key={fbKey} className={styles.banner} data-kind={banner.kind}>
          {banner.text}
        </div>
      )}
    </div>
  );
}
