/**
 * Player looks: avatars (emoji or a built character) and neon colors.
 *
 * An avatar is a string:
 * - an emoji from `AVATAR_CATEGORIES`, or
 * - a built character `c:<body>-<eyes>-<mouth>-<top>` (each 0..7), drawn as SVG
 *   in the player's color by `components/avatar/Avatar.tsx`.
 *
 * A color is any `#RRGGBB`. The phone offers presets and a hue slider that stays neon.
 */

export interface AvatarCategory {
  id: string;
  label: string;
  icon: string;
  emojis: readonly string[];
}

export const AVATAR_CATEGORIES: readonly AvatarCategory[] = [
  {
    id: 'animals',
    label: 'חיות',
    icon: '🦊',
    emojis: [
      '🦊',
      '🐼',
      '🦁',
      '🐸',
      '🐙',
      '🦄',
      '🐉',
      '🦈',
      '🦉',
      '🐧',
      '🐯',
      '🐨',
      '🐵',
      '🐺',
      '🦝',
      '🐮',
      '🐷',
      '🐰',
      '🐻',
      '🐹',
      '🦖',
      '🦩',
      '🦋',
      '🐢',
    ],
  },
  {
    id: 'monsters',
    label: 'מפלצות',
    icon: '👾',
    emojis: [
      '👾',
      '🤖',
      '👽',
      '👻',
      '💀',
      '🎃',
      '🤡',
      '👹',
      '👺',
      '🧟',
      '🧛',
      '🧙',
      '🧞',
      '🧜',
      '🦸',
      '🦹',
      '🥷',
      '🧚',
      '🐲',
      '🦑',
      '☠️',
      '🫠',
      '🤠',
      '🥸',
    ],
  },
  {
    id: 'faces',
    label: 'פרצופים',
    icon: '😎',
    emojis: [
      '😎',
      '🤓',
      '🥳',
      '😈',
      '🤪',
      '😜',
      '🤩',
      '😏',
      '🥶',
      '🤯',
      '🫡',
      '🤑',
      '🤗',
      '😇',
      '🙃',
      '😺',
      '😼',
      '🙈',
      '🙉',
      '🙊',
      '🗿',
      '😤',
      '🥵',
      '🫣',
    ],
  },
  {
    id: 'food',
    label: 'אוכל',
    icon: '🍕',
    emojis: [
      '🍕',
      '🍔',
      '🌮',
      '🍟',
      '🍩',
      '🍦',
      '🍉',
      '🍓',
      '🥑',
      '🌶️',
      '🍿',
      '🧁',
      '🍪',
      '🥨',
      '🍣',
      '🥥',
      '🍍',
      '🍒',
      '🥐',
      '🧀',
      '🌭',
      '🍫',
      '🥝',
      '🍋',
    ],
  },
  {
    id: 'fun',
    label: 'כיף',
    icon: '🎮',
    emojis: [
      '⚽',
      '🏀',
      '🎾',
      '🎳',
      '🎯',
      '🎲',
      '🎮',
      '🕹️',
      '🎸',
      '🥁',
      '🎺',
      '🎧',
      '🏆',
      '🥇',
      '🛹',
      '🏄',
      '🚀',
      '🛸',
      '🏎️',
      '⛵',
      '🎨',
      '🎭',
      '🪩',
      '🎤',
    ],
  },
  {
    id: 'symbols',
    label: 'סמלים',
    icon: '🔥',
    emojis: [
      '🔥',
      '⚡',
      '🌈',
      '⭐',
      '💎',
      '👑',
      '🍀',
      '🌙',
      '☄️',
      '🌊',
      '❄️',
      '🌸',
      '🌵',
      '🍄',
      '💣',
      '🧨',
      '🎈',
      '🎁',
      '💰',
      '🪙',
      '🃏',
      '🔮',
      '🧿',
      '💥',
    ],
  },
];

export const ALL_EMOJI_AVATARS: readonly string[] = AVATAR_CATEGORIES.flatMap((c) => c.emojis);
const EMOJI_SET = new Set(ALL_EMOJI_AVATARS);

/** Parts of a built character. Each has 8 options; labels are shown on the phone. */
export const CHARACTER_PARTS = {
  body: ['כדור', 'רובוט', 'רוח', 'חתול', 'טיפה', 'חייזר', 'יהלום', 'דובי'],
  eyes: ['נקודות', 'חמודות', 'כועסות', 'קיקלופ', 'ישנוניות', 'לבבות', 'איקס', 'משקפי שמש'],
  mouth: ['חיוך', 'שיניים', 'וואו', 'לשון', 'ניבים', 'ישר', 'חיוך צד', 'חתולי'],
  top: ['בלי', 'אנטנה', 'קרניים', 'כתר', 'כובע מסיבה', 'בלורית', 'הילה', 'פפיון'],
} as const;

export type CharacterPart = keyof typeof CHARACTER_PARTS;
export const CHARACTER_PART_ORDER: readonly CharacterPart[] = ['body', 'eyes', 'mouth', 'top'];
export const CHARACTER_OPTIONS = 8;

export type Character = Record<CharacterPart, number>;

const CHARACTER_RE = /^c:([0-7])-([0-7])-([0-7])-([0-7])$/;

