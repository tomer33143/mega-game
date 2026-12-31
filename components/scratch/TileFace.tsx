import React from 'react';
import { pips } from '@/components/liar/dice';
import type { ScratchTile } from '@/lib/protocol/scratch';
import styles from './Scratch.module.css';

/** The six fruits of סלט פירות, by the same order as their prizes. */
export const FRUIT_FACES = ['🍋', '🍊', '🍇', '🍒', '🍉', '⭐'];

const fmt = (n: number) => n.toLocaleString('he-IL');

function Die({ face, house }: { face: number; house: boolean }) {
  return (
    <svg viewBox="0 0 40 40" aria-label={String(face)}>
      <rect x="3" y="5" width="34" height="34" rx="8" fill={house ? '#6d1027' : '#8a5a00'} />
      <rect x="3" y="2" width="34" height="34" rx="8" fill={house ? '#e0304f' : '#ffd257'} />
      {pips(face).map(([x, y], i) => (
        <circle key={i} cx={3 + x * 34} cy={2 + y * 34} r="3.4" fill={house ? '#fff' : '#3a2300'} />
      ))}
    </svg>
  );
}

/** What was under the foil: a picture, and under it a number or a word. */
export function TileFace({
  tile,
  i,
  tiny,
}: {
  tile: ScratchTile;
  i: number;
  /** The TV's little row: no words. */
  tiny?: boolean;
}) {
  const [art, text] = face(tile, i);
  return (
    <span className={styles.face} data-k={tile.k} data-tiny={tiny ? '' : undefined}>
      <i>{art}</i>
      {text !== null && !(tiny && tile.k !== 'number') && <b>{text}</b>}
    </span>
  );
}

function face(t: ScratchTile, i: number): [React.ReactNode, React.ReactNode] {
  switch (t.k) {
    case 'fruit':
      return [FRUIT_FACES[t.v], null];
    case 'die':
      return [<Die key="d" face={t.v} house={i % 2 === 1} />, null];
    case 'sand':
      return ['🐚', 'כלום'];
    case 'coins':
      return ['🪙', fmt(t.v)];
    case 'chest':
      return ['💰', fmt(t.v)];
    case 'compass':
      return ['🧭', 'עוד חפירה'];
    case 'ledge':
      return ['🧗', fmt(t.v)];
    case 'slide':
      return ['🌨️', 'מפולת!'];
    case 'lucky':
      return [t.v, null];
    case 'number':
      return [t.v, fmt(t.chips ?? 0)];
    case 'mult':
      return [
        <span key="m" dir="ltr">
          ×{t.v}
        </span>,
        null,
      ];
    case 'empty':
      return ['🕸️', 'ריק'];
    case 'gem':
      return ['💎', fmt(t.v)];
  }
}
