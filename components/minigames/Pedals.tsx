'use client';

import { memo, useEffect, useRef } from 'react';
import { padAt, type Pad } from '@/lib/minigames/controls/steer';
import { RACE_BOOST } from '@/lib/economy/config';
import styles from './MiniController.module.css';

/**
 * The race's right hand: gas on the right, brake on the left, boost above. The whole right
 * half listens, so a thumb that lands beside a pedal still presses the nearest one, and it
 * can slide from gas to brake, or up to the boost, without leaving the glass (the gas stays
 * down on the way to the boost). Pedals light up straight in the DOM, with no React render.
 */
export const Pedals = memo(function Pedals({
  charges,
  boosting,
  onPedals,
  onBoost,
}: {
  charges: number;
  boosting: boolean;
  onPedals: (gas: boolean, brake: boolean) => void;
  onBoost: () => void;
}) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const cb = useRef({ onPedals, onBoost });
  cb.current = { onPedals, onBoost };

  useEffect(() => {
    const zone = zoneRef.current!;
    /** Every finger here: the pad under it, and the pedal it holds. */
    const fingers = new Map<number, { pad: Pad; hold: 'gas' | 'brake' | null }>();
    /** Fingers that went down here and may still be down (after a lost window). */
    const mine = new Set<number>();
    let was = '';
    const tell = () => {
      const all = [...fingers.values()];
      const gas = all.some((f) => f.hold === 'gas');
      const brake = all.some((f) => f.hold === 'brake');
      const now = `${gas}${brake}`;
      if (now !== was) {
        was = now;
        cb.current.onPedals(gas, brake);
      }
      for (const el of Array.from(zone.children) as HTMLElement[]) {
        const pad = el.dataset.pad as Pad;
        const on =
          pad === 'gas' ? gas : pad === 'brake' ? brake : all.some((f) => f.pad === 'boost');
        if (on) el.dataset.on = '';
        else delete el.dataset.on;
      }
    };
    const on = (e: PointerEvent, fresh: boolean) => {
      const f = fingers.get(e.pointerId);
      const r = zone.getBoundingClientRect();
      const pad = padAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, f?.pad);
      if (f?.pad === pad) return;
      fingers.set(e.pointerId, { pad, hold: pad === 'boost' ? (f?.hold ?? null) : pad });
      if (pad === 'boost' && (fresh || f)) cb.current.onBoost();
      tell();
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      mine.add(e.pointerId);
      fingers.delete(e.pointerId);
      on(e, true);
    };
    const move = (e: PointerEvent) => {
      if (fingers.has(e.pointerId) || (mine.has(e.pointerId) && e.buttons)) on(e, false);
    };
    const up = (e: PointerEvent) => {
      mine.delete(e.pointerId);
      if (fingers.delete(e.pointerId)) tell();
    };
    const clear = () => {
      fingers.clear();
      tell();
    };
    const touches = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      mine.clear();
      clear();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') clear();
    };
    zone.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('touchend', touches);
    window.addEventListener('touchcancel', touches);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      zone.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('touchend', touches);
      window.removeEventListener('touchcancel', touches);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', hidden);
      clear();
    };
  }, []);

  return (
    <div ref={zoneRef} className={styles.pedals}>
      <div
        className={styles.nitro}
        data-pad="boost"
        data-off={charges > 0 ? undefined : ''}
        data-fire={boosting ? '' : undefined}
      >
        <span>⚡</span>
        <small>{charges > 0 ? 'בוסט!' : 'אוספים ברקים'}</small>
        <em dir="ltr">
          {Array.from({ length: RACE_BOOST.max }, (_, i) => (
            <i key={i} data-lit={i < charges ? '' : undefined} />
          ))}
        </em>
      </div>
      <div className={styles.pedal} data-pad="brake">
        <b>ברקס</b>
      </div>
      <div className={styles.pedal} data-pad="gas">
        <b>גז</b>
      </div>
    </div>
  );
});
