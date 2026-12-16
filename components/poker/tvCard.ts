import { SUIT_PATH } from './cardSvg';

/**
 * Stage 4.5: card faces drawn for the TV, to read from the couch three meters
 * away. A clean white face with a thin dark frame, the rank and suit huge in two
 * corners and a big suit in the middle (no small pictures), strong colors
 * (#111111 / #D10F2B), and an optional four-color deck (♠ black, ♥ red,
 * ♦ blue, ♣ green), as on TV poker broadcasts.
 */
export const TV_CARD_W = 512;
export const TV_CARD_H = 716;

const TWO_COLOR: Record<string, string> = {
  s: '#111111',
  c: '#111111',
  h: '#D10F2B',
  d: '#D10F2B',
};
const FOUR_COLOR: Record<string, string> = {
  s: '#111111',
  c: '#11823B',
  h: '#D10F2B',
  d: '#1257C9',
};

const FOUR_KEY = 'mega_game_four_color_v1';
const listeners = new Set<() => void>();

/** The four-color deck setting (TV only, saved on this TV). Off by default. */
export function fourColorDeck(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FOUR_KEY) === '1';
  } catch {
    return false;
  }
}

export function setFourColorDeck(on: boolean): void {
  try {
    localStorage.setItem(FOUR_KEY, on ? '1' : '0');
  } catch {
    // Private mode: the setting lasts for this page only.
  }
  listeners.forEach((l) => l());
}

export function onFourColorChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const suitColor = (suit: string, four = fourColorDeck()) =>
  (four ? FOUR_COLOR : TWO_COLOR)[suit] ?? '#111111';

const RANK_TEXT: Record<string, string> = { T: '10' };

function suit(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number) {
  const p = new Path2D(SUIT_PATH[s]);
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 100, size / 100);
  g.fill(p);
  g.restore();
}

/** Draws a card face (e.g. "Ah", "Td") or the back (null) onto a 512×716 canvas. */
export function drawTvCard(
  g: CanvasRenderingContext2D,
  card: string | null,
  four = fourColorDeck(),
): void {
  const W = TV_CARD_W;
  const H = TV_CARD_H;
  g.clearRect(0, 0, W, H);
  const r = 40;
  // Thin dark frame so the card stands out from the felt, then the white face.
  g.beginPath();
  g.roundRect(0, 0, W, H, r);
  g.fillStyle = '#1b1d24';
  g.fill();
  g.beginPath();
  g.roundRect(7, 7, W - 14, H - 14, r - 6);
  if (!card) {
    const grad = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 420);
    grad.addColorStop(0, '#ff4fa8');
    grad.addColorStop(1, '#6d0a3e');
    g.fillStyle = '#ffffff';
    g.fill();
    g.beginPath();
    g.roundRect(28, 28, W - 56, H - 56, r - 14);
    g.fillStyle = grad;
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 10;
    for (let i = -800; i < 800; i += 40) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + H, H);
      g.stroke();
    }
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.font = '900 130px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('MG', W / 2, H / 2);
    return;
  }
  g.fillStyle = '#FFFFFF';
  g.fill();
  const rank = card[0];
  const s = card[1];
  const color = suitColor(s, four);
  const text = RANK_TEXT[rank] ?? rank;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const corner = (flip: boolean) => {
    g.save();
    if (flip) {
      g.translate(W, H);
      g.rotate(Math.PI);
    }
    // Huge index: rank, and the suit right under it.
    const size = text.length > 1 ? 168 : 200;
    g.font = `900 ${size}px "Arial Black", system-ui, sans-serif`;
    g.save();
    if (text.length > 1) {
      g.translate(118, 0);
      g.scale(0.86, 1);
      g.fillText(text, 0, 190);
    } else g.fillText(text, 112, 196);
    g.restore();
    suit(g, s, 112, 290, 140);
    g.restore();
  };
  corner(false);
  corner(true);
  // A big suit in the middle, a little lighter: one glance and you know the suit.
  g.globalAlpha = 0.92;
  suit(g, s, W * 0.62, H * 0.5, 230);
  g.globalAlpha = 1;
}
