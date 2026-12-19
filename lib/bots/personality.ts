import type { Rng } from '@/lib/random';
import { BOT_KNOWLEDGE_BASE, BOT_KNOWLEDGE_SPREAD } from '@/lib/economy/config';
import type { BotLevel, BotProfile, BotTraits } from './brain';

/** Trivia categories a bot has a knowledge level in (unknown ones use the level's base). */
export const KNOWLEDGE_CATEGORIES = [
  'general',
  'geography',
  'history',
  'bible',
  'israel',
  'sports',
  'math',
] as const;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * A bot's personality, drawn once when it is born. Level says how well it plays;
 * personality says how: two sharks of the same strength feel different to play.
 */
export function makeTraits(level: BotLevel, rng: Rng): BotTraits {
  const base = BOT_KNOWLEDGE_BASE[level];
  const knowledge: Record<string, number> = {};
  for (const c of KNOWLEDGE_CATEGORIES)
    knowledge[c] = clamp(base + (rng() * 2 - 1) * BOT_KNOWLEDGE_SPREAD, 0.05, 0.97);
  return {
    aggression: Math.round((rng() * 2 - 1) * 100) / 100,
    caution: Math.round((rng() * 2 - 1) * 100) / 100,
    speed: Math.round(rng() * 100) / 100,
    lucky: Math.floor(rng() * 37),
    knowledge,
  };
}

export function makeProfile(level: BotLevel, rng: Rng): BotProfile {
  return { level, traits: makeTraits(level, rng) };
}

/** Knowledge in a trivia category (falls back to the bot's average). */
export function knowledgeIn(traits: BotTraits, category: string): number {
  if (category in traits.knowledge) return traits.knowledge[category];
  const all = Object.values(traits.knowledge);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0.5;
}
