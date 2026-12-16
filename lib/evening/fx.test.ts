import { describe, expect, it } from 'vitest';
import {
  REACTION_COOLDOWN_MS,
  WIN_TIER_BIG,
  WIN_TIER_EPIC,
  WIN_TIER_MEGA,
} from '@/lib/economy/config';
import { allowReaction, isReactionEmoji, winTier } from './fx';

describe('show rules (stage 4.5 M6)', () => {
  it('win tiers by net chips', () => {
    expect(winTier(0)).toBeNull();
    expect(winTier(-500)).toBeNull();
    expect(winTier(WIN_TIER_BIG - 1)).toBeNull();
    expect(winTier(WIN_TIER_BIG)).toBe('big');
    expect(winTier(WIN_TIER_MEGA)).toBe('mega');
    expect(winTier(WIN_TIER_EPIC)).toBe('epic');
    expect(winTier(WIN_TIER_EPIC * 5)).toBe('epic');
  });

  it('reactions: only the known emojis, one per player per cooldown', () => {
    expect(isReactionEmoji('🔥')).toBe(true);
    expect(isReactionEmoji('<script>')).toBe(false);
    expect(isReactionEmoji(5)).toBe(false);
    let last: Record<string, number> = {};
    const a = allowReaction(last, 'p1', 1000);
    expect(a).not.toBeNull();
    last = a!;
    expect(allowReaction(last, 'p1', 1000 + REACTION_COOLDOWN_MS - 1)).toBeNull();
    expect(allowReaction(last, 'p2', 1001)).not.toBeNull();
    expect(allowReaction(last, 'p1', 1000 + REACTION_COOLDOWN_MS)).not.toBeNull();
  });
});
