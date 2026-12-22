import {
  IMPOSTOR_COUNTDOWN_SECONDS,
  IMPOSTOR_OVER_SECONDS,
  IMPOSTOR_PRIZE_PER_PLAYER,
  IMPOSTOR_QUESTIONS_SHARE,
  QUESTIONS_ANSWERS_SECONDS,
  QUESTIONS_ANSWER_MAX_CHARS,
  QUESTIONS_ASLEEP_EXPLAIN_SECONDS,
  QUESTIONS_REVEAL_SECONDS,
  QUESTIONS_REVEAL_STEPS_SECONDS,
} from '@/lib/economy/config';
import type {
  DetectiveSide,
  PrivateQuestionsState,
  PublicQuestionsState,
} from '@/lib/protocol/impostor';
import { drawRoles, turnOrder } from '../roles/secret';
import { HOST_ID, RolesError, sec, sideOutcome } from '../roles/stage';
import {
  castVote,
  countVote,
  detectiveStats,
  openVote,
  Vote,
  voteClosed,
  voteProblem,
  VoteRecord,
} from '../roles/vote';
import type { GameModule, Stoppable } from '../types';
import { AnswerKind, drawUnused, QuestionPair, QUESTIONS } from './bank';

/**
 * Stage 13, "אימפוסטר שאלות". Everyone answers the same question except one, who does not
 * know it: nothing on that phone may say so. All answers land on the TV together,
 * everyone explains aloud, one vote. The odd one out → the citizens win.
 *
 *   countdown → answering → answers → explain → voting → runoff? → reveal → over
 */
export interface QuestionsState extends Stoppable {
  kind: 'impostor_questions';
  stage: PublicQuestionsState['stage'];
  playerIds: string[];
  pair: QuestionPair;
  impostor: string;
  answers: Record<string, string>;
  order: string[];
  index: number;
  turnAt: number;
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

const showAnswers = (s: QuestionsState, now: number): QuestionsState => ({
  ...s,
  stage: 'answers',
  endsAt: now + sec(QUESTIONS_ANSWERS_SECONDS),
});

function nextSpeaker(s: QuestionsState, now: number): QuestionsState {
  const index = s.index + 1;
  return index < s.order.length
    ? { ...s, index, turnAt: now }
    : { ...s, index, stage: 'voting', vote: openVote(s.playerIds) };
}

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
    kind: 'impostor_questions',
    stage: 'countdown',
    playerIds: [...playerIds],
    pair: drawUnused(QUESTIONS, rng),
    impostor: drawRoles(playerIds, 1, rng)[0],
    answers: {},
    order: turnOrder(playerIds, rng),
    index: 0,
    turnAt: now,
    endsAt: now + sec(IMPOSTOR_COUNTDOWN_SECONDS),
    vote: null,
    closed: null,
    votes: [],
    winner: null,
    done: false,
  }),

  onAction(s, playerId, action, { now, isConnected }) {
    const a = (action ?? {}) as { type?: string; [k: string]: unknown };
    if (a.type === 'next' && s.stage === 'explain') {
      // The speaker's phone or the TV.
      if (playerId !== HOST_ID && playerId !== s.order[s.index])
        throw new RolesError('NOT_YOUR_TURN');
      // A double tap must not skip the next one: the button names the turn it ends.
      if (a.index !== s.index) throw new RolesError('STALE');
      return nextSpeaker(s, now);
    }
    if (playerId === HOST_ID) throw new RolesError('BAD_ACTION');
    if (!s.playerIds.includes(playerId)) throw new RolesError('NOT_PLAYING');
    if (a.type === 'answer') {
      if (s.stage !== 'answering') throw new RolesError('WRONG_STAGE');
      const value = cleanAnswer(s.pair.answerKind, a.value, s.playerIds);
      if (value === null) throw new RolesError('BAD_ANSWER');
      const next = { ...s, answers: { ...s.answers, [playerId]: value } };
      return allAnswered(next, isConnected) ? showAnswers(next, now) : next;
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

  onTick(s, { now, isConnected }) {
    const due = s.endsAt !== null && now >= s.endsAt;
    switch (s.stage) {
      case 'countdown':
        return due ? { ...s, stage: 'answering', endsAt: null } : s;
      case 'answering':
        return allAnswered(s, isConnected) ? showAnswers(s, now) : s;
      case 'answers':
        return due ? { ...s, stage: 'explain', index: 0, turnAt: now, endsAt: null } : s;
      case 'explain':
        return !isConnected(s.order[s.index]) &&
          now >= s.turnAt + sec(QUESTIONS_ASLEEP_EXPLAIN_SECONDS)
          ? nextSpeaker(s, now)
          : s;
      case 'voting':
      case 'runoff':
        return voteClosed(s.vote!, isConnected) ? closeVote(s, now) : s;
      case 'reveal': {
        if (!due) return s;
        const c = s.closed!;
        if (c.step >= QUESTIONS_REVEAL_STEPS_SECONDS.length)
          return { ...s, stage: 'over', endsAt: now + sec(IMPOSTOR_OVER_SECONDS) };
        const step = c.step + 1;
        const next = QUESTIONS_REVEAL_STEPS_SECONDS[step] ?? QUESTIONS_REVEAL_SECONDS;
        return { ...s, closed: { ...c, step }, endsAt: c.at + sec(next) };
      }
      case 'over':
        return due && !s.done ? { ...s, done: true } : s;
    }
  },

  isDone: (s) => s.done,

  outcome: (s) =>
    sideOutcome({
      playerIds: s.playerIds,
      impostors: [s.impostor],
      winner: s.winner,
      prizePerPlayer: IMPOSTOR_PRIZE_PER_PLAYER,
      impostorShare: IMPOSTOR_QUESTIONS_SHARE,
      stats: detectiveStats(
        s.playerIds,
        [s.impostor],
        s.closed?.out ? [s.closed.out] : [],
        s.votes,
      ),
    }),

  nextDeadline: (s) => (s.done ? null : s.endsAt),

  publicView(s, now) {
    const shown = !['countdown', 'answering'].includes(s.stage);
    const c = s.closed;
    return {
      stage: s.stage,
      now,
      playerIds: s.playerIds,
      answerKind: s.pair.answerKind,
      answered: s.playerIds.filter((id) => id in s.answers),
      answers: shown
        ? Object.fromEntries(s.playerIds.map((id) => [id, s.answers[id] ?? null]))
        : null,
      order: s.order,
      index: s.index,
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
        main: c.step >= 2 ? s.pair.main : null,
        other: c.step >= 3 ? s.pair.impostor : null,
        impostor: c.step >= 3 ? s.impostor : null,
      },
      winner: c && c.step >= 3 ? s.winner : null,
      stopAfterRound: !!s.stopAfterRound,
    };
  },

  privateView(s, playerId) {
    if (!s.playerIds.includes(playerId)) return null;
    return {
      question:
        s.stage === 'countdown' ? null : playerId === s.impostor ? s.pair.impostor : s.pair.main,
      answerKind: s.pair.answerKind,
      myAnswer: s.answers[playerId] ?? null,
      myVote: s.vote?.ballots[playerId] ?? null,
    };
  },

  requestStop(s) {
    // The game is one round: before the vote there is nothing to finish.
    return s.stage === 'countdown' || s.stage === 'answering' || s.stage === 'over'
      ? { ...s, done: true }
      : { ...s, stopAfterRound: true };
  },
};

function allAnswered(s: QuestionsState, isConnected: (id: string) => boolean): boolean {
  const n = Object.keys(s.answers).length;
  return n >= 2 && s.playerIds.every((id) => id in s.answers || !isConnected(id));
}
