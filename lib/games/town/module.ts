import {
  TOWN_ASLEEP_KILLER_SECONDS,
  TOWN_COUNTDOWN_SECONDS,
  TOWN_GONE_SECONDS,
  TOWN_KILLERS_SHARE,
  TOWN_LOOK_SECONDS,
  TOWN_NIGHT_MIN_SECONDS,
  TOWN_NIGHT_SECONDS,
  TOWN_OVER_SECONDS,
  gameMinutes,
  potPerPlayer,
  TOWN_QUIET_MORNING_SECONDS,
  TOWN_REVEAL_SECONDS,
  TOWN_REVEAL_STEPS_SECONDS,
  TOWN_SCENE_SECONDS,
  TOWN_SCENE_SPLIT_SECONDS,
  TOWN_TALK_MORE_SECONDS,
  TOWN_TALK_SECONDS,
  TOWN_TIE_SECONDS,
  TOWN_TWO_KILLERS,
  TOWN_VOTE_SECONDS,
} from '@/lib/economy/config';
import {
  TOWN_SCENES,
  type PrivateTownState,
  type PublicTownState,
  type TownDay,
  type TownScene,
  type TownSide,
} from '@/lib/protocol/town';
import { shuffle, type Rng } from '@/lib/random';
import { drop } from '../leave';
import { drawRoles } from '../roles/secret';
import { HOST_ID, RolesError, sec, sideOutcome } from '../roles/stage';
import { castVote, countVote, openVote, voteClosed, voteProblem, type Vote } from '../roles/vote';
import type { GameModule, Stoppable } from '../types';

/**
 * Stage 19, "עיירה": killers hide among the people of a town, and one cop tries to save
 * whoever they come for.
 *
 *   setup → dealing → [night → morning → talk → voting → reveal → (runoff → reveal)] … → over
 *
 * Nothing public ever says who is awake at night, what the TV waits for, or whether the
 * cop still lives: a night only ends by its clock or when *everyone* has chosen, and the
 * citizens choose too (whom they suspect, which changes nothing).
 */
export interface TownState extends Stoppable {
  kind: 'town';
  stage: PublicTownState['stage'];
  stageAt: number;
  endsAt: number | null;
  playerIds: string[];
  killers: string[];
  cop: string;
  dealt: boolean;
  seen: string[];
  /** Dead, voted out or gone, in order. */
  out: string[];
  night: number;
  /** Tonight: what each phone picked (a killer: only once it is settled). */
  picks: Record<string, string>;
  /** Two killers: who suggests now, since when, and the suggestion on the table. */
  suggester: string | null;
  suggesterAt: number;
  suggestion: string | null;
  /** Whom the cop guarded last night. */
  guarded: string | null;
  scenes: TownScene[];
  morning: { victim: string | null; saved: boolean; scene: TownScene; split: boolean } | null;
  vote: Vote | null;
  closed: {
    ballots: Record<string, string>;
    out: string | null;
    tied: string[];
    again: boolean;
    step: number;
  } | null;
  /** Since when each phone is gone. */
  away: Record<string, number>;
  gone: PublicTownState['gone'];
  days: TownDay[];
  winner: TownSide | null;
  done: boolean;
}

export const townOptions = (players: number): number[] =>
  players >= TOWN_TWO_KILLERS.from ? [1, 2] : [1];

const alive = (s: TownState) => s.playerIds.filter((id) => !s.out.includes(id));
const killersAlive = (s: TownState) => s.killers.filter((id) => !s.out.includes(id));

/** Nobody left to fear, or nobody left to stop them. */
export function winnerOf(s: Pick<TownState, 'playerIds' | 'killers' | 'out'>): TownSide | null {
  const k = s.killers.filter((id) => !s.out.includes(id)).length;
  const others = s.playerIds.length - s.out.length - k;
  return k === 0 ? 'town' : others <= k ? 'killers' : null;
}

/** Writes into the current day (the last one). */
const today = (s: TownState, change: Partial<TownDay>): TownDay[] =>
  s.days.map((d, i) => (i === s.days.length - 1 ? { ...d, ...change } : d));

const finish = (s: TownState, winner: TownSide | null, now: number): TownState => ({
  ...s,
  stage: 'over',
  stageAt: now,
  endsAt: now + sec(TOWN_OVER_SECONDS),
  vote: null,
  winner,
});

