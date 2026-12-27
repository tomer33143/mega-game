'use client';

import React, { useRef } from 'react';
import { Avatar } from '@/components/avatar';
import { WAVE_BANDS } from '@/lib/economy/config';
import type { PublicAimState } from '@/lib/protocol';
import styles from './Dial.module.css';

export interface DialMark {
  id: string;
  value: number;
  color?: string;
  avatar?: string;
  /** Shown over the face once the points are in. */
  points?: number | null;
}

/** Which row a face stands in, so faces close together do not cover each other. */
export function lanesOf(xs: number[], gap: number): number[] {
  const last: number[] = [];
  const out: number[] = [];
  xs.map((x, i) => ({ x, i }))
    .sort((a, b) => a.x - b.x)
    .forEach(({ x, i }) => {
      let lane = last.findIndex((l) => x - l >= gap);
      if (lane < 0) lane = last.length;
      last[lane] = x;
      out[i] = lane;
    });
  return out;
}

/**
 * Stage 15: the scale of על הסקאלה, on the TV and on the phone. A wide track between two ends,
 * with no numbers at all. With `onChange` it is dragged (or moved with the arrow keys);
 * `target` opens the rings around the hidden place.
 */
export function Dial({
  scale,
  target = null,
  value = null,
  marks,
  tv = false,
  onChange,
  children,
}: {
  scale: NonNullable<PublicAimState['scale']>;
  target?: number | null;
  value?: number | null;
  marks?: DialMark[];
  tv?: boolean;
  onChange?: (value: number) => void;
  /** Over the scale while there are no faces yet (the clue, on the TV). */
  children?: React.ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const x = (v: number) => (scale.flip ? 100 - v : v);
  const drag = (e: React.PointerEvent) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || !onChange) return;
    const at = Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100));
    onChange(Math.round(x(at)));
  };
  const lanes = marks
    ? lanesOf(
        marks.map((m) => x(m.value)),
        5.4,
      )
    : [];
  const rows = Math.max(1, ...lanes.map((l) => l + 1));
  const [first, second] = scale.flip ? [scale.right, scale.left] : [scale.left, scale.right];
  return (
    <div className={styles.dial} data-tv={tv ? '' : undefined} dir="ltr">
      {marks && (
        <div className={styles.faces} style={{ ['--rows' as string]: rows }}>
          {children && <div className={styles.over}>{children}</div>}
          {marks.map((m, i) => (
            <span
              key={m.id}
              className={styles.face}
              style={{
                left: `${x(m.value)}%`,
                ['--lane' as string]: lanes[i],
                ['--c' as string]: m.color,
                animationDelay: `${i * 0.04}s`,
              }}
            >
              <Avatar value={m.avatar} color={m.color} />
              {m.points != null && <b data-zero={m.points ? undefined : ''}>+{m.points}</b>}
            </span>
          ))}
        </div>
      )}
      <div
        ref={track}
        className={styles.track}
        data-drag={onChange ? '' : undefined}
        role={onChange ? 'slider' : undefined}
        tabIndex={onChange ? 0 : undefined}
        aria-label={onChange ? `בין ${scale.left} ל${scale.right}` : undefined}
        aria-valuemin={onChange ? 0 : undefined}
        aria-valuemax={onChange ? 100 : undefined}
        aria-valuenow={onChange ? (value ?? 50) : undefined}
        onPointerDown={(e) => {
          if (!onChange) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (step && onChange)
            onChange(Math.min(100, Math.max(0, (value ?? 50) + step * (scale.flip ? -1 : 1))));
        }}
      >
        <div className={styles.rail}>
          {target !== null &&
            [...WAVE_BANDS]
              .reverse()
              .map((b) => (
                <i
                  key={b.within}
                  className={styles.band}
                  data-points={b.points}
                  style={{ left: `${x(target) - b.within}%`, width: `${b.within * 2}%` }}
                />
              ))}
        </div>
        {marks?.map((m) => (
          <i
            key={m.id}
            className={styles.pin}
            style={{ left: `${x(m.value)}%`, ['--c' as string]: m.color }}
          />
        ))}
        {value !== null && <span className={styles.knob} style={{ left: `${x(value)}%` }} />}
      </div>
      <div className={styles.ends} dir="ltr">
        <b dir="rtl">{first}</b>
        <b dir="rtl">{second}</b>
      </div>
    </div>
  );
}
