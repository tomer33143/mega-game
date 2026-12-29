'use client';

import { inkOf } from '@/lib/avatar';
import type { PublicHexWorld, PublicMiniState, PublicPlayer } from '@/lib/protocol';
import { Avatar } from '@/components/avatar';
import { FinalTable, winnerTitle } from '../FinalTable';
import { CountUp, MEDAL, placeText, pts } from './BrawlPanels';
import styles from './Brawl.module.css';

/** Stage 22: React around the breaking floor: who still stands, the round's table, the end. */

export function HexCards({
  world,
  board,
  byId,
}: {
  world: PublicHexWorld;
  board: PublicMiniState['board'];
  byId: Map<string, PublicPlayer>;
}) {
  const by = new Map(world.players.map((p) => [p.id, p]));
  return (
    <ol
      className={styles.cards}
      data-many={board.length > 6 ? '' : undefined}
      data-full={board.length > 8 ? '' : undefined}
    >
      {board.map((r) => {
        const p = byId.get(r.id);
        const b = by.get(r.id);
        if (!b) return null;
        return (
          <li
            key={r.id}
            className={styles.card}
            data-out={b.alive ? undefined : ''}
            style={{ ['--c' as string]: p?.color ?? '#999' }}
          >
            <span className={styles.face}>{p && <Avatar value={p.avatar} color={p.color} />}</span>
            <span className={styles.who}>
              <b>{p?.name}</b>
              <small>
                ⭐ {pts(b.points)}
                {b.pushes > 0 && <> · {'🫸'.repeat(Math.min(5, b.pushes))}</>}
              </small>
            </span>
            <b className={styles.outTag}>
              {b.alive ? '🏃' : !b.inRound ? '💤' : `מקום ${placeText(b.place ?? 0)}`}
            </b>
          </li>
        );
      })}
    </ol>
  );
}

export function HexTable({
  world,
  byId,
}: {
  world: PublicHexWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const rows = world.players
    .filter((p) => p.inRound)
    .sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || b.gained - a.gained);
  const first = rows.filter((p) => p.place === 1);
  const winner = first.length === 1 ? byId.get(first[0].id) : null;
  return (
    <div className={styles.table}>
      <h2>
        סיבוב {world.round} מתוך {world.rounds}
        {winner && (
          <>
            {' · '}
            <span style={{ color: inkOf(winner.color) }}>{winner.name}</span> אחרון/ה על הרצפה 👑
          </>
        )}
      </h2>
      <ol data-many={rows.length > 5 ? '' : undefined}>
        {rows.map((p, i) => {
          const who = byId.get(p.id);
          const place = p.place ?? 0;
          return (
            <li
              key={p.id}
              style={{
                animationDelay: `${1.7 + i * 0.09}s`,
                ['--c' as string]: who?.color ?? '#999',
              }}
            >
              <span className={styles.medal}>
                {(Number.isInteger(place) && MEDAL[place - 1]) || placeText(place)}
              </span>
              <span className={styles.face}>
                {who && <Avatar value={who.avatar} color={who.color} />}
              </span>
              <b className={styles.rowName}>{who?.name}</b>
              <span className={styles.kos}>{p.pushes > 0 ? `🫸 ×${p.pushes}` : ''}</span>
              <b className={styles.gain} dir="ltr">
                +{pts(p.gained)}
              </b>
              <b className={styles.total} dir="ltr">
                <CountUp from={p.points - p.gained} to={p.points} delay={2300 + i * 90} />
              </b>
            </li>
          );
        })}
      </ol>
      <small>נקודה על כל מי שנפל לפניך, ועוד נקודה על כל מי שנפל מהדחיפה שלך 🫸</small>
    </div>
  );
}

export function HexFinal({
  board,
  byId,
}: {
  board: PublicMiniState['board'];
  byId: Map<string, PublicPlayer>;
}) {
  const rows = board.map((r) => ({
    id: r.id,
    place: 1 + board.filter((o) => o.score > r.score).length,
    total: pts(r.score),
    note: (
      <>
        👑 {r.now} · 🫸 {r.kills}
      </>
    ),
  }));
  return <FinalTable title={winnerTitle(rows, byId)} rows={rows} byId={byId} />;
}
