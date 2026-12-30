import type {
  PublicBrawlWorld,
  PublicMiniState,
  PublicFlagWorld,
  PublicHexWorld,
  PublicPongWorld,
  PublicRaceWorld,
  PublicShooterWorld,
  PublicSnakeWorld,
  PublicSoccerWorld,
  PublicVolleyWorld,
} from '@/lib/protocol';
import { BRAWL_PUNCH } from '@/lib/economy/config';
import type { EffectName } from '@/lib/sound';
import type { MusicFlavor } from '@/lib/sound/music';

/**
 * The sounds of the mini games come from comparing two worlds: somebody's length grew,
 * a magazine lost a bullet, the ball was kicked. Nothing in the engines knows of sound.
 */
export const MINI_SONG: Record<string, MusicFlavor> = {
  snake: 'arcade',
  shooter: 'rooftop',
  soccer: 'stadium',
  brawl: 'ring',
  race: 'race',
  pong: 'pong',
  capture_flag: 'meadow',
  hexfall: 'skyfall',
  volleyball: 'beach',
};

/** A brawl punch that gets this far (the first tick of recovery) has missed. */
const MISS_TICK = BRAWL_PUNCH.windup + BRAWL_PUNCH.active + 1;

/** The last seconds of a round that tick. */
const LAST_SECONDS = 10;

const fresh = (list: Array<{ at: number }>, before: Array<{ at: number }>) => {
  const last = before.reduce((m, e) => Math.max(m, e.at), 0);
  return list.some((e) => e.at > last);
};

