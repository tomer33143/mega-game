import {
  IMPOSTOR_COUNTDOWN_SECONDS,
  gameMinutes,
  potPerPlayer,
  IMPOSTOR_QUESTIONS_SHARE,
  QUESTIONS_ANSWER_MAX_CHARS,
  QUESTIONS_REVEAL_SECONDS,
  QUESTIONS_REVEAL_STEPS_SECONDS,
  QUESTIONS_TALK_SECONDS,
} from '@/lib/economy/config';
import type {
  DetectiveSide,
  PrivateQuestionsState,
  PublicQuestionsState,
} from '@/lib/protocol/impostor';
import type { Rng } from '@/lib/random';
import { drawRoles } from '../roles/secret';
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
import { AnswerKind, drawUnused, QuestionPair, QUESTIONS } from './bank';

/**
 * Stage 13, "אימפוסטר שאלות". Everyone answers the same question except one, who does not
 * know it: nothing on that phone may say so. All answers land on the TV together with
 * everyone's question, and now the odd one out understands. Half a minute of talking, one
 * vote. The odd one out → the citizens win. Then the next round, if the host picked more.
 *
 *   setup → [countdown → answering → talk → voting → runoff? → reveal → over] × rounds
 */
export interface QuestionsState extends Stoppable, Rounds {
  kind: 'impostor_questions';
  stage: PublicQuestionsState['stage'];
  playerIds: string[];
  pair: QuestionPair;
  impostor: string;
  answers: Record<string, string>;
  endsAt: number | null;
  vote: Vote | null;
  closed: { ballots: Record<string, string>; out: string | null; at: number; step: number } | null;
  votes: VoteRecord[];
  winner: DetectiveSide | null;
  done: boolean;
}

/** The answer as it is kept (a string), or null when it does not fit the question's kind. */
export function cleanAnswer(kind: AnswerKind, raw: unknown, playerIds: string[]): string | null {
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  switch (kind) {
    case 'number':
      return /^\d{1,9}$/.test(text) ? String(Number(text)) : null;
    case 'scale':
      return /^([1-9]|10)$/.test(text) ? text : null;
    case 'person':
      return playerIds.includes(text) ? text : null;
    default:
      return text && text.length <= QUESTIONS_ANSWER_MAX_CHARS ? text.replace(/\s+/g, ' ') : null;
  }
}

const startTalk = (s: QuestionsState, now: number): QuestionsState => ({
  ...s,
  stage: 'talk',
  endsAt: now + sec(QUESTIONS_TALK_SECONDS),
});

const startVote = (s: QuestionsState): QuestionsState => ({
  ...s,
  stage: 'voting',
  vote: openVote(s.playerIds),
  endsAt: null,
});

/** A new question and a new odd one out. */
const newRound = (
  playerIds: string[],
  match: number,
  rounds: Rounds,
  now: number,
  rng: Rng,
): QuestionsState => ({
  ...rounds,
  match,
  kind: 'impostor_questions',
  stage: 'countdown',
  playerIds: [...playerIds],
  pair: drawUnused(QUESTIONS, rng),
  impostor: drawRoles(playerIds, 1, rng)[0],
  answers: {},
  endsAt: now + sec(IMPOSTOR_COUNTDOWN_SECONDS),
  vote: null,
  closed: null,
  votes: [],
  winner: null,
  done: false,
});

const nextRound = (s: QuestionsState, now: number, rng: Rng) =>
  newRound(s.playerIds, (s.match ?? 1) + 1, { rounds: s.rounds, results: s.results }, now, rng);

const statsOf = (s: QuestionsState) =>
  detectiveStats(s.playerIds, [s.impostor], s.closed?.out ? [s.closed.out] : [], s.votes);
const resultOf = (s: QuestionsState) => ({
  winner: s.winner,
  impostors: [s.impostor],
  stats: statsOf(s),
});

