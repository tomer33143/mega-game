import {
  IMPOSTOR_ASLEEP_TURN_SECONDS,
  IMPOSTOR_COUNTDOWN_SECONDS,
  IMPOSTOR_COUNT_LIMITS,
  IMPOSTOR_DRAW_OFFER_SECONDS,
  IMPOSTOR_LOOK_SECONDS,
  gameMinutes,
  potPerPlayer,
  IMPOSTOR_REVEAL_SECONDS,
  IMPOSTOR_REVEAL_STEPS_SECONDS,
  IMPOSTOR_ROUND_END_SECONDS,
  IMPOSTOR_SKIPS_TO_DRAW,
  IMPOSTOR_SKIP_SECONDS,
  IMPOSTOR_TURN_SECONDS,
  IMPOSTOR_WORD_MAX_CHARS,
  IMPOSTOR_WORD_ROUNDS,
  IMPOSTOR_WORD_SHARE,
  IMPOSTOR_WORD_SHOW_SECONDS,
} from '@/lib/economy/config';
import type {
  DetectiveSide,
  PrivateImpostorState,
  PublicImpostorState,
} from '@/lib/protocol/impostor';
import type { Rng } from '@/lib/random';
import { drawRoles, isOwnSecret, turnOrder } from '../roles/secret';
import {
  HOST_ID,
  moreRounds,
  overMs,
  publicMatch,
  RolesError,
  Rounds,
  roundsOutcome,
  roundsPicked,
  sec,
  sideOutcome,
} from '../roles/stage';
import {
  castVote,
  countVote,
  detectiveStats,
  leaveVote,
  openVote,
  Vote,
  voteClosed,
  voteProblem,
  VoteRecord,
} from '../roles/vote';
import { drop, without } from '../leave';
import type { GameModule, Stoppable } from '../types';
import { drawUnused, WORDS } from './bank';

/**
 * Stage 13, "אימפוסטר מילה". Everyone gets the same word, except 1–3 impostors who only
 * get a hint. Say a word in turn, vote someone out: a citizen out loses the game at
 * once, the last impostor out wins it. The screen runs the ceremony and keeps the
 * secrets; it never judges a word.
 *
 *   setup → [dealing → turn → voting → runoff? → reveal | skip → turn … → over] × rounds
 *
 * `round` is a round of words inside one deal; `match` counts the deals (a new word and
 * new impostors), as many as the host picked.
 */
export interface ImpostorState extends Stoppable, Rounds {
  kind: 'impostor';
  stage: PublicImpostorState['stage'];
  playerIds: string[];
  word: string;
  hint: string;
  topic: string;
  impostors: string[];
  dealt: boolean;
  seen: string[];
  round: number;
  /** Rounds of words since the last vote. */
  roundsSinceVote: number;
  order: string[];
  index: number;
  turnAt: number;
  endsAt: number | null;
  said: Record<string, Array<string | null>>;
  out: string[];
  vote: Vote | null;
  /** The vote that just closed, during `reveal` and `skip`. */
  closed: { ballots: Record<string, string>; out: string | null; at: number; step: number } | null;
  votes: VoteRecord[];
  skips: number;
  winner: DetectiveSide | null;
  done: boolean;
}

/** How many impostors may be picked for this many players: 1, up to 2, or up to 3. */
export function impostorOptions(players: number): number[] {
  const max = IMPOSTOR_COUNT_LIMITS.reduce((m, l) => (players >= l.players ? l.max : m), 1);
  return Array.from({ length: max }, (_, i) => i + 1);
}

const alive = (s: ImpostorState) => s.playerIds.filter((id) => !s.out.includes(id));
const impostorsLeft = (s: ImpostorState) => s.impostors.filter((id) => !s.out.includes(id));
const speaker = (s: ImpostorState): string | null => s.order[s.index] ?? null;

function deal(s: ImpostorState, count: number, now: number, rng: Rng): ImpostorState {
  return {
    ...s,
    stage: 'dealing',
    impostors: drawRoles(s.playerIds, count, rng),
    dealt: false,
    seen: [],
    endsAt: now + sec(IMPOSTOR_COUNTDOWN_SECONDS),
  };
}

function newRound(s: ImpostorState, now: number, rng: Rng): ImpostorState {
  const round = s.round + 1;
  return {
    ...s,
    stage: 'turn',
    round,
    order: turnOrder(alive(s), rng, round === 1 ? s.impostors : []),
    index: 0,
    turnAt: now,
    endsAt: now + sec(IMPOSTOR_TURN_SECONDS),
    vote: null,
    closed: null,
  };
}

