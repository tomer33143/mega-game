import type { BotContext, BotModule, BotView, Scored } from '@/lib/bots/brain';
import { stable } from '@/lib/bots/casino';
import { between, pickScored, thinkDelay } from '@/lib/bots/select';
import type { ClueCell, ClueTeam, PrivateClueState, PublicClueState } from '@/lib/protocol/clue';
import { cluesFor, linkOf, normWord, readClue, stem, THEME_LIST, type Theme } from './links';
import { meaning, standout, type Similarity } from './semantic';

/**
 * Stage 10, מבצע רמז. The hardest bot: it has to understand words, and people's
 * words too. It reads them through one index of links (links.ts): the themes, and
 * a hand-written list of what people say for each board word (assoc.ts). The
 * commander checks the whole board, not only its own words: a clue is given only
 * if none of the words it reaches on the board is the other team's or the bomb.
 *
 * With people (stage 10 fix, after "they only understand each other"):
 *  - a bot commander whose team has people gives only strong, natural clues (a
 *    word people say for each target), for at most 2–3 words;
 *  - a bot agent reads a person's clue through the same index (plurals, a ה/ב/ל
 *    prefix, part of a word), lets the people lead (it waits before proposing),
 *    and backs a person's proposal: the person may know a link the map does not.
 *
 * Teams: bots pick last (they wait for the people), and fill the smaller team,
 * so the teams come out even; a team of bots only is fine, so bots are also
 * commanders. A bot never takes a commander's seat a person may want, unless
 * the people already chose and the seat is still empty.
 */

type Team = ClueTeam;
const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red');

/** How a clue reads: the themes it names (1) or brushes against (0.55). */
export function themesFor(clue: string): Array<{ theme: Theme; w: number }> {
  const c = stem(clue);
  const out: Array<{ theme: Theme; w: number }> = [];
  for (const theme of THEME_LIST) {
    let w = 0;
    for (const f of theme.forms) {
      const s = stem(f);
      if (s === c) w = 1;
      else if (w < 0.55 && c.length >= 3 && s.length >= 3 && (s.includes(c) || c.includes(s)))
        w = 0.55;
    }
    if (w) out.push({ theme, w });
  }
  return out;
}

const norm = normWord;

/** How close a board word is to a clue, 0..~1.15. */
export function closeness(clue: string, word: string): number {
  const target = norm(word);
  let score = readClue(clue).get(target) ?? 0;
  // The clue itself contains the word or the other way round (כלבלב → כלב).
  const c = norm(clue);
  if (
    c.length >= 2 &&
    target.length >= 2 &&
    c !== target &&
    (c.includes(target) || target.includes(c))
  )
    score = Math.max(score, 0.8);
  return score;
}

/**
 * Is a clue word allowed here: one word, not given before, and not a form of a word
 * still on the board (no "מצלמות" for מצלמה, no "כלבלב" for כלב).
 */
export function clueAllowed(word: string, pub: PublicClueState): boolean {
  if (!word || /\s/.test(word) || /[0-9]/.test(word)) return false;
  const c = stem(word);
  if (pub.history.some((h) => stem(h.word) === c)) return false;
  return pub.words.every((w, i) => {
    if (pub.revealed[i] !== null) return true;
    const t = norm(w);
    if (t === c) return false;
    return !(Math.min(t.length, c.length) >= 3 && (t.includes(c) || c.includes(t)));
  });
}

export interface CaptainPlan {
  word: string;
  count: number;
  targets: number[];
  score: number;
}

/**
 * The commander's search: every clue that reaches one of our hidden words, scored by
 * how strongly it reaches ours, minus a big price for each word of the other team it
 * may reach (read the way an agent reads it, loosely), a small one for a bystander and
 * a prohibitive one for the bomb. `strict` (people on the team): a target counts only
 * if people really say that clue for it, and at most `maxCount` of them.
 */
