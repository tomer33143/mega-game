'use client';

import React from 'react';
import { cardDataUrl } from './cardSvg';
import styles from './PlayingCard.module.css';

const SUIT: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };

export const cardRank = (card: string) => RANK[card[0]] ?? card[0];
export const cardSuit = (card: string) => SUIT[card[1]] ?? '';
export const isRed = (card: string) => card[1] === 'h' || card[1] === 'd';

/** One playing card with a real face (pips, court figures), or face down (`card` null). */
export function PlayingCard({
  card,
  size = 'md',
  highlight = false,
  dim = false,
  fourColor = false,
  style,
}: {
  card: string | null;
  size?: 'sm' | 'md' | 'lg';
  highlight?: boolean;
  dim?: boolean;
  /** Four-color deck (♦ blue, ♣ green), the TV's setting. */
  fourColor?: boolean;
  style?: React.CSSProperties;
}) {
  if (!card) {
    return <div className={styles.card} data-size={size} data-back="" style={style} />;
  }
  return (
    <div
      className={styles.card}
      data-size={size}
      data-red={isRed(card) ? '' : undefined}
      data-hl={highlight ? '' : undefined}
      data-dim={dim ? '' : undefined}
      style={style}
      aria-label={`${cardRank(card)}${cardSuit(card)}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL */}
      <img
        className={styles.face}
        src={cardDataUrl(card, size === 'sm', fourColor)}
        alt=""
        draggable={false}
      />
    </div>
  );
}
