'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildWheelSegments,
  segmentAtPointer,
  wheelEase,
  wheelTargetRotation,
} from '@/lib/evening/wheelLayout';
import styles from './FortuneWheel.module.css';

/** How long the spin animation runs (the result phase is longer, to enjoy the win). */
export const WHEEL_SPIN_MS = 7200;

export interface WheelSpinView {
  prizeIndex: number;
  power: number;
  /** Same on TV and phone so both land on the same slice. */
  seed: string;
  /** Local clock time the spin started. */
  startedAt: number;
}

interface FortuneWheelProps {
  prizes: ReadonlyArray<number>;
  chances: ReadonlyArray<number>;
  spin: WheelSpinView | null;
  /** Called every time a slice boundary passes the pointer while spinning. */
  onTick?: (speed: number) => void;
  /** Called once when the wheel comes to rest. */
  onLand?: () => void;
  /** Extra rotation from a finger drag (degrees), before the spin starts. */
  dragRotation?: number;
  className?: string;
}

const PRIZE_STYLE: Array<{ fill: string; text: string }> = [
  { fill: '#1b1f36', text: '#8b93b8' }, // nothing
  { fill: '#0e7c8c', text: '#e9fdff' }, // 25
  { fill: '#6d2bd9', text: '#f3eaff' }, // 50
  { fill: '#d4237a', text: '#fff0f7' }, // 100
  { fill: '#e08a00', text: '#fff7e0' }, // 200
  { fill: 'url(#jackpot)', text: '#3a2500' }, // 400 jackpot
];

const R = 200;
const BULBS = 28;

function slicePath(start: number, size: number): string {
  const a0 = ((start - 90) * Math.PI) / 180;
  const a1 = ((start + size - 90) * Math.PI) / 180;
  const x0 = Math.cos(a0) * R;
  const y0 = Math.sin(a0) * R;
  const x1 = Math.cos(a1) * R;
  const y1 = Math.sin(a1) * R;
  return `M0 0 L${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${size > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

/**
 * The bankrupt wheel. Slice sizes are the real odds; the landing slice is
 * derived from the host's already-drawn prize, so TV and phone match.
 */
export function FortuneWheel({
  prizes,
  chances,
  spin,
  onTick,
  onLand,
  dragRotation = 0,
  className,
}: FortuneWheelProps) {
  const segments = useMemo(() => buildWheelSegments(chances), [chances]);
  const rotorRef = useRef<SVGGElement | null>(null);
  const pointerRef = useRef<SVGGElement | null>(null);
  const cb = useRef({ onTick, onLand });
  cb.current = { onTick, onLand };
  const [phase, setPhase] = useState<'idle' | 'spinning' | 'landed'>('idle');
  const idleAngle = useRef(0);
  const dragRef = useRef(dragRotation);
  dragRef.current = dragRotation;

  useEffect(() => {
    let raf = 0;
    let lastSeg = -1;
    let lastT = performance.now();
    let landed = false;
    const target = spin ? wheelTargetRotation(segments, spin.prizeIndex, spin.seed, spin.power) : 0;
    // Start from wherever the idle wheel was, so the spin never jumps.
    const from = idleAngle.current;
    const total = target - (from % 360) + 360;

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const dt = (t - lastT) / 1000;
      lastT = t;
      let rot: number;
      if (!spin) {
        // Idle: a lazy drift that invites a pull.
        idleAngle.current = (idleAngle.current + dt * 12) % 360;
        rot = idleAngle.current + dragRef.current;
        setPhase((p) => (p === 'idle' ? p : 'idle'));
      } else {
        const p = Math.min(1, (Date.now() - spin.startedAt) / WHEEL_SPIN_MS);
        rot = from + total * wheelEase(Math.max(0, p));
        const seg = segmentAtPointer(segments, rot);
        if (seg !== lastSeg && lastSeg !== -1 && p < 1) {
          const speed = 1 - wheelEase(p) ** 0.5;
          cb.current.onTick?.(Math.max(0, Math.min(1, (1 - p) * 1.3)));
          const flap = pointerRef.current;
          if (flap) {
            flap.style.transition = 'none';
            flap.style.transform = `rotate(${-14 - speed * 10}deg)`;
            requestAnimationFrame(() => {
              flap.style.transition = 'transform 0.12s ease-out';
              flap.style.transform = 'rotate(0deg)';
            });
          }
        }
        lastSeg = seg;
        if (p >= 1 && !landed) {
          landed = true;
          setPhase('landed');
          cb.current.onLand?.();
        } else if (p < 1) {
          setPhase((ph) => (ph === 'spinning' ? ph : 'spinning'));
        }
      }
      if (rotorRef.current) rotorRef.current.setAttribute('transform', `rotate(${rot})`);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // A new spin = new seed/start time.
  }, [segments, spin]);

  const landedPrize = phase === 'landed' && spin ? spin.prizeIndex : null;

  return (
    <div className={`${styles.root} ${className ?? ''}`} data-phase={phase}>
      <svg viewBox="-240 -250 480 490" className={styles.svg}>
        <defs>
          <radialGradient id="jackpot" cx="50%" cy="40%" r="70%">
            <stop offset="0%" stopColor="#fff6c8" />
            <stop offset="45%" stopColor="#f6c945" />
            <stop offset="100%" stopColor="#a87400" />
          </radialGradient>
          <radialGradient id="hub" cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#fff3b0" />
            <stop offset="55%" stopColor="#d9a520" />
            <stop offset="100%" stopColor="#7a5600" />
          </radialGradient>
          <filter id="wheelGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* outer ring with bulbs */}
        <circle r={R + 26} className={styles.rim} />
        {Array.from({ length: BULBS }, (_, i) => {
          const a = (i / BULBS) * Math.PI * 2;
          return (
            <circle
              key={i}
              cx={Math.cos(a) * (R + 13)}
              cy={Math.sin(a) * (R + 13)}
              r={5}
              className={styles.bulb}
              style={{ animationDelay: `${(i % 2) * 0.25}s` }}
            />
          );
        })}

        <g ref={rotorRef}>
          {segments.map((s, i) => {
            const st = PRIZE_STYLE[s.prizeIndex] ?? PRIZE_STYLE[0];
            const mid = s.start + s.size / 2;
            const chips = prizes[s.prizeIndex];
            const label = chips === 0 ? '💀' : String(chips);
            const thin = s.size < 12;
            return (
              <g
                key={i}
                data-hit={landedPrize === s.prizeIndex ? '' : undefined}
                className={styles.slice}
              >
                <path
                  d={slicePath(s.start, s.size)}
                  fill={st.fill}
                  stroke="#0a0c18"
                  strokeWidth={2}
                />
                <text
                  transform={`rotate(${mid}) translate(0 ${-R * 0.6}) rotate(90)`}
                  direction="ltr"
                  fill={st.text}
                  className={styles.label}
                  data-thin={thin ? '' : undefined}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {thin && chips > 0 ? `★${label}★` : label}
                </text>
              </g>
            );
          })}
        </g>

        <circle r={38} fill="url(#hub)" stroke="#ffe58a" strokeWidth={3} />
        <text className={styles.hubText} textAnchor="middle" dominantBaseline="central">
          🪙
        </text>

        {/* pointer (flapper) at the top */}
        <g transform={`translate(0 ${-R - 18})`}>
          <g ref={pointerRef} className={styles.pointer}>
            <path
              d="M-18 -16 L18 -16 L0 30 Z"
              fill="#ff2e93"
              stroke="#fff"
              strokeWidth={3}
              filter="url(#wheelGlow)"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
