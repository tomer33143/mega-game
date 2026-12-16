/**
 * Real playing-card faces as SVG (shared by the phone/TV HTML cards and the 3D
 * table textures): corner indexes at both ends, the classic pip layout for
 * 2–10 (an 8 shows eight suits), one big pip for the ace, and a framed,
 * mirrored court figure for J, Q and K. Original drawings, no assets.
 */

const W = 250;
const H = 350;

export const SUIT_PATH: Record<string, string> = {
  h: 'M50 90C22 68 4 50 4 30A23 23 0 0 1 50 20A23 23 0 0 1 96 30C96 50 78 68 50 90Z',
  d: 'M50 4L90 50L50 96L10 50Z',
  s: 'M50 4C34 26 4 42 4 62A21 21 0 0 0 42 74L34 96H66L58 74A21 21 0 0 0 96 62C96 42 66 26 50 4Z',
  c: 'M50 8A19 19 0 0 1 66 39A19 19 0 1 1 57 71L64 96H36L43 71A19 19 0 1 1 34 39A19 19 0 0 1 50 8Z',
};

const RANK_TEXT: Record<string, string> = { T: '10' };
export const isRedSuit = (suit: string) => suit === 'h' || suit === 'd';

/** Pip positions per rank: [column 0..2, row fraction 0..1]. Rows > 0.5 are drawn upside down. */
const PIPS: Record<string, Array<[number, number]>> = {
  '2': [
    [1, 0],
    [1, 1],
  ],
  '3': [
    [1, 0],
    [1, 0.5],
    [1, 1],
  ],
  '4': [
    [0, 0],
    [2, 0],
    [0, 1],
    [2, 1],
  ],
  '5': [
    [0, 0],
    [2, 0],
    [1, 0.5],
    [0, 1],
    [2, 1],
  ],
  '6': [
    [0, 0],
    [2, 0],
    [0, 0.5],
    [2, 0.5],
    [0, 1],
    [2, 1],
  ],
  '7': [
    [0, 0],
    [2, 0],
    [1, 0.25],
    [0, 0.5],
    [2, 0.5],
    [0, 1],
    [2, 1],
  ],
  '8': [
    [0, 0],
    [2, 0],
    [1, 0.25],
    [0, 0.5],
    [2, 0.5],
    [1, 0.75],
    [0, 1],
    [2, 1],
  ],
  '9': [
    [0, 0],
    [2, 0],
    [0, 1 / 3],
    [2, 1 / 3],
    [1, 0.5],
    [0, 2 / 3],
    [2, 2 / 3],
    [0, 1],
    [2, 1],
  ],
  T: [
    [0, 0],
    [2, 0],
    [1, 1 / 6],
    [0, 1 / 3],
    [2, 1 / 3],
    [0, 2 / 3],
    [2, 2 / 3],
    [1, 5 / 6],
    [0, 1],
    [2, 1],
  ],
};

function pip(suit: string, cx: number, cy: number, size: number, flip: boolean): string {
  const s = size / 100;
  const rot = flip ? ` rotate(180 ${cx} ${cy})` : '';
  return `<path d="${SUIT_PATH[suit]}" transform="${rot} translate(${cx - size / 2} ${cy - size / 2}) scale(${s})"/>`;
}

/** A court figure (top half; the card mirrors it like a real deck). */
function courtHalf(rank: string, ink: string, red: boolean): string {
  const robe = red ? '#c8102e' : '#1d3f9a';
  const robe2 = red ? '#1d3f9a' : '#c8102e';
  const gold = '#f2b705';
  const hat =
    rank === 'K'
      ? `<path d="M88 58 L95 30 L108 48 L125 22 L142 48 L155 30 L162 58Z" fill="${gold}" stroke="${ink}" stroke-width="2"/>
         <circle cx="125" cy="22" r="4" fill="${robe}"/>`
      : rank === 'Q'
        ? `<path d="M92 60 Q125 18 158 60Z" fill="${gold}" stroke="${ink}" stroke-width="2"/>
           <circle cx="110" cy="44" r="4" fill="${robe2}"/><circle cx="125" cy="36" r="5" fill="${robe}"/><circle cx="140" cy="44" r="4" fill="${robe2}"/>`
        : `<path d="M90 58 Q100 30 125 30 Q160 30 168 50 L150 46 L148 58Z" fill="${robe}" stroke="${ink}" stroke-width="2"/>
           <path d="M150 44 Q172 30 178 14" stroke="${gold}" stroke-width="4" fill="none"/>`;
  const hair =
    rank === 'Q'
      ? `<path d="M96 62 Q90 110 104 128 L146 128 Q160 110 154 62Z" fill="#d9a441" stroke="${ink}" stroke-width="1.5"/>`
      : rank === 'K'
        ? `<path d="M100 96 Q125 140 150 96 L150 112 Q125 150 100 112Z" fill="#8b5a2b" stroke="${ink}" stroke-width="1.5"/>`
        : `<path d="M98 62 Q92 92 100 104 L104 70Z M152 62 Q158 92 150 104 L146 70Z" fill="#8b5a2b"/>`;
  const prop =
    rank === 'K'
      ? `<path d="M178 70 L184 70 L184 170 L178 170Z" fill="#9aa3b5" stroke="${ink}" stroke-width="1.5"/><path d="M168 80 H194" stroke="${gold}" stroke-width="5"/>`
      : rank === 'Q'
        ? `<g transform="translate(70 120)"><circle r="9" fill="${robe}"/><circle r="4" fill="${gold}"/><path d="M0 9 V50" stroke="#2e7d32" stroke-width="3"/></g>`
        : `<path d="M70 92 L78 92 L78 170 L70 170Z" fill="${gold}" stroke="${ink}" stroke-width="1.5"/>`;
  return `
    ${hair}
    <ellipse cx="125" cy="80" rx="24" ry="28" fill="#f6d2b0" stroke="${ink}" stroke-width="2"/>
    <circle cx="116" cy="78" r="2.8" fill="${ink}"/><circle cx="134" cy="78" r="2.8" fill="${ink}"/>
    <path d="M118 94 Q125 99 132 94" stroke="${ink}" stroke-width="2" fill="none"/>
    ${hat}
    <path d="M78 175 L84 122 Q125 102 166 122 L172 175Z" fill="${robe}" stroke="${ink}" stroke-width="2"/>
    <path d="M110 112 L125 175 L140 112" fill="${robe2}" stroke="${ink}" stroke-width="1.5"/>
    <path d="M84 130 Q125 146 166 130" stroke="${gold}" stroke-width="5" fill="none"/>
    ${prop}`;
}