function closeVote(s: QuestionsState, now: number): QuestionsState {
  const vote = s.vote!;
  const result = countVote(vote);
  if (result.kind === 'tie' && !vote.runoff) {
    const votes = [...s.votes, { ballots: vote.ballots, out: null }];
    return { ...s, votes, stage: 'runoff', vote: openVote(vote.voters, result.ids, true) };
  }
  const out = result.kind === 'out' ? result.id : null;
  return {
    ...s,
    vote: null,
    votes: [...s.votes, { ballots: vote.ballots, out }],
    stage: 'reveal',
    closed: { ballots: vote.ballots, out, at: now, step: 0 },
    // Tied twice: the one vote was wasted, so the odd one out wins.
    winner: out === s.impostor ? 'citizens' : 'impostors',
    endsAt: now + sec(QUESTIONS_REVEAL_STEPS_SECONDS[0]),
  };
}

export const impostorQuestionsModule: GameModule<
  QuestionsState,
  PublicQuestionsState,
  PrivateQuestionsState
> = {
  id: 'impostor_questions',
  kind: 'prize',
  minPlayers: 4,
  maxPlayers: 12,

  start: ({ playerIds, now, rng }) => ({
    ...newRound(playerIds, 1, { rounds: 1, results: [] }, now, rng),
    stage: 'setup',
    endsAt: null,
  }),

  onAction(s, playerId, action, { now, rng, isConnected }) {
    const a = (action ?? {}) as { type?: string; [k: string]: unknown };
    if (playerId === HOST_ID) {
      if (a.type === 'deal' && s.stage === 'setup')
        return {
          ...s,
          rounds: roundsPicked(a.rounds),
          stage: 'countdown',
          endsAt: now + sec(IMPOSTOR_COUNTDOWN_SECONDS),
        };
      // Enough talking, or on to the next round.
      if (a.type === 'next' && s.stage === 'talk') return startVote(s);
      if (a.type === 'next' && s.stage === 'over' && moreRounds(s)) return nextRound(s, now, rng);
      throw new RolesError('BAD_ACTION');
    }
    if (!s.playerIds.includes(playerId)) throw new RolesError('NOT_PLAYING');
    if (a.type === 'answer') {
      if (s.stage !== 'answering') throw new RolesError('WRONG_STAGE');
      const value = cleanAnswer(s.pair.answerKind, a.value, s.playerIds);
      if (value === null) throw new RolesError('BAD_ANSWER');
      const next = { ...s, answers: { ...s.answers, [playerId]: value } };
      return allAnswered(next, isConnected) ? startTalk(next, now) : next;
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
      case 'countdown':
        return due ? { ...s, stage: 'answering', endsAt: null } : s;
      case 'answering':
        return allAnswered(s, isConnected) ? startTalk(s, now) : s;
      case 'talk':
        return due ? startVote(s) : s;
      case 'voting':
      case 'runoff':
        return voteClosed(s.vote!, isConnected) ? closeVote(s, now) : s;
      case 'reveal': {
        if (!due) return s;
        const c = s.closed!;
        if (c.step >= QUESTIONS_REVEAL_STEPS_SECONDS.length)
          return {
            ...s,
            stage: 'over',
            results: [...(s.results ?? []), resultOf(s)],
            endsAt: now + overMs(s),
          };
        const step = c.step + 1;
        const next = QUESTIONS_REVEAL_STEPS_SECONDS[step] ?? QUESTIONS_REVEAL_SECONDS;
        return { ...s, closed: { ...c, step }, endsAt: c.at + sec(next) };
      }
      case 'over':
        if (!due || s.done) return s;
        return moreRounds(s) ? nextRound(s, now, rng) : { ...s, done: true };
      case 'setup':
        return s;
      default:
        // A backup from before the talk stage (every player explaining in turn).
        return startTalk(s, now);
    }
  },

  isDone: (s) => s.done,

  outcome: (s) => {
    if ((s.rounds ?? 1) > 1)
      return roundsOutcome({
        playerIds: s.playerIds,
        rounds: s.rounds!,
        // Ended during a reveal: that round was decided too.
        results: [...(s.results ?? []), ...(s.stage === 'reveal' ? [resultOf(s)] : [])],
        prizePerPlayer: potPerPlayer(gameMinutes('impostor_questions')),
        impostorShare: IMPOSTOR_QUESTIONS_SHARE,
      });
    return sideOutcome({
      playerIds: s.playerIds,
      impostors: [s.impostor],
      winner: s.winner,
      prizePerPlayer: potPerPlayer(gameMinutes('impostor_questions')),
      impostorShare: IMPOSTOR_QUESTIONS_SHARE,
      stats: statsOf(s),
    });
  },

  nextDeadline: (s) => (s.done ? null : s.endsAt),

  publicView(s, now) {
    const shown = !['setup', 'countdown', 'answering'].includes(s.stage);
    const c = s.closed;
    return {
      stage: s.stage,
      now,
      match: publicMatch(s),
      playerIds: s.playerIds,
      answerKind: s.pair.answerKind,
      answered: s.playerIds.filter((id) => id in s.answers),
      main: shown ? s.pair.main : null,
      answers: shown
        ? Object.fromEntries(s.playerIds.map((id) => [id, s.answers[id] ?? null]))
        : null,
      endsAt: s.endsAt,
      vote: s.vote && {
        candidates: s.vote.candidates,
        voters: s.vote.voters,
        voted: s.vote.voters.filter((id) => id in s.vote!.ballots),
        runoff: s.vote.runoff,
      },
      reveal: c && {
        ballots: c.ballots,
        out: c.step >= 1 ? c.out : null,
        step: c.step,
        other: c.step >= 2 ? s.pair.impostor : null,
        impostor: c.step >= 2 ? s.impostor : null,
      },
      winner: c && c.step >= 2 ? s.winner : null,
      stopAfterRound: !!s.stopAfterRound,
    };
  },

  privateView(s, playerId) {
    if (!s.playerIds.includes(playerId)) return null;
    return {
      question:
        s.stage === 'setup' || s.stage === 'countdown'
          ? null
          : playerId === s.impostor
            ? s.pair.impostor
            : s.pair.main,
      answerKind: s.pair.answerKind,
      myAnswer: s.answers[playerId] ?? null,
      myVote: s.vote?.ballots[playerId] ?? null,
    };
  },

  /** The odd one out left: the same round starts again with another question. */
  leave(s, id, { now, rng }) {
    if (s.done || !s.playerIds.includes(id) || (s.stage === 'over' && !moreRounds(s))) return s;
    const playerIds = drop(s.playerIds, id);
    if (playerIds.length < 3) return { ...s, playerIds, done: true };
    if (s.stage === 'over') return { ...s, playerIds };
    if (s.impostor === id) {
      // Already found out (or not): that round counts.
      if (s.stage === 'reveal')
        return {
          ...s,
          playerIds,
          stage: 'over',
          results: [...(s.results ?? []), resultOf(s)],
          endsAt: now + overMs(s),
        };
      const rounds = { rounds: s.rounds, results: s.results };
      const again = newRound(playerIds, s.match ?? 1, rounds, now, rng);
      return s.stage === 'setup' ? { ...again, stage: 'setup', endsAt: null } : again;
    }
    const st: QuestionsState = {
      ...s,
      playerIds,
      answers: without(s.answers, id),
      vote: s.vote && leaveVote(s.vote, id),
    };
    return st.vote && st.vote.candidates.length < 2 ? startVote(st) : st;
  },

  requestStop(s) {
    // Before the answers are up there is nothing to finish (rounds already played count).
    return s.stage === 'setup' ||
      s.stage === 'countdown' ||
      s.stage === 'answering' ||
      s.stage === 'over'
      ? { ...s, done: true }
      : { ...s, stopAfterRound: true };
  },
};

function allAnswered(s: QuestionsState, isConnected: (id: string) => boolean): boolean {
  const n = Object.keys(s.answers).length;
  return n >= 2 && s.playerIds.every((id) => id in s.answers || !isConnected(id));
}
