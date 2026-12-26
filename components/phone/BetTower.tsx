'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BetAckMessage, WalletStateMessage } from '@/lib/protocol';
import { isLowFx } from '@/lib/device/phoneFx';
import { soundManager, vibrate } from '@/lib/sound';
import chip3d from '@/components/chips/Chip3D.module.css';
import styles from './BetTower.module.css';

interface BetTowerProps {
  roundId: string;
  wallet: WalletStateMessage;
  deadline: number | null;
  totalSeconds: number;
  lastAck: BetAckMessage | null;
  isFinalGame: boolean;
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
  /** Stage 3 reuse (buy-in, poker raise): custom texts. */
  labels?: { cap?: string; lock?: string; unit?: string };
  /** Quick buttons instead of 25% / 50% / max. */
  quick?: Array<{ label: string; value: number }>;
  /** The "not betting" button (null = no such button). */
  skip?: { label: string } | null;
  /** A tap confirms; only the maximum (all-in) still needs the hold. */
  tapBelowMax?: boolean;
  /** Send slider drafts to the host (default true). */
  sendDrafts?: boolean;
  /** The bet is on its way to the TV. */
  sending?: boolean;
  /** Why the TV refused the last one. */
  refused?: string | null;
}

const FULL_CHIPS = 20;
/** Chip thickness in px (stack spacing). */
const CHIP_T = 10;
/** Weak phones draw a shorter tower (see lib/device/phoneFx.ts). */
const maxChips = () => (isLowFx() ? 12 : FULL_CHIPS);
const HOLD_MS = 900;
const chips = (n: number) => n.toLocaleString('he-IL');

const ACK_REASONS: Record<string, string> = {
  BELOW_MIN_BET: 'מתחת להימור המינימלי',
  ABOVE_CAP: 'מעל התקרה',
  INSUFFICIENT_FUNDS: 'אין מספיק צ׳יפים',
  ALREADY_CONFIRMED: 'ההימור כבר ננעל',
  ROUND_LOCKED: 'ההימורים נסגרו',
  WRONG_PHASE: 'ההימורים נסגרו',
  WRONG_STEP: 'ההימורים נסגרו',
  ALREADY_BET: 'ההימור כבר ננעל',
  STALE: 'ההימורים נסגרו',
  NO_ANSWER: 'ההימור לא הגיע לטלוויזיה, נסו שוב',
  STALE_ROUND: 'ההימורים נסגרו',
};

/** Glow tier by how close the bet is to the cap: blue → gold → burning red. */
export function heatOf(fraction: number): 'cool' | 'gold' | 'hot' {
  if (fraction < 0.34) return 'cool';
  if (fraction < 0.75) return 'gold';
  return 'hot';
}

/**
 * The addictive bet screen: drag up on the tower to add glittering chips.
 * Every 5% step clicks and buzzes; hitting the cap sets the tower on fire;
 * locking needs a deliberate hold on a filling ring.
 */
