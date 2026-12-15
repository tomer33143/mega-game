'use client';

import React from 'react';
import { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import styles from './ExtrasTv.module.css';
import { Avatar, joinNodes, PlayerTag } from '@/components/avatar';

const chips = (n: number) => n.toLocaleString('he-IL');
type ById = Map<string, PublicPlayer>;

/** Avatar that bursts into flames on a 2+ win streak. */
export function FireAvatar({
  avatar,
  color,
  streak,
  className,
}: {
  avatar: string;
  color?: string;
  streak: number;
  className?: string;
}) {
  const onFire = streak >= 2;
  return (
    <span
      className={`${styles.fireAvatar} ${className ?? ''}`}
      data-fire={onFire ? '' : undefined}
      title={onFire ? `${streak} ניצחונות ברצף` : undefined}
    >
      {onFire && <span className={styles.flames} aria-hidden />}
      <span className={styles.face}>
        <Avatar value={avatar} color={color} />
      </span>
      {onFire && <span className={styles.streakTag}>🔥×{streak}</span>}
    </span>
  );
}

const name = (byId: ById, id: string) => <PlayerTag player={byId.get(id)} />;

/** Head-to-head duels of the current game. */
export function ChallengeStrip({
  challenges,
  byId,
}: {
  challenges: PublicEveningState['extras']['challenges'];
  byId: ById;
}) {
  const shown = challenges.filter((c) => c.status === 'pending' || c.status === 'accepted');
  if (shown.length === 0) return null;
  return (
    <div className={styles.strip}>
      {shown.map((c) => (
        <div
          key={c.id}
          className={styles.duel}
          data-live={c.status === 'accepted' ? '' : undefined}
        >
          <span>{name(byId, c.fromId)}</span>
          <span className={styles.vs}>⚔️</span>
          <span>{name(byId, c.toId)}</span>
          <strong>{chips(c.amount)} 🪙</strong>
          <span className={styles.duelState}>
            {c.status === 'accepted' ? 'דו-קרב!' : 'ממתין לתשובה...'}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Audience bets of the current game (who bet on whom). */
export function AudienceStrip({
  audience,
  byId,
}: {
  audience: PublicEveningState['extras']['audience'];
  byId: ById;
}) {
  const entries = Object.entries(audience.bets);
  if (!audience.open && entries.length === 0) return null;
  return (
    <div className={styles.audience}>
      <span className={styles.audienceTitle}>
        🎟️ הימורי קהל
        {audience.open && audience.remainingMs !== null && (
          <em> · פתוח עוד {Math.ceil(audience.remainingMs / 1000)}</em>
        )}
      </span>
      {entries.length === 0 ? (
        <span className={styles.dim}>מי שלא הימר יכול לנחש מי ינצח מהטלפון</span>
      ) : (
        entries.map(([id, b]) => (
          <span key={id} className={styles.audienceBet}>
            <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} /> →{' '}
            <Avatar value={byId.get(b.targetId)?.avatar} color={byId.get(b.targetId)?.color} />{' '}
            {chips(b.amount)}
          </span>
        ))
      )}
    </div>
  );
}

/** Results: the near-miss spotlight, duel outcomes and the audience pool. */
export function ExtrasResults({
  extras,
  byId,
}: {
  extras: NonNullable<NonNullable<PublicEveningState['result']>['extras']>;
  byId: ById;
}) {
  const duels = extras.challenges.filter((c) => c.status === 'settled' || c.status === 'refunded');
  const aud = extras.audience;
  const audienceWinners = aud
    ? Object.entries(aud.payouts).filter(([id, v]) => v > (aud.bets[id]?.amount ?? 0))
    : [];
  if (extras.nearMiss.length === 0 && duels.length === 0 && !aud) return null;
  return (
    <div className={styles.results}>
      {extras.nearMiss.length > 0 && (
        <div className={styles.nearMiss}>
          <span className={styles.nearEmoji}>😱</span>
          <div>
            <strong>כמעט!</strong>{' '}
            {joinNodes(
              extras.nearMiss.map((id) => name(byId, id)),
              ', ',
            )}{' '}
            {extras.nearMiss.length > 1 ? 'פספסו' : 'פספס/ה'} את הקופה על חודו של שיער
          </div>
        </div>
      )}
      {duels.map((c) => (
        <div key={c.id} className={styles.duelResult}>
          ⚔️ {name(byId, c.fromId)} מול {name(byId, c.toId)}:{' '}
          {c.winnerId ? (
            <strong>
              {name(byId, c.winnerId)} לוקח/ת {chips(c.amount * 2)} 🪙
            </strong>
          ) : (
            'תיקו, ההימורים הוחזרו'
          )}
        </div>
      ))}
      {aud && (
        <div className={styles.duelResult}>
          🎟️ קופת הקהל:{' '}
          {aud.refunded
            ? Object.keys(aud.bets).length < 2
              ? 'רק צופה אחד/ת הימר/ה, ההימור הוחזר'
              : 'אף אחד לא צדק, ההימורים הוחזרו'
            : joinNodes(
                audienceWinners.map(([id, v]) => (
                  <>
                    {name(byId, id)} +{chips(v - aud.bets[id].amount)}
                  </>
                )),
                ' · ',
              )}
        </div>
      )}
    </div>
  );
}
