import { buildBus, withBus } from './bus';
import { soundManager, type EffectName } from './index';
import { renderSong } from './music';
import { TRACKS, type MusicFlavor } from './tracks';

/**
 * Listens to the sounds with numbers: renders each one offline and returns how loud it
 * is (peak and RMS, 1 = the ceiling). Opened by `/sounds?debug=1` as `megaMeasure()`,
 * to catch a song or an effect that is silent, cracks, or drowns the others.
 */
const level = (b: AudioBuffer) => {
  let peak = 0;
  let sum = 0;
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const v = Math.abs(d[i]);
    if (v > peak) peak = v;
    sum += v * v;
  }
  return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(3) };
};

export async function measureSongs(seconds = 8) {
  const out: Record<string, { peak: number; rms: number }> = {};
  for (const f of Object.keys(TRACKS) as MusicFlavor[])
    out[f] = level(await renderSong(f, seconds, 3));
  return out;
}

export async function measureEffects(names: readonly EffectName[], seconds = 2) {
  const out: Record<string, { peak: number; rms: number }> = {};
  for (const n of names) {
    const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100);
    withBus(buildBus(ctx), () => soundManager.effect(n));
    out[n] = level(await ctx.startRendering());
  }
  return out;
}
