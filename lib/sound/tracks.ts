/**
 * The songs, as data (no audio here, so they are easy to check and to add to). A song
 * is a few bars that loop in 16 steps each: chords, a bass line, drums, an arpeggio and
 * a tune. `lib/sound/music.ts` plays them, adding layers as the moment gets hotter.
 */

/**
 * The colour of a place: the first ones belong to games (`setFlavor`), the rest to
 * the evening around them (`setBase`, components/tv/useShowSound.ts).
 */
export type MusicFlavor =
  | 'casino'
  | 'quiz'
  | 'world'
  | 'ancient'
  | 'sport'
  | 'neon'
  | 'home'
  | 'playroom'
  | 'tavern'
  | 'noir'
  | 'city'
  | 'rules'
  | 'bets'
  | 'party'
  | 'wheel'
  | 'arcade'
  | 'rooftop'
  | 'stadium'
  | 'ring'
  | 'memory'
  | 'race'
  | 'pong'
  | 'meadow'
  | 'skyfall'
  | 'beach'
  | 'doodle'
  | 'magic'
  | 'tension';

export type KeysVoice = 'epiano' | 'marimba' | 'organ' | 'pluck' | 'strings';
export type LeadVoice = 'square' | 'bell' | 'flute' | 'brass' | 'oud';

export interface Track {
  tempo: number;
  /** 0 straight … 0.6 heavy swing. */
  swing: number;
  /** MIDI notes; one bar each. */
  bars: Array<{ chord: number[]; bass: number }>;
  keys: KeysVoice;
  /** When the chord is struck: x full, o soft. 16 steps. */
  comp: string;
  /** Semitones above the bar's bass note, or '.', 16 tokens. */
  bass: string;
  bassVoice: 'round' | 'saw' | 'up';
  kick: string;
  snare: string;
  hat: string;
  /** Digits pick a note of the chord (an octave up). */
  arp?: string;
  /** One line per bar: MIDI notes or '.', 16 tokens. */
  lead?: string[];
  leadVoice?: LeadVoice;
  /** Louder or softer than the rest (1 = the same). */
  gain?: number;
}

export const STEPS = 16;

