import type { GameKind } from '@/lib/economy';

/** Stage 7.5: one line on the rules screen about chips, by kind of game. */
export const PRIZE_LINE: Record<GameKind, string> = {
  ranked: '💰 לפני המשחק כל אחד מהמר בסוד, ורק המהמרים מתחלקים בקופה',
  pure: '💰 קונים צ׳יפים לשולחן, ובסוף כל אחד לוקח את הערימה שלו',
  house: '🏦 רבע מהארנק עולה לשולחן ומהמרים נגד הבית. מי שמגיע/ה לתקרת הזכייה שומר/ת הכול וצופה',
  prize: '🎁 בלי הימורים: 30% מהקופה מתחלקים שווה בין כולם, והשאר לפי המקום',
};
