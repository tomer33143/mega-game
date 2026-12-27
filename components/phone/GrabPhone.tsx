'use client';

import React, { useEffect, useRef, useState } from 'react';
import { GrabCardBack } from '@/components/grab/GrabCard';
import { PET_NAME, StatueArt } from '@/components/grab/Statue';
import { useHostClock } from '@/components/ui/useHostClock';
import { PrivateGrabState, PublicGrabState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './GrabPhone.module.css';

/**
 * Stage 6, "חטוף!" on the phone: a pure reaction remote. The face-up cards are only
 * on the TV: you have to look up, like at a real table.
 *
 * Stage 6.5 layout (after the playtest, where people hit the wrong button): the round
 * statue button on top (about 45% of the height, always live), then a 40px gap, then
 * a big "draw" button (about 40%), grey and dead when it is not my turn. Between
 * them my own two counters: cards in hand and face-up cards. Both buttons react on
 * pointer-down with a buzz, no text selection, no long-press menu.
 */
export function GrabPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicGrabState;
  me: PrivateGrabState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const seat = view.seats.find((s) => s.id === meId);
  const hand = me?.hand ?? seat?.hand ?? 0;
  const faceUp = seat?.pile ?? 0;
  const myTurn = !!me?.myTurn && !view.freeUntil && !view.outAt;
  const hostNow = useHostClock(view.now, myTurn, 100);
  const turnLeft = myTurn && view.turnEndsAt ? Math.max(0, view.turnEndsAt - hostNow) : 0;

  // Buzz when the turn comes to me.
  useEffect(() => {
    if (myTurn) vibrate(20);
  }, [myTurn, view.draws]);

  // What the last grab meant for me.
  const g = view.grab;
  const gKey = g ? `${g.by}:${g.at}` : '';
  const seen = useRef(gKey);
  const [banner, setBanner] = useState<{ kind: string; text: string } | null>(null);
  useEffect(() => {
    if (!g || gKey === seen.current) return;
    seen.current = gKey;
    const got = g.collected[meId] ?? 0;
    const name = byId.get(g.by)?.name ?? 'מישהו';
    let b: { kind: string; text: string } | null = null;
    if (g.by === meId && g.kind !== 'wrong') {
      triggerSuccessHaptic();
      b = { kind: 'win', text: g.kind === 'free' ? 'חטפת! הערימה הלכה למרכז' : 'חטפת! 🎉' };
    } else if (g.by === meId) {
      vibrate([120, 60, 120, 60, 200]);
      b = { kind: 'bad', text: `טעות! אספת ${got} קלפים` };
    } else if (got > 0) {
      vibrate([150, 50, 150]);
      b = { kind: 'bad', text: `${name} היה/תה מהיר/ה. קיבלת ${got} קלפים` };
    } else {
      b = { kind: 'info', text: `${name} חטף/ה` };
    }
    setBanner(b);
    const t = setTimeout(() => setBanner(null), 2200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gKey]);

  const draw = () => {
    if (!myTurn || hand <= 0) return;
    vibrate(25);
    soundManager.effect('card');
    onAction({ type: 'draw' });
  };
  const grab = () => {
    if (view.stage !== 'play') return;
    vibrate(35);
    onAction({ type: 'grab' });
  };

  if (view.stage === 'intro')
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>{view.pet === 'cat' ? '🐱' : '🐶'} חטוף!</h2>
        <p className={styles.rule}>
          הופכים קלף בתור. כשלשניים יש אותו סמל בטלוויזיה, חוטפים את {PET_NAME[view.pet]}!
        </p>
        <p className={styles.rule}>
          הכי מהיר/ה מנצח/ת, האיטי/ת אוסף/ת את הקלפים. חטיפה בלי התאמה: אוספים הכל.
        </p>
        <p className={styles.small}>
          קלף חטוף! כולם חוטפים · קלף שלוף! כולם שולפים · קלף צבע! מתאימים לפי צבע
        </p>
      </div>
    );

  if (view.stage === 'over') {
    const ranking = [...view.seats].sort(
      (a, b) =>
        (a.id === view.winner ? -1 : a.hand + a.pile) -
        (b.id === view.winner ? -1 : b.hand + b.pile),
    );
    const place = ranking.findIndex((s) => s.id === meId) + 1;
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>{view.winner === meId ? '🏆 ניצחת!' : '🏁 נגמר!'}</h2>
        <div className={styles.place}>מקום {place}</div>
        <p className={styles.small}>
          {view.winner ? `${byId.get(view.winner)?.name ?? ''} נפטר/ה מכל הקלפים` : 'נגמר הזמן'}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.status}>
        {view.mode === 'color' && <span className={styles.tag}>🎨 התאמה לפי צבע</span>}
        {view.freeUntil && (
          <span className={styles.tag} data-hot="">
            ✋ כולם חוטפים!
          </span>
        )}
        {view.outAt && <span className={styles.tag}>🃏 כולם שולפים!</span>}
        {view.stage === 'grab' && <span className={styles.tag}>✋ חטיפה!</span>}
      </div>

      <button
        type="button"
        className={styles.statue}
        data-armed={view.stage === 'play' ? '' : undefined}
        onPointerDown={(e) => {
          e.preventDefault();
          grab();
        }}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={`לחטוף את ${PET_NAME[view.pet]}`}
      >
        <span className={styles.ring} />
        <StatueArt pet={view.pet} className={styles.pet} />
        <span className={styles.statueText}>חטוף!</span>
      </button>

      <div className={styles.counters}>
        <span className={styles.counter}>
          <span className={styles.miniBack}>
            <GrabCardBack />
          </span>
          <b key={`h${hand}`}>{hand}</b> ביד
        </span>
        <span className={styles.counter}>
          <span className={styles.miniUp} />
          <b key={`p${faceUp}`}>{faceUp}</b> גלויים
        </span>
      </div>

      <button
        type="button"
        className={styles.hand}
        data-turn={myTurn ? '' : undefined}
        data-empty={hand ? undefined : ''}
        disabled={!myTurn || hand <= 0}
        aria-disabled={!myTurn || hand <= 0}
        onPointerDown={(e) => {
          e.preventDefault();
          draw();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className={styles.stack}>
          {hand > 2 && <GrabCardBack className={styles.back3} />}
          {hand > 1 && <GrabCardBack className={styles.back2} />}
          {hand > 0 && <GrabCardBack className={styles.back1} />}
        </span>
        <span className={styles.handText}>
          {myTurn ? (
            <em>
              🃏 שלוף/י קלף!
              <i style={{ width: `${(turnLeft / 4000) * 100}%` }} />
            </em>
          ) : hand <= 0 ? (
            <span className={styles.wait}>אין קלפים ביד</span>
          ) : view.turn ? (
            <span className={styles.wait}>תורו/ה של {byId.get(view.turn)?.name ?? '...'}</span>
          ) : (
            <span className={styles.wait}>שלוף/י קלף</span>
          )}
        </span>
      </button>

      {banner && (
        <div key={gKey} className={styles.banner} data-kind={banner.kind}>
          {banner.text}
        </div>
      )}
    </div>
  );
}
