'use client';

import { RoundNet } from './RoundNet';
import { ltr, multText } from '@/lib/ltr';
import React, { useEffect, useRef, useState } from 'react';
import { PrivateCrashState, PublicCrashState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import { fmt, HouseBet, useDeadline, type SendAction } from './HouseBet';
import styles from './CrashPhone.module.css';

const AUTO_PRESETS: Array<number | null> = [null, 1.5, 2, 3, 5, 10];

export function multAt(ms: number, growth: number): number {
  if (ms <= 0) return 1;
  return Math.floor(100 * Math.exp((growth * ms) / 1000) + 1e-9) / 100;
}

export function multColor(m: number): string {
  if (m < 2) return '#ffffff';
  if (m < 5) return '#ffd34d';
  if (m < 10) return '#ff9a2e';
  return '#ff3b3b';
}

/**
 * Crash on the phone (stage 4): bet with the chip tower and an optional auto
 * cash-out, then a huge "קח!" button that shows the live amount and buzzes
 * harder as the rocket climbs. After cashing out the amount turns green and
 * freezes; the explosion shows what was lost.
 */
export function CrashPhone({
  view,
  me,
  meId,
  balance,
  onAction,
}: {
  view: PublicCrashState;
  me: PrivateCrashState | null;
  meId: string;
  balance: number;
  onAction: SendAction;
}) {
  const key = `${view.round}:${view.stage}`;
  const deadline = useDeadline(view.remainingMs, key);
  const [auto, setAuto] = useState<number | null>(null);
  const [skipped, setSkipped] = useState<number | null>(null);
  const [sentCash, setSentCash] = useState<number | null>(null);
  const myBet = me?.round === view.round ? me.bet : (view.bets[meId] ?? null);
  const cashed = view.cashed[meId] ?? (me?.round === view.round ? me.cashed : null);
  const eligible = view.eligible.includes(meId);

  // Live multiplier, anchored to the host's elapsed time when the view arrived.
  const anchor = useRef<number | null>(null);
  useEffect(() => {
    anchor.current =
      view.stage === 'flying' && view.elapsedMs !== null ? Date.now() - view.elapsedMs : null;
  }, [view]);
  const [, setFrame] = useState(0);
  useEffect(() => {
    if (view.stage !== 'flying') return;
    let raf = 0;
    const loop = () => {
      setFrame((f) => (f + 1) % 1e6);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [view.stage]);
  const live =
    view.stage === 'flying' && anchor.current !== null
      ? Math.min(view.maxMultiplier, multAt(Date.now() - anchor.current, view.growth))
      : 1;

  // Buzz harder as it climbs (while still in).
  const lastBuzz = useRef(0);
  useEffect(() => {
    if (view.stage !== 'flying' || !myBet || cashed) return;
    const now = Date.now();
    const every = Math.max(250, 1100 - live * 90);
    if (now - lastBuzz.current > every) {
      lastBuzz.current = now;
      vibrate(Math.min(80, 10 + live * 6));
    }
  });

  // The boom.
  useEffect(() => {
    if (view.stage === 'crashed' && myBet && !cashed) vibrate([120, 60, 200]);
    if (view.stage === 'crashed' && cashed) triggerSuccessHaptic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const history = (
    <div className={styles.history} dir="ltr">
      {view.history.slice(-8).map((h, i) => (
        <span key={i} style={{ color: multColor(h) }}>
          {h.toFixed(2)}×
        </span>
      ))}
    </div>
  );

  const head = (
    <div className={styles.head}>
      <span>
        🚀 סיבוב {view.round}/{view.rounds}
      </span>
      {history}
    </div>
  );

  if (!eligible) {
    return (
      <div className={styles.root}>
        {head}
        <div className={styles.center}>
          <p className={styles.big}>👀 צופים הפעם</p>
          <p className={styles.sub}>אין לך צ׳יפים בסיבוב הזה. הביטו ברקטה בטלוויזיה!</p>
        </div>
      </div>
    );
  }

  if ((view.stage === 'betting' || view.stage === 'launch') && !myBet) {
    if (skipped === view.round) {
      return (
        <div className={styles.root}>
          {head}
          <div className={styles.center}>
            <p className={styles.big}>מדלג/ת הסיבוב</p>
            <p className={styles.sub}>נתראה בסיבוב הבא 🚀</p>
          </div>
        </div>
      );
    }
    return (
      <div className={styles.root} data-betting="">
        {head}
        <div className={styles.autoRow}>
          <span className={styles.autoLabel}>קח אוטומטית ב:</span>
          {AUTO_PRESETS.map((a) => (
            <button
              key={String(a)}
              type="button"
              className={styles.autoChip}
              data-on={auto === a ? '' : undefined}
              onClick={() => {
                setAuto(a);
                vibrate(8);
              }}
            >
              {a === null ? 'ידני' : ltr(`${a}×`)}
            </button>
          ))}
        </div>
        <HouseBet
          roundKey={`crash:${view.round}`}
          meId={meId}
          balance={balance}
          min={me?.min ?? 10}
          max={me?.max ?? balance}
          deadline={deadline}
          totalSeconds={(view.stageDurationMs ?? 15000) / 1000}
          lockLabel="🚀 עולים!"
          onBet={(amount, done) => onAction({ type: 'bet', round: view.round, amount, auto }, done)}
          onSkip={() => setSkipped(view.round)}
        />
      </div>
    );
  }

  if ((view.stage === 'betting' || view.stage === 'launch') && myBet) {
    const secs = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    return (
      <div className={styles.root}>
        {head}
        <div className={styles.center}>
          <p className={styles.sub}>ההימור נעול</p>
          <p className={styles.big}>{fmt(myBet)} 🪙</p>
          <p className={styles.sub}>
            {me?.auto ? `🤖 קח אוטומטית ב-${ltr(`${me.auto}×`)}` : 'לוקחים ביד, בזמן!'}
          </p>
          {view.stage === 'launch' && secs !== null && (
            <p className={styles.countdown}>{secs > 0 ? secs : '🚀'}</p>
          )}
          {view.stage === 'betting' && <p className={styles.sub}>מחכים לשאר...</p>}
        </div>
      </div>
    );
  }

  if (view.stage === 'flying') {
    if (!myBet) {
      return (
        <div className={styles.root}>
          {head}
          <div className={styles.center}>
            <p className={styles.mult} style={{ color: multColor(live) }} dir="ltr">
              {live.toFixed(2)}×
            </p>
            <p className={styles.sub}>לא הימרת בסיבוב הזה</p>
          </div>
        </div>
      );
    }
    if (cashed) {
      return (
        <div className={styles.root}>
          {head}
          <div className={styles.center}>
            <RoundNet staked={myBet ?? 0} returned={cashed.payout} />
            <p className={styles.sub}>
              לקחת ב-{multText(cashed.mult)} · הרקטה עוד באוויר ({multText(live)})
            </p>
          </div>
        </div>
      );
    }
    const amount = Math.floor(myBet * live + 1e-9);
    return (
      <div className={styles.root}>
        {head}
        <button
          type="button"
          className={styles.take}
          data-sent={sentCash === view.round ? '' : undefined}
          style={{ ['--m' as string]: multColor(live) }}
          onPointerDown={() => {
            if (sentCash === view.round) return;
            setSentCash(view.round);
            soundManager.effect('cashout');
            vibrate(30);
            onAction({ type: 'cashout', round: view.round }, (r) => {
              // Refused while still flying, or lost: the button works again.
              if (!r.ok && r.code !== 'TOO_LATE') setSentCash(null);
            });
          }}
        >
          <span className={styles.takeWord}>{sentCash === view.round ? 'לוקחים...' : 'קח!'}</span>
          <span className={styles.takeAmount}>{fmt(amount)} 🪙</span>
          <span className={styles.takeMult} dir="ltr">
            {live.toFixed(2)}×
          </span>
        </button>
      </div>
    );
  }

  // crashed
  return (
    <div className={styles.root}>
      {head}
      <div className={styles.center}>
        <p className={styles.boom} dir="ltr">
          💥 {view.crashedAt?.toFixed(2)}×
        </p>
        {cashed || myBet ? (
          <RoundNet staked={myBet ?? 0} returned={cashed?.payout ?? 0} />
        ) : (
          <p className={styles.sub}>לא הימרת בסיבוב הזה</p>
        )}
        {cashed && <p className={styles.sub}>לקחת בזמן, ב-{multText(cashed.mult)}</p>}
      </div>
    </div>
  );
}
