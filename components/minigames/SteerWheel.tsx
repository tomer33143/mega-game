'use client';

import { memo, useEffect, useRef } from 'react';
import { steerOf } from '@/lib/minigames/controls/steer';
import { followThumb } from './thumb';
import styles from './MiniController.module.css';

/** How far the drawn wheel turns at full lock. */
const LOCK_DEG = 115;

/**
 * Stage 17: the race's steering. Anywhere on the left half: the distance sideways from the
 * first touch is the wheel, and lifting the thumb is straight ahead, at once. The big wheel
 * turns with it, so a glance says how hard you are turning.
 */
export const SteerWheel = memo(function SteerWheel({
  onChange,
}: {
  onChange: (x: number, y: number, edge: boolean) => void;
}) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    const zone = zoneRef.current!;
    let from = 0;
    const set = (v: number, edge: boolean) => {
      wheelRef.current!.style.transform = `rotate(${v * LOCK_DEG}deg)`;
      changeRef.current(v, 0, edge);
    };
    return followThumb(zone, {
      grab: (x) => {
        from = x;
        zone.dataset.on = '';
        set(0, true);
      },
      move: (x) => set(steerOf(x - from), false),
      letGo: () => {
        delete zone.dataset.on;
        set(0, true);
      },
    });
  }, []);

  return (
    <div ref={zoneRef} className={styles.stickZone}>
      <div className={styles.wheelBox}>
        <div ref={wheelRef} className={styles.wheel}>
          <svg viewBox="0 0 200 200" aria-hidden>
            <circle cx="100" cy="100" r="80" fill="none" stroke="#0b0820" strokeWidth="34" />
            <circle cx="100" cy="98" r="80" fill="none" stroke="#2e2a4a" strokeWidth="27" />
            <path
              d="M42 42 A80 80 0 0 1 158 42"
              fill="none"
              stroke="var(--me)"
              strokeWidth="27"
              transform="translate(0 -1)"
            />
            <path
              d="M28 74 A78 78 0 0 1 172 74"
              fill="none"
              stroke="#fff"
              strokeOpacity="0.28"
              strokeWidth="5"
            />
            <path d="M24 96 H176 M100 100 V178" stroke="#3b3660" strokeWidth="22" />
            <circle cx="100" cy="100" r="30" fill="var(--me)" stroke="#0b0820" strokeWidth="5" />
            <path d="M104 82 L88 104 H99 L95 119 L112 97 H101 Z" fill="#fff" />
          </svg>
        </div>
        <span>↔ אגודל לצדדים</span>
      </div>
    </div>
  );
});