/** What just happened between two views of the same round. */
export function miniCues(prev: PublicMiniState, cur: PublicMiniState): EffectName[] {
  const out: EffectName[] = [];
  if (prev.phase !== cur.phase) {
    // A race starts at its lights, not when the round does.
    if (cur.phase === 'play' && cur.kind !== 'race')
      out.push(
        'go',
        ...(cur.kind === 'soccer' || cur.kind === 'volleyball' ? ['whistle' as const] : []),
      );
    if (cur.phase === 'over') out.push(cur.kind === 'soccer' ? 'whistle' : 'final', 'cheer');
  }
  if (!prev.world || !cur.world || cur.phase !== 'play') return out;

  if (cur.kind === 'snake') {
    const a = prev.world as PublicSnakeWorld;
    const b = cur.world as PublicSnakeWorld;
    const len = new Map(a.snakes.map((s) => [s.id, s]));
    if (fresh(b.events, a.events)) out.push('ko');
    if (b.final && !a.final) out.push('final');
    if (b.snakes.some((s) => s.alive && len.get(s.id)?.alive && s.len > len.get(s.id)!.len))
      out.push('eat');
  } else if (cur.kind === 'shooter') {
    const a = prev.world as PublicShooterWorld;
    const b = cur.world as PublicShooterWorld;
    const was = new Map(a.players.map((p) => [p.id, p]));
    const any = (f: (now: (typeof b.players)[0], then: (typeof b.players)[0]) => boolean) =>
      b.players.some((p) => {
        const w = was.get(p.id);
        return !!w && f(p, w);
      });
    if (a.moment !== b.moment) {
      if (b.moment === 'fight') out.push('go', 'bell');
      if (b.moment === 'table') out.push('bell', 'cheer');
    }
    if (fresh(b.blasts, a.blasts)) out.push('blast');
    if (fresh(b.events, a.events)) out.push('ko');
    else if (any((p, w) => p.alive && p.hp < w.hp)) out.push('hit');
    if (any((p, w) => p.alive && w.alive && p.ammo < w.ammo)) out.push('shot');
    if (any((p, w) => !!p.ability && !w.ability)) out.push('powerup');
    if (b.missiles.length > a.missiles.length) out.push('dash');
  } else if (cur.kind === 'soccer') {
    const a = prev.world as PublicSoccerWorld;
    const b = cur.world as PublicSoccerWorld;
    if (a.moment !== b.moment && b.moment === 'break') out.push('whistle', 'riser');
    if (b.pens) {
      // The kick and the ball's end sound from the scene, with the picture.
      if (a.pens?.turn !== b.pens.turn) out.push('whistle');
      if (a.pens?.stage !== b.pens.stage && b.pens.stage === 'aim') out.push('pop');
      if (a.pens?.stage !== b.pens.stage && b.pens.stage === 'run') out.push('riser');
      return out;
    }
    if (fresh(b.events, a.events)) out.push('goal');
    else if (b.kickAt > a.kickAt) out.push('kick');
    if (fresh(b.bumps, a.bumps)) out.push('tackle');
    if (a.moment !== 'kickoff' && b.moment === 'kickoff') out.push('whistle');
    const dash = new Map(a.players.map((p) => [p.id, p.dashUntil]));
    if (b.players.some((p) => p.dashUntil > (dash.get(p.id) ?? Infinity))) out.push('dash');
  } else if (cur.kind === 'brawl') {
    const a = prev.world as PublicBrawlWorld;
    const b = cur.world as PublicBrawlWorld;
    if (a.moment !== b.moment) {
      if (b.moment === 'fight') out.push('go', 'bell');
      if (b.moment === 'table') out.push('bell', 'cheer');
    }
    if (b.moment !== 'fight' && b.moment !== 'table') return out;
    const was = new Map(a.players.map((p) => [p.id, p]));
    if (b.events.length && fresh(b.events, a.events)) out.push('ko');
    if (fresh(b.hits, a.hits)) {
      const top = b.hits.reduce((m, h) => Math.max(m, h.power), 0);
      out.push('punch', ...(top > 26 ? ['blast' as const] : []));
    } else if (
      // The fist came out and met nobody.
      b.players.some((p) => p.punch === MISS_TICK && (was.get(p.id)?.punch ?? 0) < MISS_TICK)
    )
      out.push('swing');
    if (b.players.some((p) => p.dash > (was.get(p.id)?.dash ?? 0))) out.push('dash');
  } else if (cur.kind === 'capture_flag') {
    const a = prev.world as PublicFlagWorld;
    const b = cur.world as PublicFlagWorld;
    const last = a.events.reduce((m, e) => Math.max(m, e.at), 0);
    for (const e of b.events) {
      if (e.at <= last) continue;
      if (e.kind === 'taken') out.push('siren');
      if (e.kind === 'caught') out.push('grab', 'ko');
      if (e.kind === 'saved') out.push('grab', 'cheer');
      if (e.kind === 'point') out.push('goal');
      if (e.kind === 'miss') out.push('swing');
    }
    if (b.golden && !a.golden) out.push('riser', 'bell');
    const dash = new Map(a.players.map((p) => [p.id, p.dashUntil]));
    if (b.players.some((p) => p.dashUntil > (dash.get(p.id) ?? Infinity))) out.push('dash');
  } else if (cur.kind === 'hexfall') {
    const a = prev.world as PublicHexWorld;
    const b = cur.world as PublicHexWorld;
    if (a.moment !== b.moment) {
      if (b.moment === 'fight') out.push('go');
      if (b.moment === 'table') out.push('tada', 'cheer');
    }
    if (a.round !== b.round) return out;
    if (b.rush && !a.rush) out.push('siren');
    if (fresh(b.events, a.events)) out.push('ko', 'aww');
    if (fresh(b.hits, a.hits)) out.push('tackle');
    if (b.layers.some((l, i) => l < a.layers[i])) out.push('crumble');
    const was = new Map(a.players.map((p) => [p.id, p]));
    if (b.players.some((p) => p.z > 0 && was.get(p.id)?.z === 0)) out.push('hop');
    if (b.players.some((p) => p.push > (was.get(p.id)?.push ?? 0) && !was.get(p.id)?.push))
      out.push('swing');
  } else if (cur.kind === 'volleyball') {
    const a = prev.world as PublicVolleyWorld;
    const b = cur.world as PublicVolleyWorld;
    const last = a.plays.reduce((m, e) => Math.max(m, e.at), 0);
    for (const e of b.plays) {
      if (e.at <= last) continue;
      if (e.kind === 'spike') out.push('slam', 'whoosh');
      else if (e.kind === 'block') out.push('punch', 'knock');
      else if (e.kind === 'floor') out.push('thud');
      else if (e.kind === 'serve') out.push('kick');
      else out.push('volley');
    }
    if (a.moment !== b.moment) {
      if (b.moment === 'point') out.push('whistle', 'cheer');
      if (b.moment === 'done') out.push('whistle', 'tada');
    }
    if (b.matchPoint && !a.matchPoint) out.push('riser');
    const was = new Map(a.players.map((p) => [p.id, p]));
    if (b.players.some((p) => p.z > 0 && was.get(p.id)?.z === 0)) out.push('hop');
  } else if (cur.kind === 'pong') {
    const a = prev.world as PublicPongWorld;
    const b = cur.world as PublicPongWorld;
    if (a.moment !== b.moment) {
      if (b.moment === 'morph') out.push('blast', 'whoosh');
      if (b.moment === 'final') out.push('blast', 'riser');
      if (b.moment === 'aim' && a.moment === 'final') out.push('go');
      if (b.moment === 'end') out.push('tada', 'cheer');
    }
    const last = a.hits.reduce((m, e) => Math.max(m, e.at), 0);
    for (const e of b.hits) if (e.at > last) out.push(e.to ? 'boom' : e.by ? 'pop' : 'knock');
  } else if (cur.kind === 'race') {
    const a = prev.world as PublicRaceWorld;
    const b = cur.world as PublicRaceWorld;
    if (a.moment !== b.moment) {
      if (b.moment === 'race') out.push('go');
      if (b.moment === 'table') out.push('tada');
      return out;
    }
    if (b.moment !== 'race') return out;
    const was = new Map(a.cars.map((c) => [c.id, c]));
    const home = b.cars.filter((c) => c.finished !== null && was.get(c.id)?.finished === null);
    if (home.some((c) => c.finished === 1)) out.push('final', 'cheer');
    else if (home.length) out.push('correct');
    if (fresh(b.hits, a.hits)) out.push('tackle');
    if (b.cars.some((c) => c.charges > (was.get(c.id)?.charges ?? 0))) out.push('powerup');
    if (b.cars.some((c) => c.boost > (was.get(c.id)?.boost ?? 0))) out.push('dash');
    const lead = (w: PublicRaceWorld) => Math.max(...w.cars.map((c) => c.lap));
    if (lead(b) > lead(a) && lead(b) === b.laps - 1) out.push('bell');
  }
  return out;
}

