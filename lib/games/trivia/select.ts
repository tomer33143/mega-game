import { TRIVIA_LEVELS, TRIVIA_MIX_PER_CATEGORY } from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import { mediaReady, TRIVIA_BANK_ORDER, TRIVIA_CATEGORIES, TriviaCategory } from './categories';
import {
  QUESTION_POOL,
  TRIVIA_BANKS,
  TriviaBankId,
  TriviaLevel,
  TriviaQuestion,
  TriviaQuestionType,
} from './questions';

/**
 * Picks the questions of one trivia game: levels by TRIVIA_LEVELS (easy →
 * hard), the category's special types (slider, true/false, order) at random
 * positions, the rest multiple choice. A type a level has no questions of
 * falls back to multiple choice.
 *
 * Questions asked before on this TV (`asked`) are avoided while fresh ones
 * remain, per level and type; once they run out, that part of the bank starts
 * over. A question whose `fact` was already asked counts as asked, and two
 * questions with the same fact never meet in one game. Two questions in a row
 * never share a topic (when the bank allows it).
 */
export interface PickedQuestion {
  q: TriviaQuestion;
  bank: TriviaBankId;
}

interface PickCtx {
  used: Set<string>;
  usedFacts: Set<string>;
  isFresh: (q: TriviaQuestion) => boolean;
  prevTopic?: string;
}

function freshTest(asked: ReadonlySet<string>, pool: ReadonlyArray<TriviaQuestion>) {
  const askedFacts = new Set<string>();
  for (const q of pool) if (q.fact && asked.has(q.id)) askedFacts.add(q.fact);
  return (q: TriviaQuestion) => !asked.has(q.id) && !(q.fact && askedFacts.has(q.fact));
}

function pickOne(
  rng: Rng,
  pool: ReadonlyArray<TriviaQuestion>,
  level: TriviaLevel,
  type: TriviaQuestionType,
  ctx: PickCtx,
): TriviaQuestion | null {
  const all = pool.filter(
    (q) =>
      q.level === level &&
      q.type === type &&
      !ctx.used.has(q.id) &&
      !(q.fact && ctx.usedFacts.has(q.fact)) &&
      mediaReady(q),
  );
  if (all.length === 0) return null;
  const fresh = all.filter(ctx.isFresh);
  const base = fresh.length > 0 ? fresh : all;
  const varied = base.filter((q) => q.topic !== ctx.prevTopic);
  const from = varied.length > 0 ? varied : base;
  return from[Math.floor(rng() * from.length)];
}

function take(ctx: PickCtx, q: TriviaQuestion) {
  ctx.used.add(q.id);
  if (q.fact) ctx.usedFacts.add(q.fact);
  ctx.prevTopic = q.topic;
}

/** The type of each of the n slots: the category's special types at random places. */
function slotTypes(rng: Rng, types: TriviaCategory['types'], n: number): TriviaQuestionType[] {
  const out: TriviaQuestionType[] = Array(n).fill('mc');
  const slots = shuffle(
    Array.from({ length: n }, (_, i) => i),
    rng,
  );
  let k = 0;
  for (const [type, count] of Object.entries(types) as Array<[TriviaQuestionType, number]>)
    for (let i = 0; i < count && k < n; i++) out[slots[k++]] = type;
  return out;
}

/** Fallback chain: the slot's type, multiple choice, then any type at that level. */
function pickSlot(
  rng: Rng,
  pool: ReadonlyArray<TriviaQuestion>,
  level: TriviaLevel,
  type: TriviaQuestionType,
  ctx: PickCtx,
): TriviaQuestion | null {
  for (const t of [type, 'mc', 'tf', 'slider', 'order', 'keypad'] as TriviaQuestionType[]) {
    const q = pickOne(rng, pool, level, t, ctx);
    if (q) return q;
  }
  return null;
}

