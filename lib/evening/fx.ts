/**
 * Stage 4.5 M6: the pure rules behind the show (win banners, emoji reactions).
 */
import {
  REACTION_COOLDOWN_MS,
  WIN_TIER_BIG,
  WIN_TIER_EPIC,
  WIN_TIER_MEGA,
} from '@/lib/economy/config';

export type WinTier = 'big' | 'mega' | 'epic';

/** The banner a net win earns, or null. */
export function winTier(net: number): WinTier | null {
  if (net >= WIN_TIER_EPIC) return 'epic';
  if (net >= WIN_TIER_MEGA) return 'mega';
  if (net >= WIN_TIER_BIG) return 'big';
  return null;
}

export const WIN_TIER_LABEL: Record<WinTier, string> = {
  big: 'BIG WIN',
  mega: 'MEGA WIN',
  epic: 'EPIC WIN',
};

/** The emojis a phone can send (anything else is ignored by the host). */
export const REACTION_EMOJIS = ['😂', '😱', '🔥', '👏', '😭', '🤯', '😎', '💀'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export const isReactionEmoji = (e: unknown): e is ReactionEmoji =>
  typeof e === 'string' && (REACTION_EMOJIS as readonly string[]).includes(e);

/**
 * Rate limit: returns the updated "last sent" map if this reaction may show,
 * or null if the player sent one too recently.
 */
export function allowReaction(
  lastAt: Readonly<Record<string, number>>,
  playerId: string,
  now: number,
): Record<string, number> | null {
  const prev = lastAt[playerId];
  if (prev !== undefined && now - prev < REACTION_COOLDOWN_MS) return null;
  return { ...lastAt, [playerId]: now };
}
