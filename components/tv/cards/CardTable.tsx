'use client';

import React from 'react';
import { Avatar } from '@/components/avatar';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { PublicPlayer } from '@/lib/protocol';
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

/** Where seat i of n sits, in % of the table box (the first seat at the bottom middle). */
export function seatPos(i: number, n: number): { x: number; y: number } {
  const a = Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
  return { x: 50 + 43 * Math.cos(a), y: 52 + 35 * Math.sin(a) };
}

export interface Flight {
  key: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** Face-up cards (null: face down), drawn as a small fan. */
  cards: Array<string | null>;
  delayMs?: number;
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
  return (
    <div className={styles.stage}>
      <div className={styles.banner}>{banner}</div>
      <div className={styles.table} data-spot={spot ? '' : undefined}>
        <div className={styles.felt} style={tint ? { ['--felt' as string]: tint } : undefined} />
        {overlay}
        <div className={styles.middle}>{children}</div>
        {seats.map((s, i) => {
          const p = byId.get(s.id);
          const pos = seatPos(i, seats.length);
          return (
            <div
              key={s.id}
              className={styles.seat}
              data-mark={s.mark ?? undefined}
              data-dim={s.dim ? '' : undefined}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                ['--c' as string]: p?.color ?? '#ccc',
              }}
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
export function CardBacks({ n, max = 10 }: { n: number; max?: number }) {
  return (
    <span className={styles.backs}>
      {Array.from({ length: Math.min(n, max) }, (_, i) => (
        <i key={i} />
      ))}
      <b>{n}</b>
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
