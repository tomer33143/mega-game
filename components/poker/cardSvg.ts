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
  if (card[0] === 'X') return jokerSvg(card[1] === 'r', compact);
  if (card[0] === 'B') return blackQueenSvg(compact);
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

/** Stage 8: the joker (red or black), a jester's hat and a star, "JOKER" down both sides. */
function jokerSvg(red: boolean, compact: boolean): string {
  const ink = red ? '#D10F2B' : '#111111';
  const font = `font-family="Georgia, 'Times New Roman', serif" font-weight="700"`;
  const hat = `<g transform="translate(125 180)">
    <path d="M-70 40 C-60 -20 -40 -60 -78 -90 C-30 -80 -10 -40 0 -10 C10 -40 30 -80 78 -90 C40 -60 60 -20 70 40 Z" fill="${ink}"/>
    <path d="M-12 -14 C-6 -60 6 -60 12 -14 Z" fill="${red ? '#ffb800' : '#7a5cff'}"/>
    <circle cx="-78" cy="-90" r="13" fill="#ffb800"/><circle cx="78" cy="-90" r="13" fill="#ffb800"/>
    <circle cx="0" cy="-64" r="13" fill="#ffb800"/>
    <rect x="-74" y="36" width="148" height="20" rx="10" fill="#ffb800"/>
    <path d="M0 84 l9 18 20 3 -15 14 4 20 -18 -10 -18 10 4 -20 -15 -14 20 -3z" fill="${ink}"/>
  </g>`;
  const parts = [
    `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="18" fill="#fdfdfb" stroke="#c9ccd6" stroke-width="3"/>`,
    hat,
  ];
  if (!compact) {
    const side = `<text x="30" y="40" ${font} font-size="26" fill="${ink}" text-anchor="middle">${'JOKER'
      .split('')
      .map((ch, i) => `<tspan x="30" dy="${i ? 28 : 0}">${ch}</tspan>`)
      .join('')}</text>`;
    parts.push(side, `<g transform="rotate(180 ${W / 2} ${H / 2})">${side}</g>`);
  } else {
    parts.push(
      `<text x="${W / 2}" y="330" text-anchor="middle" ${font} font-size="54" fill="${ink}">JOKER</text>`,
    );
  }
  return wrap(parts.join(''));
}

/**
 * Stage 8: the black queen of "מלכה שחורה": a dark card unlike any other, a gold-crowned
 * queen in a violet glow, so no one mistakes it even at a glance.
 */
function blackQueenSvg(compact: boolean): string {
  const font = `font-family="Georgia, 'Times New Roman', serif" font-weight="700"`;
  const corner = `<text x="34" y="56" text-anchor="middle" font-size="48" ${font} fill="#ffd36b">Q</text>
    <g fill="#ffd36b">${pip('s', 34, 84, 30, false)}</g>`;
  const parts = [
    `<defs><radialGradient id="bq" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#5b2a91"/><stop offset="0.6" stop-color="#1d0b33"/><stop offset="1" stop-color="#07030d"/></radialGradient></defs>`,
    `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="18" fill="url(#bq)" stroke="#ffd36b" stroke-width="5"/>`,
    `<rect x="16" y="16" width="${W - 32}" height="${H - 32}" rx="12" fill="none" stroke="#ffd36b" stroke-opacity="0.45" stroke-width="2"/>`,
    // The crown.
    `<path d="M70 120 L82 72 L104 104 L125 60 L146 104 L168 72 L180 120 Z" fill="#ffd36b" stroke="#a87a1a" stroke-width="3"/>`,
    `<circle cx="82" cy="70" r="7" fill="#ff4fd8"/><circle cx="125" cy="58" r="8" fill="#ff4fd8"/><circle cx="168" cy="70" r="7" fill="#ff4fd8"/>`,
    // The face and a high collar.
    `<ellipse cx="125" cy="160" rx="38" ry="44" fill="#e9d6f7"/>`,
    `<path d="M101 150 q10 -8 20 0 M129 150 q10 -8 20 0" stroke="#1d0b33" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    `<path d="M112 182 q13 10 26 0" stroke="#b0124d" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    `<path d="M60 300 C64 230 90 206 125 206 C160 206 186 230 190 300 Z" fill="#111" stroke="#ffd36b" stroke-width="3"/>`,
    `<path d="M80 212 L125 250 L170 212" fill="none" stroke="#ffd36b" stroke-width="4"/>`,
    `<g fill="#ffd36b">${pip('s', 125, 272, 40, false)}</g>`,
  ];
  if (!compact) parts.push(corner, `<g transform="rotate(180 ${W / 2} ${H / 2})">${corner}</g>`);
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