/** The full SVG markup of one face-up card (`compact`: big index only, for tiny cards). */
export function cardSvg(card: string, compact = false, four = false): string {
  const rankKey = card[0];
  const suit = card[1];
  const red = isRedSuit(suit);
  const ink = four
    ? ({ s: '#111111', h: '#D10F2B', d: '#1257C9', c: '#11823B' }[suit] ?? '#111111')
    : red
      ? '#D10F2B'
      : '#111111';
  const rank = RANK_TEXT[rankKey] ?? rankKey;
  const font = `font-family="Georgia, 'Times New Roman', serif" font-weight="700"`;
  const parts: string[] = [];
  parts.push(
    `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="18" fill="#fdfdfb" stroke="#c9ccd6" stroke-width="3"/>`,
  );

  if (compact) {
    parts.push(
      `<text x="${W / 2}" y="150" text-anchor="middle" font-size="${rank.length > 1 ? 130 : 150}" ${font} fill="${ink}" letter-spacing="-8">${rank}</text>`,
      `<g fill="${ink}">${pip(suit, W / 2, 255, 120, false)}</g>`,
    );
    return wrap(parts.join(''));
  }

  // Corner indexes (top-left and, upside down, bottom-right).
  const corner = `<text x="30" y="52" text-anchor="middle" font-size="${rank.length > 1 ? 40 : 46}" ${font} fill="${ink}" letter-spacing="-3">${rank}</text>
    <g fill="${ink}">${pip(suit, 30, 78, 30, false)}</g>`;
  parts.push(corner, `<g transform="rotate(180 ${W / 2} ${H / 2})">${corner}</g>`);

  if (rankKey === 'A') {
    parts.push(`<g fill="${ink}">${pip(suit, W / 2, H / 2, suit === 's' ? 120 : 96, false)}</g>`);
  } else if (rankKey === 'J' || rankKey === 'Q' || rankKey === 'K') {
    const frame = `<rect x="56" y="48" width="138" height="254" rx="6" fill="#fff8e6" stroke="${ink}" stroke-width="3"/>`;
    const half = `<svg x="56" y="48" width="138" height="127" viewBox="62 6 126 170" preserveAspectRatio="xMidYMid slice">${courtHalf(rankKey, '#14141c', red)}</svg>`;
    parts.push(
      frame,
      half,
      `<g transform="rotate(180 ${W / 2} ${H / 2})">${half}</g>`,
      `<path d="M56 175 H194" stroke="${ink}" stroke-width="2"/>`,
      `<g fill="${ink}">${pip(suit, 76, 70, 26, false)}${pip(suit, 174, 280, 26, true)}</g>`,
    );
  } else {
    const cols = [78, 125, 172];
    const top = 72;
    const span = H - 2 * top;
    const pips = (PIPS[rankKey] ?? [])
      .map(([c, f]) => pip(suit, cols[c], top + span * f, 46, f > 0.5))
      .join('');
    parts.push(`<g fill="${ink}">${pips}</g>`);
  }
  return wrap(parts.join(''));
}

function wrap(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`;
}

const urlCache = new Map<string, string>();

/** Data URL of a card face (cached), for <img> and canvas textures. */
export function cardDataUrl(card: string, compact = false, four = false): string {
  const key = card + (compact ? 'c' : '') + (four ? '4' : '');
  let url = urlCache.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cardSvg(card, compact, four))}`;
    urlCache.set(key, url);
  }
  return url;
}
