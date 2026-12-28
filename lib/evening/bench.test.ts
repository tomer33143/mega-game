import { describe, expect, it } from 'vitest';
import '@/lib/games/registry';
import { getGameModule } from '@/lib/games/registry';
import { checkBalance } from '@/lib/economy';
import { benchPlayer, type EveningState } from './evening';
import { GAME_CATALOG, type GameId } from './games';
import { ids, playEvening, seeded } from './simulate';

/**
 * "להוציא מהמשחק הזה" in every game, at many moments: from the press on the game goes on
 * without them (no seat, no turn, no waiting), the chips stay balanced, and it still ends.
 */

const PLAYABLE = (Object.keys(GAME_CATALOG) as GameId[]).filter(
  (id) => GAME_CATALOG[id].available && getGameModule(id),
);

/** What already happened may still name them; nothing about now or next may. */
const PAST: Partial<Record<GameId, RegExp>> = {
  // An all-in hand plays out (their chips are in the pot); the button moves next hand.
  poker: /^\.(buttonId|sbId|bbId|lastHand|event|seats\[\]\.id)/,
  impostor_questions: /^\.reveal\.ballots/,
  town: /^\.(gone|reveal\.ballots)/,
  grab: /^\.(lastDraw|grab)\./,
  liar: /^\.(bid|history|reveal)/,
  yaniv: /^\.(top|last)\./,
  cheat: /^\.(call|plays|lastDraw)/,
  president: /^\.(top|last|cut)\./,
  clue: /^\.(history|clue|captainSwap)/,
  // The cards they won stay won.
  memory: /^\.owners/,
  // The arena closing up over their place.
  pong: /^\.world\.before/,
  soccer: /^\.world\.ball\.last/,
  capture_flag: /^\.world\.events/,
  triples: /^\.(last|lastWrong)\./,
};

/** Where an id shows up in a view, as key paths. */
function places(x: unknown, id: string, path = ''): string[] {
  if (x === id) return [path];
  if (!x || typeof x !== 'object') return [];
  if (Array.isArray(x)) return x.flatMap((v) => places(v, id, path + '[]'));
  return Object.entries(x).flatMap(([k, v]) => [
    ...(k === id ? [`${path}{}`] : []),
    ...places(v, id, `${path}.${k === id ? '*' : k}`),
  ]);
}

function run(game: GameId, players: number, seed: number, moments: number[]) {
  const pick = seeded(seed * 3 + 5);
  const out: string[] = [];
  const seen = new Set<string>();
  let steps = 0;
  let ended = 0;
  const { final } = playEvening(ids(players), 1, seed, {
    config: { gamePool: [game], chooser: 'host' },
    keepHistory: false,
    onStep(s: EveningState, now) {
      if (s.gameNumber !== 1 || (s.phase !== 'playing' && s.phase !== 'buyin')) {
        if (s.phase === 'results' && !ended) ended = steps;
        return s;
      }
      steps += 1;
      if (moments.includes(steps)) {
        const inGame = s.gamePlayers ?? s.table!.seated;
        const id = inGame[Math.floor(pick() * inGame.length)];
        if (id) {
          out.push(id);
          s = benchPlayer(s, id, now, pick);
          expect(checkBalance(s.economy).ok).toBe(true);
        }
      }
      if (s.phase !== 'playing' || !s.game) return s;
      const mod = getGameModule(s.game.kind)!;
      const view = mod.publicView(s.game, now);
      // The final table of a game that ended keeps what was.
      if ((view as { stage?: string }).stage === 'over') return s;
      for (const id of out) {
        expect(s.gamePlayers).not.toContain(id);
        for (const p of places(view, id)) if (!PAST[game]?.test(p)) seen.add(p);
      }
      return s;
    },
  });
  return { final, seen: [...seen], out, steps };
}

describe('taken out of a game', () => {
  it.each(PLAYABLE)('%s goes on without them', (game) => {
    const mod = getGameModule(game)!;
    const min = Math.max(GAME_CATALOG[game].minPlayers, mod.minPlayers);
    const max = Math.min(12, mod.maxPlayers ?? 12);
    const seen = new Set<string>();
    let seed = 1;
    for (const n of [min, Math.min(max, min + 2)])
      for (const moments of [[1], [4], [12], [35], [90], [3, 9, 20], [7, 8]]) {
        const r = run(game, n, seed++, moments);
        expect(r.final.phase).toBe('finished');
        for (const id of r.out)
          if (GAME_CATALOG[game].kind === 'prize')
            expect(r.final.lastResult?.payouts[id] ?? 0).toBe(0);
        for (const p of r.seen) seen.add(p);
      }
    expect([...seen]).toEqual([]);
  });
});