/** The clock's own sounds: 3-2-1 before the round, and its last seconds. */
export function clockCue(view: PublicMiniState, now: number): 'count' | number | null {
  // Race: the three red lights, then a silent second before the green.
  const race = view.kind === 'race' ? (view.world as PublicRaceWorld | undefined) : undefined;
  if (race) {
    if (view.phase !== 'play' || race.moment !== 'grid') return null;
    const left = Math.ceil((race.momentUntil - now) / 1000);
    return left >= 2 && left <= 4 ? 'count' : null;
  }
  if (view.phase === 'countdown') {
    const left = Math.ceil((view.countdownEnds - now) / 1000);
    return left >= 1 && left <= 3 ? 'count' : null;
  }
  // Pong: 3-2-1 before the final; no clock of its own.
  const pong = view.kind === 'pong' ? (view.world as PublicPongWorld | undefined) : undefined;
  if (view.phase === 'play' && pong) {
    const left = Math.ceil((pong.momentUntil - now) / 1000);
    return pong.moment === 'final' && left >= 1 && left <= 3 ? 'count' : null;
  }
  // Between brawl rounds: 3-2-1 again.
  const w =
    view.kind === 'brawl' || view.kind === 'hexfall'
      ? (view.world as PublicBrawlWorld | PublicHexWorld | undefined)
      : undefined;
  if (view.phase === 'play' && w) {
    const left = Math.ceil((w.momentUntil - now) / 1000);
    return w.moment === 'countdown' && left >= 1 && left <= 3 ? 'count' : null;
  }
  if (view.kind === 'hexfall' || view.kind === 'volleyball') return null;
  if (view.phase === 'play') {
    // Soccer has parts, and no clock in a break or a shootout.
    if (view.kind === 'soccer' && (view.world as PublicSoccerWorld | undefined)?.until === 0)
      return null;
    const end =
      view.kind === 'capture_flag' || view.kind === 'soccer'
        ? ((view.world as PublicFlagWorld | undefined)?.until ?? view.endsAt)
        : view.endsAt;
    const left = Math.ceil((end - now) / 1000);
    return left >= 1 && left <= LAST_SECONDS ? 1 - left / (LAST_SECONDS + 1) : null;
  }
  return null;
}

/** The same sound no more often than this (many snakes eat at once). */
const GAP_MS: Partial<Record<EffectName, number>> = {
  eat: 110,
  shot: 60,
  hit: 80,
  dash: 150,
  swing: 90,
  tackle: 200,
  crumble: 90,
  hop: 120,
};

/** Plays the round while the TV draws it: call once a frame. */
export class MiniSound {
  private last: PublicMiniState | null = null;
  private at: Partial<Record<EffectName, number>> = {};
  private second = '';
  private ambientAt = 0;

  constructor(private readonly out: { effect(n: EffectName): void; tick(urgency: number): void }) {}

  frame(view: PublicMiniState, now: number) {
    const prev = this.last;
    if (view !== prev) {
      this.last = view;
      if (prev && prev.kind === view.kind)
        for (const cue of miniCues(prev, view)) {
          if (now - (this.at[cue] ?? 0) < (GAP_MS[cue] ?? 0)) continue;
          this.at[cue] = now;
          this.out.effect(cue);
        }
    }
    const cue = clockCue(view, now);
    const ring =
      view.kind === 'brawl' ||
      view.kind === 'race' ||
      view.kind === 'pong' ||
      view.kind === 'hexfall'
        ? (view.world as { momentUntil: number } | undefined)
        : undefined;
    const end =
      view.phase === 'countdown'
        ? view.countdownEnds
        : (ring?.momentUntil ??
          (view.world as { until?: number } | undefined)?.until ??
          view.endsAt);
    const second = cue === null ? '' : `${view.phase}:${Math.ceil((end - now) / 1000)}`;
    if (second && second !== this.second) {
      if (cue === 'count') this.out.effect('count');
      else if (cue !== null) this.out.tick(cue);
    }
    this.second = second;
    if (view.phase !== 'play' || now < this.ambientAt) return;
    if (
      view.kind === 'soccer' ||
      view.kind === 'capture_flag' ||
      view.kind === 'volleyball' ||
      view.kind === 'brawl' ||
      view.kind === 'race'
    ) {
      // The stand never stops talking.
      this.ambientAt = now + 4000;
      this.out.effect('murmur');
    } else if (view.kind === 'shooter') {
      this.ambientAt = now + 500;
      if ((view.world as PublicShooterWorld | undefined)?.bombs.length) this.out.effect('bombtick');
    }
  }
}
