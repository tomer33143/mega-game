import {
  BOT_SOCCER_DECIDE_MS,
  MINI_ROUND_SECONDS,
  PEN,
  PEN_MAX_ROUNDS,
  SOCCER_EXTRA_SECONDS,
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
  PublicPens,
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
  other,
  newSoccerWorld,
  placeForKickoff,
  setTeam,
  SoccerWorld,
  soccerTeamsProblem,
  splitTeams,
  startSoccerWorld,
  stepSoccer,
  winnerOf,
} from './engine';
import { leavePens, penAction } from './penalty';

/** The longest a match can take (it ends by itself long before). */
const LONGEST =
  MINI_ROUND_SECONDS +
  SOCCER_EXTRA_SECONDS +
  300 +
  (PEN_MAX_ROUNDS * 2 * (PEN.firstReadyMs + PEN.powerMs + PEN.aimMs + 2 * PEN.graceMs) +
    PEN_MAX_ROUNDS * 2 * (PEN.runMs + PEN.flyMs + PEN.lastResultMs)) /
    1000;

const PEN_STAGES = ['ready', 'power', 'aim', 'run', 'fly', 'result'] as const;
const bad = () => Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });

function publicPens(world: SoccerWorld): PublicPens | null {
  const p = world.pens;
  if (!p) return null;
  return {
    turn: p.turn,
    side: p.turn % 2 ? other(p.first) : p.first,
    stage: p.stage,
    stageAt: p.stageAt,
    until: p.until,
    shooter: p.shooter,
    keeper: p.keeper,
    power: p.power,
    set: !!p.dive,
    kicks: p.kicks.map(({ side, shooter, result }) => ({ side, shooter, result })),
    score: p.score,
    winner: p.winner,
  };
}

/**
 * Stage 12: soccer as a game module, on the shared realtime round. While the phones
 * get ready each player picks a side (or anyone, the TV too, presses "split us" for a
 * random fair split); the countdown waits for fair teams (at most one apart), and when
 * time runs out they are evened out. The TV also picks the match: regular, or with extra
 * time and penalties after a draw. The prize: the winners get the most, every goal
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

/** The same for the TV, with the shot itself once the ball is hit. */
function tvPens(world: SoccerWorld): PublicSoccerWorld['pens'] {
  const p = world.pens;
  const pub = publicPens(world);
  if (!p || !pub) return null;
  const list = p.order[other(pub.side)];
  const hit = p.stage === 'fly' || p.stage === 'result';
  return {
    ...pub,
    next: list[Math.floor((p.turn + 1) / 2) % list.length] ?? null,
    shot: hit && p.aim && p.result ? { aim: p.aim, dive: p.dive, result: p.result } : null,
  };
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
  playSeconds: LONGEST,
  isOver: (world) => world.moment === 'end',
  share: (world) => (world.playedMs ?? 0) / (MINI_ROUND_SECONDS * 1000),
  newWorld: (ids, now, seed) => newSoccerWorld(ids, now, seed),
  action(world, playerId, action) {
    const a = action as { type?: string; team?: unknown; mode?: unknown };
    if (a?.type === 'mode') {
      if (playerId !== HOST_ID || (a.mode !== 'regular' && a.mode !== 'plus')) throw bad();
      return { ...world, mode: a.mode, picked: true };
    }
    if (a?.type === 'split') return placeForKickoff(splitTeams(world), 'red');
    if (a?.type === 'team' && (a.team === 'red' || a.team === 'blue')) {
      if (playerId === HOST_ID) throw bad();
      return placeForKickoff(setTeam(world, playerId, a.team), 'red');
    }
    throw bad();
  },
  playAction(world, playerId, action, now) {
    if (world.moment !== 'pens' || !world.pens) throw bad();
    return { ...world, pens: penAction(world.pens, playerId, action, now) };
  },
  canStart: (world) => !!world.picked && soccerTeamsProblem(world) === null,
  closeReady: (world) => placeForKickoff(evenTeams(world), 'red'),
  onPlay: (world, at) => startSoccerWorld(world, at),
  step: (world, inputs, at, startedAt) => stepSoccer(world, inputs, at, startedAt),
  leave: (world, id, at) => ({
    ...world,
    pens: world.pens ? leavePens(world.pens, id, at) : world.pens,
    players: without(world.players, id),
    ball: {
      ...world.ball,
      holder: world.ball.holder === id ? null : world.ball.holder,
      kickBy: world.ball.kickBy === id ? null : world.ball.kickBy,
    },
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
    mode: world.mode ?? 'regular',
    picked: !!world.picked,
    part: world.part ?? 'main',
    moment: world.moment,
    until: world.until ?? 0,
    pens: publicPens(world),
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
    mode: world.mode ?? 'regular',
    picked: !!world.picked,
    part: world.part ?? 'main',
    until: world.until ?? 0,
    pens: tvPens(world),
    moment: world.moment,
    momentUntil: world.momentUntil,
    kickoff: world.kickoff,
    events: world.events,
    log: world.log ?? [],
    kickAt: world.kickAt,
    kickBy: world.ball.kickBy,
    bumps: world.bumps,
    // In the shootout a bot thinks once a step of the kick.
    beat: world.pens
      ? 1_000_000 + world.pens.turn * 10 + PEN_STAGES.indexOf(world.pens.stage)
      : Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_SOCCER_DECIDE_MS),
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
