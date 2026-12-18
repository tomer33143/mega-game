'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { rankOf } from '@/lib/games/cards/deck';
import styles from './CardHand.module.css';

/**
 * Stage 8, the hand on the phone for every card game (the plan's "ResponsiveCardHand").
 * It fills the box it is given and sizes the cards from it:
 *  - portrait: a gentle fan; more than 6 cards fold into two rows that overlap as
 *    needed, low to high;
 *  - landscape (a wide, low box): one long row, like a tray on the table;
 *  - dense (`group` and more than 8 cards): one card per rank with a "×3" tag; a tap
 *    adds the next card of that rank, a tap on a full group clears it.
 * A selected card jumps up with a neon glow; `fresh` glows gold (just received).
 */
export function CardHand({
  cards,
  selected = [],
  onTap,
  fresh = null,
  group = false,
  tags,
  disabled = false,
  dim,
  color = 'var(--neon-cyan)',
}: {
  cards: string[];
  selected?: string[];
  onTap?: (card: string) => void;
  fresh?: string | null;
  group?: boolean;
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

  // Dense: a stack per rank.
  const dense = group && cards.length > 8;
  const items: Array<{ card: string; count: number; picked: number; all: string[] }> = [];
  if (dense) {
    const byRank = new Map<number, string[]>();
    for (const c of cards) byRank.set(rankOf(c), [...(byRank.get(rankOf(c)) ?? []), c]);
    for (const all of byRank.values())
      items.push({
        card: all[0],
        count: all.length,
        picked: all.filter((c) => selected.includes(c)).length,
        all,
      });
  } else
    for (const c of cards)
      items.push({ card: c, count: 1, picked: selected.includes(c) ? 1 : 0, all: [c] });

  const n = items.length;
  const wide = size.w / Math.max(1, size.h) > 2.4;
  const rows = !wide && n > 6 ? 2 : 1;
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
    if (!dense) return onTap(it.card);
    // Next free card of the group; a full group clears.
    const free = it.all.find((c) => !selected.includes(c));
    if (free) onTap(free);
    else it.all.forEach((c) => onTap(c));
  };

  return (
    <div
      ref={box}
      className={styles.hand}
      data-disabled={disabled ? '' : undefined}
      style={{ ['--glow' as string]: color }}
    >
      {items.map((it, i) => {
        const row = rows > 1 ? (i < perRow ? 0 : 1) : 0;
        const k = rows > 1 ? (row ? n - perRow : perRow) : n;
        const j = row ? i - perRow : i;
        const rowW = w + stride * (k - 1);
        const x = (size.w - rowW) / 2 + stride * j;
        const rowH = size.h / rows;
        const y =
          row * rowH +
          (rowH - w * 1.4) / 2 +
          (rows > 1 ? (row ? -rowH * 0.08 : rowH * 0.1) : w * 0.08);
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
            data-fresh={fresh && it.all.includes(fresh) ? '' : undefined}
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
              dim={!!dim && it.all.every((c) => dim.includes(c))}
              style={{ ['--w' as string]: `${w}px` }}
            />
            {dense && it.count > 1 && (
              <span className={styles.count}>
                {on ? `${it.picked}/${it.count}` : `×${it.count}`}
              </span>
            )}
            {tags?.[it.card] && <span className={styles.tag}>{tags[it.card]}</span>}
          </button>
        );
      })}
    </div>
  );
}