function toNight(s: TownState, now: number): TownState {
  const night = s.night + 1;
  const killers = killersAlive(s);
  return {
    ...s,
    stage: 'night',
    stageAt: now,
    endsAt: now + sec(TOWN_NIGHT_SECONDS),
    night,
    picks: {},
    // The first to suggest changes every night.
    suggester: killers.length > 1 ? killers[(night - 1) % killers.length] : null,
    suggesterAt: now,
    suggestion: null,
    morning: null,
    closed: null,
    days: [...s.days, { night, target: null, guarded: null, saved: false, out: null, gone: [] }],
  };
}

const killersDone = (s: TownState) => killersAlive(s).every((id) => id in s.picks);

function toMorning(s: TownState, now: number): TownState {
  const target = killersDone(s) ? s.picks[killersAlive(s)[0]] : null;
  const guarded = s.out.includes(s.cop) ? null : (s.picks[s.cop] ?? null);
  // (The victim may have left the town while the night was still on.)
  const victim = target && !s.out.includes(target) ? target : null;
  const saved = !!victim && guarded === victim;
  const [scene, ...rest] = s.scenes;
  return {
    ...s,
    stage: 'morning',
    stageAt: now,
    endsAt: now + sec(victim ? TOWN_SCENE_SPLIT_SECONDS : TOWN_QUIET_MORNING_SECONDS),
    guarded,
    // A scene is used up only when it is played; after all of them they come round again.
    scenes: victim ? [...rest, scene] : s.scenes,
    morning: { victim, saved, scene, split: false },
    days: today(s, { target: victim, guarded, saved }),
  };
}

const toTalk = (s: TownState, now: number): TownState => ({
  ...s,
  stage: 'talk',
  stageAt: now,
  endsAt: now + sec(TOWN_TALK_SECONDS),
  morning: null,
});

const toVote = (s: TownState, now: number, tied?: string[]): TownState => ({
  ...s,
  stage: tied ? 'runoff' : 'voting',
  stageAt: now,
  endsAt: now + sec(TOWN_VOTE_SECONDS),
  vote: openVote(alive(s), tied ?? alive(s), !!tied),
  closed: null,
});

function closeVote(s: TownState, now: number): TownState {
  const vote = s.vote!;
  const any = Object.keys(vote.ballots).length > 0;
  const result = any ? countVote(vote) : ({ kind: 'tie', ids: [] } as const);
  const out = result.kind === 'out' ? result.id : null;
  const tied = result.kind === 'tie' ? [...result.ids] : [];
  return {
    ...s,
    stage: 'reveal',
    stageAt: now,
    endsAt: now + sec(out ? TOWN_REVEAL_STEPS_SECONDS[0] : TOWN_TIE_SECONDS),
    vote: null,
    closed: { ballots: vote.ballots, out, tied, again: tied.length > 1 && !vote.runoff, step: 0 },
  };
}

function afterReveal(s: TownState, now: number): TownState {
  const c = s.closed!;
  if (c.again) {
    const tied = c.tied.filter((id) => !s.out.includes(id));
    if (tied.length > 1) return toVote(s, now, tied);
  }
  const winner = winnerOf(s);
  if (winner || s.stopAfterRound) return finish(s, winner, now);
  return toNight(s, now);
}

/** Who the killers and the cop are. */
function dealTown(s: TownState, count: number, now: number, rng: Rng): TownState {
  const drawn = drawRoles(s.playerIds, count + 1, rng);
  return {
    ...s,
    stage: 'dealing',
    stageAt: now,
    endsAt: now + sec(TOWN_COUNTDOWN_SECONDS),
    cop: drawn[0],
    killers: drawn.slice(1),
  };
}

