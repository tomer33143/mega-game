'use client';

import { Howl, Howler } from 'howler';

import { debugLog } from '@/lib/debug/log';
import { audioBus, duckMusic, getVolumes, setVolumes, type Volumes } from './bus';
import {
  DEFAULT_TRANSITION,
  GAME_TRANSITIONS,
  ROUND_TICK,
  ToneSpec,
  arpeggio,
  wavUri,
} from './tones';

type SoundEffectName = 'join' | 'click' | 'transition' | 'round' | 'error';

export const EFFECT_NAMES = [
  'pop',
  'liftoff',
  'lock',
  'whoosh',
  'shimmer',
  'land',
  'win',
  'lose',
  'reveal',
  'fire',
  'card',
  'knock',
  'heartbeat',
  'turn',
  'boom',
  'cashout',
  'correct',
  'wrong',
  'ball',
  'jackpot',
  'slash',
  'grab',
  'buzz',
  'rattle',
  'cheat',
  'bull',
  'lift',
  'cheer',
  'bust',
  'slam',
  'yaniv',
  'assaf',
  'queen',
  'cut',
  'siren',
  'crown',
  'coins',
  'riser',
  'drumroll',
  'tada',
  'aww',
  'final',
  'count',
  'go',
  'eat',
  'ko',
  'shot',
  'hit',
  'blast',
  'powerup',
  'bombtick',
  'kick',
  'tackle',
  'dash',
  'whistle',
  'goal',
  'murmur',
  'punch',
  'swing',
  'bell',
  'crumble',
  'hop',
  'volley',
  'thud',
  'wheelwin',
  'wheelnone',
] as const;
export type EffectName = (typeof EFFECT_NAMES)[number];

const MUTED_KEY = 'mega_game_muted_v1';
const VIBRATE_KEY = 'mega_game_vibrate_v1';
const TRANSITION_KEY = 'mega_game_transition_v1';

class SoundManager {
  private muted = false;
  private cache = new Map<SoundEffectName, Howl>();

  private getAudioContext(): AudioContext | null {
    return audioBus()?.ctx ?? null;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(muted);
    try {
      window.localStorage.setItem(MUTED_KEY, muted ? '1' : '');
    } catch {
      /* private mode */
    }
  }

  /** Quiet stays quiet after a refresh. Returns whether it is muted. */
  public restoreMuted(): boolean {
    try {
      if (window.localStorage.getItem(MUTED_KEY)) {
        this.muted = true;
        Howler.mute(true);
      }
    } catch {
      /* private mode */
    }
    Howler.volume(getVolumes().sfx);
    return this.muted;
  }

