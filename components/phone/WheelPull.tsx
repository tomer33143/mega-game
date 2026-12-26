'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FortuneWheel, WHEEL_SPIN_MS, WheelSpinView } from '@/components/wheel/FortuneWheel';
import { PublicEveningState } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './WheelPull.module.css';

type WheelInfo = NonNullable<PublicEveningState['wheel']>;

interface WheelPullProps {
  wheel: WheelInfo;
  gameNumber: number;
  meId: string;
  spinnerName: string;
  /** Local deadline of the wheel phase and its length (to sync the spin with the TV). */
  deadline: number | null;
  phaseDurationMs: number | null;
  onSpin: (power: number) => void;
}

/** Local start time of the spin, derived from the phase deadline. */
export function phoneSpinStart(
  wheel: WheelInfo | null,
  deadline: number | null,
  phaseDurationMs: number | null,
): number | null {
  if (wheel?.current?.status !== 'spun' || deadline === null || phaseDurationMs === null)
    return null;
  return deadline - phaseDurationMs;
}

export function isPhonePrizeHidden(
  wheel: WheelInfo | null,
  deadline: number | null,
  phaseDurationMs: number | null,
  now: number,
): boolean {
  const start = phoneSpinStart(wheel, deadline, phaseDurationMs);
  return start !== null && now < start + WHEEL_SPIN_MS;
}

/**
 * Phone side of the bankrupt wheel: the bankrupt player grabs the wheel and
 * flicks it down. The flick strength only changes how many turns it makes —
 * the prize was drawn on the TV with crypto.
 */
export function WheelPull({
  wheel,
  gameNumber,
  meId,
  spinnerName,
  deadline,
  phaseDurationMs,
  onSpin,
}: WheelPullProps) {
  const cur = wheel.current!;
  const mine = cur.playerId === meId;
  const start = phoneSpinStart(wheel, deadline, phaseDurationMs);
  // Pin the start time the first time this spin is seen: later state messages
  // re-derive it with a few ms of jitter, which must not restart the animation.
  const startRef = useRef<number | null>(null);
  const spunKey = cur.status === 'spun' ? `${cur.playerId}:${gameNumber}` : null;
  const keyRef = useRef<string | null>(null);
  if (keyRef.current !== spunKey) {
    keyRef.current = spunKey;
    startRef.current = start;
  } else if (startRef.current === null) {
    startRef.current = start;
  }
  const pinnedStart = startRef.current;
  const spin: WheelSpinView | null = useMemo(
    () =>
      spunKey && cur.prizeIndex !== null && pinnedStart !== null
        ? {
            prizeIndex: cur.prizeIndex,
            power: cur.power ?? 0.5,
            seed: spunKey,
            startedAt: pinnedStart,
          }
        : null,
    [spunKey, cur.prizeIndex, cur.power, pinnedStart],
  );

  const [drag, setDrag] = useState(0);
  const [pulled, setPulled] = useState(false);
  const [landed, setLanded] = useState(false);
  const dragState = useRef<{
    y: number;
    t: number;
    lastY: number;
    lastT: number;
    v: number;
  } | null>(null);
  const lastBuzz = useRef(0);

  useEffect(() => {
    if (!spin) setLanded(false);
  }, [spin]);

  const canPull = mine && cur.status === 'waiting' && !pulled;

  const release = (power: number) => {
    setPulled(true);
    vibrate([30, 30, 60]);
    soundManager.effect('whoosh');
    onSpin(power);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canPull) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const t = performance.now();
    dragState.current = { y: e.clientY, t, lastY: e.clientY, lastT: t, v: 0 };
    vibrate(10);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragState.current;
    if (!d) return;
    const t = performance.now();
    const dy = e.clientY - d.lastY;
    const dt = Math.max(1, t - d.lastT);
    d.v = d.v * 0.6 + (dy / dt) * 0.4; // px per ms, smoothed
    d.lastY = e.clientY;
    d.lastT = t;
    const deg = Math.max(0, e.clientY - d.y) * 0.6;
    setDrag(deg);
    if (Math.abs(deg - lastBuzz.current) > 12) {
      lastBuzz.current = deg;
      vibrate(6);
      soundManager.chip(0.3);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragState.current;
    dragState.current = null;
    if (!d) return;
    const pulledDown = e.clientY - d.y;
    if (pulledDown > 40 && d.v > 0.15) {
      release(Math.min(1, Math.max(0, (d.v - 0.15) / 2.5)));
    } else {
      setDrag(0); // too gentle: the wheel springs back
    }
  };

  const won = cur.chips ?? 0;

  return (
    <div className={styles.root}>
      <p className={styles.title}>
        {mine
          ? cur.status === 'waiting' && !pulled
            ? wheel.bonus
              ? '🎡 גלגל הלוזרים: סיבוב מתנה!'
              : 'פשטת רגל 😬 אבל יש גלגל!'
            : landed
              ? won > 0
                ? `🎉 זכית ב-${won.toLocaleString('he-IL')}!`
                : 'כלום הפעם 😬'
              : 'מסתובב... 🤞'
          : `${spinnerName} מסובב/ת את הגלגל`}
      </p>

      <div
        className={styles.wheelArea}
        data-pullable={canPull ? '' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <FortuneWheel
          prizes={wheel.prizes}
          chances={wheel.chances}
          spin={spin}
          dragRotation={drag}
          onTick={() => {
            if (mine) vibrate(5);
          }}
          onLand={() => {
            setLanded(true);
            if (mine) vibrate(won > 0 ? [60, 40, 60, 40, 160] : [200]);
          }}
        />
        {canPull && <div className={styles.pullHint}>👇 תפסו ומשכו למטה חזק!</div>}
      </div>

      {canPull && (
        <button type="button" className={styles.fallback} onClick={() => release(0.5)}>
          או לחצו כאן לסיבוב
        </button>
      )}
      {landed && mine && won > 0 && (
        <p className={styles.sub}>{wheel.bonus ? 'מתחילים לטפס 💪' : 'חוזרים להמר במשחק הבא 💪'}</p>
      )}
    </div>
  );
}
