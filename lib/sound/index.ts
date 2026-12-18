'use client';

import { Howl, Howler } from 'howler';

import {
  DEFAULT_TRANSITION,
  GAME_TRANSITIONS,
  ROUND_TICK,
  ToneSpec,
  arpeggio,
  wavUri,
} from './tones';

type SoundEffectName = 'join' | 'click' | 'transition' | 'round' | 'error';

const TRANSITION_KEY = 'mega_game_transition_v1';

class SoundManager {
  private muted = false;
  private ctx: AudioContext | null = null;
  private cache = new Map<SoundEffectName, Howl>();

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(muted);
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
   * Low-latency synthesized effects (Web Audio) for things that fire often:
   * chip clicks on the slider, the betting heartbeat, the coin toss.
   */
  private blip(opts: {
    freq: number;
    endFreq?: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
    delay?: number;
  }): void {
    if (this.muted) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.endFreq) osc.frequency.exponentialRampToValueAtTime(opts.endFreq, t0 + opts.duration);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(opts.gain, t0 + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + opts.duration + 0.02);
  }

  /** Filtered white noise burst (card swish); `low` makes it a soft low-passed puff. */
  private noise(duration: number, gain: number, cutoff: number, low = false): void {
    if (this.muted) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = low ? 'lowpass' : 'highpass';
    filter.frequency.value = cutoff;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start();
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

  public effect(
    name:
      | 'pop'
      | 'liftoff'
      | 'lock'
      | 'whoosh'
      | 'shimmer'
      | 'land'
      | 'win'
      | 'lose'
      | 'reveal'
      | 'fire'
      | 'card'
      | 'knock'
      | 'heartbeat'
      | 'turn'
      | 'boom'
      | 'cashout'
      | 'correct'
      | 'wrong'
      | 'ball'
      | 'jackpot'
      | 'slash'
      | 'grab'
      | 'buzz'
      | 'rattle'
      | 'cheat'
      | 'bull'
      | 'lift'
      | 'cheer'
      | 'bust'
      | 'slam'
      | 'yaniv'
      | 'assaf'
      | 'queen'
      | 'cut'
      | 'siren'
      | 'crown',
  ): void {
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
        this.noise(0.9, 0.07, 500, true);
        this.blip({ freq: 196, endFreq: 392, duration: 0.8, gain: 0.05, type: 'sine' });
        break;
      case 'boom':
        // Rocket explosion: a deep thump under a burst of noise.
        this.blip({ freq: 120, endFreq: 30, duration: 0.9, gain: 0.55, type: 'sine' });
        this.noise(0.8, 0.4, 900);
        break;
      case 'cashout':
        [1046.5, 1318.5, 1568, 2093].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.16, gain: 0.12, type: 'square', delay: i * 0.05 }),
        );
        break;
      case 'correct':
        [659.25, 987.77].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.28, gain: 0.18, type: 'triangle', delay: i * 0.12 }),
        );
        break;
      case 'wrong':
        this.blip({ freq: 196, endFreq: 150, duration: 0.35, gain: 0.16, type: 'square' });
        break;
      case 'ball':
        // Roulette ball rattling over a pocket divider.
        this.blip({ freq: 3200, endFreq: 2600, duration: 0.02, gain: 0.07, type: 'triangle' });
        break;
      case 'jackpot':
        [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.3, gain: 0.14, type: 'square', delay: i * 0.07 }),
        );
        this.noise(1.2, 0.05, 6000);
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
        this.blip({ freq: 340, endFreq: 520, duration: 0.09, gain: 0.18, type: 'sine' });
        break;
      case 'cheer':
        // A small crowd: a noise swell and a fanfare.
        this.noise(1.4, 0.07, 900, true);
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.blip({
            freq: f,
            duration: 0.3,
            gain: 0.12,
            type: 'triangle',
            delay: 0.1 + i * 0.08,
          }),
        );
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
        // A new president: a bright little fanfare.
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.3, gain: 0.09, type: 'triangle', delay: i * 0.09 }),
        );
        break;
      case 'queen':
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
      case 'card':
        // Card snapping on felt: a short noisy swish.
        this.noise(0.07, 0.16, 2400);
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
        this.blip({ freq: 220, endFreq: 1400, duration: 0.45, gain: 0.08, type: 'sawtooth' });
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
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.blip({ freq: f, duration: 0.25, gain: 0.16, type: 'triangle', delay: i * 0.09 }),
        );
        break;
      case 'lose':
        this.blip({ freq: 330, endFreq: 165, duration: 0.5, gain: 0.14, type: 'sawtooth' });
        break;
      case 'reveal':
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
        this.blip({ freq: 90, endFreq: 260, duration: 0.7, gain: 0.18, type: 'sawtooth' });
        break;
    }
  }
}

export const soundManager = new SoundManager();

export function triggerSuccessHaptic(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([25, 30, 45]);
    } catch {
      // Ignore unsupported environments
    }
  }
}

/** Vibrate if the device supports it (Android; iOS Safari ignores it silently). */
export function vibrate(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported environments
    }
  }
}
