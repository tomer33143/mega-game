'use client';

import React, { useEffect, useState } from 'react';
import { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import styles from './GameVote.module.css';
import { Avatar } from '@/components/avatar';
import { GameIcon } from '@/components/games/GameIcon';

type Choice = NonNullable<PublicEveningState['choice']>;

/**
 * Wheel highlight for a tie: hops between the tied cards, slowing down, and
 * lands on the picked game.
 */
export function useWheelHighlight(
  choice: Pick<Choice, 'wheelFrom'> & { picked?: string | null; pickedBy: Choice['pickedBy'] },
): string | null {
  // A string key: the public state object is rebuilt on every TV render.
  const fromKey = choice.pickedBy === 'wheel' && choice.wheelFrom ? choice.wheelFrom.join('|') : '';
  const picked = choice.picked;
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const from = fromKey ? fromKey.split('|') : null;
    if (!from || !picked) {
      setCurrent(null);
      return;
    }
    const target = from.indexOf(picked);
    // Enough hops to go round a few times and stop on the target.
    const hops = from.length * 4 + ((target - 0 + from.length) % from.length);
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      setCurrent(from[i % from.length]);
      soundManager.chip(Math.min(1, i / hops));
      if (i >= hops) return;
      i++;
      const delay = 70 + Math.pow(i / hops, 3) * 420;
      timer = setTimeout(step, delay);
    };
    step();
    return () => clearTimeout(timer);
  }, [fromKey, picked]);
  return current;
}

/** TV carousel of every game with live vote counters above the cards. */
export function GameVote({ choice, byId }: { choice: Choice; byId: Map<string, PublicPlayer> }) {
  const highlight = useWheelHighlight(choice);
  const spinning = !!highlight && highlight !== choice.picked;
  const settled = choice.picked && !spinning;
  const top = Math.max(0, ...choice.options.map((o) => o.votes));
  const votersOf = (id: string) =>
    Object.entries(choice.votes)
      .filter(([, g]) => g === id)
      .map(([pid]) => byId.get(pid))
      .filter(Boolean) as PublicPlayer[];

  const title = !choice.picked ? (
    '🗳️ הצביעו בטלפון: מה משחקים עכשיו?'
  ) : choice.pickedBy === 'wheel' && spinning ? (
    choice.wheelFrom && Object.keys(choice.votes).length > 0 ? (
      '🎡 תיקו! הגלגל מכריע...'
    ) : (
      '🎡 אף אחד לא הצביע, הגלגל בוחר...'
    )
  ) : (
    <>
      <GameIcon id={choice.picked} />{' '}
      {choice.options.find((o) => o.id === choice.picked)?.name ?? ''}!
    </>
  );

  return (
    <div className={styles.root}>
      <h2 className={styles.title} data-final={settled ? '' : undefined}>
        {title}
      </h2>
      <div className={styles.row}>
        {choice.options.map((o) => {
          const voters = votersOf(o.id);
          const leading = !choice.picked && o.votes > 0 && o.votes === top;
          return (
            <div
              key={o.id}
              className={styles.card}
              data-disabled={o.disabled ? '' : undefined}
              data-leading={leading ? '' : undefined}
              data-hl={highlight === o.id ? '' : undefined}
              data-picked={settled && choice.picked === o.id ? '' : undefined}
              data-dim={settled && choice.picked !== o.id ? '' : undefined}
            >
              <div className={styles.count} data-zero={o.votes === 0 ? '' : undefined}>
                <span key={o.votes}>{o.votes}</span>
              </div>
              <span className={styles.emoji}>
                <GameIcon id={o.id} />
              </span>
              <span className={styles.name}>{o.name}</span>
              <span className={styles.tag} data-kind={o.kind}>
                {o.kind === 'pure' ? 'הימור חובה' : 'הימור אופציונלי'}
              </span>
              <span className={styles.blurb}>{o.disabled ?? o.blurb}</span>
              <div className={styles.voters}>
                {voters.map((p) => (
                  <span key={p.id} className={styles.voter} style={{ borderColor: p.color }}>
                    <Avatar value={p.avatar} color={p.color} />
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
