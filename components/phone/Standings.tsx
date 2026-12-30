'use client';

import { Avatar } from '@/components/avatar';
import { nextAbove } from '@/lib/evening/night';
import type { PublicPlayer } from '@/lib/protocol';
import styles from './PhoneMenu.module.css';

const chips = (n: number) => n.toLocaleString('he-IL');

/** The evening's table on the phone, and how far the next place is. */
export function Standings({
  wallets,
  players,
  meId,
  top,
}: {
  wallets: Record<string, number>;
  players: PublicPlayer[];
  meId: string;
  /** Only this many rows, and mine. */
  top?: number;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = Object.keys(wallets)
    .filter((id) => byId.has(id))
    .sort((a, b) => wallets[b] - wallets[a])
    .map((id) => ({
      id,
      place: 1 + Object.values(wallets).filter((w) => w > wallets[id]).length,
    }));
  const shown = top ? rows.filter((r, i) => i < top || r.id === meId) : rows;
  const next = nextAbove(wallets, meId);
  return (
    <div className={styles.standings}>
      <ol>
        {shown.map(({ id, place }) => {
          const p = byId.get(id)!;
          return (
            <li
              key={id}
              data-me={id === meId ? '' : undefined}
              data-place={place <= 3 ? place : undefined}
              style={{ ['--c' as string]: p.color }}
            >
              <b>{place}</b>
              <Avatar value={p.avatar} color={p.color} />
              <span>{p.name}</span>
              <i>{chips(wallets[id])}</i>
            </li>
          );
        })}
      </ol>
      {next && byId.has(next.id) && (
        <p>
          עוד <b>{chips(next.chips)}</b> ועוברים את {byId.get(next.id)!.name}
        </p>
      )}
      {!next && meId in wallets && rows.length > 1 && <p>👑 את/ה במקום הראשון</p>}
    </div>
  );
}
