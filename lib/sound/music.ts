'use client';

import { debugLog } from '@/lib/debug/log';
import { audioBus, buildBus, type AudioBus } from './bus';
import { soundManager } from './index';
import { STEPS, TRACKS, type MusicFlavor, type Track } from './tracks';

export type { MusicFlavor } from './tracks';

/**
 * Situational music, synthesized with Web Audio (no files). The songs are data
 * (`tracks.ts`); this plays them step by step a little ahead of time, and adds layers
 * as `intensity` rises: chords and bass, then drums, then the arpeggio and the tune,
 * then a busier top.
 *
 * Two voices decide what plays. A game's stage says `setFlavor` + `setMood`, and
 * `stop()` when it leaves. Under it lies the evening's own song (`setBase`: the lobby,
 * bets, results…), which plays whenever no game speaks. Changing song crossfades.
 */
export type MusicMood = 'off' | 'lounge' | 'tension';
export type MusicSting = 'hand' | 'blinds' | 'raise' | 'allin' | 'river' | 'win' | 'end';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Parsed {
  track: Track;
  bass: Array<number | null>;
  lead: Array<Array<number | null>>;
}
const parsed = new Map<MusicFlavor, Parsed>();
const line = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((x) => (x === '.' ? null : Number(x)));

function parse(flavor: MusicFlavor): Parsed {
  let p = parsed.get(flavor);
  if (!p) {
    const track = TRACKS[flavor];
    p = { track, bass: line(track.bass), lead: (track.lead ?? []).map(line) };
    parsed.set(flavor, p);
  }
  return p;
}

/** The instruments, on any mixer. `out` is the song's own fader. */
class Band {
  constructor(
    private readonly bus: AudioBus,
    readonly out: GainNode,
  ) {}

  private tone(
    freq: number,
    t: number,
    dur: number,
    gain: number,
    type: OscillatorType,
    o: {
      cutoff?: number;
      cutTo?: number;
      attack?: number;
      hold?: boolean;
      verb?: number;
      detune?: number;
      to?: number;
      q?: number;
    } = {},
  ) {
    const { ctx } = this.bus;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const a = o.attack ?? 0.006;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + a);
    if (o.hold) amp.gain.setValueAtTime(gain, t + Math.max(a, dur * 0.7));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (o.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(o.cutoff, t);
      if (o.cutTo) f.frequency.exponentialRampToValueAtTime(o.cutTo, t + dur);
      f.Q.value = o.q ?? 0.7;
      node.connect(f);
      node = f;
    }
    node.connect(amp).connect(this.out);
    if (o.verb) {
      const send = ctx.createGain();
      send.gain.value = o.verb;
      amp.connect(send).connect(this.wet());
    }
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private wetNode: GainNode | null = null;
  /** The echo of this song only: fades with it. */
  private wet(): GainNode {
    if (!this.wetNode) {
      this.wetNode = this.bus.ctx.createGain();
      this.wetNode.gain.value = 0.55;
      this.wetNode.connect(this.bus.verb);
    }
    return this.wetNode;
  }
  fadeEcho(t: number) {
    this.wetNode?.gain.setTargetAtTime(0, t, 0.3);
  }
  dispose() {
    this.out.disconnect();
    this.wetNode?.disconnect();
  }

  private hiss(
    t: number,
    dur: number,
    gain: number,
    type: BiquadFilterType,
    freq: number,
    q = 0.7,
  ) {
    const { ctx, noise } = this.bus;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(amp).connect(this.out);
    src.start(t, Math.random() * 0.6, dur + 0.02);
  }

  kick(t: number, v: number) {
    this.tone(135, t, 0.24, 0.62 * v, 'sine', { to: 42, attack: 0.002 });
    this.hiss(t, 0.02, 0.12 * v, 'highpass', 2200);
  }
  snare(t: number, v: number) {
    this.hiss(t, 0.15, 0.3 * v, 'bandpass', 2300, 0.6);
    this.tone(205, t, 0.1, 0.2 * v, 'triangle', { to: 140, attack: 0.002 });
  }
  hat(t: number, v: number) {
    this.hiss(t, v > 0.7 ? 0.055 : 0.035, 0.1 * v, 'highpass', 7600);
  }

