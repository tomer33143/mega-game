/**
 * Test/simulation driver: plays a whole evening exactly like the TV host does
 * (timers, phone actions, TV refreshes) and checks the economy is balanced after
 * every single step. Used by the scenario tests and the tuning simulations.
 * Not imported by the app.
 */
import { stakeWallets } from './tableWallet';
import { DummyHouseState } from '@/lib/games/dummyHouse';
import type { RoundState } from '@/lib/minigames/round';
import { pokerBotMove } from '@/lib/games/poker/bot';
import type { TriviaState } from '@/lib/games/trivia/module';
import type { CrashState } from '@/lib/games/crash/module';
import type { RouletteState } from '@/lib/games/roulette/module';
import type { BlackjackState } from '@/lib/games/blackjack/module';
import { agentsOf, type ClueState, type Team } from '@/lib/games/clue/module';
import { findSetsOnBoard, type TriplesState } from '@/lib/games/triples/module';
import { grabOpen, matchesOf, type GrabState } from '@/lib/games/grab/module';
import {
  countFor,
  getValidBids,
  rulesFor,
  totalDice as liarTotal,
  type LiarState,
} from '@/lib/games/liar/module';
import {
  autoPlay as yanivAutoPlay,
  cardValue as yanivCardValue,
  handValue as yanivHandValue,
  type YanivState,
} from '@/lib/games/yaniv/module';
import { autoOffer as queenAutoOffer, type QueenState } from '@/lib/games/queen/module';
import { autoMove as cheatAutoMove, type CheatState } from '@/lib/games/cheat/module';
import {
  autoMove as presidentAutoMove,
  isCutCard,
  power as presPower,
  readPlay,
  sortByPower,
  type PresidentState,
} from '@/lib/games/president/module';
import { handTotal, legalMoves } from '@/lib/games/blackjack/rules';
import type { PokerState } from '@/lib/games/poker/engine';
import { impostorOptions, type ImpostorState } from '@/lib/games/impostor/module';
import type { QuestionsState } from '@/lib/games/impostor/questions';
import type { SketchState } from '@/lib/games/sketch/module';
import type { MostMeState } from '@/lib/games/mostme/module';
import type { AimState } from '@/lib/games/aim/round';
import { COLS, ROWS } from '@/lib/games/aim/colour';
import type { MemoryState } from '@/lib/games/memory/module';
import { cardSymbols, shared } from '@/lib/games/double/deck';
import type { DoubleState } from '@/lib/games/double/module';
import { townOptions, type TownState } from '@/lib/games/town/module';
import { DOUBLE_DECKS } from '@/lib/economy/config';
import type { CupsState } from '@/lib/games/cups/module';
import type { HiloState } from '@/lib/games/hilo/module';
import { cardOf, SCRATCH_CARDS } from '@/lib/games/scratch/cards';
import type { ScratchState } from '@/lib/games/scratch/module';
import { follow } from '@/lib/games/cups/moves';
import type { StopState } from '@/lib/games/stop/module';
import { HOST_ID } from '@/lib/games/roles/stage';
import { checkBalance } from '@/lib/economy';
import { YANIV_CALL_MAX } from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import {
  createEvening,
  enabledGames,
  EveningConfig,
  EveningState,
  gameAction,
  GameId,
  hostPickGame,
  hostStartGame,
  nextDeadline,
  placeBet,
  setBuyIn,
  spinWheel,
  startEvening,
  tick,
  toWalletState,
  voteGame,
} from './index';

const T0 = 1_700_000_000_000;

