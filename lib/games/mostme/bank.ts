import type { Rng } from '@/lib/random';
import { drawUnused } from '../impostor/bank';
import file from './banks/questions.he.json';

/** The questions of הכי אני (format in `banks/FORMAT.md`). */
export interface MostMeQuestion {
  id: string;
  topic: string;
  /** `{name}` is the player it is about, `{other}` someone else in the game. */
  text: string;
}

export const MOST_ME_QUESTIONS: MostMeQuestion[] = Object.entries(
  file.topics as Record<string, string[]>,
).flatMap(([topic, list]) => list.map((text, i) => ({ id: `me-${topic}-${i}`, topic, text })));

const TOPICS = [...new Set(MOST_ME_QUESTIONS.map((q) => q.topic))];

/** A question nobody got this evening, never the topic of the one before it. */
export function drawQuestion(lastTopic: string | null, rng: Rng): MostMeQuestion {
  const topics = TOPICS.filter((t) => t !== lastTopic);
  const topic = topics[Math.floor(rng() * topics.length)];
  return drawUnused(
    MOST_ME_QUESTIONS.filter((q) => q.topic === topic),
    rng,
  );
}

const MAX_CHARS = 90;

/** Every problem in the bank (empty = good). */
export function validateMostMe(list: MostMeQuestion[]): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const { id, text } of list) {
    if (text !== text.trim().replace(/\s+/g, ' ')) bad.push(`${id}: spaces`);
    if (!text.includes('{name}')) bad.push(`${id}: not about anybody`);
    if (/[{}]/.test(text.replace(/\{(name|other)\}/g, ''))) bad.push(`${id}: bad placeholder`);
    if (!text.endsWith('?')) bad.push(`${id}: no question mark`);
    if (text.length > MAX_CHARS) bad.push(`${id}: too long`);
    if (seen.has(text)) bad.push(`twice: ${text}`);
    seen.add(text);
  }
  return bad;
}
