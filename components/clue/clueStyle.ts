import type { ClueCell, ClueTeam } from '@/lib/protocol';

/** Stage 5, "מבצע רמז": team colours and names shared by the TV and the phones. */
export const TEAM: Record<ClueTeam, { name: string; short: string; color: string; glow: string }> =
  {
    red: {
      name: 'הקבוצה האדומה',
      short: 'אדומים',
      color: '#ff3b5c',
      glow: 'rgba(255, 59, 92, 0.55)',
    },
    blue: {
      name: 'הקבוצה הכחולה',
      short: 'כחולים',
      color: '#2e9bff',
      glow: 'rgba(46, 155, 255, 0.55)',
    },
  };

export const CELL_LABEL: Record<ClueCell, string> = {
  red: 'אדום',
  blue: 'כחול',
  neutral: 'עובר/ת אורח',
  bomb: 'פצצה',
};

/** Board coordinates like on an intel map: columns א–ה, rows 1–5. */
export const COLS = ['א', 'ב', 'ג', 'ד', 'ה'];
export const coord = (i: number) => `${COLS[i % 5]}${Math.floor(i / 5) + 1}`;

/** 0 and -1 both mean "no limit". */
export const countText = (n: number) => (n <= 0 ? '∞' : String(n));

/** Who won, in words: with 3 players the other "team" is the board itself. */
export function winnerText(winner: ClueTeam, solo: ClueTeam | null | undefined): string {
  return solo && solo !== winner ? 'הלוח ניצח' : `${TEAM[winner].name} ניצחה`;
}