  bass(freq: number, t: number, dur: number, voice: Track['bassVoice']) {
    if (voice === 'saw') {
      this.tone(freq, t, dur, 0.17, 'sawtooth', { cutoff: 900, cutTo: 190, q: 4 });
      this.tone(freq, t, dur, 0.2, 'sine');
    } else if (voice === 'up') {
      // An upright bass: a round body with a woody start.
      this.tone(freq, t, dur * 1.15, 0.34, 'triangle', { cutoff: 700, cutTo: 260 });
      this.tone(freq * 2, t, 0.05, 0.06, 'triangle');
    } else this.tone(freq, t, dur, 0.34, 'triangle', { cutoff: 520 });
  }

  chord(notes: number[], t: number, dur: number, v: number, voice: Track['keys']) {
    notes.forEach((n, i) => {
      const f = midi(n);
      const at = t + i * 0.009;
      switch (voice) {
        case 'epiano':
          this.tone(f, at, dur, 0.055 * v, 'triangle', { cutoff: 2600, verb: 0.35 });
          this.tone(f * 2, at, dur * 0.35, 0.018 * v, 'sine');
          break;
        case 'marimba':
          this.tone(f * 2, at, 0.34, 0.075 * v, 'sine', { verb: 0.4 });
          this.tone(f * 8, at, 0.05, 0.02 * v, 'sine');
          break;
        case 'organ':
          this.tone(f, at, Math.min(dur, 0.3), 0.032 * v, 'square', { cutoff: 1500, hold: true });
          this.tone(f * 2, at, Math.min(dur, 0.3), 0.022 * v, 'sine', { hold: true });
          break;
        case 'pluck':
          this.tone(f, at, 0.26, 0.06 * v, 'sawtooth', { cutoff: 3200, cutTo: 420, verb: 0.3 });
          break;
        case 'strings':
          this.tone(f, at, dur, 0.026 * v, 'sawtooth', {
            cutoff: 700,
            cutTo: 1500,
            attack: dur * 0.3,
            hold: true,
            detune: -7,
            verb: 0.5,
          });
          this.tone(f, at, dur, 0.024 * v, 'sawtooth', {
            cutoff: 900,
            attack: dur * 0.3,
            hold: true,
            detune: 8,
          });
          break;
      }
    });
  }

  arp(freq: number, t: number, dur: number, v: number) {
    this.tone(freq, t, dur * 1.6, 0.042 * v, 'square', { cutoff: 2400, cutTo: 700, verb: 0.45 });
  }

  lead(freq: number, t: number, dur: number, voice: Track['leadVoice']) {
    switch (voice) {
      case 'bell':
        this.tone(freq, t, 1.1, 0.075, 'sine', { verb: 0.7 });
        this.tone(freq * 3, t, 0.35, 0.016, 'sine', { verb: 0.5 });
        break;
      case 'flute':
        this.tone(freq, t, dur, 0.085, 'sine', { attack: 0.04, hold: true, verb: 0.6 });
        this.tone(freq * 2, t, dur, 0.014, 'triangle', { attack: 0.05, hold: true });
        break;
      case 'brass':
        this.tone(freq, t, dur, 0.045, 'sawtooth', {
          cutoff: 900,
          cutTo: 2100,
          attack: 0.03,
          hold: true,
          verb: 0.4,
        });
        this.tone(freq, t, dur, 0.035, 'sawtooth', {
          cutoff: 1600,
          attack: 0.03,
          hold: true,
          detune: 9,
        });
        break;
      case 'oud':
        this.tone(freq, t, 0.42, 0.075, 'sawtooth', { cutoff: 3600, cutTo: 500, q: 3, verb: 0.35 });
        this.tone(freq / 2, t, 0.3, 0.04, 'triangle');
        break;
      default:
        this.tone(freq, t, Math.min(dur, 0.3), 0.04, 'square', {
          cutoff: 2600,
          hold: true,
          verb: 0.45,
        });
    }
  }