export function BetTower({
  roundId,
  wallet,
  deadline,
  totalSeconds,
  lastAck,
  isFinalGame,
  onBet,
  labels,
  quick,
  skip = { label: 'לא מהמר' },
  tapBelowMax = false,
  sendDrafts = true,
  sending = false,
  refused = null,
}: BetTowerProps) {
  const min = wallet.minBet;
  const max = wallet.maxBet;
  const span = Math.max(1, max - min);
  const [picked, setAmount] = useState<number>(() =>
    Math.min(max, Math.max(min, wallet.draft ?? min)),
  );
  // The limits may arrive a moment after the screen: a bet over the new cap was refused.
  const amount = Math.min(max, Math.max(min, picked));
  const [dragging, setDragging] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  // The track stretches with the screen; chips stack closer when it is short.
  const [trackH, setTrackH] = useState(340);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTrackH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const chipStep = Math.max(4, Math.min(CHIP_T, (trackH - 110) / maxChips()));
  const lastStepRef = useRef<number>(-1);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef<number | null>(null);
  const holdRaf = useRef<number | null>(null);

  const fraction = max === min ? 1 : (amount - min) / span;
  const heat = heatOf(fraction);
  const atCap = amount >= max;
  const allIn = atCap && max === wallet.betBase;
  const chipCount = Math.max(1, Math.round(1 + fraction * (maxChips() - 1)));

  // --- value updates -----------------------------------------------------------
  const setValue = useCallback(
    (raw: number) => {
      const next = Math.min(max, Math.max(min, Math.round(raw)));
      setAmount(next);
      const step = Math.floor(((next - min) / span) * 20); // 5% steps
      if (step !== lastStepRef.current) {
        lastStepRef.current = step;
        soundManager.chip(step / 20);
        vibrate(next >= max ? [20, 30, 40] : 8);
        if (next >= max) soundManager.effect('fire');
      }
      if (draftTimer.current) clearTimeout(draftTimer.current);
      if (sendDrafts) draftTimer.current = setTimeout(() => onBet(roundId, next, false), 250);
    },
    [max, min, span, onBet, roundId, sendDrafts],
  );

  const valueFromPointer = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return amount;
    const f = 1 - (clientY - rect.top) / rect.height;
    return min + Math.min(1, Math.max(0, f)) * span;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDragging(true);
    setValue(valueFromPointer(e.clientY));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging) setValue(valueFromPointer(e.clientY));
  };
  const endDrag = () => setDragging(false);

  // --- hold to lock --------------------------------------------------------------
  const cancelHold = useCallback(() => {
    holdStart.current = null;
    if (holdRaf.current) cancelAnimationFrame(holdRaf.current);
    holdRaf.current = null;
    setHoldProgress(0);
  }, []);

  const confirm = useCallback(
    (value: number) => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      vibrate([30, 40, 80]);
      soundManager.effect('lock');
      onBet(roundId, value, true);
    },
    [onBet, roundId],
  );

  const startHold = (e?: React.PointerEvent) => {
    // The finger may slide a little: the hold goes on until it is lifted.
    try {
      e?.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No active pointer (a synthetic event).
    }
    if (sending) return;
    holdStart.current = performance.now();
    vibrate(10);
    const step = () => {
      if (holdStart.current === null) return;
      const p = Math.min(1, (performance.now() - holdStart.current) / HOLD_MS);
      setHoldProgress(p);
      if (p >= 1) {
        holdStart.current = null;
        confirm(amount);
        return;
      }
      holdRaf.current = requestAnimationFrame(step);
    };
    holdRaf.current = requestAnimationFrame(step);
  };

  useEffect(
    () => () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      if (holdRaf.current) cancelAnimationFrame(holdRaf.current);
    },
    [],
  );

  // --- live timer with a heartbeat that speeds up -------------------------------
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  const msLeft = deadline === null ? null : Math.max(0, deadline - now);
  const secondsLeft = msLeft === null ? null : Math.ceil(msLeft / 1000);
  const lastBeat = useRef<number | null>(null);
  useEffect(() => {
    if (secondsLeft === null || secondsLeft === lastBeat.current || secondsLeft === 0) return;
    lastBeat.current = secondsLeft;
    const urgency = Math.max(0, 1 - secondsLeft / Math.max(1, totalSeconds));
    soundManager.tick(urgency);
    if (secondsLeft <= 5) vibrate(15);
  }, [secondsLeft, totalSeconds]);

  const rejected =
    refused ??
    (lastAck && !lastAck.ok && lastAck.roundId === roundId ? (lastAck.reason ?? '') : null);
  const ringLen = 2 * Math.PI * 46;
  const timerFrac = msLeft === null ? 0 : Math.min(1, msLeft / (totalSeconds * 1000));

  return (
    <div className={styles.root} data-heat={heat} data-cap={atCap ? '' : undefined}>
      <div className={styles.topRow}>
        <div className={styles.amount} data-testid="phone-bet-amount">
          {chips(amount)}
          <span className={styles.amountUnit}>{labels?.unit ?? 'צ׳יפים'}</span>
        </div>
        {secondsLeft !== null && (
          <div className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
            <svg viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15.9" className={styles.timerTrack} />
              <circle
                cx="18"
                cy="18"
                r="15.9"
                className={styles.timerFill}
                strokeDasharray={`${timerFrac * 100} 100`}
              />
            </svg>
            <span>{secondsLeft}</span>
          </div>
        )}
      </div>

      <div
        ref={trackRef}
        className={styles.track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        role="slider"
        aria-label="סכום ההימור — גררו למעלה"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={amount}
        tabIndex={0}
        onKeyDown={(e) => {
          const stepSize = Math.max(1, Math.round(span / 20));
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') setValue(amount + stepSize);
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') setValue(amount - stepSize);
        }}
      >
        <div className={styles.capMarker}>
          <span>{allIn ? 'ALL-IN' : (labels?.cap ?? `תקרה ${chips(max)}`)}</span>
        </div>
        <div className={styles.glow} style={{ opacity: 0.25 + fraction * 0.75 }} />
        <div className={styles.tower}>
          {Array.from({ length: chipCount }, (_, i) => (
            <div
              key={i}
              className={`${styles.chip} ${chip3d.chip}`}
              style={{
                bottom: `${i * chipStep}px`,
                transform: `translateX(-50%) translateX(${((i * 37) % 7) - 3}px)`,
                animationDelay: `${(i % 6) * 0.25}s`,
              }}
            />
          ))}
          {atCap && (
            <div className={styles.flames} style={{ bottom: `${chipCount * chipStep + 14}px` }}>
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
        {!dragging && fraction === 0 && <div className={styles.dragHint}>☝️ גררו למעלה</div>}
        <div className={styles.minLabel}>מינ׳ {chips(min)}</div>
      </div>

      <div className={styles.quick}>
        {quick ? (
          quick.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => setValue(q.value)}
              data-max={q.value >= max ? '' : undefined}
            >
              {q.label}
            </button>
          ))
        ) : (
          <>
            <button type="button" onClick={() => setValue(min + span * 0.25)}>
              25%
            </button>
            <button type="button" onClick={() => setValue(min + span * 0.5)}>
              50%
            </button>
            <button type="button" onClick={() => setValue(max)} data-max="">
              {isFinalGame ? 'מקס׳ 🔥' : 'מקסימום'}
            </button>
          </>
        )}
        {skip && (
          <button type="button" onClick={() => confirm(0)} data-skip="">
            {skip.label}
          </button>
        )}
      </div>

      {rejected !== null && !sending && (
        <p className={styles.error} role="alert">
          {ACK_REASONS[rejected] ?? 'ההימור נדחה'}
        </p>
      )}

      {tapBelowMax && !atCap ? (
        <button
          type="button"
          className={styles.holdButton}
          data-tap=""
          disabled={sending}
          onClick={() => confirm(amount)}
        >
          <span className={styles.holdLabel}>
            {sending ? '⏳ נועלים...' : (labels?.lock ?? '🔒 נעילה')}
          </span>
        </button>
      ) : (
        <button
          type="button"
          className={styles.holdButton}
          onPointerDown={startHold}
          onPointerUp={cancelHold}
          onPointerCancel={cancelHold}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') confirm(amount);
          }}
          aria-label={`החזיקו כדי לנעול הימור של ${amount}`}
        >
          <svg viewBox="0 0 100 100" className={styles.holdRing}>
            <circle cx="50" cy="50" r="46" className={styles.holdTrack} />
            <circle
              cx="50"
              cy="50"
              r="46"
              className={styles.holdFill}
              strokeDasharray={`${holdProgress * ringLen} ${ringLen}`}
            />
          </svg>
          <span className={styles.holdLabel}>
            {sending
              ? '⏳ נועלים...'
              : holdProgress > 0
                ? 'ממשיכים להחזיק...'
                : tapBelowMax
                  ? '🔥 החזק ל-ALL-IN'
                  : (labels?.lock ?? '🔒 החזק לנעילה')}
          </span>
        </button>
      )}
    </div>
  );
}

/** Frozen tower shown after the bet is locked. */
export function LockedTower({ amount, betBase }: { amount: number; betBase: number }) {
  const fraction = betBase > 0 ? Math.min(1, amount / Math.max(1, betBase * 0.5)) : 0;
  const count = amount > 0 ? Math.max(1, Math.round(1 + fraction * (maxChips() - 1))) : 0;
  return (
    <div className={styles.lockedRoot} data-heat={heatOf(fraction)}>
      <div className={styles.lockedTower}>
        {Array.from({ length: count }, (_, i) => (
          <div
            key={i}
            className={`${styles.chip} ${chip3d.chip}`}
            style={{
              bottom: `calc(${i} * var(--step, ${CHIP_T}px))`,
              transform: 'translateX(-50%)',
            }}
          />
        ))}
      </div>
      <div className={styles.lockedInfo}>
        <p className={styles.lockedText}>
          🔒 {amount > 0 ? `ננעל: ${chips(amount)} צ׳יפים` : 'לא מהמר הפעם'}
        </p>
        <p className={styles.lockedSub}>ממתינים לשאר השחקנים... החשיפה בטלוויזיה!</p>
      </div>
    </div>
  );
}
