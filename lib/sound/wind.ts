import { audioBus } from './bus';

/**
 * Stage 18: air that moves and never repeats. While people count in their heads nothing
 * may keep a beat, so the wind changes at random moments, by random amounts.
 * Returns a function that lets it die down.
 */
export function startWind(muted = false): () => void {
  const bus = muted ? null : audioBus();
  if (!bus) return () => {};
  const { ctx } = bus;
  const voices = [320, 760].map((freq, i) => {
    const src = ctx.createBufferSource();
    src.buffer = bus.noise;
    src.loop = true;
    // The loop itself must not be heard as a beat: two lengths that never meet.
    src.loopEnd = 1 - i * 0.137;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = freq;
    band.Q.value = 0.7;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    src.connect(band).connect(amp).connect(bus.sfx);
    src.start(0, Math.random() * 0.5);
    return { src, band, amp, freq };
  });
  let timer: ReturnType<typeof setTimeout>;
  const blow = () => {
    for (const v of voices) {
      const slow = 0.8 + Math.random() * 1.6;
      v.amp.gain.setTargetAtTime(0.012 + Math.random() * 0.03, ctx.currentTime, slow);
      v.band.frequency.setTargetAtTime(v.freq * (0.7 + Math.random() * 0.7), ctx.currentTime, slow);
    }
    timer = setTimeout(blow, 700 + Math.random() * 2600);
  };
  blow();
  return () => {
    clearTimeout(timer);
    for (const v of voices) {
      v.amp.gain.cancelScheduledValues(ctx.currentTime);
      v.amp.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      v.src.stop(ctx.currentTime + 1);
    }
  };
}
