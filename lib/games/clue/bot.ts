import type { BotContext, BotModule, BotView, Scored } from '@/lib/bots/brain';
import { stable } from '@/lib/bots/casino';
import { between, pickScored, thinkDelay } from '@/lib/bots/select';
import type { ClueCell, ClueTeam, PrivateClueState, PublicClueState } from '@/lib/protocol/clue';
import { stem, THEME_LIST, type Theme } from './links';

/**
 * Stage 10, מבצע רמז. The hardest bot: it has to understand words. It reads
 * them through a closed map of themes (links.ts): every board word sits in a
 * few, and a theme's own word is a clue. What makes it precise is that the
 * commander checks the whole board, not only its own words: a clue is given
 * only if none of its theme's words on the board is the other team's or the
 * bomb. Then the agent, reading the same theme back, finds exactly those words.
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

const norm = (w: string) => stem(w.replace(/׳/g, "'"));

/** How close a board word is to a clue, 0..~1.5. */
export function closeness(clue: string, word: string, themes = themesFor(clue)): number {
  const target = norm(word);
  let score = 0;
  let hits = 0;
  for (const { theme, w } of themes)
    if (theme.members.some((m) => norm(m) === target)) {
      score = Math.max(score, w);
      hits++;
    }
  if (hits > 1) score += Math.min(0.3, (hits - 1) * 0.1);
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

/** Is a clue word allowed here: one word, not a form of a word still on the board? */
export function clueAllowed(word: string, pub: PublicClueState): boolean {
  if (!word || /\s/.test(word) || /[0-9]/.test(word)) return false;
  const c = stem(word);
  if (pub.history.some((h) => stem(h.word) === c)) return false;
  return pub.words.every((w, i) => pub.revealed[i] !== null || norm(w) !== c);
}

export interface CaptainPlan {
  word: string;
  count: number;
  targets: number[];
  score: number;
}

/**
 * The commander's search: every theme, scored by how many of its board words
 * are ours (still hidden), minus a big price for each word of the other team,
 * a small one for a bystander and a prohibitive one for the bomb.
 */
export function captainPlans(pub: PublicClueState, key: ClueCell[], team: Team): CaptainPlan[] {
  const plans: CaptainPlan[] = [];
  const hidden = pub.words
    .map((w, i) => ({ w: norm(w), i }))
    .filter((x) => pub.revealed[x.i] === null);
  for (const theme of THEME_LIST) {
    const word = theme.forms.find((f) => clueAllowed(f, pub));
    if (!word) continue;
    const members = new Set(theme.members.map(norm));
    const on = hidden.filter((h) => members.has(h.w));
    if (!on.length) continue;
    const mine = on.filter((h) => key[h.i] === team).map((h) => h.i);
    if (!mine.length) continue;
    const theirs = on.filter((h) => key[h.i] === other(team)).length;
    const neutral = on.filter((h) => key[h.i] === 'neutral').length;
    const bomb = on.filter((h) => key[h.i] === 'bomb').length;
    // Big themes are vaguer for a person too: a slight preference for tight ones.
    const tight = Math.min(0.4, 2 / theme.members.length);
    const score = mine.length - neutral * 0.7 - theirs * 2.5 - bomb * 50 + tight;
    plans.push({ word, count: mine.length, targets: mine, score });
  }
  return plans.sort((a, b) => b.score - a.score);
}

function captainMove(ctx: BotContext, pub: PublicClueState, me: PrivateClueState) {
  if (!me.key || !me.team) return null;
  const plans = captainPlans(pub, me.key, me.team);
  const safe = plans.filter((p) => p.score > 0);
  // The shark only gives clean clues; easy/normal sometimes stretch for more.
  const cands: Scored<CaptainPlan>[] = (safe.length ? safe : plans).slice(0, 12).map((p) => ({
    move: p,
    score: p.score,
  }));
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

/** How the agent sees each hidden word now: the current clue first, older ones of ours after. */
function agentScores(pub: PublicClueState, team: Team): Array<{ i: number; s: number }> {
  const clue = pub.clue!;
  const themes = themesFor(clue.word);
  const older = pub.history
    .filter((h) => h.team === team && h !== clue && h.word !== clue.word)
    .map((h) => ({ h, themes: themesFor(h.word) }));
  const out: Array<{ i: number; s: number }> = [];
  pub.words.forEach((w, i) => {
    if (pub.revealed[i] !== null) return;
    let s = closeness(clue.word, w, themes);
    // A word an old clue of ours pointed at and nobody found yet: a smaller bonus.
    for (const o of older) {
      const found = pub.words.filter(
        (x, j) => pub.revealed[j] === team && closeness(o.h.word, x, o.themes) >= 0.55,
      ).length;
      const max = o.h.count > 0 ? o.h.count : 9;
      if (found < max) s = Math.max(s, closeness(o.h.word, w, o.themes) * 0.45);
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
    if (pub.stage === 'clue') return me.captain ? captainMove(ctx, pub, me) : null;
    if (pub.stage !== 'guess' || me.captain || !pub.clue) return null;

    const scores = agentScores(pub, me.team);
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
      if (t === 'end') yes = !strong.length || picks >= count;
      else {
        const s = scores.find((x) => x.i === t)?.s ?? 0;
        // A person may know a link the map does not: trust them unless the bot sees better.
        yes = s >= cut * 0.8 || (byHuman && (!best || best.s < 0.8 || s >= best.s * 0.6));
        if (ctx.level === 'easy' && stable(id, t, picks, 'v') < 0.2) yes = !yes;
      }
      return {
        action: { type: 'vote', yes },
        delayMs: thinkDelay(ctx, 1400, 0.5, 1500),
        why: yes ? 'בעד' : 'נגד',
      };
    }

    // Stop when the next word drops off (or the count is used, bar one bonus guess).
    const sure = best && best.s >= cut;
    const bonus = picks >= count && !(best && best.s >= 0.9 && picks <= count);
    if (picks > 0 && (!sure || bonus))
      return {
        action: { type: 'propose', target: 'end' },
        delayMs: thinkDelay(ctx, 1800),
        why: 'מספיק',
      };
    // A team with people waits for them to lead when the bot reads nothing.
    const team = Object.entries(pub.teams).filter(
      ([p, t]) => t === me.team && p !== pub.captains[me.team!],
    );
    const peopleHere =
      humansIn(
        view,
        team.map(([p]) => p),
      ).length > 0;
    if (!sure && peopleHere) return null;
    if (!best) return null;
    const cands: Scored<number>[] = scores.slice(0, 6).map((x) => ({ move: x.i, score: x.s }));
    const pickI = pickScored(cands, ctx.level, ctx.rng).move;
    const s = scores.find((x) => x.i === pickI)!.s;
    return {
      action: { type: 'propose', target: pickI },
      delayMs: thinkDelay(ctx, 2200, 1 - Math.min(1, s), 3000, 9000),
      why: `${pub.words[pickI]} (${Math.round(s * 100)})`,
    };
  },
};
