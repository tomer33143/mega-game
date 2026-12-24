'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import { IMPOSTOR_MAX_ROUNDS } from '@/lib/economy/config';
import type { Ballots, PublicMatch, PublicPlayer, PublicVote } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import styles from './Detective.module.css';

/** Stage 13: pieces both detective games use on the TV. */

export type ById = Map<string, PublicPlayer>;
export const nameOf = (byId: ById, id: string | null | undefined): string =>
  id ? (byId.get(id)?.name ?? '?') : '?';

export function Person({ id, byId, className }: { id: string; byId: ById; className?: string }) {
  const p = byId.get(id);
  return (
    <span
      className={`${styles.person} ${className ?? ''}`}
      style={{ ['--c' as string]: p?.color }}
      data-off={p && !p.connected ? '' : undefined}
    >
      <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
      <b dir="auto">{p?.name ?? '?'}</b>
    </span>
  );
}

/** Before the first card: how many rounds, and in the word game how many impostors. */
export function SetupTv({
  title,
  note,
  counts,
  onStart,
}: {
  title: string;
  note: string;
  counts?: { options: number[]; label: (n: number) => string };
  onStart: (rounds: number, count: number) => void;
}) {
  const [rounds, setRounds] = useState(1);
  const [count, setCount] = useState(1);
  const pick = (on: boolean, set: () => void, big: React.ReactNode, small?: string) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => {
        soundManager.effect('pop');
        set();
      }}
    >
      <b>{big}</b>
      {small && <em>{small}</em>}
    </button>
  );
  return (
    <div className={styles.full}>
      <h2 className={styles.title}>{title}</h2>
      {counts && counts.options.length > 1 && (
        <div className={styles.setting}>
          <p className={styles.lead}>כמה אימפוסטרים?</p>
          <div className={styles.options}>
            {counts.options.map((n) => (
              <React.Fragment key={n}>
                {pick(count === n, () => setCount(n), n, counts.label(n))}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
      <div className={styles.setting}>
        <p className={styles.lead}>כמה סבבים?</p>
        <div className={styles.options}>
          {Array.from({ length: IMPOSTOR_MAX_ROUNDS }, (_, i) => i + 1).map((n) => (
            <React.Fragment key={n}>{pick(rounds === n, () => setRounds(n), n)}</React.Fragment>
          ))}
        </div>
        <p className={styles.sub}>{note}</p>
      </div>
      <button
        type="button"
        autoFocus
        className={styles.go}
        onClick={() => onStart(rounds, counts ? count : 1)}
      >
        ▶ מתחילים
      </button>
    </div>
  );
}

/** In a game of several rounds: which one this is, and who won how many so far. */
export function MatchLine({ match, byId }: { match: PublicMatch; byId: ById }) {
  if (match.of < 2) return null;
  const wins = Object.entries(match.wins)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  return (
    <span className={styles.match}>
      <b>
        סבב {match.no} מתוך {match.of}
      </b>
      {wins.length > 0 && (
        <span>🏆 {wins.map(([id, n]) => `${nameOf(byId, id)} ${n}`).join(' · ')}</span>
      )}
    </span>
  );
}

/** Full screen 3-2-1: at zero every phone gets its card in the same moment. */
export function CountdownTv({
  now,
  endsAt,
  match,
}: {
  now: number;
  endsAt: number | null;
  match: PublicMatch;
}) {
  const t = useHostClock(now, true, 100);
  const left = endsAt ? Math.min(3, Math.max(1, Math.ceil((endsAt - t) / 1000))) : 1;
  useEffect(() => {
    soundManager.tick(1 - left / 3);
  }, [left]);
  return (
    <div className={styles.full}>
      {match.of > 1 && (
        <p className={styles.lead}>
          סבב {match.no} מתוך {match.of}
          {match.no > 1 && ': הכל מחדש, גם האימפוסטר'}
        </p>
      )}
      <p className={styles.lead}>📱 כולם מסתכלים בטלפון</p>
      <b className={styles.count} key={left}>
        {left}
      </b>
      <p className={styles.sub}>הקלפים מגיעים לכולם ביחד</p>
    </div>
  );
}

/** Who already voted. Never for whom, and never how many votes anyone has. */
export function VotePanel({
  vote,
  byId,
  title,
  sub = 'מתווכחים כמה שרוצים, ומצביעים בטלפון. אין טיימר',
}: {
  vote: PublicVote;
  byId: ById;
  title: string;
  sub?: string;
}) {
  const count = vote.voted.length;
  const last = useRef(count);
  useEffect(() => {
    if (count > last.current) soundManager.effect('knock');
    last.current = count;
  }, [count]);
  return (
    <div className={styles.votePanel}>
      <h3>{vote.runoff ? '⚖️ תיקו! מצביעים שוב' : title}</h3>
      {vote.runoff && (
        <div className={styles.tied}>
          <span>רק בין:</span>
          {vote.candidates.map((id) => (
            <Person key={id} id={id} byId={byId} />
          ))}
        </div>
      )}
      <p className={styles.sub}>{vote.runoff ? 'גם מי שבתיקו מצביע/ה, אבל לא לעצמו/ה' : sub}</p>
      <ul className={styles.voters}>
        {vote.voters.map((id) => (
          <li key={id} data-done={vote.voted.includes(id) ? '' : undefined}>
            <Person id={id} byId={byId} />
            <i>{vote.voted.includes(id) ? '✓' : byId.get(id)?.connected === false ? '📵' : '…'}</i>
          </li>
        ))}
      </ul>
      <p className={styles.voteCount}>
        הצביעו {count} מתוך {vote.voters.length}
      </p>
    </div>
  );
}

const W = 1000;
const H = 720;

/**
 * The reveal's first act: everyone in a ring and every vote at once, a line from the
 * voter to the chosen in the voter's colour. Then who is out steps into the middle
 * (`children`).
 */
export function VoteRing({
  ballots,
  players,
  out,
  byId,
  children,
}: {
  ballots: Ballots;
  players: string[];
  out: string | null;
  byId: ById;
  children?: React.ReactNode;
}) {
  const at = new Map(
    players.map((id, i) => {
      const a = (i / players.length) * Math.PI * 2 - Math.PI / 2;
      return [id, { x: W / 2 + Math.cos(a) * 400, y: H / 2 + Math.sin(a) * 285 }] as const;
    }),
  );
  return (
    <div className={styles.ring} data-out={out || children ? '' : undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        {Object.entries(ballots).map(([from, to], i) => {
          const a = at.get(from);
          const b = at.get(to);
          if (!a || !b) return null;
          // Bent a little to one side, so two who voted for each other show as two lines.
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const mx = (a.x + b.x) / 2 - (dy / len) * 46;
          const my = (a.y + b.y) / 2 + (dx / len) * 46;
          const ex = b.x - ((b.x - mx) / Math.hypot(b.x - mx, b.y - my)) * 62;
          const ey = b.y - ((b.y - my) / Math.hypot(b.x - mx, b.y - my)) * 62;
          const ang = (Math.atan2(ey - my, ex - mx) * 180) / Math.PI;
          const color = byId.get(from)?.color ?? '#fff';
          return (
            <g key={from} style={{ color, animationDelay: `${0.15 + i * 0.02}s` }}>
              <path d={`M ${a.x} ${a.y} Q ${mx} ${my} ${ex} ${ey}`} pathLength={1} />
              <polygon
                points="0,0 -26,-13 -26,13"
                transform={`translate(${ex} ${ey}) rotate(${ang})`}
              />
            </g>
          );
        })}
      </svg>
      {players.map((id) => {
        const p = at.get(id)!;
        const votes = Object.values(ballots).filter((t) => t === id).length;
        return (
          <div
            key={id}
            className={styles.ringSeat}
            style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
            data-hit={out === id ? '' : undefined}
          >
            <Person id={id} byId={byId} />
            {votes > 0 && <i className={styles.votes}>{votes}</i>}
          </div>
        );
      })}
      {children && <div className={styles.ringMiddle}>{children}</div>}
    </div>
  );
}

/** The sounds of a reveal, one per step. */
export function useRevealSounds(step: number | null, last: { at: number; good: boolean } | null) {
  const good = last?.good;
  const lastAt = last?.at;
  useEffect(() => {
    if (step === null) return;
    if (step === 0) soundManager.effect('slash');
    else if (step === lastAt) soundManager.effect(good ? 'cheer' : 'siren');
    else soundManager.effect(step === 1 ? 'slam' : 'reveal');
    // `good` is known only at the last step, together with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);
}