/** One category's game (not mix). */
export function pickCategoryQuestions(
  rng: Rng,
  bank: TriviaBankId,
  asked: ReadonlySet<string> = new Set(),
  pool: ReadonlyArray<TriviaQuestion> = TRIVIA_BANKS[bank],
  types: TriviaCategory['types'] = TRIVIA_CATEGORIES[bank].types,
): PickedQuestion[] {
  const n = TRIVIA_LEVELS.length;
  const plan = slotTypes(rng, types, n);
  const ctx: PickCtx = { used: new Set(), usedFacts: new Set(), isFresh: freshTest(asked, pool) };
  const out: PickedQuestion[] = [];
  for (let i = 0; i < n; i++) {
    const q = pickSlot(rng, pool, TRIVIA_LEVELS[i], plan[i], ctx);
    if (!q) continue;
    take(ctx, q);
    out.push({ q, bank });
  }
  return out;
}

/** The stage 4 signature (general bank), kept for the tests. */
export function pickQuestions(
  rng: Rng,
  asked: ReadonlySet<string> = new Set(),
  pool: ReadonlyArray<TriviaQuestion> = QUESTION_POOL,
): TriviaQuestion[] {
  return pickCategoryQuestions(rng, 'general', asked, pool).map((p) => p.q);
}

/**
 * Mix: every question from a random category, at most TRIVIA_MIX_PER_CATEGORY
 * from each, never the same category twice in a row (when possible).
 */
export function pickMixQuestions(
  rng: Rng,
  asked: ReadonlySet<string> = new Set(),
  banks: Readonly<Partial<Record<TriviaBankId, ReadonlyArray<TriviaQuestion>>>> = TRIVIA_BANKS,
  types: TriviaCategory['types'] = TRIVIA_CATEGORIES.mix.types,
): PickedQuestion[] {
  const n = TRIVIA_LEVELS.length;
  const plan = slotTypes(rng, types, n);
  const ids = TRIVIA_BANK_ORDER.filter((b) => banks[b]?.length);
  const all = ids.flatMap((b) => banks[b]!);
  const ctx: PickCtx = { used: new Set(), usedFacts: new Set(), isFresh: freshTest(asked, all) };
  const count = new Map<TriviaBankId, number>();
  // A planned category per slot: each at most TRIVIA_MIX_PER_CATEGORY times, never twice in a row.
  const copies = ids.flatMap((b) => Array<TriviaBankId>(TRIVIA_MIX_PER_CATEGORY).fill(b));
  let seq = shuffle(copies, rng).slice(0, n);
  for (let t = 0; t < 200 && seq.some((b, i) => i > 0 && b === seq[i - 1]); t++)
    seq = shuffle(copies, rng).slice(0, n);
  const out: PickedQuestion[] = [];
  let prev = null as TriviaBankId | null;
  for (let i = 0; i < n; i++) {
    const open = ids.filter(
      (b) => b !== seq[i] && b !== prev && (count.get(b) ?? 0) < TRIVIA_MIX_PER_CATEGORY,
    );
    // The planned category first; if it has nothing fitting, another one with room.
    const planned = seq[i];
    const usePlanned =
      planned !== undefined &&
      planned !== prev &&
      (count.get(planned) ?? 0) < TRIVIA_MIX_PER_CATEGORY;
    const order: TriviaBankId[] = [...(usePlanned ? [planned] : []), ...shuffle(open, rng)];
    let picked: PickedQuestion | null = null;
    for (const type of [plan[i], 'mc'] as TriviaQuestionType[]) {
      for (const b of order) {
        const q = pickOne(rng, banks[b]!, TRIVIA_LEVELS[i], type, ctx);
        if (q) {
          picked = { q, bank: b };
          break;
        }
      }
      if (picked) break;
    }
    if (!picked) continue;
    take(ctx, picked.q);
    count.set(picked.bank, (count.get(picked.bank) ?? 0) + 1);
    prev = picked.bank;
    out.push(picked);
  }
  return out;
}
