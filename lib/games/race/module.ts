import {
  BOT_RACE_DECIDE_MS,
  MINI_TICK_HZ,
  gameMinutes,
  potPerPlayer,
  RACE_COUNTS,
  RACE_GAP_SPEED,
  RACE_GRACE_SECONDS,
  RACE_GRID_SECONDS,
  RACE_MAX_SECONDS,
  RACE_OVER_SECONDS,
  RACE_READY_SECONDS,
  RACE_TABLE_SECONDS,
} from '@/lib/economy/config';
import { HOST_ID } from '@/lib/games/clue/module';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import type {
  MiniScoreRow,
  PrivateRaceState,
  PublicMiniState,
  PublicRaceWorld,
} from '@/lib/protocol/minigames';
import {
  lapsOf,
  leaveRace,
  newRaceWorld,
  RaceWorld,
  startRaceWorld,
  stepRace,
  trackOf,
} from './engine';

/**
 * Stage 17: the car race as a game module on the shared realtime round. While the phones
 * get ready the host picks 1, 3 or 5 races; all of them run inside one long `play`. The
 * prize goes by place in the points of all races. Leaving early pays by the races that
 * ended.
 */
export type RaceState = RoundState<RaceWorld>;
export type PublicRaceState = PublicMiniState<PublicRaceWorld>;

const LONGEST =
  RACE_COUNTS[RACE_COUNTS.length - 1].races *
    (RACE_GRID_SECONDS + RACE_MAX_SECONDS + RACE_TABLE_SECONDS) +
  5;

function board(world: RaceWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const c = world.cars[id];
      return {
        id,
        score: c?.points ?? 0,
        kills: c?.wins ?? 0,
        deaths: 0,
        now: c?.gained ?? 0,
        alive: true,
      };
    })
    .sort((a, b) => b.score - a.score || b.kills - a.kills);
}

const fail = (code: string) => Object.assign(new Error(code), { code });

export const raceModule = makeRealtimeModule<RaceWorld, PublicRaceWorld, PrivateRaceState>({
  id: 'race',
  readySeconds: RACE_READY_SECONDS,
  overSeconds: RACE_OVER_SECONDS,
  playSeconds: LONGEST,
  prizePerPlayer: (world) =>
    potPerPlayer(RACE_COUNTS.find((c) => c.races === world.races)?.minutes ?? gameMinutes('race')),
  isOver: (world) => world.moment === 'done',
  share: (world) => world.ended / world.races,
  canStart: (world) => world.picked,
  action(world, playerId, action) {
    const a = action as { type?: string; races?: number };
    if (playerId !== HOST_ID || a?.type !== 'races') throw fail('BAD_ACTION');
    if (!RACE_COUNTS.some((c) => c.races === a.races)) throw fail('BAD_COUNT');
    return { ...world, races: a.races!, picked: true };
  },
  // A duel is one race, picked already.
  newWorld: (ids, _now, seed, duel) => ({
    ...newRaceWorld(ids, seed),
    ...(duel ? { races: 1, picked: true } : {}),
  }),
  onPlay: (world, at) => startRaceWorld(world, at),
  step: (world, inputs, at, startedAt) => stepRace(world, inputs, at, startedAt),
  leave: leaveRace,
  prizeScores: (world, ids) =>
    Object.fromEntries(ids.map((id) => [id, world.cars[id]?.points ?? 0])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.cars).map((c) => [c.id, { wins: c.wins, points: c.points }]),
    ),
  publicWorld: (world, now, state): PublicRaceWorld => {
    const racing = world.moment === 'race';
    return {
      race: world.race,
      races: world.races,
      picked: world.picked,
      track: world.tracks[world.race - 1],
      nextTrack: world.race < world.races ? world.tracks[world.race] : null,
      laps: lapsOf(trackOf(world)),
      moment: world.moment,
      momentUntil: world.momentUntil,
      graceUntil:
        racing && world.graceTick !== null
          ? state.lastStepAt +
            RACE_GRACE_SECONDS * 1000 -
            ((world.tick - world.graceTick) * 1000) / MINI_TICK_HZ
          : null,
      t: racing ? world.tick / MINI_TICK_HZ : 0,
      cars: Object.values(world.cars).map((c) => {
        const row = world.order.indexOf(c.id);
        const above = row > 0 ? world.cars[world.order[row - 1]] : null;
        return {
          id: c.id,
          seat: c.seat,
          x: c.x,
          y: c.y,
          dir: c.dir,
          speed: c.speed,
          steer: c.steer,
          aim: c.aim,
          brake: c.brake,
          boost: c.boost / MINI_TICK_HZ,
          charges: c.charges,
          grass: c.grass,
          wrong: c.wrongFor > MINI_TICK_HZ / 3,
          wall: c.wall,
          at: c.at,
          asleep: c.asleep,
          lap: c.laps,
          finished: c.finished,
          place: row + 1,
          gap: above ? Math.max(0, above.progress - c.progress) / RACE_GAP_SPEED : 0,
          gained: c.gained,
          points: c.points,
        };
      }),
      bolts: world.bolts.map((n) => n / MINI_TICK_HZ),
      hits: world.hits,
      beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_RACE_DECIDE_MS),
    };
  },
  privateView: (state, playerId): PrivateRaceState => {
    const w = state.world;
    const c = w.cars[playerId];
    return {
      game: 'race',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: c?.finished == null,
      respawnAt: null,
      race: w.race,
      races: w.races,
      moment: w.moment,
      momentUntil: w.momentUntil,
      lap: c?.laps ?? 0,
      laps: lapsOf(trackOf(w)),
      place: w.order.indexOf(playerId) + 1,
      of: state.playerIds.length,
      finished: c?.finished ?? null,
      charges: c?.charges ?? 0,
      boosting: (c?.boost ?? 0) > 0,
      wrong: (c?.wrongFor ?? 0) > MINI_TICK_HZ / 3,
      gained: c?.gained ?? 0,
      points: c?.points ?? 0,
      heading: c && (w.moment === 'grid' || c.speed === 0) ? Math.round(c.dir * 100) / 100 : null,
      shots: c?.fDone ?? 0,
      uses: 0,
      rank: board(w, state.playerIds).findIndex((r) => r.id === playerId) + 1,
    };
  },
});
