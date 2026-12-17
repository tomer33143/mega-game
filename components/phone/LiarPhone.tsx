'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { bidText, DieFace } from '@/components/liar/dice';
import { useHostClock } from '@/components/ui/useHostClock';
import { getValidBids, minimalBid } from '@/lib/games/liar/module';
import { PrivateLiarState, PublicLiarState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './LiarPhone.module.css';

/**
 * Stage 7, "שקרן!" on the phone: my cup in my colour. Drag it up to peek at my dice,
 * let go and it closes (nobody sees over my shoulder). "נער!" (or shaking the phone)
 * rattles it. On my turn: a picker that offers only legal bids (pick a face, then the
 * count, starting at one more of the same face), the big red "צ'יט!" and the gold
 * "בול!" (stage 7.5: only on my turn, right after the bidder).
 */
export function LiarPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicLiarState;
  me: PrivateLiarState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const seat = view.seats.find((s) => s.id === meId);
  const playing = !!seat && !seat.out;
  const myTurn = !!me?.myTurn;
  const jokers = !view.palifico;
  const hostNow = useHostClock(view.now, myTurn, 200);
  const turnLeft = myTurn && view.turnEndsAt ? Math.max(0, view.turnEndsAt - hostNow) : 0;
  const active = view.seats.filter((s) => !s.out).length;

  const valid = useMemo(
    () =>
      myTurn
        ? getValidBids(view.bid, { palifico: !!view.palifico, totalDice: view.totalDice })
        : [],
    [myTurn, view.bid, view.palifico, view.totalDice],
  );
  const minFor = (face: number) =>
    valid.filter((b) => b.face === face).reduce((m, b) => Math.min(m, b.count), Infinity);

  // The picker: start on the smallest legal raise.
  const [pick, setPick] = useState<{ count: number; face: number } | null>(null);
  const turnKey = `${view.round}:${view.history.length}:${myTurn}`;
  useEffect(() => {
    if (!myTurn) {
      setPick(null);
      return;
    }
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
    // The suggestion: one more of the same face (stage 7.5).
    const m = minimalBid(view.bid, { palifico: !!view.palifico, totalDice: view.totalDice });
    // A blind-round opener starts on a face they hold (never on 1, it counts for nothing).
    const own =
      view.palifico && !view.bid && me?.dice?.length && me.dice[0] !== 1
        ? { count: 1, face: me.dice[0] }
        : null;
    setPick(own ?? m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);
  const pickLegal = !!pick && valid.some((b) => b.count === pick.count && b.face === pick.face);
  const chooseFace = (face: number) => {
    const m = minFor(face);
    if (!Number.isFinite(m)) return;
    vibrate(10);
    setPick((p) => ({ face, count: Math.max(m, p && p.face !== face ? m : (p?.count ?? m)) }));
  };
  const step = (d: number) => {
    if (!pick) return;
    const m = minFor(pick.face);
    const next = Math.min(view.totalDice, Math.max(m, pick.count + d));
    if (next !== pick.count) vibrate(8);
    setPick({ ...pick, count: next });
  };

  const sendBid = () => {
    if (!pick || !pickLegal) return;
    triggerSuccessHaptic();
    soundManager.chip(0.5);
    onAction({ type: 'bid', count: pick.count, face: pick.face });
  };
  const dudo = () => {
    vibrate([60, 40, 120]);
    onAction({ type: 'dudo' });
  };
  const calza = () => {
    vibrate([40, 30, 40, 30, 80]);
    onAction({ type: 'calza' });
  };
  const canDudo = myTurn && !!view.bid;
  // Stage 7.5: only the player right after the bidder may call "בול!".
  const canCalza = view.calza && myTurn && !!view.bid;

  // The cup: drag up to peek, let go to close.
  const [lift, setLift] = useState(0);
  const start = useRef<number | null>(null);
  const peeking = lift > 0.45;
  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    start.current = e.clientY;
    setLift(0.15);
  };
  const onMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    const next = Math.min(1, Math.max(0.15, (start.current - e.clientY) / 110 + 0.15));
    if (next > 0.45 && lift <= 0.45) vibrate(12);
    setLift(next);
  };
  const onUp = () => {
    start.current = null;
    setLift(0);
  };

  // Shaking: the button, or the phone itself during the roll.
  const [shake, setShake] = useState(0);
  const rattle = () => {
    setShake((k) => k + 1);
    vibrate([30, 30, 30, 30, 30]);
    soundManager.effect('rattle');
  };
  useEffect(() => {
    if (view.stage === 'roll' && playing) rattle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.stage, view.round]);
  useEffect(() => {
    if (view.stage !== 'roll' || !playing || typeof window === 'undefined') return;
    let lastAt = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const m = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
      if (m > 22 && performance.now() - lastAt > 400) {
        lastAt = performance.now();
        rattle();
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.stage, playing]);

  // The reveal, for me.
  const r = view.reveal;
  const rKey = r ? `${r.by}:${r.at}` : '';
  useEffect(() => {
    if (!r) return;
    if (r.loser === meId) vibrate([200, 80, 200]);
    else if (r.by === meId) triggerSuccessHaptic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rKey]);

  if (view.stage === 'intro')
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>🎲 שקרן!</h2>
        <p className={styles.rule}>
          לכל אחד קוביות בכוס. בתורך מעלים את הטענה על <b>כל</b> הקוביות בשולחן (למשל &quot;5 קוביות
          של 4&quot;), או קוראים <b className={styles.red}>צ׳יט!</b> אם לא מאמינים.
        </p>
        <p className={styles.rule}>
          <DieFace face={1} /> הוא ג׳וקר ונספר כמו כל מספר. מי שטועה מאבד/ת קובייה, ומי שנשאר/ה
          אחרון/ה עם קוביות מנצח/ת.
        </p>
        {view.calza && (
          <p className={styles.small}>
            <b className={styles.gold}>בול!</b> (רק מי שאחרי הטוען/ת) = יש בדיוק כמו שנאמר. צדקת?
            הטוען/ת מאבד/ת 2 קוביות. טעית? את/ה מאבד/ת אחת.
          </p>
        )}
      </div>
    );

  if (view.stage === 'over') {
    const won = view.winner === meId;
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>{won ? '🏆 ניצחת!' : '🏁 נגמר!'}</h2>
        <p className={styles.small}>
          {view.winner ? `${name(view.winner)} נשאר/ה אחרון/ה עם קוביות` : 'נגמר הזמן'}
        </p>
      </div>
    );
  }

  if (!playing)
    return (
      <div className={styles.root}>
        <h2 className={styles.title}>👀 {seat ? 'יצאת מהמשחק' : 'צופים הפעם'}</h2>
        <p className={styles.rule}>
          {seat ? 'נגמרו לך הקוביות. ' : 'השולחן מלא. '}
          הביטו בטלוויזיה: נשארו {active} שחקנים ו-{view.totalDice} קוביות.
        </p>
        {view.bid && (
          <p className={styles.bidLine}>
            הטענה: {bidText(view.bid.count, view.bid.face, jokers)} ({name(view.bid.by)})
          </p>
        )}
      </div>
    );

  const dice = me?.dice ?? [];
  const rollStage = view.stage === 'roll';

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        {view.palifico && (
          <span className={styles.tag}>🙈 סיבוב עיוור: בלי ג׳וקרים, ו-1 לא נספר</span>
        )}
        {r ? (
          <p
            className={styles.bidLine}
            data-kind={
              r.loser === meId ? 'bad' : r.kind === 'calza' && r.by === meId ? 'good' : undefined
            }
          >
            {r.loser === meId
              ? (r.lost ?? 1) > 1
                ? `💔 בול מדויק! איבדת ${r.lost} קוביות`
                : '💔 איבדת קובייה'
              : r.kind === 'calza' && r.by === meId
                ? `🎯 בול! ${name(r.loser)} מאבד/ת ${r.lost ?? 1} קוביות`
                : `${r.kind === 'calza' ? '🎯 בול' : "🚨 צ'יט"} של ${name(r.by)}: נמצאו ${r.actual}`}
          </p>
        ) : rollStage ? (
          <p className={styles.bidLine}>🥤 מנערים! סיבוב {view.round}</p>
        ) : view.bid ? (
          <p className={styles.bidLine}>
            {myTurn ? 'לפניך' : name(view.bid.by)}: <b>{view.bid.count}</b> ×{' '}
            <DieFace face={view.bid.face} joker={jokers} />
          </p>
        ) : (
          <p className={styles.bidLine}>
            {myTurn ? 'את/ה פותח/ת את הסיבוב' : `${name(view.turn)} פותח/ת`} · {view.totalDice}{' '}
            קוביות בשולחן
          </p>
        )}
      </div>

      <div className={styles.cupArea}>
        <div
          className={styles.cupHit}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          onContextMenu={(e) => e.preventDefault()}
          role="button"
          aria-label="גררו את הכוס למעלה כדי להציץ בקוביות"
        >
          {me?.blind && peeking && (
            <p className={styles.blindNote}>🙈 סיבוב עיוור: רק מי שיש לו קובייה אחת מציץ</p>
          )}
          <div className={styles.dice} data-open={peeking ? '' : undefined}>
            {dice.map((v, i) => (
              <DieFace key={`${view.round}${i}`} face={v} color={myColor} joker={jokers} />
            ))}
          </div>
          <div
            key={shake}
            className={styles.cup}
            data-shake={shake ? '' : undefined}
            style={{ transform: `translateY(${-lift * 62}%) rotate(${lift * -8}deg)` }}
          >
            <span className={styles.band} />
            <span className={styles.band2} />
            <span className={styles.count}>{seat?.dice ?? 0}</span>
          </div>
        </div>
        <p className={styles.hint}>
          {me?.blind
            ? '🙈 סיבוב עיוור: אסור להציץ, מהמרים בלי לראות'
            : peeking
              ? 'עזבו כדי לסגור'
              : '☝️ גררו את הכוס למעלה להצצה'}
        </p>
        <button type="button" className={styles.shakeBtn} onClick={rattle}>
          🥤 נער!
        </button>
      </div>

      {myTurn && pick && (
        <div className={styles.picker}>
          <div className={styles.faces}>
            {[2, 3, 4, 5, 6, 1].map((f) => {
              const ok = Number.isFinite(minFor(f));
              return (
                <button
                  key={f}
                  type="button"
                  className={styles.face}
                  data-on={pick.face === f ? '' : undefined}
                  disabled={!ok}
                  onClick={() => chooseFace(f)}
                  aria-label={f === 1 && jokers ? 'ג׳וקרים' : `קוביות של ${f}`}
                >
                  <DieFace face={f} joker={jokers} size="100%" />
                </button>
              );
            })}
          </div>
          <div className={styles.countRow}>
            <button
              type="button"
              className={styles.step}
              onClick={() => step(-1)}
              disabled={pick.count <= minFor(pick.face)}
            >
              −
            </button>
            <span className={styles.countBig}>
              {pick.count} × <DieFace face={pick.face} joker={jokers} />
            </span>
            <button
              type="button"
              className={styles.step}
              onClick={() => step(1)}
              disabled={pick.count >= view.totalDice}
            >
              +
            </button>
          </div>
          <button type="button" className={styles.bidBtn} disabled={!pickLegal} onClick={sendBid}>
            📢 {bidText(pick.count, pick.face, jokers)}
            <i style={{ width: `${(turnLeft / 25000) * 100}%` }} />
          </button>
        </div>
      )}

      {!myTurn && !r && !rollStage && <p className={styles.wait}>תורו/ה של {name(view.turn)}...</p>}

      {(canDudo || canCalza) && !r && (
        <div className={styles.calls}>
          {canDudo && (
            <button type="button" className={styles.cheat} onClick={dudo}>
              צ׳יט!
            </button>
          )}
          {canCalza && (
            <button type="button" className={styles.bull} onClick={calza}>
              בול!
            </button>
          )}
        </div>
      )}
    </div>
  );
}
