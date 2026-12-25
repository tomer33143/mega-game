'use client';

import { useEffect, useRef } from 'react';
import type { EveningState } from '@/lib/evening/evening';
import { winTier } from '@/lib/evening/fx';
import { soundManager } from '@/lib/sound';
import { setMusicLevel } from '@/lib/sound/bus';
import { tableMusic, type MusicFlavor } from '@/lib/sound/music';

/** The last seconds of a bet that tick aloud, and the ones where the music fills up. */
const TICK_FROM = 5;
const HOT_FROM = 8;

/**
 * The evening's own song for the moment. While a game runs, its stage brings its own
 * (`tableMusic.setFlavor`), so there is none here: a stage that asks for quiet gets it.
 */
export function songOf(
  e: Pick<EveningState, 'phase' | 'currentGame' | 'choice'>,
): [MusicFlavor | null, number] {
  switch (e.phase) {
    case 'lobby':
      return ['city', 2];
    case 'choosing':
      return e.choice?.rules ? ['rules', 2] : ['city', 1];
    case 'betting':
    case 'buyin':
      return ['bets', 1];
    case 'reveal':
      return ['tension', 1];
    case 'playing':
      return [null, 0];
    case 'results':
      return ['party', 2];
    case 'duel':
      return ['tension', 2];
    case 'halftime':
      return ['party', 1];
    case 'wheel':
      return ['wheel', 2];
    case 'finished':
      return ['party', 3];
    default:
      return [null, 0];
  }
}

/**
 * Directs the sound of the evening around the games (the TV only): which song plays
 * in every phase, the clock that ticks at the end of the bets, the coins that pour out
 * with the prizes and the sigh for whoever was one place short.
 */
export function useShowSound(evening: EveningState) {
  const [song, heat] = songOf(evening);
  const { phase, phaseEndsAt } = evening;
  const paused = !!evening.paused;
  const bidding = phase === 'betting' || phase === 'buyin';

  useEffect(() => {
    tableMusic.setBase(song, heat);
  }, [song, heat]);
  useEffect(() => () => tableMusic.setBase(null), []);
  useEffect(() => setMusicLevel(paused ? 0.25 : 1), [paused]);

  // The bets close: the drums fill up, then every second counts.
  useEffect(() => {
    if (!bidding || !phaseEndsAt || paused) return;
    let last = 99;
    const timer = setInterval(() => {
      const left = Math.ceil((phaseEndsAt - Date.now()) / 1000);
      if (left === last || left < 1) return;
      last = left;
      if (left <= HOT_FROM) tableMusic.setBase('bets', 3);
      if (left <= TICK_FROM) soundManager.tick(1 - left / (TICK_FROM + 1));
    }, 100);
    return () => clearInterval(timer);
  }, [bidding, phaseEndsAt, paused]);

  const first = useRef(true);
  const result = evening.lastResult;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (phase === 'reveal') soundManager.effect('riser');
    if (phase !== 'results' || !result) return;
    const best = Math.max(0, ...Object.values(result.net));
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    // The banner of a big win has its own coins.
    if (best > 0 && !winTier(best))
      timers.push(setTimeout(() => soundManager.effect('coins'), 700));
    if (result.extras?.nearMiss.length)
      timers.push(setTimeout(() => soundManager.effect('aww'), 2600));
    return () => timers.forEach(clearTimeout);
    // Once per phase of each game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, evening.gameNumber]);
}