  /** Plays step `n` of a song (counted from its start). */
  step(p: Parsed, n: number, t: number, sec: number, intensity: number) {
    const { track } = p;
    const s = n % STEPS;
    const barNo = Math.floor(n / STEPS);
    const barIdx = barNo % track.bars.length;
    const bar = track.bars[barIdx];
    const loop = Math.floor(barNo / track.bars.length);
    // The off-beats lean back in a swung song.
    const at = t + (s % 4 === 2 ? track.swing * sec : s % 2 ? track.swing * sec * 0.5 : 0);
    const hit = (c: string | undefined) => (c === 'x' ? 1 : c === 'o' ? 0.5 : 0);

    const comp = hit(track.comp[s]);
    if (comp) {
      const next = track.comp.slice(s + 1).search(/[xo]/);
      const len = (next < 0 ? STEPS - s : next + 1) * sec;
      this.chord(bar.chord, at, Math.max(0.25, len * 1.05), comp, track.keys);
    }
    const b = p.bass[s];
    if (b !== null && b !== undefined)
      this.bass(midi(bar.bass + b), at, sec * 1.8, track.bassVoice);
    if (intensity >= 1) {
      const k = hit(track.kick[s]);
      const sn = hit(track.snare[s]);
      const h = hit(track.hat[s]);
      if (k) this.kick(at, k);
      // A little fill at the end of each time around.
      const fill = barIdx === track.bars.length - 1 && s >= 13 && track.kick.includes('x');
      if (sn || (fill && s !== 13)) this.snare(at, sn || 0.45);
      if (h) this.hat(at, h);
      else if (intensity >= 3 && track.kick.includes('x')) this.hat(at, 0.4);
    }
    if (intensity >= 2) {
      const a = track.arp?.[s];
      if (a && a !== '.')
        this.arp(midi(bar.chord[Number(a) % bar.chord.length] + 12), at, sec, comp ? 0.8 : 1);
      // The tune rests every other time around, so it does not tire; not when it is hot.
      if (track.lead && (loop % 2 === 0 || intensity >= 3)) {
        const row = p.lead[barIdx] ?? [];
        const m = row[s];
        if (m !== null && m !== undefined) {
          let len = 1;
          while (s + len < STEPS && row[s + len] === null && len < 6) len++;
          this.lead(midi(m), at, sec * len, track.leadVoice);
        }
      }
    }
  }
}

interface Playing {
  key: string;
  song: Parsed;
  band: Band;
  step: number;
  nextAt: number;
}

class TableMusic {
  private mood: MusicMood = 'off';
  private flavor: MusicFlavor = 'casino';
  private base: MusicFlavor | null = null;
  private baseIntensity = 2;
  private heat = 2;
  private now: Playing | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** The game's song. */
  setFlavor(flavor: MusicFlavor): void {
    this.flavor = flavor;
    this.apply();
  }

  setMood(mood: MusicMood): void {
    this.mood = mood;
    this.apply();
  }

  /** How many layers a game's song has: 0 chords and bass … 3 everything. */
  setHeat(heat: number): void {
    this.heat = heat;
  }

  /** The evening's own song, under the games. Null: silence when no game plays one. */
  setBase(flavor: MusicFlavor | null, intensity = 2): void {
    this.base = flavor;
    this.baseIntensity = intensity;
    this.apply();
  }

  /** The game's stage left (or wants quiet): the evening's song returns. */
  stop(): void {
    this.heat = 2;
    this.setMood('off');
  }

  /** What should play now, for tests and `?debug=1`. */
  current(): MusicFlavor | null {
    if (this.mood === 'tension') return 'tension';
    if (this.mood === 'lounge') return this.flavor;
    return this.base;
  }

  private apply(): void {
    if (typeof window === 'undefined') return;
    const want = this.current();
    if ((this.now?.key ?? null) === want) return;
    debugLog(`music ${want ?? 'off'}`);
    const bus = audioBus();
    if (!bus) return;
    const t = bus.ctx.currentTime;
    if (this.now) {
      const old = this.now.band;
      old.out.gain.cancelScheduledValues(t);
      old.out.gain.setTargetAtTime(0, t, 0.22);
      old.fadeEcho(t);
      setTimeout(() => old.dispose(), 1600);
      this.now = null;
    }
    if (!want) {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      return;
    }
    const song = parse(want);
    const fader = bus.ctx.createGain();
    fader.gain.setValueAtTime(0.0001, t);
    fader.gain.setTargetAtTime(song.track.gain ?? 1, t, 0.18);
    fader.connect(bus.music);
    this.now = { key: want, song, band: new Band(bus, fader), step: 0, nextAt: t + 0.12 };
    if (!this.timer) this.timer = setInterval(() => this.schedule(), 90);
  }

