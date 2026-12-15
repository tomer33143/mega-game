import { TRIVIA_LEVELS, TRIVIA_SLIDER_COUNT, TRIVIA_TF_COUNT } from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import { QUESTION_POOL, TriviaQuestion } from './questions';

/**
 * Picks the questions of one trivia game: levels by TRIVIA_LEVELS (easy →
 * hard), 2 slider and 2 true/false questions at random positions, the rest
 * multiple choice. Questions asked in earlier evenings (`asked`) are avoided;
 * when a level runs out of fresh questions of a type, that level starts over.
 * Two questions in a row never share a topic (when the pool allows it).
 */
export function pickQuestions(
  rng: Rng,
  asked: ReadonlySet<string> = new Set(),
  pool: ReadonlyArray<TriviaQuestion> = QUESTION_POOL,
): TriviaQuestion[] {
  const n = TRIVIA_LEVELS.length;
  const slots = shuffle(
    Array.from({ length: n }, (_, i) => i),
    rng,
  );
  const types: TriviaQuestion['type'][] = Array(n).fill('mc');
  slots.slice(0, TRIVIA_SLIDER_COUNT).forEach((i) => (types[i] = 'slider'));
  slots
    .slice(TRIVIA_SLIDER_COUNT, TRIVIA_SLIDER_COUNT + TRIVIA_TF_COUNT)
    .forEach((i) => (types[i] = 'tf'));

  // Levels whose fresh questions cannot cover what this game needs start over.
  const fresh = new Set(asked);
  for (const level of new Set(TRIVIA_LEVELS)) {
    const need = new Map<string, number>();
    TRIVIA_LEVELS.forEach((l, i) => {
      if (l === level) need.set(types[i], (need.get(types[i]) ?? 0) + 1);
    });
    const short = [...need].some(
      ([type, count]) =>
        pool.filter((q) => q.level === level && q.type === type && !fresh.has(q.id)).length < count,
    );
    if (short) for (const q of pool) if (q.level === level) fresh.delete(q.id);
  }

  const used = new Set<string>();
  const out: TriviaQuestion[] = [];
  for (let i = 0; i < n; i++) {
    const level = TRIVIA_LEVELS[i];
    const all = pool.filter((q) => q.level === level && q.type === types[i] && !used.has(q.id));
    const unasked = all.filter((q) => !fresh.has(q.id));
    const base = unasked.length > 0 ? unasked : all;
    const prevTopic = out[i - 1]?.topic;
    const varied = base.filter((q) => q.topic !== prevTopic);
    const from = varied.length > 0 ? varied : base;
    const q = from[Math.floor(rng() * from.length)];
    used.add(q.id);
    out.push(q);
  }
  return out;
}
