'use client';

import React from 'react';
import { clockText, chipsText } from '@/components/full/words';
import { newsText } from '@/lib/evening/announcer';
import type { PublicPlayer } from '@/lib/protocol';
import type { PublicFull } from '@/lib/protocol/full';
import styles from './Full.module.css';

type ById = Map<string, PublicPlayer>;
const nameIn = (byId: ById) => (id: string) => byId.get(id)?.name ?? '?';

/** In the header: the clock of the evening. */
export function FullClock({ full }: { full: PublicFull }) {
  const part = full.totalMs ? 1 - full.leftMs / full.totalMs : 1;
  return (
    <span className={styles.clock} title="זמן שנשאר לערב">
      <span className={styles.clockBar}>
        <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, part))})` }} />
      </span>
      🌙 {full.leftMs > 0 ? `נשאר ${clockText(full.leftMs)}` : 'סוף הערב'}
    </span>
  );
}

/** What the full evening put on this game. */
export function BoostTags({ full, byId }: { full: PublicFull; byId: ById }) {
  const { boost } = full;
  const name = nameIn(byId);
  return (
    <>
      {boost.pot > 1 && (
        <span className={styles.tag}>
          {full.lastRound ? '🏁 סיבוב אחרון: קופה כפולה' : '❔ קופה כפולה'}
        </span>
      )}
      {boost.bounty && (
        <span className={styles.tag} data-tone="pink">
          🎯 מי שמסיים/ת מעל {name(boost.bounty.on)} מקבל/ת {chipsText(boost.bounty.chips)}
        </span>
      )}
      {boost.jokers.length > 0 && (
        <span className={styles.tag} data-tone="lime">
          🃏 ג׳וקר: {boost.jokers.map(name).join(', ')}
        </span>
      )}
    </>
  );
}

/** The announcer: a few short lines, one after the other. */
export function News({ full, byId }: { full: PublicFull; byId: ById }) {
  if (!full.news.length) return null;
  return (
    <div className={styles.news} role="status">
      <span className={styles.newsHorn}>📣</span>
      {full.news.map((line, i) => (
        <span key={`${line.kind}${i}`} style={{ animationDelay: `${0.4 + i * 0.7}s` }}>
          {newsText(line, nameIn(byId))}
        </span>
      ))}
    </div>
  );
}
