/**
 * Offline tone renderer (stage 5.5): builds short WAV files sample by sample.
 *
 * The old generator computed sin(2π·f·t) from the start of the file, so the
 * wave jumped every time the frequency changed (a "fart" between notes), had
 * one envelope for the whole file and ran at 22,050 Hz. Here every voice keeps
 * its own running phase, every note has its own attack and release, and the
 * rate is 44,100 Hz.
 */

export const SAMPLE_RATE = 44_100;

/** One note: when it starts, how long it rings, its pitch (Hz, optionally gliding). */
export interface Note {
  at: number;
  dur: number;
  freq: number;
  /** Glide to this pitch by the end of the note. */
  to?: number;
  gain: number;
  /** Sine plus a little of the 2nd and 3rd harmonics (a warmer "bell"). */
  bright?: number;
  /** Attack in seconds (default 8 ms). */
  attack?: number;
}

/** A noise sweep (the "swoosh"): band-passed noise whose centre glides. */
export interface Swoosh {
  at: number;
  dur: number;
  from: number;
  to: number;
  gain: number;
}

export interface ToneSpec {
  notes: Note[];
  swooshes?: Swoosh[];
}

/** The length of a spec, with a short tail. */
export function specLength(spec: ToneSpec): number {
  const ends = [
    ...spec.notes.map((n) => n.at + n.dur),
    ...(spec.swooshes ?? []).map((s) => s.at + s.dur),
  ];
  return Math.max(0.05, ...ends) + 0.02;
}

/** Renders a spec to mono float samples in [-1, 1]. */
export function renderSamples(spec: ToneSpec, rate = SAMPLE_RATE): Float32Array {
  const n = Math.ceil(specLength(spec) * rate);
  const out = new Float32Array(n);
  for (const note of spec.notes) {
    const start = Math.floor(note.at * rate);
    const len = Math.floor(note.dur * rate);
    const attack = Math.max(1, Math.floor((note.attack ?? 0.008) * rate));
    const bright = note.bright ?? 0;
    let phase = 0;
    for (let i = 0; i < len && start + i < n; i++) {
      const k = i / len;
      const f = note.to ? note.freq * Math.pow(note.to / note.freq, k) : note.freq;
      phase += (2 * Math.PI * f) / rate;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
      // Attack, then an exponential-ish release that reaches 0 exactly at the end.
      const env = Math.min(1, i / attack) * Math.pow(1 - k, 1.6);
      const wave =
        Math.sin(phase) + bright * 0.35 * Math.sin(2 * phase) + bright * 0.12 * Math.sin(3 * phase);
      out[start + i] += wave * env * note.gain;
    }
  }
  // Noise sweeps through a simple state-variable band-pass (deterministic noise).
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x3fffffff - 1;
  };
  for (const sw of spec.swooshes ?? []) {
    const start = Math.floor(sw.at * rate);
    const len = Math.floor(sw.dur * rate);
    let low = 0;
    let band = 0;
    for (let i = 0; i < len && start + i < n; i++) {
      const k = i / len;
      const fc = sw.from * Math.pow(sw.to / sw.from, k);
      const f = 2 * Math.sin((Math.PI * Math.min(fc, rate / 6)) / rate);
      const q = 0.6;
      const x = rnd();
      low += f * band;
      const high = x - low - q * band;
      band += f * high;
      // A smooth rise and fall (sine bell).
      const env = Math.sin(Math.PI * k);
      out[start + i] += band * env * env * sw.gain;
    }
  }
  // Soft clip so stacked notes never crack.
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * 1.1) / Math.tanh(1.1);
  return out;
}

/** 16-bit mono WAV bytes. */
export function wavBytes(samples: Float32Array, rate = SAMPLE_RATE): Uint8Array {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Uint8Array(buffer);
}