export function captainPlans(
  pub: PublicClueState,
  key: ClueCell[],
  team: Team,
  strict = false,
  maxCount = 9,
): CaptainPlan[] {
  const hidden = pub.words.map((w, i) => ({ w, i })).filter((x) => pub.revealed[x.i] === null);
  const minW = strict ? 0.85 : 0.55;
  const seen = new Set<string>();
  const plans: CaptainPlan[] = [];
  for (const h of hidden) {
    if (key[h.i] !== team) continue;
    for (const { key: k, display } of cluesFor(h.w)) {
      if (seen.has(k)) continue;
      seen.add(k);
      if (!clueAllowed(display, pub)) continue;
      const loose = readClue(display);
      let mine: Array<{ i: number; w: number }> = [];
      let danger = 0;
      for (const x of hidden) {
        const exact = linkOf(k, x.w);
        const read = Math.max(exact, loose.get(norm(x.w)) ?? 0);
        if (!read) continue;
        const cell = key[x.i];
        if (cell === team) {
          if (exact >= minW) mine.push({ i: x.i, w: exact });
        } else if (cell === 'bomb') danger += read >= 0.3 ? 50 : 0;
        else if (cell === 'neutral') danger += read >= 0.45 ? 0.7 * read : 0;
        else danger += read >= 0.4 ? 2.5 * read : 0;
      }
      if (!mine.length) continue;
      mine = mine.sort((a, b) => b.w - a.w).slice(0, maxCount);
      const score = mine.reduce((a, m) => a + m.w, 0) - danger;
      plans.push({ word: display, count: mine.length, targets: mine.map((m) => m.i), score });
    }
  }
  return plans.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
}

function captainMove(
  ctx: BotContext,
  pub: PublicClueState,
  me: PrivateClueState,
  withPeople: boolean,
) {
  if (!me.key || !me.team) return null;
  // People on the team: only clear clues, for 2 words (3 for the shark).
  const strictPlans = withPeople
    ? captainPlans(pub, me.key, me.team, true, ctx.level === 'shark' ? 3 : 2)
    : [];
  const plans = strictPlans.some((p) => p.score > 0)
    ? strictPlans
    : captainPlans(pub, me.key, me.team, false, withPeople ? 2 : 9);
  const safe = plans.filter((p) => p.score > 0);
  let top = (safe.length ? safe : plans).slice(0, 12);
  // Read each candidate the way a person would (the language model on the TV): a clue
  // whose meaning lands nearer the other team's words or the bomb than ours is dropped.
  if (top.length) {
    const hiddenI = pub.words.map((_, i) => i).filter((i) => pub.revealed[i] === null);
    const sim = meaning([...top.map((p) => p.word), ...hiddenI.map((i) => pub.words[i])]);
    if (sim === 'pending') return null;
    if (sim) top = rerankByMeaning(top, sim, pub, me.key, me.team, hiddenI);
  }
  const cands: Scored<CaptainPlan>[] = top.map((p) => ({ move: p, score: p.score }));
  if (!cands.length) {
    // Nothing on the map reaches our words (never happens with the bank): a lone word.
    const i = pub.words.findIndex((_, j) => pub.revealed[j] === null && me.key![j] === me.team);
    const word = 'מבצע';
    return {
      action: { type: 'clue', word, count: i >= 0 ? 1 : 0 },
      delayMs: thinkDelay(ctx, 2500),
      why: 'אין רמז טוב',
    };
  }
  const plan = pickScored(cands, ctx.level, ctx.rng).move;
  // Thinking up a clue takes a person a while; more words, longer.
  const delayMs = thinkDelay(ctx, 3500 + plan.count * 900, 0.5, 2500, 11000);
  return {
    action: { type: 'clue', word: plan.word, count: Math.min(9, plan.count) },
    delayMs,
    why: `${plan.word} ${plan.count}: ${plan.targets.map((i) => pub.words[i]).join(', ')}`,
  };
}

/**
 * The commander, with meaning: for each plan, how much each hidden word stands out for
 * the clue (z-score). A word of theirs (or the bomb) that stands out about as much as our
 * weakest target is a real risk; our targets standing out clearly is a bonus.
 */
export function rerankByMeaning(
  plans: CaptainPlan[],
  sim: Similarity,
  pub: PublicClueState,
  key: ClueCell[],
  team: Team,
  hiddenI: number[],
): CaptainPlan[] {
  const words = hiddenI.map((i) => pub.words[i]);
  return plans
    .map((p) => {
      const z = standout(sim, p.word, words);
      const zOf = (i: number) => z[hiddenI.indexOf(i)] ?? 0;
      const minT = Math.min(...p.targets.map(zOf));
      let score = p.score;
      hiddenI.forEach((i, j) => {
        if (key[i] === team || z[j] < minT - 0.15) return;
        score -= key[i] === 'bomb' ? 50 : key[i] === 'neutral' ? 0.7 : 2.5;
      });
      // Targets the model does not link either: a person may not see them.
      for (const i of p.targets) if (zOf(i) < 0.3) score -= 0.3;
      const meanT = p.targets.reduce((a, i) => a + zOf(i), 0) / p.targets.length;
      score += Math.min(0.6, Math.max(0, meanT) * 0.2);
      return { ...p, score };
    })
    .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
}

