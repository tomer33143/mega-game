import type { PresidentTitle } from '@/lib/protocol/cards';

/** Stage 9, פרזידנט: names and badges shared by the phone and the TV. */
export const TITLE_INFO: Record<PresidentTitle, { name: string; icon: string; color: string }> = {
  president: { name: 'פרזידנט', icon: '👑', color: '#ffd23f' },
  vp: { name: 'סגן/ית', icon: '🎖️', color: '#cfd8ff' },
  citizen: { name: 'מידל', icon: '🙂', color: '#9be7ff' },
  viceAsshole: { name: 'סגן/ית אסול', icon: '😬', color: '#d9a06b' },
  asshole: { name: 'אסול', icon: '💩', color: '#b5653a' },
};

/** The value of a power (3 … 16) as players say it. */
export function powerName(p: number): string {
  if (p <= 10) return String(p);
  return ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: 'ג׳וקר' } as Record<number, string>)[
    p
  ];
}

/** The values on the president's request panel (4 … joker). */
export const PANEL_POWERS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

/** How many of a value, said aloud: "זוג 9", "שלישיית K". */
export function groupName(count: number, p: number): string {
  const v = powerName(p);
  return count === 1 ? v : count === 2 ? `זוג ${v}` : count === 3 ? `שלישיית ${v}` : `רביעיית ${v}`;
}
