import {
  BOT_SOCCER_DECIDE_MS,
  SOCCER_MAX_PLAYERS,
  SOCCER_MIN_PLAYERS,
  SOCCER_OVER_SECONDS,
  SOCCER_POINTS,
  SOCCER_READY_SECONDS,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateSoccerState,
  PublicMiniState,
  PublicSoccerWorld,
  SoccerSide,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { HOST_ID } from '@/lib/games/clue/module';
import { r1 } from '@/lib/minigames/core';
import { without } from '@/lib/games/leave';
import { bothSides } from '@/lib/minigames/teams';
import {
  evenTeams,
  newSoccerWorld,
  setTeam,
  SoccerWorld,
  soccerTeamsProblem,
  splitTeams,
  startSoccerWorld,
  stepSoccer,
  winnerOf,
} from './engine';

/**
 * Stage 12: soccer as a game module, on the shared realtime round. While the phones
 * get ready each player picks a side (or anyone, the TV too, presses "split us" for a
 * random fair split); the countdown waits for fair teams (at most one apart), and when
 * time runs out they are evened out. The prize: the winners get the most, every goal
 * and assist adds (`SOCCER_POINTS`), and 30% is equal for everyone, like every mini game.
 */

export type SoccerState = RoundState<SoccerWorld>;
export type PublicSoccerState = PublicMiniState<PublicSoccerWorld>;

function points(world: SoccerWorld, id: string): number {
  const f = world.players[id];
  if (!f) return 0;
  const win = winnerOf(world);
  const result = win === null ? SOCCER_POINTS.draw : win === f.team ? SOCCER_POINTS.win : 0;
  return result + f.goals * SOCCER_POINTS.goal + f.assists * SOCCER_POINTS.assist;
}

function board(world: SoccerWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const f = world.players[id];
      return {
        id,
        score: f?.goals ?? 0,
        kills: f?.goals ?? 0,
        deaths: f?.assists ?? 0,
        now: points(world, id),
        alive: true,
      };
    })
    .sort((a, b) => b.score - a.score || b.deaths - a.deaths || b.now - a.now);
}

function teamsOf(world: SoccerWorld): Record<string, SoccerSide> {
  return Object.fromEntries(Object.values(world.players).map((f) => [f.id, f.team]));
}

export const soccerModule = makeRealtimeModule<SoccerWorld, PublicSoccerWorld, PrivateSoccerState>({
  id: 'soccer',
  teams: true,
  minPlayers: SOCCER_MIN_PLAYERS,
  maxPlayers: SOCCER_MAX_PLAYERS,
  readySeconds: SOCCER_READY_SECONDS,
  overSeconds: SOCCER_OVER_SECONDS,
  newWorld: (ids, now, seed) => newSoccerWorld(ids, now, seed),
  action(world, playerId, action) {
    const a = action as { type?: string; team?: unknown };
    if (a?.type === 'split') return splitTeams(world);
    if (a?.type === 'team' && (a.team === 'red' || a.team === 'blue')) {
      if (playerId === HOST_ID)
        throw Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });
      return setTeam(world, playerId, a.team);
    }
    throw Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });
  },
  canStart: (world) => soccerTeamsProblem(world) === null,
  closeReady: (world) => evenTeams(world),
  onPlay: (world, at) => startSoccerWorld(world, at),
  step: (world, inputs, at, startedAt) => stepSoccer(world, inputs, at, startedAt),
  leave: (world, id) => ({
    ...world,
    players: without(world.players, id),
    ball: world.ball.holder === id ? { ...world.ball, holder: null } : world.ball,
  }),
  canGoOn: bothSides,
  prizeScores: (world, ids) => Object.fromEntries(ids.map((id) => [id, points(world, id)])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.players).map((f) => [
        f.id,
        { goals: f.goals, assists: f.assists, ownGoals: f.ownGoals },
      ]),
    ),
  publicExtra: (world) => ({
    teams: teamsOf(world),
    teamsProblem: soccerTeamsProblem(world),
    score: { ...world.score },
  }),
  publicWorld: (world, now, state): PublicSoccerWorld => ({
    pitch: world.pitch,
    players: Object.values(world.players).map((f) => ({
      id: f.id,
      team: f.team,
      seat: f.seat,
      x: r1(f.x),
      y: r1(f.y),
      vx: r1(f.vx),
      vy: r1(f.vy),
      dir: Math.round(f.dir * 1000) / 1000,
      dizzyUntil: f.dizzyUntil,
      dashUntil: f.dashUntil,
      asleep: f.asleep,
    })),
    ball: {
      x: r1(world.ball.x),
      y: r1(world.ball.y),
      vx: r1(world.ball.vx),
      vy: r1(world.ball.vy),
      roll: r1(world.ball.roll),
      last: world.ball.last,
      holder: world.ball.holder ?? null,
    },
    score: world.score,
    moment: world.moment,
    momentUntil: world.momentUntil,
    kickoff: world.kickoff,
    events: world.events,
    log: world.log ?? [],
    kickAt: world.kickAt,
    bumps: world.bumps,
    beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_SOCCER_DECIDE_MS),
  }),
  privateView: (state, playerId): PrivateSoccerState => {
    const f = state.world.players[playerId];
    const rows = board(state.world, state.playerIds);
    return {
      game: 'soccer',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: true,
      respawnAt: null,
      team: f?.team ?? 'red',
      goals: f?.goals ?? 0,
      assists: f?.assists ?? 0,
      shots: f?.fDone ?? 0,
      uses: f?.uDone ?? 0,
      hasBall: !!f && state.world.ball.holder === f.id,
      dizzyUntil: f?.dizzyUntil ?? 0,
      dashReadyAt: f?.dashReadyAt ?? 0,
      rank: rows.findIndex((r) => r.id === playerId) + 1,
    };
  },
});
