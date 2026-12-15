'use client';

import { soundManager } from './index';

/**
 * Situational table music, synthesized with Web Audio (no files): a soft
 * lounge-jazz loop while the table plays, a tense pulse in an all-in run-out,
 * and short stings for moments (new hand, blinds up, big raise, all-in, river,
 * win). A lookahead scheduler queues notes a little ahead of time.
 */
export type MusicMood = 'off' | 'lounge' | 'tension';
export type MusicSting = 'hand' | 'blinds' | 'raise' | 'allin' | 'river' | 'win' | 'end';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ii–V–I–vi in C, voiced as jazz chords (MIDI notes), with a bass root.
const LOUNGE: Array<{ chord: number[]; bass: number }> = [
  { chord: [62, 65, 69, 72, 76], bass: 38 }, // Dm9
  { chord: [59, 65, 67, 71, 76], bass: 43 }, // G13
  { chord: [60, 64, 67, 71, 74], bass: 36 }, // Cmaj9
  { chord: [61, 64, 67, 70, 73], bass: 45 }, // A7(b9)
];
const TENSION_BASS = [33, 33, 33, 36, 33, 33, 34, 32]; // A minor ostinato with a half-step rub

class TableMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private mood: MusicMood = 'off';
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextBeat = 0;
  private beat = 0;

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const target = mood === 'off' || soundManager.isMuted() ? 0 : mood === 'tension' ? 0.2 : 0.13;
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(target, ctx.currentTime, 0.6);
    if (mood === 'off') {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      return;
    }
    this.beat = 0;
    this.nextBeat = ctx.currentTime + 0.1;
    if (!this.timer) this.timer = setInterval(() => this.schedule(), 90);
  }

  stop(): void {
    this.setMood('off');
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'off') return;
    if (soundManager.isMuted()) {
      this.master?.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      return;
    }
    const tempo = this.mood === 'tension' ? 124 : 88;
    const spb = 60 / tempo;
    while (this.nextBeat < ctx.currentTime + 0.35) {
      if (this.mood === 'lounge') this.loungeBeat(this.nextBeat, spb);
      else this.tensionBeat(this.nextBeat, spb);
      this.nextBeat += spb;
      this.beat++;
    }
  }

  /** One beat of the lounge loop: 4 beats per chord, swung brushes, walking bass. */
  private loungeBeat(t: number, spb: number): void {
    const bar = Math.floor(this.beat / 4) % LOUNGE.length;
    const inBar = this.beat % 4;
    const { chord, bass } = LOUNGE[bar];
    if (inBar === 0) chord.forEach((n, i) => this.keys(midi(n), t + i * 0.012, spb * 3.6, 0.05));
    if (inBar === 2)
      chord.slice(1, 4).forEach((n) => this.keys(midi(n), t + spb * 0.66, spb, 0.03));
    const walk = [0, 7, 9, 10][inBar];
    this.bass(midi(bass + walk), t, spb * 0.9, 0.22);
    this.brush(t, 0.035);
    this.brush(t + spb * 0.66, 0.02);
  }

  /** One beat of the all-in pulse: pumping low ostinato, ticking hats, a rising pad. */
  private tensionBeat(t: number, spb: number): void {
    const n = TENSION_BASS[this.beat % TENSION_BASS.length];
    this.bass(midi(n), t, spb * 0.45, 0.3, 'sawtooth', 380);
    this.bass(midi(n), t + spb / 2, spb * 0.4, 0.18, 'sawtooth', 380);
    this.brush(t + spb / 2, 0.05, 9000);
    if (this.beat % 8 === 0) {
      [57, 60, 64].forEach((m) => this.pad(midi(m + 12), t, spb * 8, 0.035));
    }
  }

  private voice(
    freq: number,
    t: number,
    dur: number,
    gain: number,
    type: OscillatorType,
    cutoff: number,
    attack = 0.01,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filter).connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Soft electric-piano-ish chord tone. */
  private keys(freq: number, t: number, dur: number, gain: number): void {
    this.voice(freq, t, dur, gain, 'triangle', 2200, 0.008);
    this.voice(freq * 2, t, dur * 0.4, gain * 0.25, 'sine', 4000, 0.004);
  }

  private bass(
    freq: number,
    t: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
    cutoff = 900,
  ): void {
    this.voice(freq, t, dur, gain, type, cutoff, 0.01);
  }

  private pad(freq: number, t: number, dur: number, gain: number): void {
    this.voice(freq, t, dur, gain, 'sawtooth', 1200, dur * 0.6);
  }

  /** Brushed snare / hi-hat: a short filtered noise. */
  private brush(t: number, gain: number, cutoff = 6000): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const len = Math.floor(ctx.sampleRate * 0.09);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(this.master);
    src.start(t);
  }

  /** A short musical moment on top of the loop. */
  sting(name: MusicSting): void {
    if (soundManager.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (this.master.gain.value < 0.05 && this.mood === 'off') {
      this.master.gain.setTargetAtTime(0.13, ctx.currentTime, 0.05);
    }
    const t = ctx.currentTime + 0.03;
    const arp = (notes: number[], step: number, dur: number, gain: number, type: OscillatorType) =>
      notes.forEach((n, i) => this.voice(midi(n), t + i * step, dur, gain, type, 3500, 0.01));
    switch (name) {
      case 'hand': // soft shuffle-up chime
        arp([72, 76, 79], 0.07, 0.5, 0.05, 'triangle');
        break;
      case 'blinds': // three rising brass hits
        [60, 63, 67].forEach((n, i) => {
          this.voice(midi(n), t + i * 0.18, 0.3, 0.12, 'sawtooth', 1800, 0.02);
          this.voice(midi(n + 7), t + i * 0.18, 0.3, 0.06, 'sawtooth', 1800, 0.02);
        });
        break;
      case 'raise': // dramatic stab
        [48, 55, 60, 63].forEach((n) => this.voice(midi(n), t, 0.6, 0.09, 'sawtooth', 2400, 0.005));
        break;
      case 'allin': // big hit and a riser
        [36, 43, 48, 51, 55].forEach((n) =>
          this.voice(midi(n), t, 1.4, 0.12, 'sawtooth', 2000, 0.005),
        );
        this.riser(t, 1.6);
        break;
      case 'river': // suspense: low boom then a high shimmer
        this.voice(midi(33), t, 1.2, 0.3, 'sine', 400, 0.005);
        arp([88, 91, 95], 0.09, 0.9, 0.03, 'sine');
        break;
      case 'win': // fanfare
        arp([60, 64, 67, 72], 0.11, 0.5, 0.1, 'square');
        [72, 76, 79, 84].forEach((n) =>
          this.voice(midi(n), t + 0.5, 1.4, 0.06, 'triangle', 4000, 0.02),
        );
        break;
      case 'end': // closing cadence
        arp([67, 65, 64, 60], 0.22, 0.9, 0.07, 'triangle');
        break;
    }
  }

  private riser(t: number, dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.05, t + dur * 0.9);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

export const tableMusic = new TableMusic();