/** A data: URI for Howler. */
export function wavUri(spec: ToneSpec): string {
  const bytes = wavBytes(renderSamples(spec));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/** A plain arpeggio: the old effects (join, click, error) on the new renderer. */
export function arpeggio(freqs: number[], total: number, gain: number): ToneSpec {
  const step = total / freqs.length;
  return {
    notes: freqs.map((freq, i) => ({
      at: i * step,
      dur: i === freqs.length - 1 ? step * 1.6 : step * 1.25,
      freq,
      gain,
      bright: 0.4,
    })),
  };
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const D5 = 587.33;
const A5 = 880;
const G4 = 392;

/**
 * Between games: game-show variants (~0.7 s). The TV plays the one picked on
 * `/sounds` (`mega_game_transition_v1`), "a" by default.
 */
export const GAME_TRANSITIONS: Record<string, { name: string; spec: ToneSpec }> = {
  a: {
    name: 'סוואש ותרועה',
    spec: {
      swooshes: [{ at: 0, dur: 0.34, from: 300, to: 4200, gain: 0.5 }],
      notes: [
        { at: 0.2, dur: 0.12, freq: G4, gain: 0.2, bright: 0.5 },
        { at: 0.29, dur: 0.12, freq: C5, gain: 0.2, bright: 0.5 },
        { at: 0.38, dur: 0.12, freq: E5, gain: 0.2, bright: 0.5 },
        { at: 0.47, dur: 0.26, freq: C5, gain: 0.13, bright: 0.6 },
        { at: 0.47, dur: 0.26, freq: E5, gain: 0.13, bright: 0.6 },
        { at: 0.47, dur: 0.26, freq: G5, gain: 0.13, bright: 0.6 },
        { at: 0.47, dur: 0.26, freq: C6, gain: 0.1, bright: 0.3 },
      ],
    },
  },
  b: {
    name: 'פעמונים עולים',
    spec: {
      swooshes: [{ at: 0, dur: 0.28, from: 500, to: 3000, gain: 0.32 }],
      notes: [
        { at: 0.12, dur: 0.22, freq: C5, gain: 0.17, bright: 0.2 },
        { at: 0.22, dur: 0.22, freq: E5, gain: 0.17, bright: 0.2 },
        { at: 0.32, dur: 0.22, freq: G5, gain: 0.17, bright: 0.2 },
        { at: 0.42, dur: 0.32, freq: C6, gain: 0.18, bright: 0.2 },
      ],
    },
  },
  c: {
    name: 'סלייד ותופים',
    spec: {
      swooshes: [
        { at: 0, dur: 0.3, from: 200, to: 2500, gain: 0.45 },
        { at: 0.44, dur: 0.08, from: 1800, to: 900, gain: 0.35 },
      ],
      notes: [
        { at: 0.05, dur: 0.32, freq: G4, to: G5, gain: 0.12, bright: 0.4, attack: 0.03 },
        { at: 0.42, dur: 0.28, freq: D5, gain: 0.13, bright: 0.6 },
        { at: 0.42, dur: 0.28, freq: G5, gain: 0.13, bright: 0.6 },
        { at: 0.42, dur: 0.28, freq: 987.77, gain: 0.1, bright: 0.4 },
        { at: 0.42, dur: 0.1, freq: 110, to: 60, gain: 0.25 },
      ],
    },
  },
  d: {
    name: 'קצר ושמח',
    spec: {
      notes: [
        { at: 0, dur: 0.1, freq: C5, gain: 0.18, bright: 0.5 },
        { at: 0.1, dur: 0.1, freq: E5, gain: 0.18, bright: 0.5 },
        { at: 0.2, dur: 0.1, freq: G5, gain: 0.18, bright: 0.5 },
        { at: 0.3, dur: 0.38, freq: A5, gain: 0.12, bright: 0.4 },
        { at: 0.3, dur: 0.38, freq: C6, gain: 0.12, bright: 0.4 },
        { at: 0.3, dur: 0.38, freq: E5, gain: 0.12, bright: 0.4 },
      ],
    },
  },
};

export const DEFAULT_TRANSITION = 'a';

/** Between rounds inside a game: short and gentle (~0.2 s), heard many times a night. */
export const ROUND_TICK: ToneSpec = {
  notes: [
    { at: 0, dur: 0.11, freq: A5, gain: 0.08, bright: 0.15 },
    { at: 0.07, dur: 0.13, freq: 1318.5, gain: 0.07, bright: 0.1 },
  ],
};