export function parseCharacter(avatar: string): Character | null {
  const m = CHARACTER_RE.exec(avatar);
  if (!m) return null;
  return { body: +m[1], eyes: +m[2], mouth: +m[3], top: +m[4] };
}

export function characterToAvatar(c: Character): string {
  return `c:${c.body}-${c.eyes}-${c.mouth}-${c.top}`;
}

export function randomCharacter(rng: () => number = Math.random): Character {
  const pick = () => Math.floor(rng() * CHARACTER_OPTIONS);
  return { body: pick(), eyes: pick(), mouth: pick(), top: pick() };
}

export function isCharacterAvatar(avatar: string): boolean {
  return CHARACTER_RE.test(avatar);
}

export function isValidAvatar(avatar: unknown): avatar is string {
  return typeof avatar === 'string' && (EMOJI_SET.has(avatar) || CHARACTER_RE.test(avatar));
}

/* ------------------------------------------------------------------------- */
/* Colors                                                                     */
/* ------------------------------------------------------------------------- */

export function isValidPlayerColor(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;
}

/** A bright neon color for a hue (0–360). Lightness is tuned so blues are not too dark. */
export function hueToNeon(hue: number): string {
  const h = (((hue % 360) + 360) % 360) / 360;
  // Blues and violets read darker at the same lightness: lift them a little.
  const deg = h * 360;
  const l = deg > 200 && deg < 290 ? 0.64 : 0.56;
  const s = 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return rgbToHex(f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255);
}

/** The hue (0–360) of a color, for placing it on the slider. */
export function colorHue(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Distance between two colors (0 = same, ~441 = black vs white). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  // Weighted RGB: close to how different two neon colors look on a TV.
  return Math.sqrt(2 * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + 3 * (b1 - b2) ** 2) / 3;
}

/** Two colors closer than this look like the same player on the TV. */
export const MIN_COLOR_DISTANCE = 38;

/**
 * A player's colour as text on the dark world: the deep ones (blue, violet, red, brown) are
 * lightened until they can be read from the sofa, the bright ones stay as they are.
 */
export function inkOf(color: string | undefined): string | undefined {
  if (!color || !isValidPlayerColor(color)) return color;
  const rgb = hexToRgb(color);
  const light = (c: readonly number[]) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  let out = [...rgb];
  for (let k = 0; k < 8 && light(out) < 0.6; k++) out = out.map((v) => v + (255 - v) * 0.16);
  return `#${out.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

export function isColorTaken(color: string, taken: readonly string[]): boolean {
  return taken.some((t) => isValidPlayerColor(t) && colorDistance(color, t) < MIN_COLOR_DISTANCE);
}

/**
 * The preferred color if nobody has one like it; otherwise the nearest free hue
 * next to it (so a player who wanted "pink" still gets a pink-ish neon).
 */
export function nearestFreeColor(preferred: string, taken: readonly string[]): string | null {
  if (!isColorTaken(preferred, taken)) return preferred;
  const hue = colorHue(preferred);
  for (let step = 1; step <= 18; step++) {
    for (const sign of [1, -1]) {
      const c = hueToNeon(hue + sign * step * 10);
      if (!isColorTaken(c, taken)) return c;
    }
  }
  return null;
}

/* ------------------------------------------------------------------------- */
/* Stage 4.5: a fixed palette of 12 player colors, each with its own symbol   */
/* ------------------------------------------------------------------------- */

export interface PaletteColor {
  color: string;
  name: string;
  /** A small fixed symbol, for players who cannot tell colors apart. */
  symbol: string;
}

/** 12 colors (the room maximum), chosen to stay apart on a dark TV from the couch. */
export const PLAYER_PALETTE: readonly PaletteColor[] = [
  { color: '#FF3B3B', name: 'אדום', symbol: '●' },
  { color: '#FF9100', name: 'כתום', symbol: '▲' },
  { color: '#FFE500', name: 'צהוב', symbol: '★' },
  { color: '#A6FF00', name: 'ליים', symbol: '◆' },
  { color: '#00D26A', name: 'ירוק', symbol: '■' },
  { color: '#00E5D4', name: 'טורקיז', symbol: '✚' },
  { color: '#29B6FF', name: 'תכלת', symbol: '⬢' },
  { color: '#3D5AFE', name: 'כחול', symbol: '♠' },
  { color: '#9C4DFF', name: 'סגול', symbol: '♣' },
  { color: '#FF4FD8', name: 'ורוד', symbol: '♥' },
  { color: '#F5F5F5', name: 'לבן', symbol: '☀' },
  { color: '#C98B4A', name: 'חום', symbol: '☾' },
];

/** The palette entry of a color (exact match, any case), or null. */
export function paletteEntry(color: string | null | undefined): PaletteColor | null {
  if (!color) return null;
  const c = color.toUpperCase();
  return PLAYER_PALETTE.find((p) => p.color === c) ?? null;
}

/** The nearest palette color to any hex color (old backups, free-hue colors). */
export function snapToPalette(color: string): string {
  if (!isValidPlayerColor(color)) return PLAYER_PALETTE[0].color;
  let best = PLAYER_PALETTE[0].color;
  let bestD = Infinity;
  for (const p of PLAYER_PALETTE) {
    const d = colorDistance(color, p.color);
    if (d < bestD) {
      bestD = d;
      best = p.color;
    }
  }
  return best;
}