/** Writes the speaker's word (null = nothing) and passes the turn. */
function sayWord(s: ImpostorState, word: string | null, now: number): ImpostorState {
  const id = speaker(s)!;
  const words = [...(s.said[id] ?? [])];
  // Rounds are columns: someone who joined a round late would leave a hole.
  while (words.length < s.round - 1) words.push(null);
  const index = s.index + 1;
  const last = index >= s.order.length;
  const turnAt = now + sec(IMPOSTOR_WORD_SHOW_SECONDS);
  return {
    ...s,
    said: { ...s.said, [id]: [...words, word] },
    index,
    turnAt,
    endsAt: last ? now + sec(IMPOSTOR_ROUND_END_SECONDS) : turnAt + sec(IMPOSTOR_TURN_SECONDS),
  };
}

const finish = (s: ImpostorState, winner: DetectiveSide | null, now: number): ImpostorState => ({
  ...s,
  stage: 'over',
  winner,
  vote: null,
  results: [
    ...(s.results ?? []),
    {
      winner,
      impostors: s.impostors,
      stats: detectiveStats(s.playerIds, s.impostors, s.out, s.votes),
    },
  ],
  endsAt: now + overMs(s),
});

/** A new word, before anyone is dealt a card. */
function blank(playerIds: string[], rounds: Rounds, now: number, rng: Rng): ImpostorState {
  const { word, hint, topic } = drawUnused(WORDS, rng);
  return {
    ...rounds,
    kind: 'impostor',
    stage: 'setup',
    playerIds: [...playerIds],
    word,
    hint,
    topic,
    impostors: [],
    dealt: false,
    seen: [],
    round: 0,
    roundsSinceVote: 0,
    order: [],
    index: 0,
    turnAt: now,
    endsAt: null,
    said: {},
    out: [],
    vote: null,
    closed: null,
    votes: [],
    skips: 0,
    winner: null,
    done: false,
  };
}

/** The next deal: another word, other impostors, as many of them as before. */
const nextMatch = (s: ImpostorState, now: number, rng: Rng): ImpostorState =>
  deal(
    blank(
      s.playerIds,
      { rounds: s.rounds, match: (s.match ?? 1) + 1, results: s.results },
      now,
      rng,
    ),
    Math.min(s.impostors.length, impostorOptions(s.playerIds.length).length),
    now,
    rng,
  );

/** The same round again with another word: this one can not go on without who left. */
const dealAgain = (s: ImpostorState, count: number, now: number, rng: Rng): ImpostorState =>
  deal(
    blank(s.playerIds, { rounds: s.rounds, match: s.match, results: s.results }, now, rng),
    Math.min(count, impostorOptions(s.playerIds.length).length),
    now,
    rng,
  );

function closeVote(s: ImpostorState, now: number): ImpostorState {
  const vote = s.vote!;
  const result = countVote(vote);
  if (result.kind === 'tie' && !vote.runoff) {
    const votes = [...s.votes, { ballots: vote.ballots, out: null }];
    return { ...s, votes, stage: 'runoff', vote: openVote(vote.voters, result.ids, true) };
  }
  const out = result.kind === 'out' ? result.id : null;
  const next: ImpostorState = {
    ...s,
    vote: null,
    votes: [...s.votes, { ballots: vote.ballots, out }],
    closed: { ballots: vote.ballots, out, at: now, step: 0 },
  };
  if (out)
    return {
      ...next,
      stage: 'reveal',
      skips: 0,
      endsAt: now + sec(IMPOSTOR_REVEAL_STEPS_SECONDS[0]),
    };
  const skips = s.skips + 1;
  const offer = skips >= IMPOSTOR_SKIPS_TO_DRAW;
  return {
    ...next,
    stage: 'skip',
    skips,
    endsAt: now + sec(offer ? IMPOSTOR_DRAW_OFFER_SECONDS : IMPOSTOR_SKIP_SECONDS),
  };
}

/** The reveal is over: the game ends, or another round of words. */
function afterReveal(s: ImpostorState, now: number, rng: Rng): ImpostorState {
  if (s.closed?.out && !s.impostors.includes(s.closed.out)) return finish(s, 'impostors', now);
  if (impostorsLeft(s).length === 0) return finish(s, 'citizens', now);
  return s.stopAfterRound ? finish(s, null, now) : newRound(s, now, rng);
}

/**
 * Taken out by the host. Before the first word, or without impostors or enough people to
 * vote, everyone gets a new word; else the same round goes on.
 */
