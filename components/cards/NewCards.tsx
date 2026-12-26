'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { vibrate } from '@/lib/sound';
import styles from './NewCards.module.css';

/** How long the big "you got" card stays, and how long the card glows in the hand. */
const SHOW_MS = 2600;
const GLOW_MS = 9000;

/**
 * The cards that just came into my hand: a deck draw, a taken pile, a swap. A new deal is
 * not news (`dealKey` changes, or nothing of the old hand is left), and neither is the
 * first hand after a reload.
 */
export function useNewCards(
  hand: string[] | null | undefined,
  dealKey: unknown,
): { cards: string[]; at: number } {
  const [got, setGot] = useState<{ cards: string[]; at: number }>({ cards: [], at: 0 });
  const prev = useRef<{ hand: string[]; deal: unknown } | null>(null);
  const handKey = hand?.join(',') ?? '';
  useEffect(() => {
    const now = hand ?? [];
    const was = prev.current;
    prev.current = { hand: now, deal: dealKey };
    if (!was || was.deal !== dealKey || !was.hand.length) return;
    const fresh = now.filter((c) => !was.hand.includes(c));
    const dealt = fresh.length > 1 && fresh.length === now.length;
    if (fresh.length && !dealt) setGot({ cards: fresh, at: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handKey, dealKey]);
  useEffect(() => {
    if (!got.at) return;
    const t = setTimeout(() => setGot({ cards: [], at: 0 }), GLOW_MS);
    return () => clearTimeout(t);
  }, [got.at]);
  return got;
}

/** The new cards, big, over the hand for a moment, with where they came from. */
export function NewCards({
  cards,
  at,
  from,
  ms = SHOW_MS,
}: {
  cards: string[];
  /** When they came (0: nothing to show); a new time shows again. */
  at: number;
  from: string;
  ms?: number;
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!at) return;
    vibrate([14, 40, 14]);
    setShown(at);
    const t = setTimeout(() => setShown(0), ms);
    return () => clearTimeout(t);
  }, [at, ms]);
  if (!shown || shown !== at || !cards.length) return null;
  const w = cards.length === 1 ? 108 : cards.length <= 3 ? 84 : 58;
  return (
    <div className={styles.new} key={at} style={{ animationDuration: `${ms}ms` }} role="status">
      <b>
        {cards.length === 1 ? 'קיבלת קלף' : `קיבלת ${cards.length} קלפים`} {from}
      </b>
      <span className={styles.row}>
        {cards.slice(0, 10).map((c, i) => (
          <span key={c} style={{ animationDelay: `${i * 70}ms` }}>
            <PlayingCard card={c} style={{ ['--w' as string]: `${w}px` }} />
          </span>
        ))}
        {cards.length > 10 && <b>+{cards.length - 10}</b>}
      </span>
    </div>
  );
}
