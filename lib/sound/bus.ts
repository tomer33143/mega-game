/**
 * The one mixer every sound goes through: music and effects each have a bus, both can
 * send to a small room (reverb), and a compressor holds the total together so ten
 * things at once stay loud but never crack. Big moments duck the music for a second.
 */
export interface AudioBus {
  ctx: BaseAudioContext;
  music: GainNode;
  sfx: GainNode;
  /** Send here (through a gain) for echo. */
  verb: AudioNode;
  noise: AudioBuffer;
}

export const MUSIC_LEVEL = 0.5;
export const SFX_LEVEL = 2;

/** Builds the mixer on any context (the live one, or an offline one that measures). */
export function buildBus(ctx: BaseAudioContext, withRoom = true): AudioBus {
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -16;
  out.ratio.value = 5;
  out.attack.value = 0.004;
  out.release.value = 0.18;
  const trim = ctx.createGain();
  trim.gain.value = 0.9;
  out.connect(trim).connect(ctx.destination);

  const music = ctx.createGain();
  music.gain.value = MUSIC_LEVEL;
  music.connect(out);
  const sfx = ctx.createGain();
  sfx.gain.value = SFX_LEVEL;
  sfx.connect(out);

  const len = Math.floor(ctx.sampleRate * 1);
  const noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < len; i++) nd[i] = Math.random() * 2 - 1;

  const verb = ctx.createGain();
  if (withRoom) {
    // A room made of decaying noise, a little different in each ear.
    const irLen = Math.floor(ctx.sampleRate * 1.5);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++)
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2) * (i < 400 ? i / 400 : 1);
    }
    const room = ctx.createConvolver();
    room.buffer = ir;
    const back = ctx.createGain();
    back.gain.value = 0.55;
    verb.connect(room).connect(back).connect(out);
  }
  return { ctx, music, sfx, verb, noise };
}

let live: (AudioBus & { ctx: AudioContext }) | null = null;

/** The live mixer (null on the server and where there is no Web Audio). */
export function audioBus(): (AudioBus & { ctx: AudioContext }) | null {
  if (typeof window === 'undefined') return null;
  if (!live) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      const ctx = new Ctx();
      // A weak phone does without the room.
      const phone = document.documentElement.classList.contains('phone-screen');
      live = buildBus(ctx, !phone) as AudioBus & { ctx: AudioContext };
      live.music.gain.value = musicGain();
      live.sfx.gain.value = SFX_LEVEL * getVolumes().sfx;
      // The TV was unplugged, or the sound card went away: start over with a new mixer.
      ctx.addEventListener('error', () => {
        if (live?.ctx !== ctx) return;
        live = null;
        void ctx.close().catch(() => {});
      });
      // Browsers start audio only after a touch or a key: the first one wakes it.
      const wake = () => {
        if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      };
      for (const e of ['pointerdown', 'keydown', 'touchend'])
        window.addEventListener(e, wake, { passive: true });
    } catch {
      return null;
    }
  }
  if (live.ctx instanceof AudioContext && live.ctx.state === 'suspended')
    void live.ctx.resume().catch(() => {});
  return live;
}

let level = 1;

/** What the TV's owner chose (0..1 each), kept on this computer. */
export interface Volumes {
  music: number;
  sfx: number;
}
const VOLUME_KEY = 'mega_game_volume_v1';
let volumes: Volumes | null = null;
const part = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : 1);

export function getVolumes(): Volumes {
  if (volumes) return volumes;
  let saved: Partial<Volumes> = {};
  try {
    saved = JSON.parse(window.localStorage.getItem(VOLUME_KEY) ?? '{}') as Partial<Volumes>;
  } catch {
    /* private mode, or nothing saved */
  }
  return (volumes = { music: part(saved?.music), sfx: part(saved?.sfx) });
}

export function setVolumes(next: Volumes): void {
  volumes = { music: part(next.music), sfx: part(next.sfx) };
  try {
    window.localStorage.setItem(VOLUME_KEY, JSON.stringify(volumes));
  } catch {
    /* private mode */
  }
  if (!live) return;
  const t = live.ctx.currentTime;
  live.music.gain.cancelScheduledValues(t);
  live.music.gain.setTargetAtTime(musicGain(), t, 0.05);
  live.sfx.gain.setTargetAtTime(SFX_LEVEL * volumes.sfx, t, 0.05);
}

const musicGain = () => MUSIC_LEVEL * level * getVolumes().music;

/** The music's own volume, 0..1 (a paused game turns it down). */
export function setMusicLevel(k: number): void {
  level = k;
  if (!live) return;
  const t = live.ctx.currentTime;
  live.music.gain.cancelScheduledValues(t);
  live.music.gain.setTargetAtTime(musicGain(), t, 0.25);
}

/** The music steps back for `seconds` under a big moment, then returns. */
export function duckMusic(seconds: number, to = 0.3): void {
  if (!live) return;
  const t = live.ctx.currentTime;
  const g = live.music.gain;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(musicGain() * to, t, 0.03);
  g.setTargetAtTime(musicGain(), t + seconds, 0.35);
}

/** Runs `fn` with every sound going to another mixer (an offline one, to measure it). */
export function withBus(bus: AudioBus, fn: () => void): void {
  const keep = live;
  live = bus as typeof live;
  try {
    fn();
  } finally {
    live = keep;
  }
}