  /** The TV's own music and effects volume, 0..1. */
  public setVolumes(v: Volumes): void {
    setVolumes(v);
    Howler.volume(v.sfx);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /** The between-games sound picked on /sounds (stage 5.5). */
  public transitionVariant(): string {
    if (typeof window === 'undefined') return DEFAULT_TRANSITION;
    try {
      const v = window.localStorage.getItem(TRANSITION_KEY);
      return v && GAME_TRANSITIONS[v] ? v : DEFAULT_TRANSITION;
    } catch {
      return DEFAULT_TRANSITION;
    }
  }

  public setTransitionVariant(v: string): void {
    if (!GAME_TRANSITIONS[v]) return;
    try {
      window.localStorage.setItem(TRANSITION_KEY, v);
    } catch {
      /* private mode */
    }
    this.cache.delete('transition');
  }

  /** Plays a between-games variant once (the /sounds page). */
  public preview(spec: ToneSpec): void {
    if (typeof window === 'undefined') return;
    this.getAudioContext();
    try {
      new Howl({ src: [wavUri(spec)], format: ['wav'], volume: 0.7 }).play();
    } catch {
      /* no audio */
    }
  }

  private specFor(name: SoundEffectName): ToneSpec {
    switch (name) {
      case 'join':
        return arpeggio([523.25, 659.25, 783.99, 1046.5], 0.36, 0.22);
      case 'click':
        return arpeggio([640, 820], 0.08, 0.14);
      case 'transition':
        return GAME_TRANSITIONS[this.transitionVariant()].spec;
      case 'round':
        return ROUND_TICK;
      case 'error':
        return arpeggio([260, 196], 0.22, 0.18);
    }
  }

  public play(name: SoundEffectName): void {
    if (this.muted || typeof window === 'undefined') return;
    this.getAudioContext();
    if (name === 'transition') duckMusic(0.7);

    let howl = this.cache.get(name) ?? null;
    if (!howl) {
      try {
        howl = new Howl({ src: [wavUri(this.specFor(name))], format: ['wav'], volume: 0.7 });
        this.cache.set(name, howl);
      } catch {
        howl = null;
      }
    }

    howl?.play();
  }

  /**
   * Low-latency synthesized effects (Web Audio) for things that fire often: chip
   * clicks on the slider, the betting heartbeat, the coin toss. `room` 0..1 is how much
   * of it echoes. A square or a saw is doubled a hair out of tune, which makes it wide.
   */
  private blip(opts: {
    freq: number;
    endFreq?: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
    delay?: number;
    room?: number;
  }): void {
    if (this.muted) return;
    const bus = audioBus();
    if (!bus) return;
    const { ctx } = bus;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const type = opts.type ?? 'sine';
    const harsh = type === 'square' || type === 'sawtooth';
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(opts.gain * (harsh ? 0.62 : 1), t0 + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);
    for (const cents of harsh ? [-6, 7] : [0]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.detune.value = cents;
      osc.frequency.setValueAtTime(opts.freq, t0);
      if (opts.endFreq)
        osc.frequency.exponentialRampToValueAtTime(opts.endFreq, t0 + opts.duration);
      osc.connect(amp);
      osc.start(t0);
      osc.stop(t0 + opts.duration + 0.02);
    }
    let out: AudioNode = amp;
    if (harsh) {
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 5200;
      out = amp.connect(soft);
    }
    out.connect(bus.sfx);
    const room = opts.room ?? (opts.duration > 0.12 ? 0.3 : 0.1);
    if (room > 0) {
      const send = ctx.createGain();
      send.gain.value = room;
      out.connect(send).connect(bus.verb);
    }
  }

  /** Filtered noise (a card's swish, a crowd, a blast); `low` makes it a soft puff. */
  private noise(
    duration: number,
    gain: number,
    cutoff: number,
    low = false,
    o: { delay?: number; to?: number; band?: number; attack?: number; room?: number } = {},
  ): void {
    if (this.muted) return;
    const bus = audioBus();
    if (!bus) return;
    const { ctx } = bus;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = bus.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.band ? 'bandpass' : low ? 'lowpass' : 'highpass';
    if (o.band) filter.Q.value = o.band;
    filter.frequency.setValueAtTime(cutoff, t0);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t0 + duration);
    const amp = ctx.createGain();
    const attack = Math.min(o.attack ?? 0.003, duration * 0.8);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(amp).connect(bus.sfx);
    if (o.room !== 0) {
      const send = ctx.createGain();
      send.gain.value = o.room ?? 0.2;
      amp.connect(send).connect(bus.verb);
    }
    src.start(t0, Math.random() * 0.8);
    src.stop(t0 + duration + 0.02);
  }

  /** Notes one after the other. */
  private run(
    notes: number[],
    gap: number,
    o: { duration?: number; gain?: number; type?: OscillatorType; delay?: number } = {},
  ): void {
    notes.forEach((freq, i) =>
      this.blip({
        freq,
        duration: o.duration ?? 0.3,
        gain: o.gain ?? 0.12,
        type: o.type ?? 'triangle',
        delay: (o.delay ?? 0) + i * gap,
      }),
    );
  }

  /** A stand full of people: a swell of voices, `size` 0..1. */
  private crowd(seconds: number, size: number, delay = 0): void {
    this.noise(seconds, 0.2 * size, 700, false, { band: 0.8, attack: seconds * 0.25, delay });
    this.noise(seconds * 0.9, 0.13 * size, 1500, false, {
      band: 1.4,
      attack: seconds * 0.2,
      delay,
      to: 1100,
    });
  }

  /** Clack of chips; `level` 0..1 raises the pitch as the bet grows. */
  public chip(level = 0): void {
    const base = 1800 + level * 1400;
    this.blip({ freq: base, endFreq: base * 0.6, duration: 0.035, gain: 0.12, type: 'triangle' });
    this.blip({
      freq: base * 1.3,
      endFreq: base * 0.7,
      duration: 0.03,
      gain: 0.08,
      type: 'triangle',
      delay: 0.025,
    });
  }

