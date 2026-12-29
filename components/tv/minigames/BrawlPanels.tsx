'use client';

import { inkOf } from '@/lib/avatar';
import { useEffect, useRef, useState } from 'react';
import type {
  PublicBrawler,
  PublicBrawlWorld,
  PublicMiniState,
  PublicPlayer,
} from '@/lib/protocol';
import { Avatar } from '@/components/avatar';
import { pctColor } from './drawBrawl';
import styles from './Brawl.module.css';

/** Stage 16: React around the brawl arena: a card per player, the round's table, the end. */

export const MEDAL = ['🥇', '🥈', '🥉'];
/** Points may be halves (a shared place). */
export const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export const placeText = (n: number) =>
  Number.isInteger(n) ? String(n) : `${Math.floor(n)}-${Math.ceil(n)}`;

/** Counts from `from` to `to`, starting after `delay` ms. */
export function CountUp({ from, to, delay }: { from: number; to: number; delay: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [start] = useState(from);
  useEffect(() => {
    const t0 = performance.now() + delay;
    let raf = 0;
    const loop = () => {
      const k = Math.max(0, Math.min(1, (performance.now() - t0) / 900));
      const v = start + (to - start) * (1 - (1 - k) ** 3);
      if (ref.current) ref.current.textContent = pts(k === 1 ? to : Math.round(v));
      if (k < 1) raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [start, to, delay]);
  return <span ref={ref}>{pts(from)}</span>;
}

export function BrawlCards({
  world,
  board,
  byId,
}: {
  world: PublicBrawlWorld;
  board: PublicMiniState['board'];
  byId: Map<string, PublicPlayer>;
}) {
  const by = new Map(world.players.map((p) => [p.id, p]));
  return (
    <ol className={styles.cards} data-many={board.length > 6 ? '' : undefined}>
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
                {b.kos > 0 && <> · {'🥊'.repeat(Math.min(5, b.kos))}</>}
              </small>
            </span>
            {b.alive ? (
              <b className={styles.pct} dir="ltr" style={{ color: pctColor(b.pct) }}>
                {b.pct}%
              </b>
            ) : (
              <b className={styles.outTag}>
                {!b.inRound ? '💤' : b.place ? `מקום ${placeText(b.place)}` : 'בחוץ'}
              </b>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** After a round: the winner first (the arena is still seen), then who got what. */
export function BrawlTable({
  world,
  byId,
}: {
  world: PublicBrawlWorld;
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
            <span style={{ color: inkOf(winner.color) }}>{winner.name}</span> אחרון/ה על הזירה 👑
          </>
        )}
      </h2>
      <ol data-many={rows.length > 5 ? '' : undefined}>
        {rows.map((p, i) => (
          <Row key={p.id} p={p} i={i} byId={byId} />
        ))}
      </ol>
      <small>נקודה על כל מי שנפל לפניך, ועוד 3 על כל נוקאאוט 🥊</small>
    </div>
  );
}

function Row({ p, i, byId }: { p: PublicBrawler; i: number; byId: Map<string, PublicPlayer> }) {
  const who = byId.get(p.id);
  const place = p.place ?? 0;
  return (
    <li style={{ animationDelay: `${1.7 + i * 0.09}s`, ['--c' as string]: who?.color ?? '#999' }}>
      <span className={styles.medal}>
        {(Number.isInteger(place) && MEDAL[place - 1]) || placeText(place)}
      </span>
      <span className={styles.face}>{who && <Avatar value={who.avatar} color={who.color} />}</span>
      <b className={styles.rowName}>{who?.name}</b>
      <span className={styles.kos}>{p.kos > 0 ? `🥊 ×${p.kos}` : ''}</span>
      <b className={styles.gain} dir="ltr">
        +{pts(p.gained)}
      </b>
      <b className={styles.total} dir="ltr">
        <CountUp from={p.points - p.gained} to={p.points} delay={2300 + i * 90} />
      </b>
    </li>
  );
}

/** The end: everybody by total points. */
export function BrawlFinal({
  board,
  byId,
}: {
  board: PublicMiniState['board'];
  byId: Map<string, PublicPlayer>;
}) {
  const top = board[0]?.score;
  const champs = board.filter((r) => r.score === top);
  return (
    <div className={styles.table} data-final="">
      <h2>
        🏆{' '}
        {champs.length === 1 ? (
          <>
            <span style={{ color: inkOf(byId.get(champs[0].id)?.color) }}>
              {byId.get(champs[0].id)?.name}
            </span>{' '}
            אלוף/ת הזירה!
          </>
        ) : (
          'תיקו בפסגה!'
        )}
      </h2>
      <ol data-many={board.length > 5 ? '' : undefined}>
        {board.map((r, i) => {
          const who = byId.get(r.id);
          return (
            <li
              key={r.id}
              style={{
                animationDelay: `${0.2 + i * 0.1}s`,
                ['--c' as string]: who?.color ?? '#999',
              }}
            >
              <span className={styles.medal}>{MEDAL[i] ?? i + 1}</span>
              <span className={styles.face}>
                {who && <Avatar value={who.avatar} color={who.color} />}
              </span>
              <b className={styles.rowName}>{who?.name}</b>
              <span className={styles.kos}>{r.kills > 0 ? `🥊 ×${r.kills}` : ''}</span>
              <span />
              <b className={styles.total} dir="ltr">
                {pts(r.score)}
              </b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
