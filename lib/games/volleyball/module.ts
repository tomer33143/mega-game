import {
  BOT_VOLLEY_DECIDE_MS,
  VOLLEY_MAX_PLAYERS,
  VOLLEY_MIN_PLAYERS,
  VOLLEY_OVER_SECONDS,
  VOLLEY_READY_SECONDS,
  VOLLEY_SCORE,
  VOLLEY_SECONDS,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateVolleyState,
  PublicMiniState,
  PublicVolleyWorld,
} from '@/lib/protocol/minigames';
import { HOST_ID } from '@/lib/games/clue/module';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import {
  bothSides,
  evenTeams,
  setTeam,
  soccerTeamsProblem,
  splitTeams,
} from '@/lib/minigames/teams';
import { without } from '@/lib/games/leave';
import {
  jumpZ,
  lineUp,
  matchPoint,
  newVolleyWorld,
  startVolleyWorld,
  stepVolley,
  volleyHint,
  volleyPoints,
  VolleyWorld,
  warmUpVolley,
} from './engine';

/**
 * Stage 22: volleyball as a game module on the shared realtime round. The teams are picked
 * like soccer's. One set to nine, two points ahead.
 */

export type VolleyState = RoundState<VolleyWorld>;
export type PublicVolleyState = PublicMiniState<PublicVolleyWorld>;

const r2 = (v: number) => Math.round(v * 100) / 100;
const bad = () => Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });

function board(w: VolleyWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const p = w.players[id];
      return {
        id,
        score: volleyPoints(w, id),
        kills: p?.blocks ?? 0,
        deaths: 0,
        now: p?.spikes ?? 0,
        alive: !!p,
      };
    })
    .sort((a, b) => b.score - a.score || b.now - a.now);
}

export const volleyModule = makeRealtimeModule<VolleyWorld, PublicVolleyWorld, PrivateVolleyState>({
  id: 'volleyball',
  teams: true,
  minPlayers: VOLLEY_MIN_PLAYERS,
  maxPlayers: VOLLEY_MAX_PLAYERS,
  readySeconds: VOLLEY_READY_SECONDS,
  overSeconds: VOLLEY_OVER_SECONDS,
  // Whoever leads when the time is up has won at the next point; this is only the last stop.
  playSeconds: VOLLEY_SECONDS + 90,
  isOver: (w) => w.done,
  share: (w) => (w.done ? 1 : Math.min(1, Math.max(w.score.red, w.score.blue) / VOLLEY_SCORE.to)),
  newWorld: (ids, now, seed) => newVolleyWorld(ids, now, seed),
  action(w, playerId, action) {
    const a = action as { type?: string; team?: unknown };
    if (a?.type === 'split') return lineUp(splitTeams(w));
    if (a?.type === 'team' && (a.team === 'red' || a.team === 'blue') && playerId !== HOST_ID)
      return lineUp(setTeam(w, playerId, a.team));
    throw bad();
  },
  canStart: (w) => soccerTeamsProblem(w) === null,
  closeReady: (w) => lineUp(evenTeams(w)),
  warmUp: warmUpVolley,
  onPlay: startVolleyWorld,
  step: stepVolley,
  leave: (w, id) => ({
    ...w,
    players: without(w.players, id),
    // The server walked off with the ball: it goes up by itself at the next step.
    server: w.server === id ? null : w.server,
    forId: w.forId === id ? null : w.forId,
    lastBy: w.lastBy === id ? null : w.lastBy,
    before: w.before === id ? null : w.before,
    plays: w.plays.map((e) => (e.by === id ? { ...e, by: null } : e)),
    lastPoint: w.lastPoint && {
      ...w.lastPoint,
      by: w.lastPoint.by === id ? null : w.lastPoint.by,
      assist: w.lastPoint.assist === id ? null : w.lastPoint.assist,
    },
  }),
  canGoOn: bothSides,
  prizeScores: (w, ids) => Object.fromEntries(ids.map((id) => [id, volleyPoints(w, id)])),
  board,
  stats: (w) =>
    Object.fromEntries(
      Object.values(w.players).map((p) => [
        p.id,
        { spikes: p.spikes, blocks: p.blocks, saves: p.saves },
      ]),
    ),
  publicExtra: (w) => ({
    teams: Object.fromEntries(Object.values(w.players).map((p) => [p.id, p.team])),
    teamsProblem: soccerTeamsProblem(w),
    score: { ...w.score },
  }),
  publicWorld: (w, now, state): PublicVolleyWorld => ({
    court: w.court,
    moment: w.moment,
    momentUntil: w.momentUntil,
    players: Object.values(w.players).map((p) => ({
      id: p.id,
      seat: p.seat,
      team: p.team,
      x: r2(p.x),
      y: r2(p.y),
      z: r2(jumpZ(p.air)),
      vx: r2(p.vx),
      vy: r2(p.vy),
      dir: r2(p.dir),
      act: p.act,
      actAt: p.actAt,
      down: p.down > 0,
      asleep: p.asleep,
      spikes: p.spikes,
      blocks: p.blocks,
      assists: p.assists,
      saves: p.saves,
      aces: p.aces,
    })),
    ball: { x: r2(w.ball.x), y: r2(w.ball.y), z: r2(w.ball.z), spike: w.ball.spike },
    land: w.land,
    launchedAt: w.launchedAt,
    forId: w.forId,
    server: w.server,
    touches: w.touches,
    lastBy: w.lastBy,
    side: w.side,
    score: w.score,
    matchPoint: matchPoint(w),
    lastPoint: w.lastPoint,
    winner: w.winner,
    crossings: w.crossings,
    until: w.until,
    done: w.done,
    plays: w.plays,
    beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_VOLLEY_DECIDE_MS),
  }),
  privateView: (state, id): PrivateVolleyState => {
    const w = state.world;
    const p = w.players[id];
    return {
      game: 'volleyball',
      phase: state.phase,
      ready: state.ready.includes(id),
      alive: !!p,
      respawnAt: null,
      team: p?.team ?? 'red',
      hint: volleyHint(w, id),
      moment: w.moment,
      momentUntil: w.momentUntil,
      matchPoint: matchPoint(w),
      spikes: p?.spikes ?? 0,
      blocks: p?.blocks ?? 0,
      points: volleyPoints(w, id),
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      rank: board(w, state.playerIds).findIndex((r) => r.id === id) + 1,
    };
  },
});