function leaveImpostor(s: ImpostorState, id: string, now: number, rng: Rng): ImpostorState {
  if (s.done || !s.playerIds.includes(id) || (s.stage === 'over' && !moreRounds(s))) return s;
  const playerIds = drop(s.playerIds, id);
  if (playerIds.length < 3) return { ...s, playerIds, done: true };
  if (s.stage === 'setup' || s.stage === 'over') return { ...s, playerIds };
  // They were just voted out: what it means is known, no need to wait for the ceremony.
  if (s.stage === 'reveal' && s.closed?.out === id) {
    const next = afterReveal({ ...s, out: [...drop(s.out, id), id] }, now, rng);
    return next.stage === 'over' ? { ...next, playerIds } : leaveImpostor(next, id, now, rng);
  }
  const st: ImpostorState = {
    ...s,
    playerIds,
    impostors: drop(s.impostors, id),
    out: drop(s.out, id),
    said: without(s.said, id),
    vote: s.vote && leaveVote(s.vote, id),
  };
  if (s.stage === 'dealing' || !impostorsLeft(st).length || alive(st).length < 3)
    return dealAgain(st, s.impostors.length, now, rng);
  if (st.stage === 'runoff' && st.vote!.candidates.length < 2)
    return st.stopAfterRound ? finish(st, null, now) : newRound(st, now, rng);
  const at = s.order.indexOf(id);
  if (at < 0) return st;
  const order = drop(s.order, id);
  const index = at < s.index ? s.index - 1 : s.index;
  if (s.stage !== 'turn' || at !== s.index) return { ...st, order, index };
  const wait = index >= order.length ? IMPOSTOR_ROUND_END_SECONDS : IMPOSTOR_TURN_SECONDS;
  return { ...st, order, index, turnAt: now, endsAt: now + sec(wait) };
}