  private wheelTickAt = 0;
  /** A peg of the wheel: a small wooden knock, softer and lower as the wheel slows down. */
  public wheelTick(speed = 0): void {
    const now = Date.now();
    // While it is fast the pegs would blur into a buzz.
    if (now - this.wheelTickAt < 75) return;
    this.wheelTickAt = now;
    const freq = 330 + speed * 150;
    this.blip({ freq, endFreq: freq * 0.72, duration: 0.07, gain: 0.1, type: 'sine', room: 0.08 });
    this.noise(0.018, 0.03, 1500, true, { room: 0 });
  }

  /** Timer heartbeat; `urgency` 0..1 makes it louder and higher. */
  public tick(urgency = 0): void {
    this.blip({
      freq: 660 + urgency * 520,
      duration: 0.07,
      gain: 0.05 + urgency * 0.16,
      type: 'sine',
    });
  }

  /**
   * Crash: one soft glass note per step of the climb. `step` walks up a
   * pentatonic scale (two octaves, then it stays high and alternates), so the
   * tension is in the notes coming faster and higher, not in loudness.
   */
  public climb(step: number): void {
    const SCALE = [0, 2, 4, 7, 9];
    const top = SCALE.length * 2;
    const i = step < top ? step : top - 1 - (step % 2);
    const semis = SCALE[i % SCALE.length] + 12 * Math.floor(i / SCALE.length);
    const f = 523.25 * Math.pow(2, semis / 12);
    this.blip({ freq: f, duration: 0.5, gain: 0.05, type: 'sine' });
    this.blip({ freq: f * 2, duration: 0.22, gain: 0.015, type: 'sine', delay: 0.005 });
  }

