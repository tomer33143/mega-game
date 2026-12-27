import type { Rng } from '@/lib/random';
import { normalizeNameForCompare } from '@/lib/host/room';

/**
 * Bot names: short (they fit a seat label with 12 players on screen), with some
 * character, fun to shout when they win or lose. Never "Bot 1".
 */
export const BOT_NAMES = [
  'צ׳יפי',
  'בוריס',
  'זיגי',
  'פיפו',
  'טוטו',
  'ג׳ינג׳י',
  'שוקי',
  'מוקי',
  'בובה',
  'קוקו',
  'פלפל',
  'בזוקה',
  'צ׳יקו',
  'ג׳וני',
  'דודו',
  'ביבו',
  'זוזו',
  'שמוליק',
  'פופו',
  'קיקי',
  'מנחם',
  'תפוז',
  'צ׳רלי',
  'בורג',
  'חומוס',
  'בייגלה',
  'פיצי',
  'לולו',
  'גוגו',
  'ניקו',
  'שרגא',
  'טיטי',
  'בונבון',
  'מיצי',
  'פרופ׳',
  'צביקה',
  'גבלוש',
  'שפיץ',
  'דבש',
  'ג׳ימבו',
] as const;

/** Emoji avatars for bots (the 🤖 badge is added by `Avatar` for `b:` values). */
export const BOT_AVATARS = [
  '🐵',
  '🐻',
  '🐯',
  '🐨',
  '🐷',
  '🐰',
  '🦝',
  '🐔',
  '🦖',
  '🐳',
  '🦩',
  '🐝',
  '🦔',
  '🦦',
  '🐢',
  '🦜',
] as const;

/** The avatar prefix that marks a bot everywhere an avatar is drawn. */
export const BOT_AVATAR_PREFIX = 'b:';

export const isBotAvatar = (avatar: string | null | undefined) =>
  !!avatar && avatar.startsWith(BOT_AVATAR_PREFIX);

/** A random name nobody in the room has (falls back to a numbered one). */
export function pickBotName(taken: string[], rng: Rng): string {
  const used = new Set(taken.map(normalizeNameForCompare));
  const free = BOT_NAMES.filter((n) => !used.has(normalizeNameForCompare(n)));
  if (free.length) return free[Math.floor(rng() * free.length)];
  for (let i = 2; ; i++) {
    const n = `${BOT_NAMES[i % BOT_NAMES.length]} ${i}`;
    if (!used.has(normalizeNameForCompare(n))) return n;
  }
}

export function pickBotAvatar(taken: string[], rng: Rng): string {
  const used = new Set(taken);
  const free = BOT_AVATARS.filter((a) => !used.has(BOT_AVATAR_PREFIX + a));
  const pool = free.length ? free : BOT_AVATARS;
  return BOT_AVATAR_PREFIX + pool[Math.floor(rng() * pool.length)];
}
