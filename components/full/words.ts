import { DUEL_BLIND_FACTOR, DUEL_HEAD_BONUS, gameLength } from '@/lib/economy/config';
import type { DuelKind } from '@/lib/evening/duel';

/** Stage 20: the words of the full evening, the same on the TV and on the phones. */
export const DUEL_WORDS: Record<
  DuelKind,
  { emoji: string; name: string; line: string; how: string[] }
> = {
  rob: {
    emoji: '🦹',
    name: 'שוד',
    line: 'שודדים את המקום הראשון',
    how: [
      'תמיד נגד המקום הראשון, אז אין את מי לבחור',
      'השודד/ת בוחר/ת באיזה משחק נלחמים',
      'מי שמנצח/ת לוקח/ת צ׳יפים מהיריב/ה',
    ],
  },
  head: {
    emoji: '🏹',
    name: 'ציד',
    line: 'הצייד/ת בוחר/ת את הטרף',
    how: [
      'הצייד/ת בוחר/ת נגד מי וגם באיזה משחק',
      'מי שמנצח/ת לוקח/ת צ׳יפים מהיריב/ה',
      `ניצחון של הצייד/ת שווה עוד ${DUEL_HEAD_BONUS} מהבית`,
    ],
  },
  crown: {
    emoji: '👑',
    name: 'על הכתר',
    line: 'המנצח/ת קובע/ת מה משחקים אחר כך',
    how: [
      'מי שמזמין/ה בוחר/ת יריב/ה ומשחק',
      'מי שמנצח/ת לוקח/ת צ׳יפים מהיריב/ה',
      'וגם בוחר/ת לכולם את המשחק הבא',
    ],
  },
  blind: {
    emoji: '🙈',
    name: 'עיוור',
    line: 'אף אחד לא יודע באיזה משחק',
    how: [
      'מי שמזמין/ה בוחר/ת רק את היריב/ה',
      'הגלגל מגריל את המשחק',
      `הסכום גדול פי ${DUEL_BLIND_FACTOR}`,
    ],
  },
  king: {
    emoji: '⚔️',
    name: 'דו-קרב המלך',
    line: 'ראשון נגד שני, הטוב מ-3 משחקים',
    how: [
      'המקום הראשון נגד המקום השני',
      'כל אחד/ת בוחר/ת משחק, וב-1:1 הגלגל בוחר',
      'שני ניצחונות מספיקים, ואז הערב נגמר',
    ],
  },
};

export const PICKER_WORDS: Record<'leader' | 'power' | 'crown', { emoji: string; name: string }> = {
  leader: { emoji: '👑', name: 'תור המוביל/ה' },
  power: { emoji: '💪', name: 'כוח למקום האחרון' },
  crown: { emoji: '⚔️', name: 'הזכות מהדו-קרב' },
};

export const POWER_WORDS: Record<'double' | 'veto', { emoji: string; tv: string; phone: string }> =
  {
    double: { emoji: '✌️', tv: 'ההצבעה שלו/ה נספרת פעמיים', phone: 'ההצבעה שלך נספרת פעמיים!' },
    veto: { emoji: '🚫', tv: 'מוחק/ת קלף אחד לפני ההצבעה', phone: 'קיבלת וטו! איזה קלף למחוק?' },
  };

/** How long a game is, in one word. */
export const lengthText = (minutes: number): string =>
  ({ short: 'משחק קצר', medium: 'משחק בינוני', long: 'משחק ארוך' })[gameLength(minutes)];

export const chipsText = (n: number) => n.toLocaleString('en-US');

export function clockText(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  const h = Math.floor(minutes / 60);
  return h ? `${h}:${String(minutes % 60).padStart(2, '0')} שע׳` : `${minutes} דק׳`;
}