export const TRACKS: Record<MusicFlavor, Track> = {
  // Lounge jazz: ii–V–I–VI, brushes, a walking bass and a lazy vibraphone.
  casino: {
    tempo: 92,
    swing: 0.5,
    bars: [
      { chord: [62, 65, 69, 72, 76], bass: 38 },
      { chord: [59, 65, 67, 71, 76], bass: 43 },
      { chord: [60, 64, 67, 71, 74], bass: 36 },
      { chord: [61, 64, 67, 70, 73], bass: 45 },
    ],
    keys: 'epiano',
    comp: 'x.....o...x...o.',
    bass: '0 . . . 7 . . . 9 . . . 10 . . 11',
    bassVoice: 'up',
    kick: 'x.......o.......',
    snare: '....o.......o..o',
    hat: 'x...x.o.x...x.o.',
    lead: [
      '. . 77 . . . 76 . 74 . . 72 . . 69 .',
      '. . . . 71 . . 74 . . 77 . 76 . . .',
      '. . 79 . . 76 . . 74 . . . 71 . . .',
      '. . . . 73 . 76 . . . 79 . . 78 . .',
    ],
    leadVoice: 'bell',
  },
  // A game show: bright, bouncing, sure of itself.
  quiz: {
    tempo: 112,
    swing: 0.12,
    bars: [
      { chord: [60, 64, 67, 72], bass: 36 },
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [53, 57, 60, 65], bass: 41 },
      { chord: [55, 59, 62, 67], bass: 43 },
    ],
    keys: 'pluck',
    comp: 'x..x..x...x.x...',
    bass: '0 . . 0 . . 7 . 0 . . 0 . 4 7 .',
    bassVoice: 'round',
    kick: 'x..x....x..x....',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.xo',
    arp: '..0...2...1...3.',
    lead: [
      '79 . . 76 . . 72 . . . 74 . 76 . . .',
      '76 . . 72 . . 69 . . . 72 . 74 . . .',
      '77 . . 72 . . 69 . . . 72 . 77 . . .',
      '74 . 74 . 79 . . . 83 . . . . . . .',
    ],
    leadVoice: 'square',
  },
  // Open lydian chords: a train window.
  world: {
    tempo: 98,
    swing: 0.1,
    bars: [
      { chord: [62, 66, 69, 73, 76], bass: 38 },
      { chord: [64, 68, 71, 74, 78], bass: 40 },
      { chord: [62, 66, 69, 73, 76], bass: 38 },
      { chord: [59, 62, 66, 69, 73], bass: 35 },
    ],
    keys: 'marimba',
    comp: 'x..o..x..o..x.o.',
    bass: '0 . . . . . 7 . 12 . . . 7 . . .',
    bassVoice: 'round',
    kick: 'x.....x...x.....',
    snare: '....o..o....o...',
    hat: 'x.oxx.oxx.oxx.ox',
    arp: '0.2.1.3.2.4.3.1.',
    lead: [
      '78 . . . 81 . . 80 . . . . 76 . . .',
      '80 . . . 83 . . . 78 . . . . . . .',
      '81 . . 78 . . 76 . 73 . . . . . . .',
      '74 . . 78 . . 81 . 85 . . . . . . .',
    ],
    leadVoice: 'flute',
  },
  // Slow dorian with a frame drum: history and the bible.
  ancient: {
    tempo: 80,
    swing: 0,
    bars: [
      { chord: [57, 64, 69], bass: 33 },
      { chord: [55, 62, 67], bass: 31 },
      { chord: [57, 60, 66], bass: 33 },
      { chord: [52, 56, 62], bass: 40 },
    ],
    keys: 'strings',
    comp: 'x...............',
    bass: '0 . . . . . 0 . 7 . . . 5 . . .',
    bassVoice: 'round',
    kick: 'x.....x.x.......',
    snare: '...o....o..oo...',
    hat: '..o..o....o..o..',
    lead: [
      '69 . 71 72 . . 71 . 69 . . . 67 . 69 .',
      '67 . . . 71 . 69 . 67 . 66 . 64 . . .',
      '69 . 72 . 74 . 72 . 71 . 69 . 66 . . .',
      '68 . . 71 . . 74 . 72 . 71 . 68 . . .',
    ],
    leadVoice: 'oud',
  },
  // The stadium tempo.
  sport: {
    tempo: 124,
    swing: 0,
    bars: [
      { chord: [64, 68, 71], bass: 40 },
      { chord: [66, 69, 73], bass: 42 },
      { chord: [62, 66, 69], bass: 38 },
      { chord: [69, 73, 76], bass: 33 },
    ],
    keys: 'organ',
    comp: 'x...x..x..x.....',
    bass: '0 . 0 . 0 . 0 . 0 . 0 . 12 . 7 .',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x.xo',
    hat: '..x...x...x...x.',
    lead: [
      '76 . . 76 . . 76 . 80 . . . 76 . . .',
      '78 . . 78 . . 78 . 81 . . . 78 . . .',
      '74 . . 74 . . 78 . 81 . . . . . . .',
      '85 . 83 . 81 . 80 . 81 . . . . . . .',
    ],
    leadVoice: 'brass',
  },
  // Synth arpeggios on black glass.
  neon: {
    tempo: 116,
    swing: 0,
    bars: [
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [53, 57, 60, 65], bass: 29 },
      { chord: [55, 60, 64, 67], bass: 36 },
      { chord: [55, 59, 62, 67], bass: 31 },
    ],
    keys: 'strings',
    comp: 'x...............',
    bass: '0 . 0 0 . 0 12 . 0 . 0 0 . 12 0 .',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...xx',
    arp: '0123012301230132',
    lead: [
      '. . . . 76 . . . . . 81 . . . 79 .',
      '. . . . 77 . . . . . 72 . . . . .',
      '. . . . 79 . . . . . 84 . . . 83 .',
      '. . . . 79 . . . 74 . . . 71 . . .',
    ],
    leadVoice: 'square',
  },
  // Warm, for dancing in a circle.
  home: {
    tempo: 108,
    swing: 0.08,
    bars: [
      { chord: [62, 65, 69, 74], bass: 38 },
      { chord: [58, 62, 65, 70], bass: 34 },
      { chord: [60, 64, 67, 72], bass: 36 },
      { chord: [57, 61, 64, 69], bass: 33 },
    ],
    keys: 'pluck',
    comp: '..x...x...x...x.',
    bass: '0 . . . 7 . . . 0 . . . 7 . 5 .',
    bassVoice: 'round',
    kick: 'x...x...x...x...',
    snare: '..o.x..o..o.x.o.',
    hat: '..x...x...x...x.',
    lead: [
      '74 . 74 . 77 . 76 . 74 . . . 69 . . .',
      '70 . 72 . 74 . 77 . 74 . . . 70 . . .',
      '72 . 72 . 76 . 74 . 72 . . . 67 . . .',
      '69 . 73 . 76 . 79 . 76 . 73 . 69 . . .',
    ],
    leadVoice: 'oud',
  },
  // "חטוף!": tiptoes and a pounce, plucked strings and a toy flute.
  playroom: {
    tempo: 126,
    swing: 0.18,
    bars: [
      { chord: [60, 64, 67, 72], bass: 36 },
      { chord: [62, 65, 69, 74], bass: 38 },
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [55, 59, 62, 67], bass: 43 },
    ],
    keys: 'pluck',
    comp: 'x...x...x..x..x.',
    bass: '0 . . . 7 . . . 0 . . 4 7 . 5 .',
    bassVoice: 'up',
    kick: 'x...o...x...o...',
    snare: '....x..o....x.oo',
    hat: 'x.x.x.x.x.x.x.xo',
    arp: '0...1...2.3...1.',
    lead: [
      '76 . 79 . . . 76 . 72 . . . . . . .',
      '. . 77 . 81 . . . 77 . 74 . . . . .',
      '76 . 72 . . . 69 . 72 . 76 . . . . .',
      '. . 74 . 71 . 74 . 79 . . . 83 . . .',
    ],
    leadVoice: 'flute',
  },
  // A sly tango by candle light: liars and card players.
  tavern: {
    tempo: 104,
    swing: 0.1,
    bars: [
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [57, 62, 65, 69], bass: 38 },
      { chord: [56, 59, 62, 64], bass: 40 },
    ],
    keys: 'pluck',
    comp: '....x.x.....x.x.',
    bass: '0 . . 0 . . 7 . 0 . . . 7 . . .',
    bassVoice: 'up',
    kick: 'x..x..x.x.......',
    snare: '......o.....o.oo',
    hat: '....x.......x...',
    lead: [
      '76 . . 77 . 76 . 75 76 . . . 72 . . .',
      '69 . . 71 . 72 . 71 69 . . . . . . .',
      '77 . . 79 . 77 . 76 74 . . . 69 . . .',
      '71 . . 74 . 77 . 76 74 . 71 . 68 . . .',
    ],
    leadVoice: 'oud',
  },
  // The detective games: slow, under people talking. Never tells who is who.
  noir: {
    tempo: 70,
    swing: 0.55,
    bars: [
      { chord: [50, 53, 57, 60], bass: 38 },
      { chord: [50, 53, 57, 59], bass: 38 },
      { chord: [55, 58, 62, 65], bass: 31 },
      { chord: [57, 61, 64, 67], bass: 33 },
    ],
    keys: 'epiano',
    comp: 'x.........o.....',
    bass: '0 . . . 3 . . . 7 . . . 5 . . .',
    bassVoice: 'up',
    kick: '................',
    snare: '....o.......o...',
    hat: 'o...x.o.o...x.o.',
    lead: [
      '. . . . . . . . 74 . . 72 . . 69 .',
      '. . . . . . . . . . . . . . . .',
      '. . . . 74 . . . 70 . . . 67 . . .',
      '. . . . . . . . . . . . . . . .',
    ],
    leadVoice: 'brass',
    gain: 1.15,
  },
  // --- around the games ------------------------------------------------------------------
  // The lobby, the picker and the city at night: synthwave with room to talk.
  city: {
    tempo: 100,
    swing: 0,
    bars: [
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [53, 57, 60, 67], bass: 29 },
      { chord: [55, 60, 64, 67], bass: 36 },
      { chord: [55, 59, 62, 69], bass: 31 },
    ],
    keys: 'strings',
    comp: 'x...............',
    bass: '0 . 0 . 0 . 12 . 0 . 0 . 0 . 12 .',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    arp: '0.2.3.2.1.3.2.3.',
    lead: [
      '76 . . . . . 74 . 72 . . . 69 . . .',
      '72 . . . . . 69 . . . . . . . . .',
      '79 . . . . . 76 . 74 . . . 72 . . .',
      '74 . . . . . 71 . . . . . 67 . . .',
    ],
    leadVoice: 'bell',
    gain: 0.85,
  },
  // Someone explains the rules: quiet, curious, on tiptoe.
  rules: {
    tempo: 102,
    swing: 0.3,
    bars: [
      { chord: [60, 64, 67, 69], bass: 36 },
      { chord: [62, 65, 69, 72], bass: 38 },
      { chord: [60, 64, 67, 69], bass: 36 },
      { chord: [55, 59, 65, 67], bass: 43 },
    ],
    keys: 'marimba',
    comp: 'x...o...x...o...',
    bass: '0 . . . . . . . 7 . . . . . . .',
    bassVoice: 'up',
    kick: '................',
    snare: '....o.......o...',
    hat: '..o...o...o...o.',
    arp: '..0...1...2...1.',
    gain: 1.8,
  },
  // Bets close soon: a clock, a pulse, chords that will not settle.
  bets: {
    tempo: 118,
    swing: 0,
    bars: [
      { chord: [62, 65, 69], bass: 38 },
      { chord: [60, 65, 69], bass: 36 },
      { chord: [58, 62, 65], bass: 34 },
      { chord: [57, 61, 64], bass: 33 },
    ],
    keys: 'pluck',
    comp: 'x..x..x..x..x.x.',
    bass: '0 . 0 0 . 0 0 . 0 . 0 0 . 0 12 .',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....o.......x.oo',
    hat: 'x.xox.xox.xox.xo',
    arp: '0.1.2.1.0.1.2.1.',
    lead: [
      '81 . . . . . . . 80 . . . 81 . . .',
      '81 . . . . . . . 79 . . . 77 . . .',
      '77 . . . . . . . 76 . . . 77 . . .',
      '76 . . . 73 . . . 76 . . . 81 . . .',
    ],
    leadVoice: 'bell',
  },
  // Results and the podium: a disco that belongs to whoever won.
  party: {
    tempo: 120,
    swing: 0.05,
    bars: [
      { chord: [53, 57, 60, 64], bass: 29 },
      { chord: [55, 59, 62, 65], bass: 31 },
      { chord: [52, 55, 59, 62], bass: 28 },
      { chord: [57, 60, 64, 67], bass: 33 },
    ],
    keys: 'epiano',
    comp: '..x...x...x..x..',
    bass: '0 . 12 . 0 . 12 . 0 . 12 . 0 12 7 12',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    arp: '3.2.1.2.3.2.1.0.',
    lead: [
      '81 . . 79 . . 77 . 76 . 77 . 79 . . .',
      '79 . . 77 . . 74 . 71 . 74 . 77 . . .',
      '76 . . 79 . . 83 . . . 81 . 79 . . .',
      '81 . . . 76 . . . 72 . 74 . 76 . . .',
    ],
    leadVoice: 'brass',
  },
  // The wheel: a small music box in the fairground, light enough to hear the pegs.
  wheel: {
    tempo: 104,
    swing: 0.2,
    bars: [
      { chord: [60, 64, 67], bass: 36 },
      { chord: [60, 64, 69], bass: 33 },
      { chord: [60, 65, 69], bass: 41 },
      { chord: [59, 62, 67], bass: 31 },
    ],
    keys: 'marimba',
    comp: '..x...x...x...x.',
    bass: '0 . . . 7 . . . 0 . . . 7 . . .',
    bassVoice: 'up',
    kick: 'x.......x.......',
    snare: '....o.......o...',
    hat: '..x...x...x...x.',
    lead: [
      '76 . . . 79 . . . 76 . . . 72 . . .',
      '72 . . . 76 . . . 81 . . . . . . .',
      '77 . . . 81 . . . 77 . . . 72 . . .',
      '74 . . . 71 . . . 67 . . . . . . .',
    ],
    leadVoice: 'bell',
  },
  // Snakes: a machine that has eaten a lot of coins.
  arcade: {
    tempo: 138,
    swing: 0,
    bars: [
      { chord: [57, 60, 64, 69], bass: 33 },
      { chord: [55, 59, 62, 67], bass: 31 },
      { chord: [53, 57, 60, 65], bass: 29 },
      { chord: [56, 59, 64, 68], bass: 28 },
    ],
    keys: 'pluck',
    comp: 'x.....x.....x...',
    bass: '0 0 12 0 0 12 0 12 0 0 12 0 0 12 0 12',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x..o',
    hat: 'x.x.x.x.x.x.x.xx',
    arp: '0213021302130213',
    lead: [
      '81 . . 84 . . 88 . . . 86 . 84 . . .',
      '83 . . 79 . . 74 . . . 79 . 83 . . .',
      '81 . . 77 . . 72 . . . 77 . 81 . . .',
      '80 . . 76 . . 71 . 76 . 80 . 83 . . .',
    ],
    leadVoice: 'square',
  },
  // The roof: a chase in a broken beat.
  rooftop: {
    tempo: 142,
    swing: 0,
    bars: [
      { chord: [52, 55, 59, 64], bass: 28 },
      { chord: [52, 55, 59, 62], bass: 28 },
      { chord: [48, 52, 55, 60], bass: 36 },
      { chord: [51, 54, 59, 63], bass: 35 },
    ],
    keys: 'strings',
    comp: 'x...............',
    bass: '0 . 0 3 . 0 5 . 0 . 0 10 . 7 5 3',
    bassVoice: 'saw',
    kick: 'x.....x...x.....',
    snare: '....x..o.o..x...',
    hat: 'x.x.x.x.x.x.x.x.',
    arp: '0..1..2.0..1..3.',
    lead: [
      '76 . . 79 . . 78 . 76 . . . . . . .',
      '74 . . 76 . . . . 71 . . . . . . .',
      '76 . . 79 . . 81 . 79 . . . . . . .',
      '78 . . 75 . . 71 . 75 . . . . . . .',
    ],
    leadVoice: 'brass',
  },
  // Soccer: stamps, claps and a chant the whole stand knows by the second bar.
  stadium: {
    tempo: 126,
    swing: 0,
    bars: [
      { chord: [57, 61, 64], bass: 33 },
      { chord: [57, 61, 64], bass: 33 },
      { chord: [62, 66, 69], bass: 38 },
      { chord: [56, 59, 64], bass: 40 },
    ],
    keys: 'organ',
    comp: 'x.......x.......',
    bass: '0 . . . 0 . . . 0 . . 0 . . 0 .',
    bassVoice: 'saw',
    kick: 'x...x...x..xx...',
    snare: '....x.......x.x.',
    hat: '..o...o...o...o.',
    lead: [
      '69 . . 69 . . 73 . . . 71 . 69 . . .',
      '76 . . 76 . . 73 . . . . . . . . .',
      '74 . . 74 . . 78 . . . 76 . 74 . . .',
      '76 . . 75 . . 76 . . . . . . . . .',
    ],
    leadVoice: 'brass',
  },
  // Memory: a music box that leaves room to think.
  memory: {
    tempo: 88,
    swing: 0.2,
    bars: [
      { chord: [60, 64, 67, 71], bass: 36 },
      { chord: [57, 60, 64, 67], bass: 45 },
      { chord: [62, 65, 69, 72], bass: 38 },
      { chord: [59, 62, 65, 67], bass: 43 },
    ],
    keys: 'marimba',
    comp: 'o.....o...o.....',
    bass: '0 . . . . . . . 7 . . . . . . .',
    bassVoice: 'up',
    kick: 'o.......o.......',
    snare: '................',
    hat: '....o.......o...',
    arp: '0...2...1...3...',
    lead: [
      '76 . . . 79 . . . 83 . . . . . 81 .',
      '79 . . . 76 . . . 72 . . . . . . .',
      '77 . . . 81 . . . 84 . . . . . 81 .',
      '79 . . . 77 . . . 74 . . . . . . .',
    ],
    leadVoice: 'bell',
  },
  // Capture the flag: a scouts' march at a run.
  meadow: {
    tempo: 138,
    swing: 0.08,
    bars: [
      { chord: [55, 59, 62, 67], bass: 43 },
      { chord: [55, 60, 64, 67], bass: 36 },
      { chord: [57, 60, 64, 69], bass: 45 },
      { chord: [54, 57, 62, 66], bass: 38 },
    ],
    keys: 'pluck',
    comp: 'x..x..x.x..x..x.',
    bass: '0 . . . 7 . . . 0 . . . 7 . 5 .',
    bassVoice: 'round',
    kick: 'x...x...x...x...',
    snare: '..x...x...x..xxx',
    hat: 'x.x.x.x.x.x.x.x.',
    lead: [
      '79 . 79 . 83 . 79 . 86 . . . 83 . . .',
      '84 . 84 . 83 . 81 . 79 . . . . . . .',
      '81 . 81 . 84 . 81 . 88 . . . 84 . . .',
      '86 . 84 . 83 . 81 . 78 . . . . . . .',
    ],
    leadVoice: 'square',
  },
  // The drawing game: pencils on paper, a light step.
  doodle: {
    tempo: 104,
    swing: 0.3,
    bars: [
      { chord: [60, 64, 67, 71], bass: 36 },
      { chord: [57, 60, 64, 67], bass: 45 },
      { chord: [53, 57, 60, 64], bass: 41 },
      { chord: [55, 59, 62, 65], bass: 43 },
    ],
    keys: 'pluck',
    comp: 'x...x..x..x.x...',
    bass: '0 . . . . . 7 . 0 . . . . . 5 .',
    bassVoice: 'round',
    kick: 'x.......x.......',
    snare: '....o.......o...',
    hat: '..x...x...x...x.',
    lead: [
      '. . . . 76 . 79 . 83 . . . 79 . . .',
      '. . . . 72 . 76 . 81 . . . . . . .',
      '. . . . 72 . 77 . 81 . . . 79 . . .',
      '. . . . 74 . 77 . 79 . . . . . . .',
    ],
    leadVoice: 'bell',
  },
  // Pong: glass arpeggios that never stand still, like the ball.
  // Over the clouds: quick feet on a marimba, a bass that never sits down.
  skyfall: {
    tempo: 138,
    swing: 0,
    bars: [
      { chord: [57, 60, 64, 67], bass: 45 },
      { chord: [53, 57, 60, 64], bass: 41 },
      { chord: [48, 55, 60, 64], bass: 36 },
      { chord: [55, 59, 62, 65], bass: 43 },
    ],
    keys: 'marimba',
    comp: 'x..o..x...x.o...',
    bass: '0 . 0 12 . 0 . 7 0 . 0 12 . 10 7 .',
    bassVoice: 'saw',
    kick: 'x..x..x...x.x...',
    snare: '....x.......x.oo',
    hat: 'x.xxx.xxx.xxx.xx',
    arp: '0312031203120312',
    lead: [
      '76 . . 72 . . 69 . 72 . 74 . 76 . . .',
      '77 . . 76 . . 72 . 69 . . . 72 . . .',
      '79 . . 76 . . 72 . 76 . 79 . 84 . . .',
      '83 . . 79 . . 74 . 77 . 76 . 74 . 71 .',
    ],
    leadVoice: 'flute',
  },
  // The beach at golden hour: an off-beat pluck, a round bass, a lazy whistle.
  beach: {
    tempo: 108,
    swing: 0.18,
    bars: [
      { chord: [60, 64, 67, 71], bass: 36 },
      { chord: [57, 60, 64, 69], bass: 45 },
      { chord: [53, 57, 60, 65], bass: 41 },
      { chord: [55, 59, 62, 69], bass: 43 },
    ],
    keys: 'pluck',
    comp: '..x...x...x...xo',
    bass: '0 . . 0 . . 7 . 0 . . 12 . 7 . .',
    bassVoice: 'up',
    kick: 'x.....x.x.....o.',
    snare: '....x..o....x...',
    hat: 'o.x.o.x.o.x.o.xx',
    lead: [
      '. . 79 . 76 . . . 74 . 76 . . . . .',
      '. . 81 . 79 . . . 76 . 72 . . . . .',
      '. . 77 . 79 . 81 . . . 77 . 72 . . .',
      '. . 74 . 76 . 79 . . . 83 . 81 . 79 .',
    ],
    leadVoice: 'flute',
  },
  pong: {
    tempo: 124,
    swing: 0,
    bars: [
      { chord: [57, 60, 64, 69], bass: 45 },
      { chord: [53, 57, 60, 65], bass: 41 },
      { chord: [55, 60, 64, 67], bass: 36 },
      { chord: [55, 59, 62, 67], bass: 43 },
    ],
    keys: 'pluck',
    comp: 'x.....x.....x...',
    bass: '0 . . 0 . . 0 . 0 . . 0 . 7 . 12',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...xo',
    arp: '0213021302130213',
    lead: [
      '81 . . . 76 . . . 79 . . 76 . . . .',
      '81 . . . 77 . . . 84 . . 81 . . . .',
      '79 . . . 76 . . . 84 . . 79 . . . .',
      '79 . . . 74 . . . 83 . 81 . 79 . . .',
    ],
    leadVoice: 'square',
  },
  // The race: flat out, a bass that never lifts off the gas.
  race: {
    tempo: 148,
    swing: 0,
    bars: [
      { chord: [52, 55, 59, 64], bass: 40 },
      { chord: [48, 55, 60, 64], bass: 36 },
      { chord: [50, 55, 59, 62], bass: 43 },
      { chord: [50, 54, 57, 62], bass: 38 },
    ],
    keys: 'pluck',
    comp: 'x..x..x.x..x..x.',
    bass: '0 0 0 0 0 0 12 0 0 0 0 0 0 7 12 10',
    bassVoice: 'saw',
    kick: 'x...x...x...x...',
    snare: '....x.......x..o',
    hat: 'o.x.o.x.o.x.o.x.',
    arp: '0123012301230123',
    lead: [
      '76 . . 79 . . 83 . . . 81 . 79 . . .',
      '76 . . 79 . . 84 . . . 83 . 79 . . .',
      '79 . . 83 . . 86 . . . 83 . 81 . . .',
      '78 . . 81 . . 86 . . . 85 . 81 . . .',
    ],
    leadVoice: 'square',
  },
  // Brawl: a heavy stomp and a riff that will not back off.
  ring: {
    tempo: 134,
    swing: 0,
    bars: [
      { chord: [50, 53, 57, 62], bass: 38 },
      { chord: [50, 53, 57, 62], bass: 38 },
      { chord: [53, 58, 62, 65], bass: 34 },
      { chord: [52, 55, 60, 64], bass: 36 },
    ],
    keys: 'organ',
    comp: 'x..x..x.....x...',
    bass: '0 . 0 . 0 3 . 0 0 . 0 . 5 . 3 .',
    bassVoice: 'saw',
    kick: 'x..x..x.x..x..x.',
    snare: '....x.......x..x',
    hat: 'x.x.x.x.x.x.x.x.',
    arp: '0.2.1.3.0.2.1.3.',
    lead: [
      '74 . . 74 . 72 74 . 77 . . . 74 . . .',
      '74 . . 74 . 72 74 . 69 . . . . . . .',
      '77 . . 77 . 74 77 . 82 . . . 77 . . .',
      '76 . . 79 . . 76 . 72 . 74 . 76 . . .',
    ],
    leadVoice: 'brass',
  },
  // A magician's walk: sly minor swing on tiptoe, with a bell that winks.
  magic: {
    tempo: 112,
    swing: 0.42,
    bars: [
      { chord: [57, 60, 64, 68], bass: 33 },
      { chord: [57, 62, 65, 69], bass: 38 },
      { chord: [56, 59, 62, 64], bass: 40 },
      { chord: [57, 60, 64, 66], bass: 33 },
    ],
    keys: 'pluck',
    comp: '....x..o....x.o.',
    bass: '0 . . . 7 . . 6 5 . . . 7 . 8 .',
    bassVoice: 'up',
    kick: 'x.......x.......',
    snare: '....o.......o..o',
    hat: 'x..ox..ox..ox..o',
    lead: [
      '76 . 75 76 . . 72 . . . 69 . 68 . 69 .',
      '. . 74 . 77 . 76 . 74 . . . . . . .',
      '71 . 70 71 . . 76 . . . 74 . 71 . 68 .',
      '69 . . . . . 81 . . . . . . 80 81 .',
    ],
    leadVoice: 'bell',
  },
  // Everything hangs on one thing (all-in, a reveal): a low pulse with a half-step rub.
  tension: {
    tempo: 124,
    swing: 0,
    bars: [
      { chord: [69, 72, 76], bass: 33 },
      { chord: [69, 72, 77], bass: 33 },
      { chord: [68, 72, 76], bass: 33 },
      { chord: [68, 71, 74], bass: 32 },
    ],
    keys: 'strings',
    comp: 'x...............',
    bass: '0 . 0 . 0 . 0 . 0 . 0 . 0 . 1 .',
    bassVoice: 'saw',
    kick: 'x..x....x..x....',
    snare: '................',
    hat: '..x...x...x...xo',
    arp: '0...2...1...2...',
  },
};
