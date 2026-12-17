import type { GameKind } from '@/lib/economy';

/** Stage 7.5: one line on the rules screen about chips, by kind of game. */
export const PRIZE_LINE: Record<GameKind, string> = {
  ranked: '💰 לפני המשחק כל אחד מהמר בסוד, ורק המהמרים מתחלקים בקופה',
  pure: '💰 קונים צ׳יפים לשולחן, ובסוף כל אחד לוקח את הערימה שלו',
  house: '🏦 מהמרים מול הבית בכל סיבוב. מה שמרוויחים, הבית משלם',
  prize: '🎁 בלי הימורים: פרס צ׳יפים לכל המשתתפים, לפי התוצאה',
};