/** A phone that is gone too long leaves the town, as if voted out. */
function leave(s: TownState, id: string, now: number): TownState {
  const st: TownState = {
    ...s,
    out: [...s.out, id],
    away: Object.fromEntries(Object.entries(s.away).filter(([k]) => k !== id)),
    gone: { id, wasKiller: s.killers.includes(id), at: now },
    days: s.days.length ? today(s, { gone: [...s.days[s.days.length - 1].gone, id] }) : s.days,
  };
  const winner = winnerOf(st);
  if (winner) return finish(st, winner, now);
  if (st.vote) {
    const candidates = st.vote.candidates.filter((x) => x !== id);
    // A runoff with one name left is no vote any more.
    if (candidates.length < 2) return st.stopAfterRound ? finish(st, null, now) : toNight(st, now);
    return {
      ...st,
      vote: {
        ...st.vote,
        candidates,
        voters: st.vote.voters.filter((x) => x !== id),
        ballots: Object.fromEntries(
          Object.entries(st.vote.ballots).filter(([from, to]) => from !== id && to !== id),
        ),
      },
    };
  }
  if (st.stage === 'night') {
    const left = killersAlive(st);
    // A pick of someone who left is no pick; a killer left alone decides alone.
    const picks = Object.fromEntries(
      Object.entries(st.picks).filter(([from, to]) => from !== id && to !== id),
    );
    const dropped = st.suggestion === id || s.killers.includes(id);
    return {
      ...st,
      picks,
      suggester: left.length > 1 ? st.suggester : null,
      suggestion: dropped ? null : st.suggestion,
    };
  }
  return st;
}

/** Taken out by the host: at once, and off the board too. Before the first night: new roles. */
function takeOut(s: TownState, id: string, now: number, rng: Rng): TownState {
  if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
  const playerIds = drop(s.playerIds, id);
  if (s.stage === 'setup' || s.stage === 'dealing') {
    if (playerIds.length < 4) return { ...s, playerIds, done: true };
    if (s.stage === 'setup') return { ...s, playerIds };
    const count = Math.min(s.killers.length, townOptions(playerIds.length).length);
    return dealTown({ ...s, playerIds, dealt: false, seen: [] }, count, now, rng);
  }
  const st = s.out.includes(id) ? s : leave(s, id, now);
  if (st.stage === 'over') return { ...st, playerIds, out: drop(st.out, id) };
  const next: TownState = {
    ...st,
    playerIds,
    out: drop(st.out, id),
    killers: drop(st.killers, id),
    closed: st.closed && { ...st.closed, tied: drop(st.closed.tied, id) },
  };
  if (next.stage === 'morning' && next.morning?.victim === id) return toTalk(next, now);
  if (next.stage === 'reveal' && next.closed?.out === id) return afterReveal(next, now);
  return next;
}

/** Whether this person may be picked tonight by this phone, or why not. */
function pickProblem(s: TownState, by: string, target: unknown): string | null {
  if (typeof target !== 'string' || !alive(s).includes(target)) return 'BAD_TARGET';
  if (s.killers.includes(by)) return s.killers.includes(target) ? 'KILLER_TARGET' : null;
  if (by === s.cop) return target === s.guarded ? 'SAME_GUARD' : null;
  return target === by ? 'SELF_TARGET' : null;
}

/** Everyone whose phone is awake has chosen, and the night was long enough to tell nothing. */
const nightOver = (s: TownState, now: number, isConnected: (id: string) => boolean) =>
  now >= s.endsAt! ||
  (now >= s.stageAt + sec(TOWN_NIGHT_MIN_SECONDS) &&
    alive(s).every((id) => id in s.picks || !isConnected(id)));

