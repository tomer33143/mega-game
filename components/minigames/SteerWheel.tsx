'use client';

import { memo, useEffect, useRef } from 'react';
import { knobOffset, stickMove, stickStart, type Stick } from '@/lib/minigames/controls/joystick';
import { RACE_WHEEL, wheelAim } from '@/lib/minigames/controls/steer';
import { followThumb } from './thumb';
import styles from './MiniController.module.css';

/**
 * The race's wheel. Anywhere on the left half: the direction from the first touch to the
 * thumb is where the car goes on the big screen, up is up. Lifting the thumb keeps the last
 * direction. The little car in the middle turns at once, right in the DOM.
 */
export const SteerWheel = memo(function SteerWheel({
  heading,
  onChange,
}: {
  /** Which way the car stands on the grid: the wheel starts from there. */
  heading: number | null;
  onChange: (x: number, y: number, edge: boolean) => void;
}) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLElement>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  const point = useRef((x: number, y: number) => {
    turnRef.current!.style.transform = `rotate(${Math.atan2(y, x)}rad)`;
  });

  useEffect(() => {
    if (heading === null || 'on' in zoneRef.current!.dataset) return;
    const [x, y] = [Math.cos(heading), Math.sin(heading)];
    point.current(x, y);
    changeRef.current(x, y, true);
  }, [heading]);

  useEffect(() => {
    const zone = zoneRef.current!;
    const box = boxRef.current!;
    let stick: Stick | null = null;
    let rest = { x: 0, y: 0 };
    const place = (s: Stick) => {
      const k = knobOffset(s, RACE_WHEEL.radius);
      box.style.transform = `translate(${s.bx - rest.x}px, ${s.by - rest.y}px)`;
      knobRef.current!.style.transform = `translate(${k.x}px, ${k.y}px)`;
    };
    return followThumb(
      zone,
      {
        grab: (x, y) => {
          rest = {
            x: box.offsetLeft + box.offsetWidth / 2,
            y: box.offsetTop + box.offsetHeight / 2,
          };
          stick = stickStart(x, y);
          zone.dataset.on = '';
          place(stick);
        },
        move: (x, y) => {
          stick = stickMove(stick!, x, y, RACE_WHEEL);
          place(stick);
          const v = wheelAim(stick);
          if (!v) return;
          point.current(v.x, v.y);
          changeRef.current(v.x, v.y, false);
        },
        letGo: () => {
          stick = null;
          delete zone.dataset.on;
          box.style.transform = '';
        },
      },
      { raw: true },
    );
  }, []);

  return (
    <div ref={zoneRef} className={styles.stickZone}>
      <div ref={boxRef} className={styles.wheelBox}>
        <div ref={turnRef} className={styles.wheel}>
          <svg viewBox="0 0 200 200" aria-hidden>
            <circle cx="100" cy="103" r="72" fill="#120e26" fillOpacity="0.7" />
            <circle cx="100" cy="100" r="72" fill="none" stroke="#0b0820" strokeWidth="26" />
            <circle cx="100" cy="100" r="72" fill="none" stroke="#37325a" strokeWidth="20" />
            <path
              d="M150 48 A72 72 0 0 1 150 152"
              fill="none"
              stroke="var(--me)"
              strokeWidth="20"
            />
            <path d="M172 76 L199 100 L172 124 Z" fill="#fff" stroke="#0b0820" strokeWidth="4" />
            {/* The car, nose to the right. */}
            <g stroke="#0b0820" strokeWidth="4">
              <path d="M76 70 H92 M76 130 H92 M112 70 H126 M112 130 H126" strokeWidth="11" />
              <path d="M62 76 H112 Q140 80 140 100 Q140 120 112 124 H62 Z" fill="var(--me)" />
              <rect x="82" y="83" width="26" height="34" rx="8" fill="#bfe9ff" />
              <path d="M58 72 V128" strokeWidth="9" />
            </g>
          </svg>
        </div>
        <i ref={knobRef} className={styles.wheelThumb} />
        <span>מצביעים לאן לנסוע</span>
      </div>
    </div>
  );
});
