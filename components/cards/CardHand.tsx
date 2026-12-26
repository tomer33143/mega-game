'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import styles from './CardHand.module.css';

/**
 * Stage 8, the hand on the phone for every card game (the plan's "ResponsiveCardHand").
 * It fills the box it is given and sizes the cards from it:
 *  - portrait: a gentle fan; more than 6 cards fold into two rows (three above 16)
 *    that overlap as needed, low to high;
 *  - landscape (a wide, low box): one long row, two above 18 cards.
 * Every card is always shown on its own, with its corner index in view, and each one is
 * tapped on its own (stage 10: no more "×3" stacks, which hid cards and blocked pairs).
 * A selected card jumps up with a neon glow; `fresh` glows gold (just received).
 */
export function CardHand({
  cards,
  selected = [],
  onTap,
  fresh = null,
  tags,
  disabled = false,
  dim,
  color = 'var(--neon-cyan)',
}: {
  cards: string[];
  selected?: string[];
  onTap?: (card: string) => void;
  fresh?: string | string[] | null;
  /** A label over some cards (#1, #2…). */
  tags?: Record<string, string>;
  disabled?: boolean;
  /** Cards that cannot be played now: dimmed a little (still tappable). */
  dim?: string[];
  color?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 160 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const items = cards.map((c) => ({ card: c, picked: selected.includes(c) ? 1 : 0 }));

  const lit = Array.isArray(fresh) ? fresh : fresh ? [fresh] : [];

  const n = items.length;
  const wide = size.w / Math.max(1, size.h) > 2.4;
  const rows = wide ? (n > 18 ? 2 : 1) : n > 16 ? 3 : n > 6 ? 2 : 1;
  const perRow = Math.ceil(n / rows);
  // Card width: as big as the height allows, then overlap to fit the width.
  const lift = 0.16;
  const byHeight = (size.h / rows / (1.4 * (1 + lift * 0.6))) * (rows > 1 ? 1.15 : 1);
  const fan = rows === 1 && !wide && n > 1;
  // A fan tilts its edge cards outwards: keep a margin so they stay on screen.
  const room = size.w * (fan ? 0.84 : 0.97);
  const w = Math.max(38, Math.min(130, byHeight, room / Math.max(1.6, perRow * 0.62)));
  const stride = perRow > 1 ? Math.min(w * 1.06, (room - w) / (perRow - 1)) : 0;

  const tap = (it: (typeof items)[number]) => {
    if (disabled || !onTap) return;
    onTap(it.card);
  };

  return (
    <div
      ref={box}
      className={styles.hand}
      data-disabled={disabled ? '' : undefined}
      style={{ ['--glow' as string]: color }}
    >
      {items.map((it, i) => {
        const row = Math.floor(i / perRow);
        const k = Math.min(perRow, n - row * perRow);
        const j = i - row * perRow;
        const rowW = w + stride * (k - 1);
        const x = (size.w - rowW) / 2 + stride * j;
        const rowH = size.h / rows;
        const y =
          row * rowH +
          (rowH - w * 1.4) / 2 +
          (rows > 1
            ? row === 0
              ? rowH * 0.1
              : row === rows - 1
                ? -rowH * 0.08
                : rowH * 0.01
            : w * 0.08);
        const mid = (k - 1) / 2;
        const angle = fan ? (j - mid) * Math.min(5, 26 / k) : 0;
        const arc = fan ? Math.abs(j - mid) ** 2 * (w * 0.012) : 0;
        const on = it.picked > 0;
        return (
          <button
            key={it.card}
            type="button"
            className={styles.card}
            data-on={on ? '' : undefined}
            data-fresh={lit.includes(it.card) ? '' : undefined}
            style={{
              width: w,
              transform: `translate(${x}px, ${y + arc - (on ? w * 0.28 : 0)}px) rotate(${angle}deg)`,
              zIndex: row * 100 + j + 1,
            }}
            onClick={() => tap(it)}
            aria-pressed={on}
          >
            <PlayingCard
              card={it.card}
              dim={!!dim && dim.includes(it.card)}
              style={{ ['--w' as string]: `${w}px` }}
            />
            {tags?.[it.card] && <span className={styles.tag}>{tags[it.card]}</span>}
          </button>
        );
      })}
    </div>
  );
}
