'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { PublicPlayer } from '@/lib/protocol';
import { placeOutside } from '../outsideLabels';
import styles from './CardTable.module.css';

/**
 * Stage 8: the TV table shared by the card games. A felt oval with the seats around it
 * (avatar, name and whatever the game shows under it), the middle of the table, and
 * cards flying between a seat and the middle or between two seats (CSS only, keyed so
 * each flight plays once).
 */

export interface TableSeat {
  id: string;
  /** Under the name: a score meter, card count… */
  extra?: React.ReactNode;
  mark?: 'turn' | 'gold' | 'bad' | 'queen' | null;
  dim?: boolean;
}

/** The felt's half-width and half-height, in % of the table box (matches `.felt`'s inset). */
const FELT_RX = 34;
const FELT_RY = 30;

/**
 * Where seat i of n meets the felt's edge, in % of the table box (the first seat at the
 * bottom middle). Cards fly to and from here; the seat's label sits just outside it
 * (stage 10, `placeOutside`), so it never covers the cards on the felt.
 */
export function seatPos(i: number, n: number): { x: number; y: number } {
  // Somebody who was just taken out of this game has no seat: the middle of the table.
  if (i < 0) return { x: 50, y: 50 };
  const a = Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
  return { x: 50 + FELT_RX * Math.cos(a), y: 50 + FELT_RY * Math.sin(a) };
}

export interface Flight {
  key: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** Face-up cards (null: face down), drawn as a small fan. */
  cards: Array<string | null>;
  delayMs?: number;
  /** A card taken from the table: slower, so everybody sees where it came from. */
  slow?: boolean;
}

export function CardTable({
  seats,
  players,
  banner,
  children,
  flights = [],
  spot = false,
  tint,
  overlay,
}: {
  seats: TableSeat[];
  players: PublicPlayer[];
  banner?: React.ReactNode;
  children?: React.ReactNode;
  flights?: Flight[];
  /** Dim the room and light the middle (a call, a reveal). */
  spot?: boolean;
  /** The felt colour. */
  tint?: string;
  /** Drawn over the whole table box (an arrow between seats, a red spotlight). */
  overlay?: React.ReactNode;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const tableRef = useRef<HTMLDivElement | null>(null);
  const seatEls = useRef(new Map<string, HTMLElement>());
  const [, setSize] = useState('');
  // Stage 10: every seat label goes outside the felt (measured after each render: a
  // label grows with its extras), and again when the table box changes size.
  useLayoutEffect(() => {
    const box = tableRef.current;
    if (!box) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    const labels = seats
      .map((s, i) => {
        const el = seatEls.current.get(s.id);
        const pos = seatPos(i, seats.length);
        return el ? { id: s.id, el, rim: { x: (pos.x / 100) * w, y: (pos.y / 100) * h } } : null;
      })
      .filter((l): l is NonNullable<typeof l> => !!l);
    placeOutside(labels, { x: w / 2, y: h / 2 }, w, h, {
      gap: 16,
      side: 10,
      top: 2,
      bottom: 2,
      grow: 1.14,
    });
  });
  useEffect(() => {
    const box = tableRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize(`${box.clientWidth}x${box.clientHeight}`));
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={styles.stage}>
      <div className={styles.banner}>{banner}</div>
      <div className={styles.table} ref={tableRef} data-spot={spot ? '' : undefined}>
        <div className={styles.felt} style={tint ? { ['--felt' as string]: tint } : undefined} />
        {overlay}
        <div className={styles.middle}>{children}</div>
        {seats.map((s) => {
          const p = byId.get(s.id);
          return (
            <div
              key={s.id}
              className={styles.seat}
              ref={(el) => {
                if (el) seatEls.current.set(s.id, el);
                else seatEls.current.delete(s.id);
              }}
              data-mark={s.mark ?? undefined}
              data-dim={s.dim ? '' : undefined}
              style={{ ['--c' as string]: p?.color ?? '#ccc' }}
            >
              <span className={styles.avatar}>
                <Avatar value={p?.avatar ?? '🙂'} color={p?.color ?? '#ccc'} />
              </span>
              <span className={styles.name}>{p?.name ?? '?'}</span>
              {s.extra}
            </div>
          );
        })}
        {flights.map((f) => (
          <div
            key={f.key}
            className={styles.flight}
            data-slow={f.slow ? '' : undefined}
            style={{
              ['--x0' as string]: `${f.from.x}%`,
              ['--y0' as string]: `${f.from.y}%`,
              ['--x1' as string]: `${f.to.x}%`,
              ['--y1' as string]: `${f.to.y}%`,
              animationDelay: `${f.delayMs ?? 0}ms`,
            }}
          >
            {f.cards.slice(0, 6).map((c, i) => (
              <span
                key={i}
                style={{ transform: `rotate(${(i - (f.cards.length - 1) / 2) * 8}deg)` }}
              >
                <PlayingCard card={c} style={{ ['--w' as string]: '4.2vw' }} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A row of small face-down cards (how many a player holds). */
export function CardBacks({
  n,
  max = 10,
  race = false,
}: {
  n: number;
  max?: number;
  /** Whoever empties the hand wins: the last two cards are a warning to the table. */
  race?: boolean;
}) {
  const close = race && n > 0 && n <= 2;
  return (
    <span className={styles.backs} data-close={close ? '' : undefined}>
      {Array.from({ length: Math.min(n, max) }, (_, i) => (
        <i key={i} />
      ))}
      <b>{close ? (n === 1 ? 'קלף אחרון!' : 'עוד 2!') : n}</b>
    </span>
  );
}

/** A turn timer bar under a seat. */
export function SeatTimer({ left }: { left: number }) {
  return (
    <span className={styles.seatTimer}>
      <i style={{ width: `${Math.max(0, Math.min(1, left)) * 100}%` }} />
    </span>
  );
}

/** A card sized for the TV (a share of the screen width). */
export function TvCard({
  card,
  w = 5,
  hl,
  dim,
}: {
  card: string | null;
  w?: number;
  hl?: boolean;
  dim?: boolean;
}) {
  return (
    <PlayingCard card={card} highlight={hl} dim={dim} style={{ ['--w' as string]: `${w}vw` }} />
  );
}

export { styles as tableStyles };