  private schedule(): void {
    const bus = audioBus();
    let p = this.now;
    if (!bus || !p) return;
    if (p.band.out.context !== bus.ctx) {
      // The mixer was replaced (the audio device was lost): the song starts again on it.
      this.now = null;
      this.apply();
      p = this.now as Playing | null;
      if (!p) return;
    }
    const t = bus.ctx.currentTime;
    const sec = 60 / p.song.track.tempo / 4;
    // Muted, or the tab slept: keep the place in the song without piling notes up.
    if (soundManager.isMuted() || bus.ctx.state !== 'running') {
      p.nextAt = Math.max(p.nextAt, t + 0.1);
      return;
    }
    if (p.nextAt < t) p.nextAt = t + 0.02;
    const heat = this.mood === 'off' ? this.baseIntensity : this.heat;
    while (p.nextAt < t + 0.35) {
      p.band.step(p.song, p.step, p.nextAt, sec, heat);
      p.nextAt += sec;
      p.step++;
    }
  }

  /** A short musical moment on top of the song. */
  sting(name: MusicSting): void {
    if (soundManager.isMuted()) return;
    const bus = audioBus();
    if (!bus) return;
    const t = bus.ctx.currentTime + 0.03;
    const fader = bus.ctx.createGain();
    fader.gain.value = 0.6;
    fader.connect(bus.sfx);
    const band = new Band(bus, fader);
    setTimeout(() => band.dispose(), 4000);
    const run = (notes: number[], gap: number, voice: Track['leadVoice'], len = 0.4) =>
      notes.forEach((n, i) => band.lead(midi(n), t + i * gap, len, voice));
    switch (name) {
      case 'hand':
        run([72, 76, 79], 0.07, 'bell');
        break;
      case 'blinds':
        [60, 63, 67].forEach((n, i) =>
          [0, 7, 12].forEach((k) => band.lead(midi(n + k), t + i * 0.18, 0.28, 'brass')),
        );
        break;
      case 'raise':
        [48, 55, 60, 63].forEach((n) => band.lead(midi(n), t, 0.6, 'brass'));
        band.kick(t, 1);
        break;
      case 'allin':
        [36, 43, 48, 51, 55, 60].forEach((n) => band.lead(midi(n), t, 1.3, 'brass'));
        band.kick(t, 1.3);
        band.snare(t, 1);
        for (let i = 0; i < 16; i++) band.snare(t + 0.4 + i * 0.07, 0.2 + i * 0.05);
        break;
      case 'river':
        band.kick(t, 1.2);
        run([88, 91, 95], 0.09, 'bell');
        break;
      case 'win':
        run([60, 64, 67, 72], 0.11, 'brass', 0.22);
        [72, 76, 79, 84].forEach((n) => band.lead(midi(n), t + 0.46, 1.1, 'brass'));
        band.kick(t + 0.46, 1.2);
        band.snare(t + 0.46, 1);
        break;
      case 'end':
        run([67, 65, 64, 60], 0.22, 'bell');
        break;
    }
  }
}

export const tableMusic = new TableMusic();

/** Renders a few seconds of a song to a buffer, faster than real time (to measure it). */
export async function renderSong(
  flavor: MusicFlavor,
  seconds: number,
  intensity = 3,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
  const bus = buildBus(ctx);
  const song = parse(flavor);
  const fader = ctx.createGain();
  fader.gain.value = song.track.gain ?? 1;
  fader.connect(bus.music);
  const band = new Band(bus, fader);
  const sec = 60 / song.track.tempo / 4;
  for (let n = 0, t = 0.05; t < seconds; n++, t += sec) band.step(song, n, t, sec, intensity);
  return ctx.startRendering();
}
