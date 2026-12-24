'use client';

import { memo, useEffect, useRef } from 'react';
import {
  knobOffset,
  stickMove,
  stickStart,
  type Stick,
  type StickFeel,
} from '@/lib/minigames/controls/joystick';
import styles from './MiniController.module.css';

/**
 * The floating joystick. It must never get stuck, whatever happens to the finger:
 * - it stays mounted for the whole round, and listens on the window, so a finger that
 *   slides off the zone (or whose element changed under it) is still followed;
 * - a new touch in the zone always takes over, even if the old one never said goodbye;
 * - no fingers on the screen, a lost window or a hidden page let go of the stick;
 * - a finger that is still down after such a break picks the stick up again.
 * The knob moves straight in the DOM, with no React render per move.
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
    /** The finger on the stick, and the last one that was (it may still be down). */
    let finger: number | null = null;
    let last: number | null = null;

    const draw = () => {
      if (stick) {
        const k = knobOffset(stick, feel.radius);
        baseRef.current!.style.transform = `translate(${stick.bx}px, ${stick.by}px)`;
        knobRef.current!.style.transform = `translate(${k.x}px, ${k.y}px)`;
        zone.dataset.on = '';
      } else delete zone.dataset.on;
    };
    const at = (e: PointerEvent) => {
      const r = zone.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const grab = (e: PointerEvent) => {
      const p = at(e);
      finger = last = e.pointerId;
      stick = stickStart(p.x, p.y);
      draw();
      changeRef.current(0, 0, true);
    };
    const letGo = () => {
      if (!stick) return;
      finger = null;
      stick = null;
      draw();
      changeRef.current(0, 0, true);
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        // No active pointer (a synthetic event): the window listeners are enough.
      }
      grab(e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== finger) {
        // Still the same thumb after a break (a lost window, a rotation): carry on.
        if (finger !== null || e.pointerId !== last || !e.buttons) return;
        grab(e);
        return;
      }
      const p = at(e);
      stick = stickMove(stick!, p.x, p.y, feel);
      draw();
      changeRef.current(stick.x, stick.y, false);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === last) last = null;
      if (e.pointerId === finger) letGo();
    };
    const touches = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      last = null;
      letGo();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') letGo();
    };
    zone.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('touchend', touches);
    window.addEventListener('touchcancel', touches);
    window.addEventListener('blur', letGo);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      zone.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('touchend', touches);
      window.removeEventListener('touchcancel', touches);
      window.removeEventListener('blur', letGo);
      document.removeEventListener('visibilitychange', hidden);
      letGo();
    };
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
