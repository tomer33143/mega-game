import type { DuelKind } from '@/lib/evening/duel';

/** Stage 20: the words of the full evening, the same on the TV and on the phones. */
export const DUEL_WORDS: Record<DuelKind, { emoji: string; name: string; line: string }> = {
  rob: { emoji: '🦹', name: 'שוד', line: 'מי שמנצח/ת לוקח/ת צ׳יפים מהיריב/ה' },
  head: { emoji: '🎯', name: 'ציד ראשים', line: 'היריב/ה הוא המקום הראשון, ויש בונוס מהבית' },
  crown: { emoji: '👑', name: 'על הכתר', line: 'מי שמנצח/ת גם בוחר/ת את המשחק הבא' },
  blind: { emoji: '🙈', name: 'עיוור', line: 'הגלגל בוחר את המשחק, והסכום גדול פי 1.5' },
  king: { emoji: '⚔️', name: 'דו-קרב המלך', line: 'ראשון נגד שני, הטוב מ-3 משחקים' },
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

export const chipsText = (n: number) => n.toLocaleString('en-US');

export function clockText(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  const h = Math.floor(minutes / 60);
  return h ? `${h}:${String(minutes % 60).padStart(2, '0')} שע׳` : `${minutes} דק׳`;
}
