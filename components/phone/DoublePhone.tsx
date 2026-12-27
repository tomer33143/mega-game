'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DoubleCard, symbolAt } from '@/components/double/DoubleCard';
import { GameIcon } from '@/components/games/GameIcon';
import { useHostClock } from '@/components/ui/useHostClock';
import { DOUBLE_GRACE_MS, DOUBLE_LOCK_SECONDS } from '@/lib/economy/config';
import { shared } from '@/lib/games/double/deck';
import { hostClock } from '@/lib/net/hostClock';
import type { PublicDoubleState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './DoublePhone.module.css';

/**
 * Stage 19, סמל כפול on the phone: my card, as big as the screen allows. The touch is timed here
 * on the TV's clock. The phone knows at once whether the symbol was right (both cards are
 * public), so a mistake locks in the same moment; the TV has the last word.
 */
export function DoublePhone({
  meId,
  view,
  players,
  onAction,
}: {
  meId: string;
  view: PublicDoubleState;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const { stage, round, order, symbols, center } = view;
  const now = useHostClock(view.now, true, 100);
  const last = view.last?.round === round ? view.last : null;
  const mineNow = stage === 'taken' && last?.by === meId;
  const card = mineNow ? center! : view.hands[meId];
  const plays = !view.tiebreak || view.tiebreak.includes(meId);

  // Ask the TV for the time before the first card, and now and then on the way.
  const sync = stage === 'count' || round % 10 === 5;
  useEffect(() => {
    if (sync) hostClock.sync();
  }, [sync]);

  const [touch, setTouch] = useState<{ round: number; symbol: string; right: boolean } | null>(
    null,
  );
  const [lock, setLock] = useState(0);
  const lockedUntil = Math.max(lock, view.locked[meId] ?? 0);
  const locked = stage !== 'over' && lockedUntil > now;
  const mine = touch?.round === round ? touch : null;
  const late = !!last && last.by !== null && last.by !== meId && !!mine?.right;

  // The touch never reached the TV: the card is open again.
  useEffect(() => {
    if (!mine?.right || stage !== 'play') return;
    const t = setTimeout(() => setTouch(null), 1500);
    return () => clearTimeout(t);
  }, [mine, stage]);
  useEffect(() => {
    if (!mineNow) return;
    triggerSuccessHaptic();
    soundManager.effect('correct');
  }, [mineNow]);
  useEffect(() => {
    if (late) vibrate([25, 40, 25]);
  }, [late]);

  const press = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!plays || locked || center === null || mineNow) return;
    if (stage !== 'play' && stage !== 'taken') return;
    if (mine?.right) return;
    const lag = Math.max(0, Math.min(250, performance.now() - e.timeStamp));
    const box = e.currentTarget.getBoundingClientRect();
    const symbol = symbolAt(
      order,
      symbols,
      card,
      ((e.clientX - box.left) / box.width) * 2 - 1,
      ((e.clientY - box.top) / box.height) * 2 - 1,
    );
    if (!symbol) return;
    const right = symbol === shared(order, symbols, card, center);
    if (stage === 'taken') {
      // Someone was first: say so, and nothing else happens.
      if (right) setTouch({ round, symbol, right });
      return;
    }
    // Nobody reads a card this fast: the finger was on its way to the last one.
    if (now - lag < view.openAt + DOUBLE_GRACE_MS) return;
    const local = Date.now() - lag;
    onAction({ type: 'tap', round, symbol, t: hostClock.toHost(local) });
    setTouch({ round, symbol, right });
    if (right) vibrate(20);
    else {
      setLock(now + DOUBLE_LOCK_SECONDS * 1000);
      vibrate([60, 40, 60]);
      soundManager.effect('wrong');
    }
  };

  if (stage === 'setup')
    return (
      <div className={styles.note}>
        <h2>
          <GameIcon id="double" size="1.5em" /> סמל כפול
        </h2>
        <p>בוחרים חפיסה בטלוויזיה...</p>
        <p>
          מסתכלים על הקלף שבטלוויזיה, ולוחצים <b>כאן, על הקלף שלך</b>, על הסמל שמופיע בשניהם.
        </p>
      </div>
    );

  const points = view.scores[meId];
  if (stage === 'over') {
    const place = view.playerIds.filter((id) => view.scores[id] > points).length + 1;
    return (
      <div className={styles.note}>
        <span className={styles.emoji}>{place === 1 ? '🏆' : '🏁'}</span>
        <h2>{place === 1 ? 'ניצחת!' : `מקום ${place}`}</h2>
        <p>לקחת {points} קלפים</p>
      </div>
    );
  }
  if (!plays)
    return (
      <div className={styles.note}>
        <span className={styles.emoji}>⚖️</span>
        <h2>קלף הכרעה!</h2>
        <p>רק בין מי שבשוויון. מסתכלים בטלוויזיה</p>
      </div>
    );

  const count = Math.min(3, Math.max(1, Math.ceil((view.stageEndsAt - now) / 1000)));
  const taker = last?.by ? players.find((p) => p.id === last.by) : null;
  const status = locked
    ? 'לא הסמל הזה...'
    : mineNow
      ? '✨ מעולה! הקלף שלך'
      : late
        ? null
        : stage === 'count'
          ? view.tiebreak
            ? 'שוויון! קלף הכרעה'
            : 'זה הקלף שלך'
          : stage === 'taken'
            ? null
            : mine?.right
              ? 'מצאת!'
              : 'איזה סמל מופיע גם בטלוויזיה?';
  return (
    <div className={styles.root}>
      <p className={styles.status} data-late={late ? '' : undefined}>
        {status ??
          (taker ? (
            <>
              {late && 'מאוחר מדי, '}
              <bdi>{taker.name}</bdi> לקח/ה
            </>
          ) : (
            'אף אחד לא מצא'
          ))}
      </p>
      {mineNow && (
        // I was right: the old card gives one last glow and slips away, and the new one
        // glides in clean. The found symbol shines only on the card it was found on.
        <div className={styles.swap} key={`w${round}`}>
          <div className={`${styles.card} ${styles.goes}`}>
            <DoubleCard
              order={order}
              symbols={symbols}
              card={view.hands[meId]}
              mark={last!.symbol}
            />
          </div>
          <div className={`${styles.card} ${styles.comes}`}>
            <DoubleCard order={order} symbols={symbols} card={card} />
          </div>
          <span className={styles.sparks} aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} style={{ ['--a' as string]: `${i * 30}deg` }} />
            ))}
          </span>
          <b className={styles.plus} dir="ltr">
            +1
          </b>
        </div>
      )}
      <div
        className={styles.card}
        // Its own kind of key: a bare number met the points' key below, and React then left a
        // copy of the card on the screen at every change.
        key={`card${card}`}
        hidden={mineNow}
        data-locked={locked ? '' : undefined}
        data-testid="double-card"
        onPointerDown={press}
        onContextMenu={(e) => e.preventDefault()}
      >
        <DoubleCard
          order={order}
          symbols={symbols}
          card={card}
          mark={mine && (mine.right || locked) ? mine.symbol : null}
          tone={mine && !mine.right ? 'bad' : 'good'}
        />
        {locked && <b className={styles.lock}>{Math.ceil((lockedUntil - now) / 1000)}</b>}
        {stage === 'count' && (
          <b className={styles.count} key={count}>
            {count}
          </b>
        )}
      </div>
      <p className={styles.points} key={`points${points}`} data-up={mineNow ? '' : undefined}>
        🃏 {points} <small>קלפים</small>
      </p>
    </div>
  );
}
