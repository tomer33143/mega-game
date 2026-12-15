import { pocketColor } from '@/lib/games/roulette/table';

/** Shared roulette board helpers for the phone and the TV (stage 4). */
export const OUTSIDE_LABELS: Record<string, string> = {
  'dz:1': '1–12',
  'dz:2': '13–24',
  'dz:3': '25–36',
  'col:1': '2:1',
  'col:2': '2:1',
  'col:3': '2:1',
  low: '1–18',
  high: '19–36',
  even: 'זוגי',
  odd: 'פרדי',
  red: 'אדום',
  black: 'שחור',
};

export const POCKET_BG: Record<string, string> = {
  red: '#c8102e',
  black: '#16161c',
  green: '#0a8f4a',
};

export const numberBg = (n: number) => POCKET_BG[pocketColor(n)];

/** The table row (1–12) and column (1–3) of a number. */
export const rowOf = (n: number) => Math.ceil(n / 3);
export const colOf = (n: number) => ((n - 1) % 3) + 1;

/** Inside bets that sit on lines between numbers: splits and corners. */
export interface LineSpot {
  key: string;
  /** Position along the rows (0..12) and across the columns (0..3) of the number grid. */
  row: number;
  col: number;
}

export function lineSpots(): LineSpot[] {
  const out: LineSpot[] = [];
  for (let n = 1; n <= 36; n++) {
    const r = rowOf(n);
    const c = colOf(n);
    if (c < 3) out.push({ key: `sp:${n}-${n + 1}`, row: r - 0.5, col: c });
    if (r < 12) out.push({ key: `sp:${n}-${n + 3}`, row: r, col: c - 0.5 });
    if (c < 3 && r < 12) out.push({ key: `co:${n}`, row: r, col: c });
  }
  return out;
}

export const fmtChips = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n));
