'use client';

import { useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { PhoneSheet } from './PhoneSheet';
import styles from './HandRanks.module.css';

/** Strongest first: the name, an example, and which of its cards make the hand. */
const RANKS: Array<[name: string, cards: string, on: number]> = [
  ['רויאל פלאש', 'As Ks Qs Js Ts', 5],
  ['סטרייט פלאש', '9h 8h 7h 6h 5h', 5],
  ['רביעייה', 'Qs Qh Qd Qc 4s', 4],
  ['פול האוס', 'Ks Kh Kd 7c 7s', 5],
  ['פלאש', 'Ad Jd 8d 6d 3d', 5],
  ['סטרייט', 'Ts 9h 8c 7d 6s', 5],
  ['שלישייה', '8s 8h 8d Kc 4s', 3],
  ['שני זוגות', 'Js Jh 5d 5c As', 4],
  ['זוג', 'Ts Th Ad 7c 2s', 2],
  ['קלף גבוה', 'As Qh 9d 6c 3s', 1],
];

/** Poker on the phone: "what beats what", for whoever does not know it by heart. */
export function HandRanks() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.open} onClick={() => setOpen(true)}>
        🏆 מה מנצח מה?
      </button>
      <PhoneSheet open={open} onClose={() => setOpen(false)} title="מה מנצח מה?">
        <ol className={styles.list}>
          {RANKS.map(([name, cards, on], i) => (
            <li key={name}>
              <b>{i + 1}</b>
              <span>{name}</span>
              <i dir="ltr">
                {cards.split(' ').map((c, j) => (
                  <span key={c} data-off={j >= on ? '' : undefined}>
                    <PlayingCard card={c} size="sm" />
                  </span>
                ))}
              </i>
            </li>
          ))}
        </ol>
      </PhoneSheet>
    </>
  );
}
