'use client';

import { inkOf } from '@/lib/avatar';
import React from 'react';
import { Avatar } from '@/components/avatar';
import type { PublicPlayer } from '@/lib/protocol';
import styles from './FinalTable.module.css';

const MEDAL = ['🥇', '🥈', '🥉'];

export interface FinalRow {
  id: string;
  place: number;
  /** The big number at the end of the row. */
  total: React.ReactNode;
  note?: React.ReactNode;
}

/** Stage 18: the last screen of a mini game: who won, and everybody by place. */
export function FinalTable({
  title,
  rows,
  byId,
  children,
}: {
  title: React.ReactNode;
  rows: FinalRow[];
  byId: Map<string, PublicPlayer>;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.table}>
      <h2>{title}</h2>
      {children}
      <ol data-two={rows.length > 6 ? '' : undefined}>
        {rows.map((r, i) => {
          const p = byId.get(r.id);
          return (
            <li
              key={r.id}
              style={{
                ['--c' as string]: p?.color ?? '#999',
                animationDelay: `${0.15 + i * 0.08}s`,
              }}
            >
              <span className={styles.medal}>{MEDAL[r.place - 1] ?? r.place}</span>
              <span className={styles.face}>
                {p && <Avatar value={p.avatar} color={p.color} />}
              </span>
              <b className={styles.name} dir="auto">
                {p?.name ?? '?'}
              </b>
              <span className={styles.note}>{r.note}</span>
              <b className={styles.total} dir="ltr">
                {r.total}
              </b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "דנה ניצח/ה!", or the tie at the top. */
export function winnerTitle(
  rows: FinalRow[],
  byId: Map<string, PublicPlayer>,
  won = 'ניצח/ה!',
): React.ReactNode {
  const first = rows.filter((r) => r.place === 1);
  const p = first.length === 1 ? byId.get(first[0].id) : null;
  if (!p) return '🏆 תיקו בפסגה!';
  return (
    <>
      🏆 <span style={{ color: inkOf(p.color) }}>{p.name}</span> {won}
    </>
  );
}
