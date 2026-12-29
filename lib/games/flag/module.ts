import {
  BOT_FLAG_DECIDE_MS,
  FLAG_GOLDEN_SECONDS,
  FLAG_MAX_PLAYERS,
  FLAG_MIN_PLAYERS,
  FLAG_OVER_SECONDS,
  FLAG_READY_SECONDS,
  FLAG_SECONDS,
  FLAG_WIN_SCORE,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateFlagState,
  PublicFlagWorld,
  PublicMiniState,
} from '@/lib/protocol/minigames';
import { HOST_ID } from '@/lib/games/clue/module';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import {
  bothSides,
  evenTeams,
  other,
  setTeam,
  soccerTeamsProblem,
  splitTeams,
} from '@/lib/minigames/teams';
import { without } from '@/lib/games/leave';
import {
  flagHome,
  flagInReach,
  flagPoints,
  FlagWorld,
  helpedSide,
  isHome,
  lineUp,
  newFlagWorld,
  preyOf,
  safeUntil,
  startFlagWorld,
  stepFlag,
  warmUpFlag,
} from './engine';

/**
 * Stage 18: capture the flag as a game module on the shared realtime round. The teams are
 * picked like soccer's (tap a side, or "split us"). Four minutes or three flags; a tie
 * plays on until the next flag, 90 seconds at most.
 */

export type FlagState = RoundState<FlagWorld>;
export type PublicFlagState = PublicMiniState<PublicFlagWorld>;

const r2 = (v: number) => Math.round(v * 100) / 100;
const bad = () => Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });

function board(w: FlagWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const p = w.players[id];
      return {
        id,
        score: flagPoints(w, id),
        kills: p?.catches ?? 0,
        deaths: 0,
        now: p?.flags ?? 0,
        alive: !!p && p.outUntil === null,
      };
    })
    .sort((a, b) => b.score - a.score || b.now - a.now);
}

/** What the big button says and does right now: the TV tells the phone the moment it changes. */
export function flagHint(w: FlagWorld, id: string, at: number) {
  const p = w.players[id];
  const home = !!p && isHome(p, w.pitch.w);
  const here = !!p && p.outUntil === null;
  const carrying = !!p && w.flags[other(p.team)].holder === id;
  return {
    home,
    carrying,
    inReach: here && !carrying && (home ? !!preyOf(w, p, at) : flagInReach(w, p)),
    robbed: !!p && w.flags[p.team].holder !== null,
  };
}

export const flagModule = makeRealtimeModule<FlagWorld, PublicFlagWorld, PrivateFlagState>({
  id: 'capture_flag',
  teams: true,
  minPlayers: FLAG_MIN_PLAYERS,
  maxPlayers: FLAG_MAX_PLAYERS,
  readySeconds: FLAG_READY_SECONDS,
  overSeconds: FLAG_OVER_SECONDS,
  playSeconds: FLAG_SECONDS + FLAG_GOLDEN_SECONDS + 2,
  isOver: (w) => w.done,
  share: (w) =>
    w.done || w.golden ? 1 : Math.max(w.score.red, w.score.blue) / FLAG_WIN_SCORE || 0,
  newWorld: (ids, now, seed) => newFlagWorld(ids, now, seed),
  action(w, playerId, action) {
    const a = action as { type?: string; team?: unknown };
    if (a?.type === 'split') return lineUp(splitTeams(w));
    if (a?.type === 'team' && (a.team === 'red' || a.team === 'blue') && playerId !== HOST_ID)
      return lineUp(setTeam(w, playerId, a.team));
    throw bad();
  },
  canStart: (w) => soccerTeamsProblem(w) === null,
  closeReady: (w) => lineUp(evenTeams(w)),
  warmUp: warmUpFlag,
  onPlay: (w, at) => startFlagWorld(w, at),
  step: (w, inputs, at, startedAt) => stepFlag(w, inputs, at, startedAt),
  // A flag they carried goes home.
  leave: (w, id) => ({
    ...w,
    players: without(w.players, id),
    flags: {
      red: w.flags.red.holder === id ? { ...flagHome(w.pitch, 'red'), holder: null } : w.flags.red,
      blue:
        w.flags.blue.holder === id ? { ...flagHome(w.pitch, 'blue'), holder: null } : w.flags.blue,
    },
  }),
  canGoOn: bothSides,
  prizeScores: (w, ids) => Object.fromEntries(ids.map((id) => [id, flagPoints(w, id)])),
  board,
  stats: (w) =>
    Object.fromEntries(
      Object.values(w.players).map((p) => [p.id, { flags: p.flags, catches: p.catches }]),
    ),
  publicExtra: (w) => ({
    teams: Object.fromEntries(Object.values(w.players).map((p) => [p.id, p.team])),
    teamsProblem: soccerTeamsProblem(w),
    score: { ...w.score },
  }),
  publicWorld: (w, now, state): PublicFlagWorld => ({
    pitch: w.pitch,
    bushes: w.bushes,
    flags: w.flags,
    players: Object.values(w.players).map((p) => ({
      id: p.id,
      seat: p.seat,
      team: p.team,
      x: r2(p.x),
      y: r2(p.y),
      vx: r2(p.vx),
      vy: r2(p.vy),
      dir: r2(p.dir),
      outUntil: p.outUntil,
      dashUntil: p.dashUntil,
      lockUntil: p.lockUntil,
      safeUntil: safeUntil(p),
      asleep: p.asleep,
      flags: p.flags,
      catches: p.catches,
    })),
    score: w.score,
    helped: helpedSide(w),
    until: w.until,
    golden: w.golden,
    winner: w.winner,
    done: w.done,
    events: w.events,
    hits: w.hits,
    beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_FLAG_DECIDE_MS),
  }),
  privateView: (state, id, now): PrivateFlagState => {
    const w = state.world;
    const p = w.players[id];
    const rows = board(w, state.playerIds);
    return {
      game: 'capture_flag',
      phase: state.phase,
      ready: state.ready.includes(id),
      alive: !!p && p.outUntil === null,
      respawnAt: p?.outUntil ?? null,
      team: p?.team ?? 'red',
      ...flagHint(w, id, now),
      helped: !!p && helpedSide(w) === p.team,
      lockUntil: p?.lockUntil ?? 0,
      dashReadyAt: p?.dashReadyAt ?? 0,
      flags: p?.flags ?? 0,
      catches: p?.catches ?? 0,
      points: flagPoints(w, id),
      until: w.until,
      golden: w.golden,
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      rank: rows.findIndex((r) => r.id === id) + 1,
    };
  },
});
