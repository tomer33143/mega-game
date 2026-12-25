import type { FullEvening, FullMark } from './full';
import type { GameId } from './games';
import { standings } from './plan';

/**
 * Stage 20: who rose, who fell and who was who tonight, out of the log of the full evening
 * (halftime and the summary). Pure; the texts are here too.
 */

export type TitleId =
  | 'king'
  | 'duelist'
  | 'climber'
  | 'lightning'
  | 'coaster'
  | 'sleeper'
  | 'joker'
  | 'rock'
  | 'survivor'
  | 'spirit'
  | 'cool'
  | 'luck'
  | 'snacks'
  | 'cheer'
  | 'plan'
  | 'star';

export const TITLES: Record<TitleId, { emoji: string; text: string }> = {
  king: { emoji: '👑', text: 'בראש הטבלה' },
  duelist: { emoji: '⚔️', text: 'אלוף/ת הדו-קרב' },
  climber: { emoji: '🧗', text: 'הטיפוס של הערב' },
  lightning: { emoji: '⚡', text: 'מכת הברק' },
  coaster: { emoji: '🎢', text: 'רכבת ההרים' },
  sleeper: { emoji: '💤', text: 'נרדמ/ה בשמירה' },
  joker: { emoji: '🃏', text: 'על כל הקופה' },
  rock: { emoji: '🗿', text: 'הסלע היציב' },
  survivor: { emoji: '🛟', text: 'קמ/ה מהקרשים' },
  spirit: { emoji: '🎉', text: 'נשמת המסיבה' },
  cool: { emoji: '😎', text: 'הכי קול בחדר' },
  luck: { emoji: '🍀', text: 'המזל בדרך' },
  snacks: { emoji: '🍿', text: 'שר/ת הנשנושים' },
  cheer: { emoji: '📣', text: 'המעודד/ת הראשי/ת' },
  plan: { emoji: '🧠', text: 'יש תוכנית סודית' },
  star: { emoji: '🌟', text: 'כוכב/ת עולה' },
};

/** For whoever the log says nothing special about, so that nobody shares a title. */
const FRIENDLY: TitleId[] = ['spirit', 'cool', 'luck', 'snacks', 'cheer', 'plan', 'star'];

export interface Titled {
  id: string;
  title: TitleId;
}

/** A table row of halftime: the place now and the place at the start of the stretch. */
export interface Moved {
  id: string;
  place: number;
  /** Places climbed (negative = fell). */
  up: number;
  chips: number;
  /** Chips won or lost since the evening began (or since they joined). */
  gain: number;
}

const at = (m: FullMark, id: string) => m.wallets[id];
/** The marks a player was there for. */
const own = (history: FullMark[], id: string) => history.filter((m) => id in m.wallets);

/** 1-based places; equal chips share a place. */
export function places(
  wallets: Readonly<Record<string, number>>,
  ids: ReadonlyArray<string>,
): Record<string, number> {
  return Object.fromEntries(
    ids.map((id) => [id, 1 + ids.filter((x) => (wallets[x] ?? 0) > (wallets[id] ?? 0)).length]),
  );
}

/** Everyone, best first, against where they stood after the first game. */
export function movedTable(full: FullEvening, ids: ReadonlyArray<string>): Moved[] {
  const { history } = full;
  const now = history[history.length - 1].wallets;
  const first = history.find((m) => m.what !== 'start') ?? history[0];
  const here = ids.filter((id) => id in now);
  const p = places(now, here);
  const before = places(
    first.wallets,
    here.filter((id) => id in first.wallets),
  );
  return standings(now, here).map((id) => ({
    id,
    place: p[id],
    up: id in before ? before[id] - p[id] : 0,
    chips: now[id],
    gain: now[id] - own(history, id)[0].wallets[id],
  }));
}

export interface Moment {
  id: string;
  chips: number;
  gameId: GameId | null;
  what: FullMark['what'];
}

/** The most chips someone won at once. */
export function bestMoment(history: FullMark[]): Moment | null {
  let best: Moment | null = null;
  for (let i = 1; i < history.length; i++)
    for (const [id, chips] of Object.entries(history[i].wallets)) {
      const won = chips - (history[i - 1].wallets[id] ?? chips);
      if (won > (best?.chips ?? 0))
        best = { id, chips: won, gameId: history[i].gameId, what: history[i].what };
    }
  return best;
}

export interface Upset {
  id: string;
  /** From this place to that one. */
  from: number;
  to: number;
  chips: number;
}

/** The biggest way up: from someone's lowest place to where they are now. */
export function biggestUpset(full: FullEvening, ids: ReadonlyArray<string>): Upset | null {
  const { history } = full;
  const last = history[history.length - 1].wallets;
  const here = ids.filter((id) => id in last);
  const end = places(last, here);
  let best: Upset | null = null;
  for (const m of history.slice(1, -1)) {
    const then = here.filter((id) => id in m.wallets);
    const p = places(m.wallets, then);
    for (const id of then) {
      const up = p[id] - end[id];
      const chips = last[id] - at(m, id);
      const top = best ? best.from - best.to : 0;
      if (up > top || (best && up === top && up > 0 && chips > best.chips))
        best = { id, from: p[id], to: end[id], chips };
    }
  }
  return best;
}

/** One title each, the clearest first; whoever is left gets a friendly one. */
export function titlesOf(full: FullEvening, ids: ReadonlyArray<string>): Titled[] {
  const { history } = full;
  const last = history[history.length - 1].wallets;
  const here = ids.filter((id) => id in last);
  if (!here.length) return [];
  const out = new Map<string, TitleId>();
  /** The best player by `score` who has no title yet, if they reach `least`. */
  const give = (title: TitleId, score: (id: string) => number, least: number) => {
    const free = here.filter((id) => !out.has(id));
    const top = [...free].sort((a, b) => score(b) - score(a))[0];
    if (top && score(top) >= least) out.set(top, title);
  };
  const steps = (id: string) => {
    const line = own(history, id).map((m) => at(m, id));
    return line.slice(1).map((v, i) => v - line[i]);
  };
  const swing = (id: string) => steps(id).reduce((sum, d) => sum + Math.abs(d), 0);
  const upset = biggestUpset(full, ids);
  const moment = bestMoment(history);

  give('king', (id) => (full.king ? Number(id === full.king) : last[id]), 1);
  give('duelist', (id) => full.duels.filter((d) => d.winner === id).length, 1);
  give('climber', (id) => (upset?.id === id ? upset.from - upset.to : 0), 2);
  give('lightning', (id) => (moment?.id === id ? 1 : 0), 1);
  give(
    'survivor',
    (id) => (own(history, id).some((m) => at(m, id) === 0) && last[id] > 0 ? last[id] : 0),
    1,
  );
  give('sleeper', (id) => full.sleeps[id] ?? 0, 1);
  give('joker', (id) => Number(full.jokers.includes(id)), 1);
  if (history.length > 3) {
    give('coaster', (id) => (steps(id).some((d) => d < 0) ? swing(id) : 0), 300);
    give('rock', (id) => 1 / (1 + swing(id)), 0);
  }
  here.filter((id) => !out.has(id)).forEach((id, i) => out.set(id, FRIENDLY[i % FRIENDLY.length]));
  return here.map((id) => ({ id, title: out.get(id)! }));
}
