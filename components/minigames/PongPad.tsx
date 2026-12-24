'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './MiniController.module.css';

/**
 * Stage 18, pong: the whole phone is two buttons, held. On the circle they are clockwise
 * (left) and counter-clockwise (right; asked for, do not swap back) as seen on the TV; in the final's square they
 * are up and down, one over the other. A finger may slide from one to the other.
 */
export function PongPad({
  square,
  off,
  onMove,
}: {
  square: boolean;
  off: boolean;
  /** +1 clockwise (square: down), −1 the other way, 0 let go. */
  onMove: (way: -1 | 0 | 1) => void;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, -1 | 1>());
  const [way, setWay] = useState<-1 | 0 | 1>(0);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const last = useRef<-1 | 0 | 1>(0);

  const say = useCallback(() => {
    const all = [...fingers.current.values()];
    // The newest finger decides.
    const next = all.length ? all[all.length - 1] : 0;
    if (next === last.current) return;
    last.current = next;
    setWay(next);
    if (next) {
      try {
        navigator.vibrate?.(8);
      } catch {
        // No vibration.
      }
    }
    moveRef.current(next);
  }, []);
  const read = (e: React.PointerEvent): -1 | 1 => {
    const b = zone.current!.getBoundingClientRect();
    return square
      ? e.clientY > b.top + b.height / 2
        ? 1
        : -1
      : e.clientX > b.left + b.width / 2
        ? -1
        : 1;
  };
  const drop = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    say();
  };
  // The buttons change places (the final), or it is not my game any more: let go.
  useEffect(() => {
    fingers.current.clear();
    say();
  }, [square, off, say]);

  return (
    <div
      ref={zone}
      className={styles.pongZone}
      data-square={square ? '' : undefined}
      data-off={off ? '' : undefined}
      onPointerDown={(e) => {
        try {
          zone.current?.setPointerCapture(e.pointerId);
        } catch {
          // A synthetic event.
        }
        fingers.current.delete(e.pointerId);
        fingers.current.set(e.pointerId, read(e));
        say();
      }}
      onPointerMove={(e) => {
        if (!fingers.current.has(e.pointerId)) return;
        fingers.current.set(e.pointerId, read(e));
        say();
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
    >
      {(square ? ([-1, 1] as const) : ([1, -1] as const)).map((w) => (
        <div key={w} className={styles.pongBtn} data-on={way === w ? '' : undefined}>
          <span>{square ? (w < 0 ? '▲' : '▼') : w < 0 ? '↺' : '↻'}</span>
          <small>
            {square ? (w < 0 ? 'למעלה' : 'למטה') : w < 0 ? 'נגד כיוון השעון' : 'עם כיוון השעון'}
          </small>
        </div>
      ))}
    </div>
  );
}

/** Where I am on the TV's circle: a little ring with my arc lit, and which way ↻ goes. */
export function PongMap({ angle, arc }: { angle: number; arc: number }) {
  const at = (a: number, r: number) => `${50 + Math.cos(a) * r} ${50 + Math.sin(a) * r}`;
  const a0 = angle - arc / 2;
  const a1 = angle + arc / 2;
  return (
    <svg viewBox="0 0 100 100" className={styles.pongMap} aria-hidden>
      <circle cx="50" cy="50" r="40" />
      <path d={`M${at(a0, 40)} A40 40 0 ${arc > Math.PI ? 1 : 0} 1 ${at(a1, 40)}`} />
      <text x={50 + Math.cos(angle) * 19} y={50 + Math.sin(angle) * 19 + 5}>
        את/ה
      </text>
    </svg>
  );
}
