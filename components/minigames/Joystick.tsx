'use client';

import { memo, useEffect, useRef } from 'react';
import {
  knobOffset,
  stickMove,
  stickStart,
  type Stick,
  type StickFeel,
} from '@/lib/minigames/controls/joystick';
import { followThumb } from './thumb';
import styles from './MiniController.module.css';

/**
 * The floating joystick. It stays mounted for the whole round and never gets stuck (see
 * `followThumb`). The knob moves straight in the DOM, with no React render per move.
 */
export const Joystick = memo(function Joystick({
  feel,
  onChange,
}: {
  feel: StickFeel;
  /** `edge`: the thumb went down or up (send it right away). */
  onChange: (x: number, y: number, edge: boolean) => void;
}) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    const zone = zoneRef.current!;
    let stick: Stick | null = null;
    const draw = () => {
      if (stick) {
        const k = knobOffset(stick, feel.radius);
        baseRef.current!.style.transform = `translate(${stick.bx}px, ${stick.by}px)`;
        knobRef.current!.style.transform = `translate(${k.x}px, ${k.y}px)`;
        zone.dataset.on = '';
      } else delete zone.dataset.on;
    };
    return followThumb(zone, {
      grab: (x, y) => {
        stick = stickStart(x, y);
        draw();
        changeRef.current(0, 0, true);
      },
      move: (x, y) => {
        stick = stickMove(stick!, x, y, feel);
        draw();
        changeRef.current(stick.x, stick.y, false);
      },
      letGo: () => {
        stick = null;
        draw();
        changeRef.current(0, 0, true);
      },
    });
  }, [feel]);

  return (
    <div ref={zoneRef} className={styles.stickZone}>
      <div ref={baseRef} className={styles.stickBase}>
        <div ref={knobRef} className={styles.knob} />
      </div>
      <div className={styles.stickHint}>
        <span />
        אגודל כאן
      </div>
    </div>
  );
});