export function seeded(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
export const refresh = (s: EveningState): EveningState => JSON.parse(JSON.stringify(s));

/**
 * A bot for a game on the common interface: given the running game state, the
 * actions phones would send right now (usually the player whose turn it is).
 */
export type GameBot = (
  game: NonNullable<EveningState['game']>,
  rng: Rng,
  isConnected: (id: string) => boolean,
  wallets?: Readonly<Record<string, number>>,
) => Array<{
  playerId: string;
  action: unknown;
  /** The host time to wait for before doing it. */
  at?: number;
}>;

const BOTS: Record<string, GameBot> = {};

/** Plug a bot for a game kind into the simulator (poker registers one). */
export function registerBot(kind: string, bot: GameBot): void {
  BOTS[kind] = bot;
}

registerBot('dummy_house', (game, rng, isConnected, wallets) => {
  const g = game as DummyHouseState;
  if (g.done) return [];
  return (
    Object.entries(g.limits)
      .filter(([id]) => isConnected(id) && !(id in g.bets) && rng() < 0.85)
      // (The limits are from before the last round was paid: someone may be out by now.)
      .map(([id, l]): [string, typeof l] => [
        id,
        { min: l.min, max: Math.min(l.max, wallets?.[id] ?? l.max) },
      ])
      .filter(([, l]) => l.max >= l.min)
      .map(([playerId, l]) => ({
        playerId,
        action: { type: 'bet', amount: l.min + Math.floor(rng() * (l.max - l.min + 1)) },
      }))
  );
});

registerBot('trivia', (game, rng, isConnected) => {
  const g = game as TriviaState;
  if (g.stage !== 'question') return [];
  const q = g.questions[g.index];
  const answer = (): unknown => {
    switch (q.type) {
      case 'mc':
        return rng() < 0.5 ? (q.correct as number) : Math.floor(rng() * 4);
      case 'tf':
        return rng() < 0.6 ? (q.correct as boolean) : !(q.correct as boolean);
      case 'keypad':
        return rng() < 0.5 ? (q.correct as number) : (q.correct as number) + 1;
      case 'order':
        return rng() < 0.4 ? [...(q.correct as number[])] : shuffle([0, 1, 2, 3], rng);
      default:
        return Math.max(
          q.min!,
          Math.min(
            q.max!,
            Math.round((q.correct as number) + (rng() - 0.5) * (q.max! - q.min!) * 0.2),
          ),
        );
    }
  };
  return g.playerIds
    .filter((id) => isConnected(id) && !(id in g.answers) && rng() < 0.9)
    .map((playerId) => ({ playerId, action: { type: 'answer', index: g.index, value: answer() } }));
});

// Stage 13: the detective games have no real bot. These two only walk a test evening to a
// legal end: words and answers that mean nothing, and random votes.
const HEB = 'אבגדהוזחטיכלמנסעפצקרשת';
const nonsense = (rng: Rng) =>
  Array.from({ length: 5 }, () => HEB[Math.floor(rng() * HEB.length)]).join('');
const randomVotes = (
  vote: { voters: string[]; candidates: string[]; ballots: Record<string, string> },
  rng: Rng,
  isConnected: (id: string) => boolean,
) =>
  vote.voters
    .filter((id) => isConnected(id) && !(id in vote.ballots))
    .slice(0, 1)
    .map((id) => {
      const free = vote.candidates.filter((c) => c !== id);
      const target = free[Math.floor(rng() * free.length)];
      return { playerId: id, action: { type: 'vote', target } };
    });

registerBot('impostor', (game, rng, isConnected) => {
  const g = game as ImpostorState;
  if (g.stage === 'setup') {
    const options = impostorOptions(g.playerIds.length);
    const count = options[Math.floor(rng() * options.length)];
    return [{ playerId: HOST_ID, action: { type: 'deal', count, rounds: 1 } }];
  }
  if (g.stage === 'turn' && g.order[g.index] && isConnected(g.order[g.index]))
    return [{ playerId: g.order[g.index], action: { type: 'word', word: nonsense(rng) } }];
  return g.vote ? randomVotes(g.vote, rng, isConnected) : [];
});

registerBot('impostor_questions', (game, rng, isConnected) => {
  const g = game as QuestionsState;
  if (g.stage === 'setup') return [{ playerId: HOST_ID, action: { type: 'deal', rounds: 1 } }];
  if (g.stage === 'answering') {
    const id = g.playerIds.find((p) => isConnected(p) && !(p in g.answers));
    const value = {
      number: String(Math.floor(rng() * 500)),
      scale: String(1 + Math.floor(rng() * 10)),
      person: g.playerIds[Math.floor(rng() * g.playerIds.length)],
      text: nonsense(rng),
    }[g.pair.answerKind];
    return id ? [{ playerId: id, action: { type: 'answer', value } }] : [];
  }
  return g.vote ? randomVotes(g.vote, rng, isConnected) : [];
});

// Stage 15: the same for the aim games: a word that means nothing, guesses near the target
// (so a test evening sees every kind of score).
for (const id of ['wavelength', 'colour_cue'])
  registerBot(id, (game, rng, isConnected) => {
    const g = game as AimState;
    const giver = g.order[g.turn % g.order.length];
    if (g.stage === 'setup' || g.stage === 'table')
      return [{ playerId: HOST_ID, action: { type: 'next', turn: g.turn } }];
    if (g.stage === 'clue')
      return isConnected(giver)
        ? [{ playerId: giver, action: { type: 'clue', turn: g.turn, text: nonsense(rng) } }]
        : [];
    if (g.stage !== 'guess') return [];
    const near = (spread: number) => Math.round((rng() - 0.5) * 2 * spread);
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    return g.playerIds
      .filter((p) => p !== giver && isConnected(p) && !(p in g.guesses) && rng() < 0.7)
      .map((playerId) => ({
        playerId,
        action: {
          type: 'guess',
          turn: g.turn,
          guess:
            id === 'wavelength'
              ? clamp(g.target + near(35), 100)
              : clamp(Math.floor(g.target / COLS) + near(4), ROWS - 1) * COLS +
                clamp((g.target % COLS) + near(4), COLS - 1),
        },
      }));
  });

// Stage 18: scribbles, wrong guesses, and now and then the right word.
registerBot('sketch', (game, rng, isConnected) => {
  const g = game as SketchState;
  const drawer = g.order[g.turn % g.order.length];
  const act = (playerId: string, a: object) => ({ playerId, action: { turn: g.turn, ...a } });
  if (g.stage === 'setup') return [act(HOST_ID, { type: 'next' })];
  if (g.stage === 'word' && isConnected(drawer))
    return [act(drawer, { type: 'hello', key: 'sim' }), act(drawer, { type: 'start' })];
  if (g.stage !== 'draw') return [];
  const n = (g.pen?.n ?? 0) + 1;
  const line = Array.from({ length: 24 }, (_, i) => [
    800 + Math.cos(n * 1.7 + i / 5) * (120 + n * 18),
    600 + Math.sin(n * 1.7 + i / 5) * (90 + n * 14),
  ]).flat();
  return [
    ...(isConnected(drawer) && g.pen && n <= 12
      ? [
          act(drawer, {
            type: 'draw',
            key: g.pen.key,
            n,
            ops: [['s', n % 10, n % 3, line[0], line[1]], ['p', ...line], ['e']],
          }),
        ]
      : []),
    ...g.playerIds
      .filter((p) => p !== drawer && isConnected(p) && !g.tries[p])
      .filter(() => rng() < 0.25)
      .map((p) => act(p, { type: 'guess', text: rng() < 0.3 ? g.word!.word : nonsense(rng) })),
  ];
});

// הכי אני: anybody writes anything, and the subject picks one of them.
registerBot('most_me', (game, rng, isConnected) => {
  const g = game as MostMeState;
  const subject = g.order[g.turn % g.order.length];
  const act = (playerId: string, a: object) => ({ playerId, action: { turn: g.turn, ...a } });
  if (g.stage === 'setup') return [act(HOST_ID, { type: 'next', stage: 'setup' })];
  if (g.stage === 'write')
    return g.playerIds
      .filter((p) => p !== subject && isConnected(p) && !(p in g.answers) && rng() < 0.6)
      .map((p) => {
        // Now and then as long as an answer may be, so the screens are checked with it.
        const words = rng() < 0.3 ? 10 : 1 + Math.floor(rng() * 4);
        const text = Array.from({ length: words }, () => nonsense(rng)).join(' ');
        return act(p, { type: 'answer', text });
      });
  if (g.stage === 'pick' && isConnected(subject))
    return [act(subject, { type: 'pick', n: g.options[Math.floor(rng() * g.options.length)].n })];
  return [];
});

registerBot('clue', (game, rng, isConnected) => {
  const g = game as ClueState;
  if (g.done || g.stage === 'over' || g.stage === 'board') return [];
  if (g.stage === 'teams') {
    // Split in two, the first of each team commands; then someone starts.
    const team = (i: number): Team => (i % 2 === 0 ? 'red' : 'blue');
    const acts: Array<{ playerId: string; action: unknown }> = [];
    g.playerIds.forEach((id, i) => {
      if (!g.teams[id])
        acts.push({
          playerId: id,
          action: { type: 'team', team: team(i), captain: i < 2 },
        });
    });
    if (!acts.length) acts.push({ playerId: g.playerIds[0], action: { type: 'start' } });
    return acts;
  }
  if (g.stage === 'clue') {
    const cap = g.captains[g.turn];
    return cap
      ? [
          {
            playerId: cap,
            action: {
              type: 'clue',
              word: `רמז${'אבגדה'[g.history.length % 5]}`,
              count: 1 + Math.floor(rng() * 3),
            },
          },
        ]
      : [];
  }
  const agents = agentsOf(g, g.turn).filter(isConnected);
  if (!agents.length) return [];
  if (g.vote)
    return agents
      .filter((id) => !(id in g.vote!.votes))
      .slice(0, 1) // one vote per step: a vote may settle and end the batch's moment
      .map((id) => ({ playerId: id, action: { type: 'vote', yes: rng() < 0.85 } }));
  const open = g.key.map((c, i) => (g.revealed[i] ? -1 : i)).filter((i) => i >= 0);
  const mine = open.filter((i) => g.key[i] === g.turn);
  const made = g.clue?.picks.length ?? 0;
  if (made > 0 && rng() < 0.3)
    return [{ playerId: agents[0], action: { type: 'propose', target: 'end' } }];
  const target =
    rng() < 0.7 && mine.length
      ? mine[Math.floor(rng() * mine.length)]
      : open[Math.floor(rng() * open.length)];
  return [{ playerId: agents[0], action: { type: 'propose', target } }];
});

// Stage 6: one claim per step, so the game moves on; now and then a wrong one.
registerBot('triples', (game, rng, isConnected) => {
  const g = game as TriplesState;
  if (g.stage === 'setup')
    return [{ playerId: HOST_ID, action: { type: 'length', all: rng() < 0.3 } }];
  if (g.stage !== 'play') return [];
  const free = g.playerIds.filter((id) => isConnected(id) && !g.lockedUntil[id]);
  if (!free.length) return [];
  const who = free[Math.floor(rng() * free.length)];
  const sets = findSetsOnBoard(g.board);
  if (rng() < 0.1 || !sets.length) {
    const cards = g.board.slice(0, 3);
    return [{ playerId: who, action: { type: 'claim', cards } }];
  }
  return [{ playerId: who, action: { type: 'claim', cards: sets[0] } }];
});

// A grab when there is one (sometimes by mistake), else the player in turn flips;
// sometimes nobody acts and the turn clock flips by itself.
registerBot('grab', (game, rng, isConnected) => {
  const g = game as GrabState;
  if (g.stage !== 'play') return [];
  const on = g.playerIds.filter(isConnected);
  if (grabOpen(g) && rng() < 0.7) {
    const who = g.freeUntil
      ? on[Math.floor(rng() * on.length)]
      : on.find((id) => matchesOf(g, id).length);
    if (who) return [{ playerId: who, action: { type: 'grab' } }];
  }
  if (rng() < 0.01 && on.length) return [{ playerId: on[0], action: { type: 'grab' } }];
  if (g.turn && isConnected(g.turn) && !g.freeUntil && !g.outAt && rng() < 0.75)
    return [{ playerId: g.turn, action: { type: 'draw' } }];
  return [];
});

// Stage 11: the mini games. Everyone says ready; in the arena now and then a player
// turns the stick somewhere (and the shooter fires). Their real bots (lib/bots) see
// only views; this one is for the old evening tests and the screen shots.
const miniSimBot: GameBot = (game, rng, isConnected) => {
  const g = game as RoundState<{ players?: Record<string, { fDone: number }> }>;
  if (g.phase === 'ready')
    return g.playerIds
      .filter((id) => isConnected(id) && !g.ready.includes(id))
      .map((playerId) => ({ playerId, action: { type: 'ready' } }));
  if (g.phase !== 'play' || rng() > 0.2) return [];
  const on = g.playerIds.filter(isConnected);
  if (!on.length) return [];
  const playerId = on[Math.floor(rng() * on.length)];
  const a = rng() * Math.PI * 2;
  const fired = g.world.players?.[playerId]?.fDone;
  return [
    {
      playerId,
      action: {
        type: 'input',
        seq: Math.floor(g.lastStepAt / 10),
        x: Math.cos(a),
        y: Math.sin(a),
        b: rng() < 0.2 ? 1 : 0,
        ...(fired !== undefined ? { f: fired + 1 } : {}),
      },
    },
  ];
};
registerBot('snake', miniSimBot);
registerBot('shooter', miniSimBot);
registerBot('soccer', miniSimBot);
registerBot('brawl', miniSimBot);
registerBot('race', miniSimBot);
registerBot('pong', miniSimBot);
registerBot('capture_flag', miniSimBot);
registerBot('hexfall', miniSimBot);
registerBot('volleyball', miniSimBot);

// עצירה מושלמת: everyone near the target, some never press.
registerBot('perfect_stop', (game, rng, isConnected) => {
  const g = game as StopState;
  if (g.stage !== 'wait') return [];
  const id = g.playerIds.find((p) => !(p in g.presses) && isConnected(p));
  if (!id || rng() < 0.1) return [];
  return [{ playerId: id, action: { type: 'stop', round: g.round, t: null } }];
});

// הכוסות של הקוסם: everyone points at some cup, and some never do.
registerBot('cups', (game, rng, isConnected) => {
  const g = game as CupsState;
  if (g.stage !== 'pick') return [];
  const id = g.playerIds.find((p) => !(p in g.picks) && isConnected(p));
  if (!id || rng() < 0.1) return [];
  const cup = rng() < 0.4 ? follow(g.start, g.moves) : Math.floor(rng() * 5);
  return [{ playerId: id, action: { type: 'pick', round: g.round, cup } }];
});

// סמל כפול: the host picks a deck; someone touches a symbol, not always the right one.
registerBot('double', (game, rng, isConnected) => {
  const g = game as DoubleState;
  if (g.stage === 'setup') return [{ playerId: HOST_ID, action: { type: 'deck', deck: 'short' } }];
  if (g.stage !== 'play' || g.windowEndsAt !== null || g.center === null || rng() < 0.05) return [];
  const free = (g.tiebreak ?? g.playerIds).filter((id) => isConnected(id));
  const id = free[Math.floor(rng() * free.length)];
  if (!id) return [];
  const { order } = DOUBLE_DECKS[g.deck];
  const symbol =
    rng() < 0.1
      ? cardSymbols(order, g.symbols, g.hands[id])[0]
      : shared(order, g.symbols, g.hands[id], g.center);
  const at = Math.max(g.openAt + 500 + rng() * 3000, g.locked[id] ?? 0);
  return [{ playerId: id, action: { type: 'tap', round: g.round, symbol, t: null }, at }];
});

// עיירה: everybody picks somebody at random, killers mostly agree, and most people vote.
registerBot('town', (game, rng, isConnected) => {
  const g = game as TownState;
  if (g.stage === 'setup') {
    const options = townOptions(g.playerIds.length);
    const count = options[Math.floor(rng() * options.length)];
    return [{ playerId: HOST_ID, action: { type: 'deal', count } }];
  }
  if (g.vote) return randomVotes(g.vote, rng, isConnected);
  if (g.stage !== 'night') return [];
  const alive = g.playerIds.filter((id) => !g.out.includes(id));
  const id = alive.find(
    (p) =>
      isConnected(p) &&
      !(p in g.picks) &&
      (!g.killers.includes(p) || !g.suggester || (g.suggester === p) === (g.suggestion === null)),
  );
  if (!id) return [];
  const killer = g.killers.includes(id);
  if (killer && g.suggestion)
    return [
      {
        playerId: id,
        action: { type: 'answer', night: g.night, target: g.suggestion, yes: rng() < 0.7 },
      },
    ];
  const free = alive.filter((p) =>
    killer ? !g.killers.includes(p) : id === g.cop ? p !== g.guarded : p !== id,
  );
  const target = free[Math.floor(rng() * free.length)];
  return [{ playerId: id, action: { type: 'pick', night: g.night, target } }];
});

// זיכרון: the host picks a small board; then random cards, sometimes nobody plays in time.
registerBot('memory', (game, rng, isConnected) => {
  const g = game as MemoryState;
  if (g.stage === 'setup') return [{ playerId: HOST_ID, action: { type: 'board', size: 5 } }];
  if (g.stage !== 'turn' || g.auto || !g.turn || !isConnected(g.turn) || rng() < 0.1) return [];
  const free = g.cards
    .map((_, i) => i)
    .filter((i) => g.cards[i] && !g.owners[i] && !g.open.includes(i));
  const mate = free.find((i) => g.open.length && g.cards[i] === g.cards[g.open[0]]);
  const cell = mate !== undefined && rng() < 0.6 ? mate : free[Math.floor(rng() * free.length)];
  return [{ playerId: g.turn, action: { type: 'pick', cell } }];
});

// The player in turn raises on what looks likely (own dice + a share of the rest),
// or calls "צ'יט!", and now and then "בול!". Sometimes nobody acts.
registerBot('liar', (game, rng, isConnected) => {
  const g = game as LiarState;
  if (g.stage !== 'bidding' || !g.turn || !isConnected(g.turn)) return [];
  const id = g.turn;
  if (g.bid && g.calza && rng() < 0.05) return [{ playerId: id, action: { type: 'calza' } }];
  if (rng() < 0.15) return [];
  const rules = rulesFor(g, id);
  const jokers = !g.palifico;
  const expect = (face: number) =>
    countFor({ me: g.dice[id] }, face, jokers) +
    (liarTotal(g) - g.dice[id].length) / (jokers && face !== 1 ? 3 : 6);
  const options = getValidBids(g.bid, rules).filter((b) => b.count <= expect(b.face) + 0.5);
  if (g.bid && (!options.length || rng() < 0.2))
    return [{ playerId: id, action: { type: 'dudo' } }];
  const pick = options.length ? options[Math.floor(rng() * Math.min(3, options.length))] : null;
  return pick ? [{ playerId: id, action: { type: 'bid', ...pick } }] : [];
});

// יניב: call at 7 or less, slam when it can, else throw the best group and take
// from the stock (or the pile's end card when it is low).
registerBot('yaniv', (game, rng, isConnected) => {
  const g = game as YanivState;
  if (g.stage !== 'turn') return [];
  if (g.slam && isConnected(g.slam.by) && rng() < 0.8)
    return [{ playerId: g.slam.by, action: { type: 'slam' } }];
  const id = g.turn;
  if (!id || !isConnected(id) || rng() < 0.1) return [];
  if (yanivHandValue(g.hands[id]) <= YANIV_CALL_MAX && rng() < 0.7)
    return [{ playerId: id, action: { type: 'yaniv' } }];
  const cards = yanivAutoPlay(g, id);
  const top = g.discard[g.discard.length - 1];
  const low = top && yanivCardValue(top.cards[0]) <= 3 && !cards.includes(top.cards[0]);
  return [{ playerId: id, action: { type: 'play', cards, take: low ? 'first' : 'stock' } }];
});

// מלכה שחורה: the passer offers its rarest card (the queen first); the receiver
// takes #1, sometimes asks for more.
registerBot('queen', (game, rng, isConnected) => {
  const g = game as QueenState;
  if (g.stage === 'offer' && g.from && isConnected(g.from) && rng() < 0.85)
    return [{ playerId: g.from, action: { type: 'offer', card: queenAutoOffer(g) } }];
  if (g.stage === 'take' && g.to && isConnected(g.to) && rng() < 0.85) {
    if (g.offer.length < 3 && rng() < 0.3) return [{ playerId: g.to, action: { type: 'more' } }];
    return [
      { playerId: g.to, action: { type: 'take', pick: 1 + Math.floor(rng() * g.offer.length) } },
    ];
  }
  return [];
});

// צ'יט: plays honestly when it can (else lies), sometimes draws; others call now and then.
registerBot('cheat', (game, rng, isConnected) => {
  const g = game as CheatState;
  if (g.stage !== 'turn' || !g.turn || !isConnected(g.turn) || rng() < 0.1) return [];
  // Stage 10: only the player in turn calls, on the play right before.
  if (g.open && g.open.by !== g.turn && rng() < 0.25)
    return [{ playerId: g.turn, action: { type: 'call' } }];
  if (g.open && g.hands[g.open.by].length === 0)
    return [{ playerId: g.turn, action: { type: 'pass' } }];
  if (g.stock.length && rng() < 0.1) return [{ playerId: g.turn, action: { type: 'draw' } }];
  const m = cheatAutoMove(g, g.turn);
  return [{ playerId: g.turn, action: { type: 'play', ...m } }];
});

// פרזידנט: follows with the lowest group that beats the pile, cuts now and then, else
// passes; in the exchange it asks the panel, sometimes negotiates, and gives its lowest.
registerBot('president', (game, rng, isConnected) => {
  const g = game as PresidentState;
  if (g.stage === 'exchange' && g.swaps) {
    const out: ReturnType<GameBot> = [];
    for (const sw of g.swaps) {
      if (sw.step === 'done' || !isConnected(sw.top) || rng() < 0.3) continue;
      if (sw.step === 'give') {
        out.push({
          playerId: sw.top,
          action: { type: 'give', cards: sortByPower(g.hands[sw.top]).slice(0, sw.need) },
        });
      } else if (sw.mode === 'panel') {
        if (rng() < 0.15) out.push({ playerId: sw.top, action: { type: 'mode', mode: 'veto' } });
        else
          out.push({
            playerId: sw.top,
            action: { type: 'ask', power: 10 + Math.floor(rng() * 7) },
          });
      } else if (sw.offer) {
        out.push({ playerId: sw.top, action: { type: rng() < 0.35 ? 'veto' : 'accept' } });
      } else if (isConnected(sw.bottom)) {
        const pool = g.hands[sw.bottom].filter((c) => !sw.vetoed.includes(c));
        if (pool.length)
          out.push({
            playerId: sw.bottom,
            action: { type: 'offer', card: pool[Math.floor(rng() * pool.length)] },
          });
      }
    }
    return out.slice(0, 1);
  }
  if (g.stage !== 'turn' || !g.turn || !isConnected(g.turn) || rng() < 0.1) return [];
  const id = g.turn;
  if (!g.top) return [{ playerId: id, action: presidentAutoMove(g, id) }];
  const hand = sortByPower(g.hands[id]);
  const n = g.top.cards.length;
  const byPower = new Map<number, string[]>();
  for (const c of hand)
    if (!isCutCard(c)) byPower.set(presPower(c), [...(byPower.get(presPower(c)) ?? []), c]);
  for (const [p, cards] of byPower)
    if (p > g.top.power && cards.length >= n && readPlay(cards.slice(0, n)))
      return [{ playerId: id, action: { type: 'play', cards: cards.slice(0, n) } }];
  const cut = hand.find(isCutCard);
  if (cut && rng() < 0.35) return [{ playerId: id, action: { type: 'play', cards: [cut] } }];
  return [{ playerId: id, action: { type: 'pass' } }];
});

registerBot('crash', (game, rng, isConnected) => {
  const g = game as CrashState;
  if (g.stage === 'betting')
    return Object.entries(g.limits)
      .filter(([id]) => isConnected(id) && !(id in g.bets) && rng() < 0.8)
      .map(([playerId, l]) => ({
        playerId,
        action: {
          type: 'bet',
          amount: l.min + Math.floor(rng() * (l.max - l.min + 1)),
          // Always a target: the simulator jumps between deadlines, so a bot that
          // waits to cash by hand would only ever ride to the crash.
          auto: Math.round((1.1 + rng() * 4) * 100) / 100,
        },
      }));
  if (g.stage === 'flying')
    // Now and then a player grabs early by hand, below the target.
    return Object.keys(g.bets)
      .filter((id) => isConnected(id) && !(id in g.cashed) && rng() < 0.1)
      .map((playerId) => ({ playerId, action: { type: 'cashout' } }));
  return [];
});

// גבוה או נמוך: some chips on a coin flip, and now and then no guess at all.
registerBot('hilo', (game, rng, isConnected) => {
  const g = game as HiloState;
  const ids = g.playerIds.filter((id) => isConnected(id));
  if (g.stage === 'buyin')
    return ids
      .filter((id) => g.limits[id] && !g.seats[id] && !g.skipped.includes(id) && rng() < 0.9)
      .map((playerId) => {
        const { min, max } = g.limits[playerId];
        const amount = min + Math.floor(rng() * (max - min + 1));
        return { playerId, action: rng() < 0.1 ? { type: 'skip' } : { type: 'buy', amount } };
      });
  if (g.stage !== 'guess') return [];
  return ids
    .filter((id) => g.seats[id] && !g.seats[id].out && !g.guesses[id] && rng() < 0.9)
    .map((playerId) => ({
      playerId,
      action: {
        type: 'guess',
        open: g.open,
        dir: rng() < 0.5 ? 'up' : 'down',
        amount: rng() < 0.2 ? 0 : Math.floor(rng() * (g.seats[playerId].chips + 1)),
      },
    }));
});

// כרטיסי גירוד: wanders between the cards, buys what it can, scratches, and leaves.
registerBot('scratch', (game, rng, isConnected, wallets) => {
  const g = game as ScratchState;
  if (g.stage !== 'open') return [];
  const ids = g.playerIds.filter((id) => isConnected(id) && !g.left.includes(id));
  const id = ids[Math.floor(rng() * ids.length)];
  if (!id) return [];
  const say = (action: unknown) => [{ playerId: id, action }];
  const t = g.tickets[id];
  if (t && t.prize === null) {
    const card = cardOf(t.card);
    const free = t.tiles.map((_, i) => i).filter((i) => !t.opened.includes(i));
    const chosen = t.picked.find((i) => !t.opened.includes(i));
    if (!card.choice || chosen !== undefined)
      return say({ type: 'open', no: t.no, i: chosen ?? free[0] });
    if (t.card === 'climb' && t.opened.length && rng() < 0.3)
      return say({ type: 'take', no: t.no });
    const can = free.filter((i) => card.canPick!(t, i));
    return say({ type: 'pick', no: t.no, i: can[Math.floor(rng() * can.length)] });
  }
  const here = SCRATCH_CARDS[g.at[id]];
  if ((g.totals[id]?.cards ?? 0) >= 4 || rng() < 0.05) return say({ type: 'done' });
  if (rng() < 0.4 && (wallets?.[id] ?? 0) >= here.price) return say({ type: 'buy', card: here.id });
  return say({ type: 'move', dir: ['up', 'down', 'left', 'right'][Math.floor(rng() * 4)] });
});

const ROULETTE_BOT_KEYS = [
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
  'dz:1',
  'dz:2',
  'col:3',
  'n:17',
  'n:0',
  'sp:8-11',
  'co:25',
];
registerBot('roulette', (game, rng, isConnected) => {
  const g = game as RouletteState;
  if (g.stage !== 'betting') return [];
  const sum = (b: Record<string, number> | undefined) =>
    Object.values(b ?? {}).reduce((x, y) => x + y, 0);
  const out: Array<{ playerId: string; action: unknown }> = [];
  for (const [id, l] of Object.entries(g.limits)) {
    if (!isConnected(id) || g.done.includes(id)) continue;
    const room = Math.min(l.max, g.wallets[id] ?? 0);
    const now = sum(g.bets[id]);
    const last = sum(g.last[id]);
    if (now === 0 && last >= l.min && last <= room && rng() < 0.3) {
      out.push({ playerId: id, action: { type: 'repeat' } });
      continue;
    }
    const chip = [100, 50, 25, 10].find((c) => now + c <= room && now + c >= l.min);
    if (!chip || rng() < 0.25) {
      out.push({ playerId: id, action: { type: now === 0 && rng() < 0.5 ? 'clear' : 'done' } });
      if (now === 0) out.push({ playerId: id, action: { type: 'done' } });
      continue;
    }
    const key = ROULETTE_BOT_KEYS[Math.floor(rng() * ROULETTE_BOT_KEYS.length)];
    out.push({ playerId: id, action: { type: 'place', key, amount: chip } });
  }
  return out;
});

registerBot('blackjack', (game, rng, isConnected, wallets) => {
  const g = game as BlackjackState;
  const out: Array<{ playerId: string; action: unknown }> = [];
  if (g.stage === 'betting') {
    for (const [id, l] of Object.entries(g.limits)) {
      if (!isConnected(id) || id in g.bets || g.skipped.includes(id)) continue;
      if (rng() < 0.15) out.push({ playerId: id, action: { type: 'skip' } });
      else
        out.push({
          playerId: id,
          action: { type: 'bet', amount: l.min + Math.floor(rng() * (l.max - l.min + 1)) },
        });
    }
  } else if (g.stage === 'playing') {
    for (const [id, seat] of Object.entries(g.seats)) {
      const h = seat.hands[seat.active];
      if (!isConnected(id) || !h || h.done || rng() < 0.1) continue; // some time out
      const m = legalMoves(h, seat.hands.length, h.split, wallets?.[id] ?? 0);
      const t = handTotal(h.cards).total;
      const type =
        m.split && rng() < 0.5
          ? 'split'
          : m.double && t >= 9 && t <= 11
            ? 'double'
            : m.hit && t < 17
              ? 'hit'
              : 'stand';
      out.push({ playerId: id, action: { type } });
      break; // one action per step: the next one sees the new cards
    }
  }
  return out;
});

registerBot('poker', (game, rng, isConnected) => {
  const move = pokerBotMove(game as PokerState, rng);
  return move && isConnected(move.playerId) ? [move] : [];
});

export interface Script {
  /** Evening config; default offers only the dummy ranked game (the stage 2 tests). */
  config?: Partial<EveningConfig>;
  /** Bet for a player at the start of betting: a number (clamped to the limits), 'max', or null (no bet). */
  bet?: (id: string, s: EveningState) => number | 'max' | null;
  /** Vote for the next game, or null (no vote). Default: a random enabled game. */
  vote?: (id: string, s: EveningState) => GameId | null;
  /** Buy-in for a pure game (clamped to the limits), or null (do not lock). Default: random. */
  buyIn?: (id: string, s: EveningState) => number | null;
  /** Final points of a player in the dummy ranked game. Default: random. */
  points?: (id: string) => number;
  connected?: (id: string, s: EveningState) => boolean;
  /** Hook after each step (e.g. late joins). */
  onStep?: (s: EveningState, now: number) => EveningState;
  /** Round-trip the state through JSON after every step, like a TV refresh. */
  refreshEveryStep?: boolean;
  /** Keep every step in `history` (default true). Long runs turn it off to save memory. */
  keepHistory?: boolean;
}

export interface Run {
  final: EveningState;
  history: EveningState[];
}

/** Plays a whole evening the way the host does, asserting balance at every step. */
export function playEvening(
  players: string[],
  games: number,
  seed: number,
  script: Script = {},
): Run {
  const rng = seeded(seed);
  const actRng = seeded(seed * 7 + 1);
  const isConnected = (id: string) => script.connected?.(id, s) ?? true;
  let now = T0;
  let s = startEvening(createEvening(), players, now, rng, {
    gamePool: ['dummy'],
    ...script.config,
    totalGames: games,
  });
  const history: EveningState[] = [];
  const handled = new Set<string>();

  const check = () => {
    const balance = checkBalance(s.economy);
    if (!balance.ok)
      throw new Error(`unbalanced: expected ${balance.expected}, found ${balance.actual}`);
    if (script.keepHistory !== false) history.push(s);
    if (script.onStep) s = script.onStep(s, now);
    if (script.refreshEveryStep) s = refresh(s);
  };

  for (let step = 0; step < 20000 && s.phase !== 'finished'; step++) {
    // --- phone actions for the current phase (once per phase/flip) ---------------
    const key = `${s.gameNumber}:${s.phase}`;
    if (!handled.has(key)) {
      handled.add(key);
      if (s.phase === 'choosing' && s.choice && !s.choice.picked && s.config.chooser === 'host') {
        // Stage 4: the host picks (the script's `vote` of the first player, or random).
        const enabled = enabledGames(s.choice);
        const want = script.vote
          ? script.vote(s.playerIds[0], s)
          : enabled[Math.floor(actRng() * enabled.length)];
        if (want && enabled.includes(want)) {
          s = hostPickGame(s, want, now);
          check();
          // Stage 7.5: the host reads the rules out, then presses "start the game".
          if (s.choice?.rules) {
            s = hostStartGame(s, now, rng);
            check();
          }
        }
      } else if (s.phase === 'choosing' && s.choice && !s.choice.picked) {
        for (const id of s.playerIds) {
          if (!isConnected(id) || s.phase !== 'choosing' || s.choice?.picked) continue;
          const enabled = enabledGames(s.choice!);
          const want = script.vote
            ? script.vote(id, s)
            : enabled[Math.floor(actRng() * enabled.length)];
          if (!want || !enabled.includes(want)) continue;
          s = voteGame(s, id, want, now, rng, isConnected);
          check();
        }
      } else if (s.phase === 'betting') {
        for (const id of s.playerIds) {
          if (s.phase !== 'betting' || !s.round) break; // a step hook may end betting
          if (!isConnected(id) || id in s.round.locked) continue;
          const want = script.bet ? script.bet(id, s) : Math.round(actRng() * 300);
          if (want === null) continue;
          const w = toWalletState(s, id);
          const amount = want === 'max' ? w.maxBet : Math.min(w.maxBet, Math.max(w.minBet, want));
          s = placeBet(s, id, amount, true, now, isConnected);
          check();
        }
      } else if (s.phase === 'buyin' && s.table) {
        for (const id of [...s.table.seated]) {
          if (!isConnected(id) || s.phase !== 'buyin' || id in s.table!.confirmed) continue;
          const t = s.table!;
          const want = script.buyIn
            ? script.buyIn(id, s)
            : t.min[id] + Math.round(actRng() * (t.max[id] - t.min[id]));
          if (want === null) continue;
          s = setBuyIn(
            s,
            id,
            Math.min(t.max[id], Math.max(t.min[id], want)),
            true,
            now,
            rng,
            isConnected,
          );
          check();
        }
      } else if (s.phase === 'playing' && s.game?.kind === 'dummy' && script.points) {
        const scores = Object.fromEntries(s.playerIds.map((id) => [id, script.points!(id)]));
        s = { ...s, game: { ...s.game, scores, fixed: true } as typeof s.game };
      } else if (s.phase === 'wheel' && s.wheel.current?.status === 'waiting') {
        s = spinWheel(s, s.wheel.current.playerId, now, rng, actRng());
        check();
      }
    }

    // --- other games: their bot acts as many times as the game asks ----------------
    if (s.phase === 'playing' && s.game && BOTS[s.game.kind]) {
      let acted = false;
      // A batch is planned for one moment of the game: once its stage or round moves
      // (e.g. everyone said "done" and the wheel spins), the rest is stale.
      const moment = (g: unknown) => {
        const x = g as { stage?: unknown; round?: unknown; hand?: unknown } | null;
        return `${x?.stage}:${x?.round}:${x?.hand}`;
      };
      const at = moment(s.game);
      const out = s.benched?.length;
      for (const { playerId, action, at: when } of BOTS[s.game.kind](
        s.game,
        actRng,
        isConnected,
        stakeWallets(s.tables ?? undefined) ?? s.economy.wallets,
      )) {
        if (s.phase !== 'playing' || moment(s.game) !== at || s.benched?.length !== out) break;
        now = Math.max(now, when ?? now);
        s = gameAction(s, playerId, action, now, rng, isConnected);
        acted = true;
        check();
      }
      if (acted) continue;
    }

    // --- time passes to the next deadline -----------------------------------------
    now = Math.max(now, nextDeadline(s) ?? now);
    s = tick(s, now, { rng, isConnected });
    check();
  }
  if (s.phase !== 'finished') throw new Error(`evening stuck in ${s.phase}`);
  return { final: s, history };
}

export const totalChips = (s: EveningState) =>
  Object.values(s.economy.wallets).reduce((a, b) => a + b, 0);
export const injected = (s: EveningState) =>
  s.economy.ledger.filter((e) => e.type === 'wheel_injection').reduce((a, e) => a + e.amount, 0);
export const granted = (s: EveningState) =>
  s.economy.ledger.filter((e) => e.type === 'grant').reduce((a, e) => a + e.amount, 0);