/**
 * How the agent sees each hidden word now. Two readings, the stronger counts:
 *  - the word map (links.ts): the current clue, and older clues of ours not yet used up;
 *  - meaning (the language model, when the TV has it): how much the word stands out for
 *    the clue among the words left. And the number counts: the clue said N, so the N
 *    words that stand out most (clearly above the rest) are worth trying, even if the map
 *    knows none of them ("מאכל 4" → the four foods, not a parrot).
 */
export function agentScores(
  pub: PublicClueState,
  team: Team,
  sim: Similarity | null = null,
): Array<{ i: number; s: number }> {
  const clue = pub.clue!;
  const older = pub.history.filter((h) => h.team === team && h !== clue && h.word !== clue.word);
  const hiddenI = pub.words.map((_, i) => i).filter((i) => pub.revealed[i] === null);
  const z = sim
    ? standout(
        sim,
        clue.word,
        hiddenI.map((i) => pub.words[i]),
      )
    : null;
  const remaining = Math.max(1, (clue.count > 0 ? clue.count : 9) - clue.picks.length);
  const reach = new Set(
    z
      ? hiddenI
          .map((i, j) => ({ i, z: z[j] }))
          .sort((a, b) => b.z - a.z)
          .slice(0, remaining)
          .filter((x) => x.z >= 0.9)
          .map((x) => x.i)
      : [],
  );
  const out: Array<{ i: number; s: number }> = [];
  hiddenI.forEach((i, j) => {
    const w = pub.words[i];
    let s = closeness(clue.word, w);
    if (z) {
      const sem = Math.min(1.05, Math.max(0, (z[j] - 0.6) / 1.5));
      s = Math.max(s, sem) + (s > 0.3 && sem > 0.3 ? 0.1 : 0);
      if (reach.has(i)) s = Math.max(s, 0.55 + Math.min(0.3, (z[j] - 0.9) * 0.2));
    }
    // A word an old clue of ours pointed at and nobody found yet: a smaller bonus.
    for (const h of older) {
      const found = pub.words.filter(
        (x, k) => pub.revealed[k] === team && closeness(h.word, x) >= 0.55,
      ).length;
      const max = h.count > 0 ? h.count : 9;
      if (found < max) s = Math.max(s, closeness(h.word, w) * 0.45);
    }
    out.push({ i, s });
  });
  return out.sort((a, b) => b.s - a.s);
}

function humansIn(view: BotView, ids: string[]): string[] {
  return ids.filter((id) => {
    const p = view.players.find((x) => x.id === id);
    return p && !p.isBot && p.connected;
  });
}

function teamsMove(ctx: BotContext, view: BotView<PublicClueState, PrivateClueState>, id: string) {
  const pub = view.pub;
  const playing = view.evening.gamePlayers ?? Object.keys(view.evening.wallets);
  const humans = humansIn(view, playing);
  const waiting = humans.some((h) => !pub.teams[h]);
  const count = (t: Team) => Object.values(pub.teams).filter((x) => x === t).length;
  const mine = pub.teams[id] as Team | undefined;
  // People choose first: while one of them has not, the bot waits a good while.
  const patience = waiting ? between(ctx.rng, 12000, 16000) : between(ctx.rng, 1200, 2800);
  if (!mine) {
    const r = count('red');
    const b = count('blue');
    const team: Team =
      r === b ? (stable(id, 'team') < 0.5 ? 'red' : 'blue') : r < b ? 'red' : 'blue';
    const captain = !waiting && pub.captains[team] === null;
    return { action: { type: 'team', team, captain }, delayMs: patience, why: 'מאזן/ת קבוצות' };
  }
  if (waiting) return null;
  // Even the teams out if a person moved: the bot in the bigger team crosses over.
  if (count(mine) - count(other(mine)) >= 2 && pub.captains[mine] !== id) {
    const captain = pub.captains[other(mine)] === null;
    return {
      action: { type: 'team', team: other(mine), captain },
      delayMs: patience,
      why: 'מאזן/ת',
    };
  }
  if (pub.captains[mine] === null)
    return {
      action: { type: 'team', team: mine, captain: true },
      delayMs: patience,
      why: 'אין מפקד/ת',
    };
  // Ready: one of the bots starts (the others' tries are dropped by the runner).
  if (pub.teamsProblem === null)
    return {
      action: { type: 'start' },
      delayMs: between(ctx.rng, 3500, 6000),
      why: 'יוצאים למבצע',
    };
  return null;
}