export const townModule: GameModule<TownState, PublicTownState, PrivateTownState> = {
  id: 'town',
  kind: 'prize',
  minPlayers: 5,
  maxPlayers: 12,

  start: ({ playerIds, now, rng }) => ({
    kind: 'town',
    stage: 'setup',
    stageAt: now,
    endsAt: null,
    playerIds: [...playerIds],
    killers: [],
    cop: '',
    dealt: false,
    seen: [],
    out: [],
    night: 0,
    picks: {},
    suggester: null,
    suggesterAt: now,
    suggestion: null,
    guarded: null,
    scenes: shuffle(TOWN_SCENES, rng),
    morning: null,
    vote: null,
    closed: null,
    away: {},
    gone: null,
    days: [],
    winner: null,
    done: false,
  }),

  onAction(s, playerId, action, { now, rng, isConnected }) {
    const a = (action ?? {}) as { type?: string; [k: string]: unknown };
    if (playerId === HOST_ID) {
      if (a.type === 'deal' && s.stage === 'setup') {
        if (!townOptions(s.playerIds.length).includes(a.count as number))
          throw new RolesError('BAD_COUNT');
        return dealTown(s, a.count as number, now, rng);
      }
      if (s.stage === 'talk') {
        if (a.type === 'more')
          return { ...s, endsAt: Math.max(now, s.endsAt!) + sec(TOWN_TALK_MORE_SECONDS) };
        if (a.type === 'vote') return toVote(s, now);
      }
      throw new RolesError('BAD_ACTION');
    }
    if (!s.playerIds.includes(playerId)) throw new RolesError('NOT_PLAYING');
    if (a.type === 'seen') {
      if (s.stage !== 'dealing' || !s.dealt) throw new RolesError('WRONG_STAGE');
      return s.seen.includes(playerId) ? s : { ...s, seen: [...s.seen, playerId] };
    }
    if (s.out.includes(playerId)) throw new RolesError('OUT');

    if (a.type === 'pick' || a.type === 'answer') {
      if (s.stage !== 'night' || a.night !== s.night) throw new RolesError('WRONG_STAGE');
      const problem = pickProblem(s, playerId, a.target);
      if (problem) throw new RolesError(problem);
      const target = a.target as string;
      const two = s.suggester !== null && s.killers.includes(playerId);
      if (a.type === 'answer') {
        if (!two || s.suggester === playerId || s.suggestion === null || killersDone(s))
          throw new RolesError('WRONG_STAGE');
        // An answer to a suggestion that changed in the meantime.
        if (target !== s.suggestion) throw new RolesError('STALE');
        if (a.yes)
          return {
            ...s,
            picks: {
              ...s.picks,
              ...Object.fromEntries(killersAlive(s).map((id) => [id, target])),
            },
          };
        return { ...s, suggester: playerId, suggesterAt: now, suggestion: null };
      }
      if (!two) return { ...s, picks: { ...s.picks, [playerId]: target } };
      if (s.suggester !== playerId || killersDone(s)) throw new RolesError('NOT_YOUR_TURN');
      return { ...s, suggestion: target };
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

  onTick(before, { now, isConnected }) {
    let s = before;
    if (s.done) return s;
    if (s.night > 0 && s.stage !== 'over') {
      // Who is gone, and since when.
      const change = alive(s).filter((id) => isConnected(id) === id in s.away);
      if (change.length) {
        const away = { ...s.away };
        for (const id of change)
          if (isConnected(id)) delete away[id];
          else away[id] = now;
        s = { ...s, away };
      }
      if (['night', 'talk', 'voting', 'runoff'].includes(s.stage)) {
        const lost = alive(s).find(
          (id) => id in s.away && now >= s.away[id] + sec(TOWN_GONE_SECONDS),
        );
        if (lost) return leave(s, lost, now);
      }
    }
    const due = s.endsAt !== null && now >= s.endsAt;
    switch (s.stage) {
      case 'dealing':
        if (!s.dealt)
          return due
            ? { ...s, dealt: true, stageAt: now, endsAt: now + sec(TOWN_LOOK_SECONDS) }
            : s;
        return due || s.playerIds.every((id) => s.seen.includes(id) || !isConnected(id))
          ? toNight(s, now)
          : s;
      case 'night': {
        if (nightOver(s, now, isConnected)) return toMorning(s, now);
        if (
          s.suggester &&
          s.suggestion === null &&
          !isConnected(s.suggester) &&
          now >= s.suggesterAt + sec(TOWN_ASLEEP_KILLER_SECONDS)
        ) {
          const other = killersAlive(s).find((id) => id !== s.suggester);
          if (other && isConnected(other)) return { ...s, suggester: other, suggesterAt: now };
        }
        return s;
      }
      case 'morning': {
        if (!due) return s;
        const m = s.morning!;
        if (m.victim && !m.split)
          return {
            ...s,
            // Out from the moment the scene shows it (their phone says so then, too).
            out: m.saved || s.out.includes(m.victim) ? s.out : [...s.out, m.victim],
            morning: { ...m, split: true },
            endsAt: s.stageAt + sec(TOWN_SCENE_SECONDS),
          };
        const winner = winnerOf(s);
        return winner ? finish(s, winner, now) : toTalk(s, now);
      }
      case 'talk':
        return due ? toVote(s, now) : s;
      case 'voting':
      case 'runoff':
        return due || voteClosed(s.vote!, isConnected) ? closeVote(s, now) : s;
      case 'reveal': {
        if (!due) return s;
        const c = s.closed!;
        if (!c.out || c.step >= TOWN_REVEAL_STEPS_SECONDS.length) return afterReveal(s, now);
        const step = c.step + 1;
        return {
          ...s,
          out: step === 1 && !s.out.includes(c.out) ? [...s.out, c.out] : s.out,
          days: step === 1 ? today(s, { out: c.out }) : s.days,
          closed: { ...c, step },
          endsAt: s.stageAt + sec(TOWN_REVEAL_STEPS_SECONDS[step] ?? TOWN_REVEAL_SECONDS),
        };
      }
      case 'over':
        return due ? { ...s, done: true } : s;
      default:
        return s;
    }
  },

  isDone: (s) => s.done,

  outcome: (s) =>
    sideOutcome({
      playerIds: s.playerIds,
      impostors: s.killers,
      winner: s.winner && (s.winner === 'town' ? 'citizens' : 'impostors'),
      prizePerPlayer: potPerPlayer(gameMinutes('town')),
      impostorShare: TOWN_KILLERS_SHARE,
      stats: Object.fromEntries(
        s.playerIds.map((id) => [
          id,
          {
            killer: s.killers.includes(id) ? 1 : 0,
            cop: id === s.cop ? 1 : 0,
            survived: s.out.includes(id) ? 0 : 1,
            rescues: id === s.cop ? s.days.filter((d) => d.saved).length : 0,
          },
        ]),
      ),
    }),

  nextDeadline: (s) => (s.done ? null : s.endsAt),

  publicView(s, now) {
    const c = s.closed;
    return {
      stage: s.stage,
      now,
      stageAt: s.stageAt,
      endsAt: s.endsAt,
      playerIds: s.playerIds,
      options: townOptions(s.playerIds.length),
      total: s.stage === 'setup' ? null : s.killers.length,
      dealt: s.dealt,
      seenCount: s.seen.length,
      night: s.night,
      out: s.out,
      morning: s.morning && {
        victim: s.morning.victim,
        saved: s.morning.split ? s.morning.saved : null,
        scene: s.morning.scene,
      },
      vote: s.vote && {
        candidates: s.vote.candidates,
        voters: s.vote.voters,
        voted: s.vote.voters.filter((id) => id in s.vote!.ballots),
        runoff: s.vote.runoff,
      },
      reveal:
        c && s.stage === 'reveal'
          ? {
              ballots: c.ballots,
              step: c.step,
              out: c.step >= 1 ? c.out : null,
              wasKiller: c.out && c.step >= 2 ? s.killers.includes(c.out) : null,
              tied: c.tied,
              again: c.again,
            }
          : null,
      gone: s.gone,
      result:
        s.stage === 'over'
          ? { winner: s.winner, killers: s.killers, cop: s.cop, days: s.days }
          : null,
      stopAfterRound: !!s.stopAfterRound,
    };
  },

  privateView(s, id) {
    if (!s.playerIds.includes(id)) return null;
    const killer = s.killers.includes(id);
    // Out: this phone forgets who it was, so nobody learns it from the screen.
    const isOut = s.out.includes(id);
    return {
      card:
        !s.dealt || isOut
          ? null
          : {
              role: killer ? 'killer' : id === s.cop ? 'cop' : 'citizen',
              partners: killer ? s.killers.filter((k) => k !== id) : [],
            },
      night:
        s.stage === 'night' && !isOut
          ? {
              pick:
                s.picks[id] ?? (killer && s.suggester === id && s.suggestion ? s.suggestion : null),
              suggester: killer ? s.suggester : null,
              suggestion: killer && s.suggester !== id ? s.suggestion : null,
              done: id in s.picks,
              notAgain: id === s.cop ? s.guarded : null,
            }
          : null,
      myVote: s.vote?.ballots[id] ?? null,
    };
  },

  leave: (s, id, { now, rng }) => takeOut(s, id, now, rng),

  /** Before the first morning nothing happened yet: leave now. Else after this day's vote. */
  requestStop(s) {
    if (s.stage === 'setup' || s.stage === 'dealing' || s.stage === 'over')
      return { ...s, done: true };
    return { ...s, stopAfterRound: true };
  },
};