  public effect(name: EffectName): void {
    debugLog(`sound ${name}`);
    switch (name) {
      case 'pop':
        // Crash: a soft "poof" and a little falling slide (it happens every round,
        // so it is friendly rather than loud).
        this.noise(0.35, 0.16, 700, true);
        this.blip({
          freq: 520,
          endFreq: 140,
          duration: 0.55,
          gain: 0.1,
          type: 'sine',
          delay: 0.04,
        });
        [1318.5, 1046.5, 784].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.18, gain: 0.03, type: 'sine', delay: 0.12 + i * 0.07 }),
        );
        break;
      case 'liftoff':
        this.noise(0.9, 0.14, 500, true);
        this.blip({ freq: 196, endFreq: 392, duration: 0.8, gain: 0.1, type: 'sine' });
        break;
      case 'boom':
        // Rocket explosion: a deep thump under a burst of noise.
        duckMusic(1);
        this.blip({ freq: 120, endFreq: 28, duration: 1, gain: 0.6 });
        this.noise(0.9, 0.42, 2600, true, { to: 200 });
        this.noise(0.12, 0.25, 3000);
        break;
      case 'cashout':
        [1046.5, 1318.5, 1568, 2093].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.16, gain: 0.12, type: 'square', delay: i * 0.05 }),
        );
        break;
      case 'correct':
        this.run([659.25, 987.77, 1318.5], 0.09, { duration: 0.32, gain: 0.17 });
        this.blip({ freq: 2637, duration: 0.5, gain: 0.05, delay: 0.2, room: 0.6 });
        break;
      case 'wrong':
        this.blip({ freq: 196, endFreq: 150, duration: 0.35, gain: 0.16, type: 'square' });
        break;
      case 'ball':
        // Roulette ball rattling over a pocket divider.
        this.blip({ freq: 3200, endFreq: 2600, duration: 0.02, gain: 0.21, type: 'triangle' });
        break;
      case 'jackpot':
        // Everything at once: a hit, a run up, bells, coins and a crowd.
        duckMusic(2);
        this.blip({ freq: 120, endFreq: 40, duration: 0.5, gain: 0.5 });
        this.run([523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093], 0.07, {
          duration: 0.3,
          gain: 0.13,
          type: 'square',
        });
        [523.25, 659.25, 783.99, 1046.5].forEach((f) =>
          this.blip({ freq: f, duration: 1.2, gain: 0.08, type: 'sawtooth', delay: 0.5 }),
        );
        for (let i = 0; i < 10; i++)
          this.blip({
            freq: i % 2 ? 2637 : 3136,
            duration: 0.2,
            gain: 0.04,
            delay: 0.5 + i * 0.08,
          });
        this.crowd(1.9, 0.8, 0.3);
        this.effect('coins');
        break;
      case 'slash':
        // Stage 6, a card slapped down hard: a bright swish and a thud.
        this.noise(0.12, 0.22, 3200);
        this.blip({
          freq: 180,
          endFreq: 70,
          duration: 0.12,
          gain: 0.25,
          type: 'sine',
          delay: 0.06,
        });
        break;
      case 'grab':
        // The stick grabbed: a wooden knock under a shock wave.
        this.blip({ freq: 420, endFreq: 260, duration: 0.09, gain: 0.35, type: 'triangle' });
        this.blip({ freq: 90, endFreq: 40, duration: 0.6, gain: 0.45, type: 'sine', delay: 0.02 });
        this.noise(0.45, 0.18, 1400, true);
        break;
      case 'buzz':
        // A wrong grab: a harsh two-tone buzzer.
        this.blip({ freq: 140, duration: 0.25, gain: 0.2, type: 'sawtooth' });
        this.blip({ freq: 110, duration: 0.4, gain: 0.2, type: 'sawtooth', delay: 0.22 });
        break;
      case 'rattle':
        // Stage 7, dice shaken in a leather cup: a run of little clicks over a rumble.
        this.noise(0.5, 0.08, 400, true);
        for (let i = 0; i < 9; i++)
          this.blip({
            freq: 1800 + ((i * 337) % 900),
            endFreq: 1200,
            duration: 0.025,
            gain: 0.09,
            type: 'triangle',
            delay: i * 0.05 + (i % 3) * 0.012,
          });
        break;
      case 'cheat':
        duckMusic(1.2);
        // "צ'יט!": a hard slam on the table and a falling brass stab.
        this.blip({ freq: 110, endFreq: 45, duration: 0.4, gain: 0.5, type: 'sine' });
        this.noise(0.18, 0.3, 1500, true);
        [392, 370, 311].forEach((f, i) =>
          this.blip({
            freq: f,
            duration: 0.22,
            gain: 0.12,
            type: 'sawtooth',
            delay: 0.06 + i * 0.1,
          }),
        );
        break;
      case 'bull':
        // "בול!": a bright gong and a rising sparkle.
        this.blip({ freq: 196, duration: 1.1, gain: 0.25, type: 'sine' });
        this.blip({ freq: 294, duration: 0.9, gain: 0.1, type: 'sine', delay: 0.01 });
        [1046.5, 1318.5, 1568, 2093].forEach((f, i) =>
          this.blip({
            freq: f,
            duration: 0.3,
            gain: 0.06,
            type: 'triangle',
            delay: 0.1 + i * 0.06,
          }),
        );
        break;
      case 'lift':
        // A cup lifted off the table: a short hollow pop.
        this.blip({ freq: 340, endFreq: 520, duration: 0.09, gain: 0.288, type: 'sine' });
        break;
      case 'cheer':
        // A small crowd: voices, claps and a fanfare.
        duckMusic(1);
        this.crowd(1.7, 1);
        for (let i = 0; i < 14; i++)
          this.noise(0.03, 0.09, 1900, false, {
            band: 1.2,
            delay: 0.15 + i * 0.09 + (i % 3) * 0.02,
          });
        this.run([523.25, 659.25, 783.99, 1046.5], 0.08, {
          duration: 0.32,
          gain: 0.12,
          delay: 0.1,
        });
        break;
      case 'bust':
        // Blackjack, over 21: a soft, friendly "oh no": three falling glass notes and a
        // little slide down, no thump.
        [659.25, 587.33, 493.88].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.26, gain: 0.07, type: 'sine', delay: i * 0.14 }),
        );
        this.blip({
          freq: 392,
          endFreq: 330,
          duration: 0.55,
          gain: 0.06,
          type: 'triangle',
          delay: 0.42,
        });
        break;
      case 'slam':
        // Stage 8, a card slapped on the pile: a crisp smack and a bright tick.
        this.noise(0.09, 0.3, 3200);
        this.blip({ freq: 240, endFreq: 120, duration: 0.08, gain: 0.25, type: 'triangle' });
        this.blip({ freq: 1760, duration: 0.12, gain: 0.06, type: 'sine', delay: 0.05 });
        break;
      case 'yaniv':
        duckMusic(0.9);
        // "יניב!": a short brass call.
        [392, 523.25, 659.25, 783.99].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.22, gain: 0.11, type: 'sawtooth', delay: i * 0.08 }),
        );
        this.blip({ freq: 1046.5, duration: 0.6, gain: 0.08, type: 'triangle', delay: 0.34 });
        break;
      case 'assaf':
        // "אסאף!": the call turned around, a cheeky twist down and up.
        this.blip({ freq: 784, endFreq: 392, duration: 0.3, gain: 0.12, type: 'triangle' });
        this.blip({
          freq: 392,
          endFreq: 988,
          duration: 0.35,
          gain: 0.12,
          type: 'triangle',
          delay: 0.3,
        });
        this.noise(0.5, 0.06, 1200, true);
        break;
      case 'cut':
        // Stage 9, "חתך!": a laser sweep through the pile and a hiss.
        this.blip({ freq: 2400, endFreq: 180, duration: 0.28, gain: 0.12, type: 'sawtooth' });
        this.noise(0.22, 0.2, 5200);
        this.blip({ freq: 90, endFreq: 50, duration: 0.25, gain: 0.22, type: 'sine', delay: 0.06 });
        break;
      case 'siren':
        // Finished with a 2: a comic siren, up and down twice.
        [0, 0.36].forEach((d) => {
          this.blip({
            freq: 660,
            endFreq: 990,
            duration: 0.18,
            gain: 0.09,
            type: 'square',
            delay: d,
          });
          this.blip({
            freq: 990,
            endFreq: 660,
            duration: 0.18,
            gain: 0.09,
            type: 'square',
            delay: d + 0.18,
          });
        });
        break;
      case 'crown':
        duckMusic(0.8);
        // A new president: a bright little fanfare.
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.3, gain: 0.09, type: 'triangle', delay: i * 0.09 }),
        );
        break;
      case 'queen':
        duckMusic(1.6);
        // The black queen revealed: a deep dark chord and a sweep.
        [65.4, 98, 155.6].forEach((f) =>
          this.blip({ freq: f, duration: 1.4, gain: 0.18, type: 'sawtooth' }),
        );
        this.noise(1.1, 0.12, 600, true);
        this.blip({
          freq: 1200,
          endFreq: 200,
          duration: 0.9,
          gain: 0.05,
          type: 'sine',
          delay: 0.1,
        });
        break;
      case 'coins':
        // Coins pouring out: bright clinks, thick and then thin.
        for (let i = 0; i < 26; i++) {
          const f = 2100 + ((i * 733) % 2300);
          const delay = 0.02 + Math.pow(i / 26, 1.35) * 1.5;
          this.blip({ freq: f, duration: 0.09, gain: 0.088, type: 'triangle', delay });
          this.blip({ freq: f * 1.51, duration: 0.06, gain: 0.04, delay: delay + 0.01 });
        }
        break;
      case 'riser':
        // Two seconds that lean forward.
        this.noise(2, 0.2, 300, false, { band: 1.2, to: 5200, attack: 1.7 });
        this.blip({ freq: 110, endFreq: 660, duration: 2, gain: 0.07, type: 'sawtooth' });
        break;
      case 'drumroll':
        duckMusic(1.7);
        for (let i = 0; i < 30; i++)
          this.noise(0.06, 0.049 + i * 0.0042, 1700, false, { band: 0.8, delay: i * 0.052 });
        this.blip({ freq: 150, endFreq: 48, duration: 0.4, gain: 0.35, delay: 1.6 });
        this.noise(1, 0.112, 5200, false, { delay: 1.6 });
        break;
      case 'tada':
        // The banner of a big win.
        duckMusic(1.8);
        this.blip({ freq: 140, endFreq: 45, duration: 0.4, gain: 0.5 });
        [392, 523.25, 659.25].forEach((f) =>
          this.blip({ freq: f, duration: 0.16, gain: 0.11, type: 'sawtooth' }),
        );
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f) =>
          this.blip({ freq: f, duration: 1.3, gain: 0.08, type: 'sawtooth', delay: 0.2 }),
        );
        this.noise(1.3, 0.12, 5600, false, { delay: 0.2 });
        this.effect('coins');
        this.crowd(1.8, 0.8, 0.2);
        break;
      case 'aww':
        // So close: the crowd sighs, two notes slide down.
        this.noise(1.2, 0.256, 900, false, { band: 1.6, to: 420, attack: 0.18 });
        this.blip({ freq: 440, endFreq: 330, duration: 0.6, gain: 0.128, type: 'triangle' });
        this.blip({ freq: 349, endFreq: 262, duration: 0.7, gain: 0.112, type: 'triangle' });
        break;
      case 'final':
        // The last stretch begins: a gong and a rising call.
        duckMusic(0.8);
        this.blip({ freq: 98, duration: 1.8, gain: 0.34, room: 0.8 });
        this.blip({ freq: 147, duration: 1.4, gain: 0.14, type: 'triangle', room: 0.8 });
        this.run([587.33, 698.46, 880], 0.1, { duration: 0.3, gain: 0.12, type: 'square' });
        break;
      case 'count':
        this.blip({ freq: 523.25, duration: 0.2, gain: 0.22, type: 'square' });
        this.blip({ freq: 110, endFreq: 60, duration: 0.18, gain: 0.35 });
        break;
      case 'go':
        duckMusic(0.5);
        [523.25, 783.99, 1046.5].forEach((f) =>
          this.blip({ freq: f, duration: 0.6, gain: 0.13, type: 'square' }),
        );
        this.blip({ freq: 130, endFreq: 40, duration: 0.45, gain: 0.5 });
        this.noise(0.6, 0.14, 4200);
        break;
      case 'eat': {
        // A bite of candy: a tiny pop, never twice the same.
        const f = 620 * Math.pow(2, [0, 2, 4, 7, 9, 12][Math.floor(Math.random() * 6)] / 12);
        this.blip({ freq: f, endFreq: f * 1.7, duration: 0.07, gain: 0.17 });
        break;
      }
      case 'ko':
        // Somebody fell: a crunch, a drop, and a cheeky tail.
        this.noise(0.25, 0.3, 2400, true, { to: 300 });
        this.blip({ freq: 520, endFreq: 70, duration: 0.45, gain: 0.22, type: 'square' });
        this.run([392, 311.13], 0.11, { duration: 0.16, gain: 0.08, delay: 0.4 });
        break;
      case 'shot':
        this.noise(0.07, 0.34, 1800, false, { band: 0.7 });
        this.blip({ freq: 880, endFreq: 190, duration: 0.09, gain: 0.18, type: 'square' });
        break;
      case 'hit':
        this.blip({ freq: 240, endFreq: 80, duration: 0.14, gain: 0.51, type: 'triangle' });
        this.noise(0.06, 0.34, 1100, false, { band: 1 });
        break;
      case 'blast':
        this.blip({ freq: 105, endFreq: 28, duration: 0.8, gain: 0.55 });
        this.noise(0.8, 0.4, 1900, true, { to: 160 });
        break;
      case 'powerup':
        this.run([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.055, {
          duration: 0.2,
          gain: 0.09,
          type: 'square',
        });
        break;
      case 'bombtick':
        this.blip({ freq: 1480, duration: 0.05, gain: 0.16, type: 'square' });
        break;
      case 'kick':
        // A boot on leather.
        this.blip({ freq: 210, endFreq: 62, duration: 0.13, gain: 0.5 });
        this.noise(0.05, 0.2, 1300, false, { band: 0.8 });
        break;
      case 'punch':
        // A big glove: a thud with a slap on top.
        this.blip({ freq: 190, endFreq: 48, duration: 0.17, gain: 0.6 });
        this.noise(0.07, 0.4, 1500, false, { band: 0.8 });
        this.blip({ freq: 520, endFreq: 140, duration: 0.06, gain: 0.16, type: 'square' });
        break;
      case 'swing':
        this.noise(0.13, 0.17, 700, false, { band: 1.4, to: 2200, attack: 0.03 });
        break;
      case 'bell':
        // The ringside bell, twice.
        for (const d of [0, 0.2]) {
          this.blip({ freq: 1244.5, duration: 0.7, gain: 0.13, delay: d });
          this.blip({ freq: 3350, duration: 0.25, gain: 0.05, delay: d });
          this.blip({ freq: 2090, duration: 0.4, gain: 0.05, type: 'triangle', delay: d });
        }
        break;
      case 'crumble': {
        // A stone slab gives way: a crack and a few falling pebbles, never twice the same.
        const f = 0.85 + Math.random() * 0.35;
        this.noise(0.09, 0.26, 1500 * f, false, { band: 1.1, to: 500 });
        this.blip({ freq: 230 * f, endFreq: 90 * f, duration: 0.12, gain: 0.2, type: 'triangle' });
        for (const d of [0.09, 0.16])
          this.blip({ freq: 640 * f, endFreq: 330 * f, duration: 0.04, gain: 0.05, delay: d });
        break;
      }
      case 'hop':
        this.blip({ freq: 260, endFreq: 620, duration: 0.13, gain: 0.13 });
        break;
      case 'volley':
        // Fingers on a soft ball.
        this.blip({ freq: 330, endFreq: 190, duration: 0.1, gain: 0.36 });
        this.noise(0.04, 0.12, 1700, false, { band: 0.8 });
        break;
      case 'thud':
        // The ball in the sand.
        this.blip({ freq: 120, endFreq: 42, duration: 0.2, gain: 0.5 });
        this.noise(0.28, 0.24, 2600, true, { to: 500 });
        break;
      case 'tackle':
        this.noise(0.22, 0.32, 700, false, { band: 0.9, to: 260 });
        this.blip({ freq: 130, endFreq: 70, duration: 0.12, gain: 0.448 });
        break;
      case 'dash':
        this.noise(0.2, 0.312, 900, false, { band: 1.6, to: 3800, attack: 0.05 });
        break;
      case 'whistle':
        // The referee: two close tones that flutter.
        for (let i = 0; i < 9; i++) {
          this.blip({ freq: 2350, duration: 0.05, gain: 0.07, type: 'square', delay: i * 0.04 });
          this.blip({ freq: 2510, duration: 0.05, gain: 0.05, delay: i * 0.04 + 0.02 });
        }
        break;
      case 'goal':
        // The stand explodes; the horn; the tune.
        duckMusic(2.6, 0.2);
        this.crowd(3.4, 1.7);
        [220, 277.18, 329.63].forEach((f) =>
          this.blip({ freq: f, duration: 1.2, gain: 0.12, type: 'sawtooth' }),
        );
        this.run([659.25, 659.25, 659.25, 880], 0.17, {
          duration: 0.3,
          gain: 0.14,
          type: 'sawtooth',
          delay: 0.5,
        });
        break;
      case 'murmur':
        this.crowd(5, 0.5);
        break;
      case 'card':
        // Card snapping on felt: a short noisy swish and the tap under it.
        this.noise(0.07, 0.34, 2400);
        this.blip({ freq: 260, endFreq: 150, duration: 0.05, gain: 0.153, delay: 0.03 });
        break;
      case 'knock':
        // Check: two knocks on the table.
        this.blip({ freq: 160, endFreq: 90, duration: 0.07, gain: 0.35, type: 'triangle' });
        this.blip({
          freq: 160,
          endFreq: 90,
          duration: 0.07,
          gain: 0.3,
          type: 'triangle',
          delay: 0.13,
        });
        break;
      case 'heartbeat':
        this.blip({ freq: 70, endFreq: 45, duration: 0.16, gain: 0.5, type: 'sine' });
        this.blip({ freq: 62, endFreq: 40, duration: 0.2, gain: 0.38, type: 'sine', delay: 0.24 });
        break;
      case 'turn':
        [880, 1318.5].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.22, gain: 0.16, type: 'triangle', delay: i * 0.11 }),
        );
        break;
      case 'lock':
        this.blip({ freq: 420, endFreq: 840, duration: 0.12, gain: 0.2, type: 'square' });
        this.blip({ freq: 1260, duration: 0.18, gain: 0.12, delay: 0.1 });
        break;
      case 'whoosh':
        // Air moving past, not a beep.
        this.noise(0.42, 0.34, 500, false, { band: 1.6, to: 3600, attack: 0.16 });
        this.blip({ freq: 180, endFreq: 720, duration: 0.36, gain: 0.085 });
        break;
      case 'shimmer':
        [1568, 2093, 2637, 3136, 2637, 3520].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.5, gain: 0.05, delay: i * 0.07 }),
        );
        break;
      case 'land':
        this.blip({ freq: 180, endFreq: 70, duration: 0.18, gain: 0.3, type: 'triangle' });
        this.blip({ freq: 2400, endFreq: 1800, duration: 0.25, gain: 0.06, delay: 0.02 });
        break;
      case 'win':
        // A proper little fanfare: brass over a drum hit, a sparkle on top.
        duckMusic(0.9);
        this.blip({ freq: 130, endFreq: 55, duration: 0.3, gain: 0.4 });
        this.run([523.25, 659.25, 783.99], 0.09, { duration: 0.2, gain: 0.15, type: 'sawtooth' });
        [523.25, 659.25, 783.99, 1046.5].forEach((f) =>
          this.blip({ freq: f, duration: 0.75, gain: 0.09, type: 'sawtooth', delay: 0.27 }),
        );
        this.run([2093, 2637, 3136], 0.06, {
          duration: 0.4,
          gain: 0.035,
          type: 'sine',
          delay: 0.32,
        });
        break;
      case 'wheelwin':
        // The wheel stopped on chips: a warm marimba going up, and a little shine.
        duckMusic(0.7);
        this.run([392, 493.88, 587.33, 783.99], 0.11, { duration: 0.5, gain: 0.15, type: 'sine' });
        this.run([196, 293.66], 0.22, { duration: 0.6, gain: 0.12, type: 'triangle' });
        this.run([1567.98, 1975.53], 0.12, {
          duration: 0.6,
          gain: 0.025,
          type: 'sine',
          delay: 0.46,
        });
        break;
      case 'wheelnone':
        // Nothing this time: two soft notes down, no trombone.
        this.run([392, 311.13], 0.2, { duration: 0.45, gain: 0.11, type: 'sine' });
        this.blip({ freq: 130.81, duration: 0.6, gain: 0.12, type: 'sine', delay: 0.2 });
        break;
      case 'lose':
        // A muted trombone that gives up.
        [349.23, 329.63, 311.13].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.24, gain: 0.12, type: 'sawtooth', delay: i * 0.2 }),
        );
        this.blip({
          freq: 293.66,
          endFreq: 246,
          duration: 0.7,
          gain: 0.13,
          type: 'sawtooth',
          delay: 0.6,
        });
        break;
      case 'reveal':
        duckMusic(0.6);
        this.blip({ freq: 110, endFreq: 55, duration: 0.6, gain: 0.32, type: 'sine' });
        [784, 988, 1175, 1568].forEach((f, i) =>
          this.blip({
            freq: f,
            duration: 0.35,
            gain: 0.1,
            type: 'triangle',
            delay: 0.05 + i * 0.06,
          }),
        );
        break;
      case 'fire':
        this.noise(0.9, 0.12, 300, false, { band: 0.9, to: 1700, attack: 0.3 });
        this.blip({ freq: 80, endFreq: 240, duration: 0.8, gain: 0.08, type: 'sawtooth' });
        for (let i = 0; i < 7; i++) this.noise(0.03, 0.05, 2600, false, { delay: 0.2 + i * 0.09 });
        break;
    }
  }
}

export const soundManager = new SoundManager();

let vibrates: boolean | null = null;
/** Does this phone want to be felt? (Its own setting; on until turned off.) */
export function vibrationOn(): boolean {
  if (vibrates === null)
    try {
      vibrates = window.localStorage.getItem(VIBRATE_KEY) !== '0';
    } catch {
      vibrates = true;
    }
  return vibrates;
}
export function setVibration(on: boolean): void {
  vibrates = on;
  try {
    window.localStorage.setItem(VIBRATE_KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
}

export function triggerSuccessHaptic(): void {
  vibrate([25, 30, 45]);
}

/** Vibrate if the device supports it (Android; iOS Safari ignores it silently). */
export function vibrate(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (!vibrationOn()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported environments
  }
}