export const clueBot: BotModule<PublicClueState, PrivateClueState> = {
  gameId: 'clue',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (pub.stage === 'teams') return teamsMove(ctx, view, id);
    if (!me?.team || pub.turn !== me.team) return null;
    const mates = Object.entries(pub.teams)
      .filter(([p, t]) => t === me.team && p !== id)
      .map(([p]) => p);
    const peopleOnTeam = humansIn(view, mates).length > 0;
    if (pub.stage === 'clue') return me.captain ? captainMove(ctx, pub, me, peopleOnTeam) : null;
    if (pub.stage !== 'guess' || me.captain || !pub.clue) return null;

    // Read the clue by meaning too; while the model is still thinking, wait a beat.
    const hidden = pub.words.filter((_, i) => pub.revealed[i] === null);
    const sim = meaning([pub.clue.word, ...hidden]);
    if (sim === 'pending') return null;
    const scores = agentScores(pub, me.team, sim);
    const best = scores[0];
    const picks = pub.clue.picks.length;
    const count = pub.clue.count > 0 ? pub.clue.count : 9;
    const cut = ctx.level === 'shark' ? 0.5 : ctx.level === 'normal' ? 0.45 : 0.3;
    const strong = scores.filter((x) => x.s >= cut);

    // A vote is open: agree or not, by the bot's own reading (not always the same).
    if (pub.vote) {
      if (pub.vote.by === id || me.myVote !== null) return null;
      const t = pub.vote.target;
      const byHuman = !view.players.find((p) => p.id === pub.vote!.by)?.isBot;
      let yes: boolean;
      if (byHuman) {
        // A person proposed: they may know a link the map does not (or the captain is a
        // person who meant it). Back them, unless the bot is sure of a far better word.
        const s = t === 'end' ? 1 : (scores.find((x) => x.i === t)?.s ?? 0);
        yes = !(ctx.level !== 'easy' && best && best.s >= 1 && s === 0 && picks < count);
      } else if (t === 'end') yes = !strong.length || picks >= count;
      else {
        const s = scores.find((x) => x.i === t)?.s ?? 0;
        yes = s >= cut * 0.8;
        if (ctx.level === 'easy' && stable(id, t, picks, 'v') < 0.2) yes = !yes;
      }
      return {
        action: { type: 'vote', yes },
        delayMs: thinkDelay(ctx, 1400, 0.5, 1500),
        why: yes ? 'בעד' : 'נגד',
      };
    }

    // A team with people: they lead. The bot waits for them when it reads nothing, and
    // even when it is sure it gives them a good while first.
    const agents = mates.filter((p) => p !== pub.captains[me.team!]);
    const peopleHere = humansIn(view, agents).length > 0;
    // Stop when the next word drops off (or the count is used, bar one bonus guess). With
    // people, only once the count is used: unsure is theirs to decide.
    const sure = best && best.s >= cut;
    const bonus = picks >= count && !(best && best.s >= 0.9 && picks <= count);
    if (picks > 0 && (peopleHere ? picks >= count && bonus : !sure || bonus))
      return {
        action: { type: 'propose', target: 'end' },
        delayMs: thinkDelay(ctx, peopleHere ? 5000 : 1800),
        why: 'מספיק',
      };
    if (!sure && peopleHere) return null;
    if (!best) return null;
    const cands: Scored<number>[] = scores.slice(0, 6).map((x) => ({ move: x.i, score: x.s }));
    const pickI = pickScored(cands, ctx.level, ctx.rng).move;
    const s = scores.find((x) => x.i === pickI)!.s;
    return {
      action: { type: 'propose', target: pickI },
      delayMs: peopleHere
        ? thinkDelay(ctx, 9000, 0.3, 7000, 14000)
        : thinkDelay(ctx, 2200, 1 - Math.min(1, s), 3000, 9000),
      why: `${pub.words[pickI]} (${Math.round(s * 100)})`,
    };
  },
};
