'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import type { PublicMatch, PublicPlayer, PublicVote } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './Detective.module.css';

/** Stage 13: pieces both detective games use on the phone. */

/** The room, with the secret card always in the same corner. */
export function Shell({
  card,
  title,
  sub,
  children,
}: {
  /** The small card (none while the big one is on screen). */
  card?: React.ReactNode;
  title: React.ReactNode;
  sub?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.root}>
      <header className={styles.head}>
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {card}
      </header>
      {children}
    </div>
  );
}

export function Countdown({ now, endsAt }: { now: number; endsAt: number | null }) {
  const t = useHostClock(now, true, 200);
  const left = endsAt ? Math.min(3, Math.max(1, Math.ceil((endsAt - t) / 1000))) : 1;
  return (
    <div className={styles.center}>
      <b className={styles.count} key={left}>
        {left}
      </b>
      <p>הקלפים מגיעים לכולם ביחד</p>
    </div>
  );
}

/** Pick someone, then confirm: a slip of the finger must not decide the game. */
export function VotePick({
  vote,
  meId,
  myVote,
  byId,
  onVote,
}: {
  vote: PublicVote;
  meId: string;
  myVote: string | null;
  byId: Map<string, PublicPlayer>;
  onVote: (target: string) => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const key = `${vote.runoff}:${vote.candidates.join()}`;
  useEffect(() => {
    setPick(null);
    vibrate([30, 40, 30]);
  }, [key]);
  const free = vote.candidates.filter((id) => id !== meId);
  const chosen = pick ?? myVote;
  const sent = !!myVote && chosen === myVote;
  return (
    <>
      <div className={styles.people} data-many={free.length > 6 ? '' : undefined}>
        {free.map((id) => {
          const p = byId.get(id);
          return (
            <button
              key={id}
              type="button"
              style={{ ['--c' as string]: p?.color }}
              data-on={chosen === id ? '' : undefined}
              onClick={() => {
                vibrate(12);
                setPick(id);
              }}
            >
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              <span>{p?.name ?? '?'}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className={styles.main}
        disabled={!chosen || sent}
        onClick={() => {
          triggerSuccessHaptic();
          soundManager.effect('lock');
          onVote(chosen!);
        }}
      >
        {!chosen
          ? 'בוחרים מישהו'
          : sent
            ? `✓ הצבעת: ${byId.get(chosen)?.name ?? ''}`
            : `🗳️ מצביעים: ${byId.get(chosen)?.name ?? ''}`}
      </button>
      {sent && <p className={styles.note}>אפשר לשנות עד שכולם מצביעים</p>}
    </>
  );
}

export const Center = ({ children }: { children: React.ReactNode }) => (
  <div className={styles.center}>{children}</div>
);

export const NextRound = ({ match, stopping }: { match: PublicMatch; stopping?: boolean }) =>
  match.no < match.of && !stopping ? (
    <p>
      סבב {match.no} מתוך {match.of} נגמר. מיד הבא, עם אימפוסטר חדש
    </p>
  ) : null;