export const impostorModule: GameModule<ImpostorState, PublicImpostorState, PrivateImpostorState> =
  {
    id: 'impostor',
    kind: 'prize',
    minPlayers: 4,
    maxPlayers: 12,

    start: ({ playerIds, now, rng }) =>
      blank(playerIds, { rounds: 1, match: 1, results: [] }, now, rng),

    onAction(s, playerId, action, { now, rng, isConnected }) {
      const a = (action ?? {}) as { type?: string; [k: string]: unknown };
      if (playerId === HOST_ID) {
        if (a.type === 'deal' && s.stage === 'setup') {
          if (!impostorOptions(s.playerIds.length).includes(a.count as number))
            throw new RolesError('BAD_COUNT');
          return deal({ ...s, rounds: roundsPicked(a.rounds) }, a.count as number, now, rng);
        }
        if (a.type === 'next' && s.stage === 'over' && moreRounds(s)) return nextMatch(s, now, rng);
        if (s.stage === 'skip' && s.skips >= IMPOSTOR_SKIPS_TO_DRAW) {
          if (a.type === 'draw') return finish(s, null, now);
          if (a.type === 'continue') return afterReveal(s, now, rng);
        }
        throw new RolesError('BAD_ACTION');
      }
      if (!s.playerIds.includes(playerId)) throw new RolesError('NOT_PLAYING');

      if (a.type === 'seen') {
        if (s.stage !== 'dealing' || !s.dealt) throw new RolesError('WRONG_STAGE');
        return s.seen.includes(playerId) ? s : { ...s, seen: [...s.seen, playerId] };
      }
      if (a.type === 'word') {
        if (s.stage !== 'turn') throw new RolesError('WRONG_STAGE');
        if (speaker(s) !== playerId) throw new RolesError('NOT_YOUR_TURN');
        const word = typeof a.word === 'string' ? a.word.trim() : '';
        if (!word || /\s/.test(word) || word.length > IMPOSTOR_WORD_MAX_CHARS)
          throw new RolesError('BAD_WORD');
        if (isOwnSecret(word, s.impostors.includes(playerId) ? s.hint : s.word))
          throw new RolesError('OWN_SECRET');
        return sayWord(s, word, now);
      }
      if (a.type === 'vote') {
        if (!s.vote) throw new RolesError('WRONG_STAGE');
        const problem = voteProblem(s.vote, playerId, a.target);
        if (problem) throw new RolesError(problem);
        const next = { ...s, vote: castVote(s.vote, playerId, a.target as string) };
        return voteClosed(next.vote, isConnected) ? closeVote(next, now) : next;
      }
      throw new RolesError('BAD_ACTION');
    },

    onTick(s, { now, rng, isConnected }) {
      const due = s.endsAt !== null && now >= s.endsAt;
      switch (s.stage) {
        case 'dealing':
          if (!s.dealt)
            return due ? { ...s, dealt: true, endsAt: now + sec(IMPOSTOR_LOOK_SECONDS) } : s;
          return due || s.playerIds.every((id) => s.seen.includes(id) || !isConnected(id))
            ? newRound(s, now, rng)
            : s;
        case 'turn': {
          const id = speaker(s);
          if (id === null) {
            if (!due) return s;
            const roundsSinceVote = s.roundsSinceVote + 1;
            if (roundsSinceVote < IMPOSTOR_WORD_ROUNDS)
              return newRound({ ...s, roundsSinceVote }, now, rng);
            return {
              ...s,
              stage: 'voting',
              roundsSinceVote: 0,
              vote: openVote(alive(s)),
              endsAt: null,
            };
          }
          const asleep = !isConnected(id) && now >= s.turnAt + sec(IMPOSTOR_ASLEEP_TURN_SECONDS);
          return due || asleep ? sayWord(s, null, now) : s;
        }
        case 'voting':
        case 'runoff':
          return voteClosed(s.vote!, isConnected) ? closeVote(s, now) : s;
        case 'reveal': {
          if (!due) return s;
          const c = s.closed!;
          if (c.step >= IMPOSTOR_REVEAL_STEPS_SECONDS.length) return afterReveal(s, now, rng);
          const step = c.step + 1;
          const next = IMPOSTOR_REVEAL_STEPS_SECONDS[step] ?? IMPOSTOR_REVEAL_SECONDS;
          return {
            ...s,
            // The row is struck out together with the name.
            out: step === 1 ? [...s.out, c.out!] : s.out,
            closed: { ...c, step },
            endsAt: c.at + sec(next),
          };
        }
        case 'skip':
          return due ? afterReveal(s, now, rng) : s;
        case 'over':
          if (!due || s.done) return s;
          return moreRounds(s) ? nextMatch(s, now, rng) : { ...s, done: true };
        default:
          return s;
      }
    },

    isDone: (s) => s.done,

    outcome: (s) =>
      (s.rounds ?? 1) > 1
        ? roundsOutcome({
            playerIds: s.playerIds,
            rounds: s.rounds!,
            results: s.results ?? [],
            prizePerPlayer: potPerPlayer(gameMinutes('impostor')),
            impostorShare: IMPOSTOR_WORD_SHARE,
          })
        : sideOutcome({
            playerIds: s.playerIds,
            impostors: s.impostors,
            winner: s.winner,
            prizePerPlayer: potPerPlayer(gameMinutes('impostor')),
            impostorShare: IMPOSTOR_WORD_SHARE,
            stats: detectiveStats(s.playerIds, s.impostors, s.out, s.votes),
          }),

    nextDeadline: (s) => (s.done ? null : s.endsAt),

    publicView(s, now) {
      const flipped = s.closed !== null && s.closed.out !== null && s.closed.step >= 2;
      const outImpostor = flipped && s.impostors.includes(s.closed!.out!);
      // How many are left is known only from cards that already turned over.
      const faceDown = s.closed?.step === 1 ? s.closed.out : null;
      const knownOut = s.out.filter((id) => id !== faceDown);
      return {
        stage: s.stage,
        now,
        match: publicMatch(s),
        playerIds: s.playerIds,
        options: impostorOptions(s.playerIds.length),
        total: s.stage === 'setup' ? null : s.impostors.length,
        left: knownOut.length ? s.impostors.filter((id) => !knownOut.includes(id)).length : null,
        dealt: s.dealt,
        seenCount: s.seen.length,
        round: s.round,
        order: s.order,
        index: s.index,
        turnAt: s.turnAt,
        endsAt: s.endsAt,
        said: s.said,
        out: s.out,
        vote: s.vote && {
          candidates: s.vote.candidates,
          voters: s.vote.voters,
          voted: s.vote.voters.filter((id) => id in s.vote!.ballots),
          runoff: s.vote.runoff,
        },
        reveal:
          s.closed && (s.stage === 'reveal' || s.stage === 'skip')
            ? {
                ballots: s.closed.ballots,
                out: s.closed.step >= 1 ? s.closed.out : null,
                step: s.closed.step,
                wasImpostor: flipped ? outImpostor : null,
                word: flipped && !outImpostor ? s.word : null,
              }
            : null,
        drawOffer: s.stage === 'skip' && s.skips >= IMPOSTOR_SKIPS_TO_DRAW,
        result:
          s.stage === 'over'
            ? {
                winner: s.winner,
                impostors: s.impostors,
                word: s.word,
                hint: s.hint,
                topic: s.topic,
              }
            : null,
        stopAfterRound: !!s.stopAfterRound,
      };
    },

    privateView(s, playerId) {
      if (!s.playerIds.includes(playerId)) return null;
      return {
        card: !s.dealt
          ? null
          : s.impostors.includes(playerId)
            ? { role: 'impostor', hint: s.hint }
            : { role: 'citizen', word: s.word },
        myVote: s.vote?.ballots[playerId] ?? null,
      };
    },

    leave: (s, id, { now, rng }) => leaveImpostor(s, id, now, rng),

    requestStop(s) {
      // Nothing was said yet (rounds already played count), or everything is over: leave now.
      // Else after this vote.
      if (s.stage === 'setup' || s.stage === 'dealing' || s.stage === 'over')
        return { ...s, done: true };
      return { ...s, stopAfterRound: true };
    },
  };
