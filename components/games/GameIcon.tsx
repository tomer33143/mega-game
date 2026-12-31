'use client';

import React from 'react';
import { StatueArt } from '@/components/grab/Statue';
import type { GameId } from '@/lib/evening/games';

/**
 * Stage 7: every game has its own icon, drawn for it (no shared "grid" for two games,
 * no Ferris wheel for the roulette). GAME_ICONS is a Record over every GameId, so a
 * new game does not compile until it gets an icon of its own.
 *
 * An entry is an SVG in a 64×64 box, or an emoji for the test games and the trivia
 * categories (each its own). Use <GameIcon id /> wherever a game is named, never the
 * catalog's emoji as text.
 */

const RED = '#d6283b';
const BLACK = '#15151c';
const GREEN = '#139a4a';
const GOLD = '#f2c94c';

/** A real European roulette wheel from above: 37 pockets, a wooden rim, the turret. */
function Roulette({ ball = true }: { ball?: boolean } = {}) {
  const n = 37;
  const pockets = Array.from({ length: n }, (_, i) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2;
    const a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
    const r0 = 15;
    const r1 = 23;
    const p = (r: number, a: number) => `${32 + r * Math.cos(a)} ${32 + r * Math.sin(a)}`;
    const d = `M ${p(r0, a0)} L ${p(r1, a0)} A ${r1} ${r1} 0 0 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 0 0 ${p(r0, a0)} Z`;
    return <path key={i} d={d} fill={i === 0 ? GREEN : i % 2 ? RED : BLACK} />;
  });
  return (
    <>
      <circle cx="32" cy="32" r="30" fill="#5a2f14" />
      <circle cx="32" cy="32" r="30" fill="none" stroke={GOLD} strokeWidth="2" />
      <circle cx="32" cy="32" r="26" fill="#7a4220" />
      <circle cx="32" cy="32" r="23.5" fill="#2a1508" />
      {pockets}
      <circle cx="32" cy="32" r="23" fill="none" stroke={GOLD} strokeWidth="0.8" />
      <circle cx="32" cy="32" r="15" fill="#a8652e" stroke={GOLD} strokeWidth="0.8" />
      <circle cx="32" cy="32" r="10" fill="#c47c3a" />
      {/* The turret: a cross with knobs. */}
      <g stroke={GOLD} strokeWidth="2.2" strokeLinecap="round">
        <line x1="32" y1="24" x2="32" y2="40" />
        <line x1="24" y1="32" x2="40" y2="32" />
      </g>
      {[
        [32, 23],
        [32, 41],
        [23, 32],
        [41, 32],
      ].map(([x, y]) => (
        <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" fill={GOLD} />
      ))}
      <circle cx="32" cy="32" r="3" fill={GOLD} stroke="#8a6a1c" strokeWidth="0.8" />
      {/* The ball, in a pocket. */}
      {ball && <circle cx="46.5" cy="20" r="2.4" fill="#fff" stroke="#bbb" strokeWidth="0.5" />}
    </>
  );
}

function Card({
  x,
  y,
  rot,
  label,
  suit,
  color,
}: {
  x: number;
  y: number;
  rot: number;
  label: string;
  suit: string;
  color: string;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <rect
        x="-12"
        y="-17"
        width="24"
        height="34"
        rx="3"
        fill="#fff"
        stroke="#222"
        strokeWidth="1"
      />
      <text x="-8" y="-6" fontSize="10" fontWeight="900" fill={color} fontFamily="Arial">
        {label}
      </text>
      <text x="0" y="10" fontSize="15" textAnchor="middle" fill={color} fontFamily="Arial">
        {suit}
      </text>
    </g>
  );
}

/** Poker: a pair of aces fanned, with a chip. */
function Poker() {
  return (
    <>
      <Card x={24} y={30} rot={-14} label="A" suit="♠" color={BLACK} />
      <Card x={38} y={30} rot={12} label="A" suit="♥" color={RED} />
      <circle
        cx="44"
        cy="50"
        r="9"
        fill="#1f6fe0"
        stroke="#fff"
        strokeWidth="2"
        strokeDasharray="3 2.4"
      />
      <circle cx="44" cy="50" r="5" fill="#1f6fe0" stroke="#fff" strokeWidth="1" />
    </>
  );
}

/** Blackjack: an ace and a jack, and "21". */
function Blackjack() {
  return (
    <>
      <Card x={22} y={28} rot={-8} label="A" suit="♣" color={BLACK} />
      <Card x={36} y={31} rot={8} label="J" suit="♦" color={RED} />
      <rect
        x="30"
        y="45"
        width="28"
        height="15"
        rx="7.5"
        fill={GREEN}
        stroke={GOLD}
        strokeWidth="1.5"
      />
      <text
        x="44"
        y="56.5"
        fontSize="11"
        fontWeight="900"
        textAnchor="middle"
        fill="#fff"
        fontFamily="Arial"
      >
        21
      </text>
    </>
  );
}

/** Crash: a rocket climbing over a rising line. */
function Crash() {
  return (
    <>
      <path
        d="M6 56 Q 30 54 40 34"
        fill="none"
        stroke="#ff3e7a"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g transform="translate(44 24) rotate(40)">
        <path
          d="M0 -16 C 7 -9 7 4 5 10 L -5 10 C -7 4 -7 -9 0 -16 Z"
          fill="#e9eef7"
          stroke="#8a96ad"
        />
        <circle cx="0" cy="-4" r="3" fill="#36c5ff" stroke="#1d6fa0" />
        <path d="M-5 4 L-10 12 L-5 10 Z M5 4 L10 12 L5 10 Z" fill={RED} />
        <path d="M-3 10 L0 19 L3 10 Z" fill="#ffb02e" />
      </g>
    </>
  );
}

/** General trivia: a neon question bubble. */
function Quiz() {
  return (
    <>
      <path
        d="M10 14 h44 a6 6 0 0 1 6 6 v22 a6 6 0 0 1 -6 6 h-26 l-10 9 v-9 h-8 a6 6 0 0 1 -6 -6 v-22 a6 6 0 0 1 6 -6 z"
        fill="#2b1b5e"
        stroke="#b06bff"
        strokeWidth="2.5"
      />
      <text
        x="32"
        y="41"
        fontSize="26"
        fontWeight="900"
        textAnchor="middle"
        fill="#ffd23f"
        fontFamily="Arial"
      >
        ?
      </text>
    </>
  );
}

/** מבצע רמז: a 3×3 board of word cards in team colours. */
function ClueBoard() {
  const c = [
    '#ff8412',
    '#9a4dff',
    '#d9c7a3',
    '#ff8412',
    '#9a4dff',
    '#ff8412',
    '#d9c7a3',
    '#9a4dff',
    '#222',
  ];
  return (
    <>
      {c.map((fill, i) => (
        <rect
          key={i}
          x={8 + (i % 3) * 17}
          y={8 + Math.floor(i / 3) * 17}
          width="14"
          height="14"
          rx="2.5"
          fill={fill}
        />
      ))}
    </>
  );
}

/** שלישייה: three cards, each a different shape, colour and fill. */
function Triples() {
  return (
    <>
      {[
        { x: 3, rot: -8, color: '#1f7bff' },
        { x: 22, rot: 0, color: '#f0283c' },
        { x: 41, rot: 8, color: '#f5b800' },
      ].map((k, i) => (
        <g key={k.x} transform={`rotate(${k.rot} ${k.x + 10} 32)`}>
          <rect
            x={k.x}
            y="14"
            width="20"
            height="36"
            rx="3"
            fill="#fbfaf5"
            stroke="#333"
            strokeWidth="0.8"
          />
          <g transform={`translate(${k.x + 10} 32)`} stroke={k.color} strokeWidth="1.7">
            {i === 0 && <circle r="6.5" fill={k.color} />}
            {i === 1 && (
              <>
                <rect x="-6.5" y="-6.5" width="13" height="13" fill="none" />
                {[-3.2, 0, 3.2].map((y) => (
                  <line key={y} x1="-6" y1={y} x2="6" y2={y} />
                ))}
              </>
            )}
            {i === 2 && (
              <path
                d="M0 -8 L2.2 -2.6 L7.9 -2.2 L3.5 1.5 L4.9 7.1 L0 4 L-4.9 7.1 L-3.5 1.5 L-7.9 -2.2 L-2.2 -2.6 Z"
                fill="none"
                strokeLinejoin="round"
              />
            )}
          </g>
        </g>
      ))}
    </>
  );
}

/** חטוף!: the cat statue (components/grab/Statue) on a few cards, and a hand reaching. */
function Grab() {
  return (
    <>
      <ellipse cx="28" cy="58" rx="22" ry="4" fill="rgba(0,0,0,0.45)" />
      {[-14, 14].map((r) => (
        <rect
          key={r}
          x="17"
          y="47"
          width="22"
          height="11"
          rx="2"
          fill="#6a3fe0"
          stroke="#ffd98a"
          strokeWidth="1.2"
          transform={`rotate(${r} 28 52)`}
        />
      ))}
      <svg x="1" y="1" width="54" height="57" viewBox="0 0 200 240">
        <StatueArt pet="cat" />
      </svg>
      <text x="53" y="50" fontSize="20" textAnchor="middle">
        ✋
      </text>
    </>
  );
}

/** שקרן!: an upside-down cup with two dice peeking out. */
function DiceCup() {
  const pip = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.5" fill="#1a1a1a" />;
  return (
    <>
      <g transform="rotate(-10 18 46)">
        <rect
          x="8"
          y="38"
          width="16"
          height="16"
          rx="3"
          fill="#fff"
          stroke="#999"
          strokeWidth="0.6"
        />
        {pip(12, 42)}
        {pip(16, 46)}
        {pip(20, 50)}
      </g>
      <g transform="rotate(12 48 48)">
        <rect
          x="40"
          y="40"
          width="16"
          height="16"
          rx="3"
          fill="#fff"
          stroke="#999"
          strokeWidth="0.6"
        />
        {pip(44, 44)}
        {pip(52, 44)}
        {pip(44, 52)}
        {pip(52, 52)}
        {pip(48, 48)}
      </g>
      <path d="M18 12 L46 12 L52 40 L12 40 Z" fill="#7c2d12" stroke="#3a1406" strokeWidth="1.2" />
      <rect x="10" y="38" width="44" height="5" rx="2" fill="#5a1f0a" />
      <path d="M20 20 L44 20" stroke={GOLD} strokeWidth="1.6" />
      <path d="M19 28 L45 28" stroke={GOLD} strokeWidth="1.6" strokeDasharray="3 2" />
    </>
  );
}

// --- stage 8: card games ------------------------------------------------------------

/** A small card for the icons: white face, a rank in the corner and a suit. */
function MiniCard({
  x,
  y,
  rot,
  rank,
  suit,
  red,
}: {
  x: number;
  y: number;
  rot: number;
  rank: string;
  suit: string;
  red?: boolean;
}) {
  const ink = red ? '#d10f2b' : '#111';
  return (
    <g transform={`rotate(${rot} ${x + 11} ${y + 30})`}>
      <rect
        x={x}
        y={y}
        width="22"
        height="31"
        rx="3"
        fill="#fdfdfb"
        stroke="#b9bcc8"
        strokeWidth="0.8"
      />
      <text
        x={x + 4}
        y={y + 9}
        fontSize="8"
        fontWeight="900"
        fill={ink}
        fontFamily="Georgia, serif"
      >
        {rank}
      </text>
      <text x={x + 11} y={y + 23} fontSize="11" textAnchor="middle" fill={ink}>
        {suit}
      </text>
    </g>
  );
}

/** יניב: a low hand fanned out, with the golden "7" flame of the call. */
function Yaniv() {
  return (
    <>
      <MiniCard x={10} y={22} rot={-22} rank="A" suit="♠" />
      <MiniCard x={21} y={18} rot={0} rank="2" suit="♥" red />
      <MiniCard x={32} y={22} rot={22} rank="3" suit="♣" />
      <path
        d="M32 2 C38 10 44 12 40 20 C46 18 46 12 46 10 C52 18 50 26 44 30 L20 30 C14 26 12 18 18 10 C18 12 18 18 24 20 C20 12 26 10 32 2Z"
        fill="#ffb800"
        opacity="0.9"
      />
      <text
        x="32"
        y="27"
        textAnchor="middle"
        fontSize="13"
        fontWeight="900"
        fill="#5a2a00"
        fontFamily="Georgia, serif"
      >
        7
      </text>
    </>
  );
}

/** מלכה שחורה: the dark queen card with a gold crown and a spade. */
function BlackQueen() {
  return (
    <>
      <rect
        x="15"
        y="5"
        width="34"
        height="54"
        rx="5"
        fill="#1d0b33"
        stroke="#ffd36b"
        strokeWidth="2"
      />
      <path d="M21 26 L24 14 L29 21 L32 11 L35 21 L40 14 L43 26 Z" fill="#ffd36b" />
      <circle cx="32" cy="10.5" r="1.8" fill="#ff4fd8" />
      <path
        d="M32 31 C28 36 22 39 22 44 A5 5 0 0 0 31 47 L29 53 H35 L33 47 A5 5 0 0 0 42 44 C42 39 36 36 32 31Z"
        fill="#ffd36b"
      />
      <text x="19" y="15" fontSize="7" fontWeight="900" fill="#ffd36b" fontFamily="Georgia, serif">
        Q
      </text>
    </>
  );
}

/** פרזידנט: a 2 that cuts and an ace under a gold crown, a slash through the pile. */
function President() {
  return (
    <>
      <MiniCard x={11} y={27} rot={-16} rank="A" suit="♥" red />
      <MiniCard x={31} y={27} rot={14} rank="2" suit="♠" />
      <path
        d="M17 21 L20 7 L26 15 L32 4 L38 15 L44 7 L47 21 Z"
        fill="#ffd23f"
        stroke="#a86b00"
        strokeWidth="1.2"
      />
      <circle cx="32" cy="4" r="2.2" fill="#ff4f6d" />
      <path
        d="M8 58 L56 30"
        stroke="#ff3b5c"
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.9"
      />
    </>
  );
}

/** צ'יט: two face-down cards on the pile and a red "!" bubble. */
function Cheat() {
  const back = (x: number, rot: number) => (
    <g transform={`rotate(${rot} ${x + 11} 46)`}>
      <rect
        x={x}
        y="28"
        width="22"
        height="31"
        rx="3"
        fill="#a1125d"
        stroke="#fff"
        strokeWidth="1.6"
      />
      <path d={`M${x + 4} 32 l14 23 M${x + 18} 32 l-14 23`} stroke="#ff8fc7" strokeWidth="1" />
    </g>
  );
  return (
    <>
      {back(14, -14)}
      {back(26, 10)}
      <path
        d="M30 4 H58 a4 4 0 0 1 4 4 V22 a4 4 0 0 1 -4 4 H44 L38 32 L39 26 H30 a4 4 0 0 1 -4 -4 V8 a4 4 0 0 1 4 -4Z"
        fill="#ff3b5c"
      />
      <text x="44" y="21" textAnchor="middle" fontSize="15" fontWeight="900" fill="#fff">
        ?!
      </text>
    </>
  );
}

/** Stage 11, נחשים: a neon snake curling toward a pellet. */
function Snake() {
  // A glossy slither-style snake curling through glowing food: a smooth tapering
  // body with a shaded back, scale bands and big eyes.
  const body = 'M12 54 C 4 40, 18 30, 30 38 S 54 50, 54 32 S 40 10, 28 16';
  return (
    <>
      <defs>
        <linearGradient id="gi-snake-body" x1="0" x2="1" y1="1" y2="0">
          <stop offset="0" stopColor="#0f9e52" />
          <stop offset="0.5" stopColor="#39ff88" />
          <stop offset="1" stopColor="#b5ffd4" />
        </linearGradient>
        <radialGradient id="gi-snake-food">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.45" stopColor="#ffcc33" />
          <stop offset="1" stopColor="#ffcc33" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="gi-snake-food2">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.45" stopColor="#ff5fa2" />
          <stop offset="1" stopColor="#ff5fa2" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="10" cy="14" r="6" fill="url(#gi-snake-food)" />
      <circle cx="52" cy="56" r="5" fill="url(#gi-snake-food2)" />
      <circle cx="44" cy="10" r="4" fill="url(#gi-snake-food2)" />
      <path d={body} fill="none" stroke="#062b15" strokeWidth="13" strokeLinecap="round" />
      <path
        d={body}
        fill="none"
        stroke="url(#gi-snake-body)"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path
        d={body}
        fill="none"
        stroke="#05592c"
        strokeOpacity="0.45"
        strokeWidth="9"
        strokeDasharray="3 4"
      />
      <path
        d={body}
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.45"
        strokeWidth="2.4"
        strokeLinecap="round"
        transform="translate(-1.2 -1.4)"
      />
      {/* A thin tail tip. */}
      <path
        d="M12 54 Q 9 58 5 58"
        stroke="#39ff88"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      {/* Head. */}
      <ellipse
        cx="27"
        cy="16"
        rx="8.5"
        ry="7.5"
        fill="#39ff88"
        stroke="#062b15"
        strokeWidth="1.5"
      />
      <ellipse cx="25.5" cy="13" rx="5" ry="2.4" fill="#fff" opacity="0.35" />
      <circle cx="23.5" cy="14.5" r="3" fill="#fff" />
      <circle cx="30" cy="13" r="3" fill="#fff" />
      <circle cx="22.6" cy="14.2" r="1.5" fill="#111" />
      <circle cx="29.1" cy="12.7" r="1.5" fill="#111" />
      <path
        d="M20 19 l-4 2 M20 19 l-4 -0.5"
        stroke="#ff3b5c"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </>
  );
}

/** Stage 11, קרב על הגג: a crosshair over Tel Aviv rooftops at sunset, a shot flying. */
function Shooter() {
  return (
    <>
      <defs>
        <linearGradient id="gi-shoot-sky" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#3b1d6e" />
          <stop offset="0.55" stopColor="#ff5f6d" />
          <stop offset="1" stopColor="#ffc371" />
        </linearGradient>
        <clipPath id="gi-shoot-clip">
          <circle cx="32" cy="32" r="28" />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="28" fill="url(#gi-shoot-sky)" />
      <g clipPath="url(#gi-shoot-clip)">
        <circle cx="32" cy="44" r="9" fill="#ffe08a" opacity="0.9" />
        {/* The skyline: towers, a round tower and roofs with water heaters. */}
        <path
          d="M4 60 V44 h7 v-6 h5 v10 h4 V30 h7 v18 h3 V40 a5 5 0 0 1 10 0 V48 h4 V34 h6 v14 h5 v-8 h6 V60 Z"
          fill="#1a1030"
        />
        <rect x="8" y="35" width="4" height="3" rx="1" fill="#1a1030" />
        <rect x="47" y="31" width="5" height="3" rx="1" fill="#1a1030" />
        {[
          [22, 34],
          [24, 40],
          [50, 38],
          [50, 43],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" fill="#ffd36b" />
        ))}
      </g>
      <circle cx="32" cy="32" r="28" fill="none" stroke="#ff8a1f" strokeWidth="2.5" />
      {/* Crosshair. */}
      <g stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <circle cx="32" cy="26" r="11" />
        <path d="M32 11 v7 M32 34 v7 M17 26 h7 M40 26 h7" />
      </g>
      <circle cx="32" cy="26" r="2.6" fill="#ff3b5c" />
      {/* A tracer flying in. */}
      <path d="M2 10 L 22 20" stroke="#ffe066" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M2 10 L 14 16" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
    </>
  );
}

/** Stage 16, זירת מכות: a red glove bursting out over a floating stone arena. */
function Brawl() {
  const star = (r1: number, r2: number) =>
    Array.from({ length: 20 }, (_, i) => {
      const a = (i * Math.PI) / 10;
      const r = i % 2 ? r2 : r1;
      return `${(33 + Math.cos(a) * r).toFixed(1)},${(25 + Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
  return (
    <>
      <defs>
        <linearGradient id="gi-brawl-rock" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#6a57c0" />
          <stop offset="1" stopColor="#2a1c5e" />
        </linearGradient>
        <radialGradient id="gi-brawl-glove" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#ff9c96" />
          <stop offset="0.4" stopColor="#ff3344" />
          <stop offset="1" stopColor="#a30d26" />
        </radialGradient>
      </defs>
      <path d="M4 45 L12 57 L24 55 L32 62 L42 55 L53 57 L60 45 Z" fill="url(#gi-brawl-rock)" />
      <ellipse cx="32" cy="45" rx="28" ry="9" fill="#9583e6" stroke="#7ae7ff" strokeWidth="2" />
      <polygon points={star(25, 16)} fill="#ffb300" />
      <polygon points={star(20, 13)} fill="#fff3b0" />
      {/* The glove: palm, thumb and cuff. */}
      <path
        d="M18 21 C18 9 29 5 38 8 C48 11 50 22 46 30 C43 36 36 38 28 36 L20 33 Z"
        fill="url(#gi-brawl-glove)"
        stroke="#5c0716"
        strokeWidth="2"
      />
      <path
        d="M22 25 C26 20 34 21 37 25 C38 29 32 31 27 30"
        fill="#ff5263"
        stroke="#5c0716"
        strokeWidth="1.8"
      />
      <path d="M9 25 L20 20 L25 35 L14 40 Z" fill="#fff" stroke="#5c0716" strokeWidth="2" />
      <path d="M12 32 L22 28" stroke="#ff3344" strokeWidth="2.4" />
      <path
        d="M27 12 C31 9 37 10 40 13"
        stroke="#fff"
        strokeOpacity="0.7"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
    </>
  );
}

function Soccer() {
  // A ball flying into a goal net over a striped pitch, a red and a blue player below.
  const pent = (cx: number, cy: number, r: number, rot: number) =>
    Array.from({ length: 5 }, (_, i) => {
      const a = rot + (i * Math.PI * 2) / 5;
      return `${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`;
    }).join(' ');
  return (
    <>
      <defs>
        <linearGradient id="gi-soc-grass" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2fae4e" />
          <stop offset="1" stopColor="#17752f" />
        </linearGradient>
        <radialGradient id="gi-soc-ball" cx="0.38" cy="0.32" r="0.75">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#e9eef2" />
          <stop offset="1" stopColor="#aab4bd" />
        </radialGradient>
        <pattern id="gi-soc-net" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0 L4 4 M4 0 L0 4" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect x="3" y="24" width="58" height="36" rx="7" fill="url(#gi-soc-grass)" />
      {[0, 1, 2, 3, 4, 5].map((i) =>
        i % 2 ? null : (
          <rect
            key={i}
            x={3 + i * 9.7}
            y="24"
            width="9.7"
            height="36"
            fill="#ffffff"
            opacity="0.08"
          />
        ),
      )}
      <path d="M32 24 V60" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" />
      <circle
        cx="32"
        cy="42"
        r="7"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.6"
        strokeWidth="1.2"
      />
      {/* The goal on the right: posts, crossbar and net. */}
      <path d="M47 14 H61 V40 H47 Z" fill="url(#gi-soc-net)" />
      <path
        d="M47 40 V14 H61"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M61 14 V40" stroke="#dfe6ec" strokeWidth="1.6" />
      {/* Players. */}
      <circle cx="16" cy="50" r="5" fill="#ff3b4e" stroke="#fff" strokeWidth="1.4" />
      <circle cx="16" cy="48.6" r="2.2" fill="#ffd23f" />
      <circle cx="40" cy="52" r="5" fill="#2f7bff" stroke="#fff" strokeWidth="1.4" />
      <circle cx="40" cy="50.6" r="2.2" fill="#7cf2c8" />
      {/* Speed lines and the ball. */}
      <path
        d="M6 22 L 24 20 M9 28 L 23 26 M12 16 L 25 16"
        stroke="#fff"
        strokeOpacity="0.85"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <ellipse cx="36" cy="34" rx="9" ry="3" fill="#000" opacity="0.25" />
      <circle
        cx="35"
        cy="19"
        r="10.5"
        fill="url(#gi-soc-ball)"
        stroke="#1c232b"
        strokeWidth="1.2"
      />
      <polygon points={pent(35, 19, 4, -Math.PI / 2)} fill="#1c232b" />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        return (
          <polygon
            key={i}
            points={pent(35 + Math.cos(a) * 9.2, 19 + Math.sin(a) * 9.2, 2.6, a + Math.PI / 5)}
            fill="#1c232b"
          />
        );
      })}
    </>
  );
}

/** אימפוסטר מילה: three word cards, and the one in the middle wears a mask. */
function ImpostorCards() {
  return (
    <>
      {[
        { x: 5, rot: -12 },
        { x: 37, rot: 12 },
      ].map((c) => (
        <g key={c.x} transform={`rotate(${c.rot} ${c.x + 11} 34)`}>
          <rect x={c.x} y="16" width="22" height="34" rx="4" fill="#f7f8ff" stroke="#1a2250" />
          <path d={`M ${c.x + 5} 30 h 12 M ${c.x + 5} 36 h 8`} stroke="#33407f" strokeWidth="3" />
        </g>
      ))}
      <rect
        x="18"
        y="9"
        width="28"
        height="44"
        rx="5"
        fill="#d6283b"
        stroke="#fff"
        strokeWidth="2"
      />
      <path
        d="M22 25 q10 -5 20 0 q1 11 -6 11 q-3 0 -4 -4 q-1 4 -4 4 q-7 0 -6 -11 z"
        fill="#15151c"
      />
      <ellipse cx="27.5" cy="29" rx="2.6" ry="1.8" fill="#fff" />
      <ellipse cx="36.5" cy="29" rx="2.6" ry="1.8" fill="#fff" />
    </>
  );
}

/** אימפוסטר שאלות: everyone's question, and the other one. */
function TwoQuestions() {
  return (
    <>
      <path
        d="M10 6 h28 a7 7 0 0 1 7 7 v14 a7 7 0 0 1 -7 7 h-16 l-9 8 v-8 h-3 a7 7 0 0 1 -7 -7 v-14 a7 7 0 0 1 7 -7 z"
        fill="#f7f8ff"
        stroke="#1a2250"
        strokeWidth="1.5"
      />
      <text x="24" y="29" textAnchor="middle" fontSize="23" fontWeight="900" fill="#33407f">
        ?
      </text>
      <path
        d="M33 26 h20 a7 7 0 0 1 7 7 v12 a7 7 0 0 1 -7 7 h-2 v8 l-9 -8 h-9 a7 7 0 0 1 -7 -7 v-12 a7 7 0 0 1 7 -7 z"
        fill="#d6283b"
        stroke="#fff"
        strokeWidth="1.5"
      />
      <text x="43" y="47" textAnchor="middle" fontSize="21" fontWeight="900" fill="#fff">
        ?
      </text>
    </>
  );
}

/** על הסקאלה: a long scale between two ends, with a pin on the hidden place. */
function ScalePin() {
  return (
    <>
      <rect x="3" y="39" width="58" height="17" rx="8.5" fill="#0d1238" />
      <rect x="3" y="36" width="58" height="17" rx="8.5" fill="#fff" />
      <path d="M11.5 38.5 h9 v12 h-9 a6 6 0 0 1 0 -12 Z" fill="#6a5cff" />
      <path d="M20.5 38.5 h11.5 v12 h-11.5 Z" fill="#3f9bff" />
      <path d="M32 38.5 h11 v12 h-11 Z" fill="#ffc53d" />
      <path d="M43 38.5 h9.5 a6 6 0 0 1 0 12 h-9.5 Z" fill="#ff4f77" />
      <path
        d="M37.5 41 C29 30 25 25 25 19 a12.5 12.5 0 0 1 25 0 C50 25 46 30 37.5 41 Z"
        fill="#ff3d6e"
        stroke="#fff"
        strokeWidth="2.5"
      />
      <circle cx="37.5" cy="19" r="5" fill="#fff" />
    </>
  );
}

/** רמז הצבע: seven tiles of the honeycomb, the middle one framed. */
function ColourHive() {
  const hex = (cx: number, cy: number, r: number) =>
    [0, 1, 2, 3, 4, 5]
      .map((k) => {
        const a = (Math.PI / 3) * k - Math.PI / 2;
        return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
      })
      .join(' ');
  const tiles: Array<[number, number, string]> = [
    [22, 15, '#ff5f6d'],
    [42, 15, '#ffb02e'],
    [12, 32, '#c44dff'],
    [52, 32, '#7ed321'],
    [22, 49, '#4d6bff'],
    [42, 49, '#12c2a9'],
  ];
  return (
    <>
      {tiles.map(([x, y, fill]) => (
        <polygon key={fill} points={hex(x, y, 11.2)} fill={fill} />
      ))}
      <polygon points={hex(32, 32, 11.6)} fill="#ff8a1f" stroke="#fff" strokeWidth="3.4" />
    </>
  );
}

/** Stage 17, זיכרון: two cards open on the same star, a third one still closed. */
function Memory() {
  const star = (cx: number, cy: number, r: number) =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const k = i % 2 ? r * 0.45 : r;
      return `${(cx + Math.cos(a) * k).toFixed(1)},${(cy + Math.sin(a) * k).toFixed(1)}`;
    }).join(' ');
  return (
    <>
      <defs>
        <linearGradient id="gi-mem-back" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#c07bff" />
          <stop offset="1" stopColor="#5a1fa8" />
        </linearGradient>
      </defs>
      <g transform="rotate(10 46 24)">
        <rect
          x="33"
          y="4"
          width="26"
          height="32"
          rx="5"
          fill="url(#gi-mem-back)"
          stroke="#ffd98a"
          strokeWidth="2.4"
        />
        <circle cx="46" cy="20" r="6" fill="none" stroke="#ffd98a" strokeWidth="2" />
        <circle cx="46" cy="20" r="2" fill="#ffd98a" />
      </g>
      <g transform="rotate(-9 18 38)">
        <rect x="4" y="21" width="27" height="34" rx="5" fill="#0d0720" />
        <rect
          x="4"
          y="18"
          width="27"
          height="34"
          rx="5"
          fill="#35255c"
          stroke="#ffe9c4"
          strokeWidth="2.4"
        />
        <polygon points={star(17.5, 35.5, 10)} fill="#ffd23f" />
      </g>
      <g transform="rotate(7 45 45)">
        <rect x="32" y="29" width="27" height="34" rx="5" fill="#0d0720" />
        <rect
          x="32"
          y="26"
          width="27"
          height="34"
          rx="5"
          fill="#35255c"
          stroke="#ffe9c4"
          strokeWidth="2.4"
        />
        <polygon points={star(45.5, 43.5, 10)} fill="#ffd23f" />
      </g>
    </>
  );
}

/** Stage 17, מרוץ מכוניות: a red racer from above on a bend, a flag behind it. */
function Race() {
  return (
    <>
      <circle cx="32" cy="32" r="30" fill="#3fa34d" />
      <path d="M8 58 C8 26 26 8 58 8" fill="none" stroke="#fff" strokeWidth="29" />
      <path
        d="M8 58 C8 26 26 8 58 8"
        fill="none"
        stroke="#e8303f"
        strokeWidth="29"
        strokeDasharray="6 6"
      />
      <path d="M8 58 C8 26 26 8 58 8" fill="none" stroke="#4a4d5e" strokeWidth="23" />
      <g transform="rotate(-45 28 28)">
        <rect x="12" y="14.5" width="8" height="5" rx="2" fill="#16161f" />
        <rect x="33" y="14.5" width="8" height="5" rx="2" fill="#16161f" />
        <rect x="12" y="36.5" width="8" height="5" rx="2" fill="#16161f" />
        <rect x="33" y="36.5" width="8" height="5" rx="2" fill="#16161f" />
        <path
          d="M8 19 H34 C44 20 50 24 50 28 C50 32 44 36 34 37 H8 Z"
          fill="#ff3344"
          stroke="#6b0716"
          strokeWidth="2"
        />
        <rect x="5" y="17" width="6" height="22" rx="2" fill="#ffd23f" stroke="#6b0716" />
        <path d="M22 22 H30 C34 24 34 32 30 34 H22 Z" fill="#a8e6ff" stroke="#6b0716" />
        <path d="M36 26.5 H48 M36 29.5 H48" stroke="#fff" strokeWidth="1.8" />
      </g>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <rect
          key={i}
          x={40 + (i % 3) * 6}
          y={42 + Math.floor(i / 3) * 6}
          width="6"
          height="6"
          fill={i % 2 ? '#fff' : '#111'}
        />
      ))}
    </>
  );
}

/** Stage 18, רמז הציור: a sheet with a house on it, and the pencil that draws it. */
function DrawnHouse() {
  return (
    <>
      <rect x="6" y="9" width="46" height="46" rx="6" fill="#b9a98a" transform="rotate(-5 29 32)" />
      <rect x="6" y="6" width="46" height="46" rx="6" fill="#fffdf4" transform="rotate(-5 29 29)" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.4">
        <path d="M14 29 L27 17 L41 27" stroke="#e5253a" />
        <path d="M17 28 L18.5 43 L39 41.4 L37.6 27" stroke="#2456e6" />
        <path d="M26 42 L25.4 34 L31 33.6 L31.6 41.6" stroke="#27a844" />
        <circle cx="42" cy="14" r="3.2" stroke="#ffb51f" />
      </g>
      <g transform="rotate(38 46 44)">
        <path d="M41 20 h10 v28 l-5 9 l-5 -9 z" fill="#ffb51f" />
        <path d="M41 20 h3.6 v28 h-3.6 z" fill="#ffd76a" />
        <path d="M41 48 l5 9 l5 -9 z" fill="#ffe3bd" />
        <path d="M44.2 53.8 l1.8 3.2 l1.8 -3.2 z" fill="#17161c" />
        <rect x="41" y="15" width="10" height="6" rx="2" fill="#ff6fae" />
        <rect x="41" y="20" width="10" height="3" fill="#c9ced9" />
      </g>
    </>
  );
}

/** Stage 18, תפוס ת׳דגל: a torn flag on a hill, a hand reaching for it. */
function StolenFlag() {
  return (
    <>
      <ellipse cx="32" cy="56" rx="29" ry="8" fill="#1d5c2f" />
      <ellipse cx="32" cy="53" rx="28" ry="8" fill="#4fae4a" />
      <path d="M22 53 L22 7" stroke="#5b3a1c" strokeWidth="5" strokeLinecap="round" />
      <path d="M21.4 52 L21.4 8" stroke="#e6b877" strokeWidth="2" strokeLinecap="round" />
      <circle cx="22" cy="6" r="4" fill="#ffd34d" />
      <path
        d="M24 9 Q34 4 43 9 T61 9 L55 19 L61 30 Q52 34 43 30 T24 31 Z"
        fill="#8c1023"
        transform="translate(0 2.5)"
      />
      <path d="M24 9 Q34 4 43 9 T61 9 L55 19 L61 30 Q52 34 43 30 T24 31 Z" fill="#ff3b4e" />
      <path d="M27 12 Q35 8 42 12" stroke="#ff9aa5" strokeWidth="2.6" fill="none" />
      <circle cx="46" cy="47" r="8" fill="#2f6bff" />
      <circle cx="43.6" cy="44.8" r="2.6" fill="#a9c6ff" />
      <path d="M39 44 L28 40" stroke="#2f6bff" strokeWidth="5" strokeLinecap="round" />
      <circle cx="26.5" cy="39.4" r="3.4" fill="#ffd9b5" />
    </>
  );
}

/** Stage 18, פונג זירה: a ring cut into players' arcs, a paddle and a hot ball. */
/** Three stacked six-sided stones and a runner over the gap. */
function BreakingFloor() {
  const top = (x: number, y: number) =>
    `M${x - 11} ${y - 3.5} L${x} ${y - 8} L${x + 11} ${y - 3.5} L${x + 11} ${y + 3.5} L${x} ${y + 8} L${x - 11} ${y + 3.5} Z`;
  const wall = (x: number, y: number, h: number) =>
    `M${x - 11} ${y + 3.5} L${x} ${y + 8} L${x + 11} ${y + 3.5} V${y + 3.5 + h} L${x} ${y + 8 + h} L${x - 11} ${y + 3.5 + h} Z`;
  const slabs: Array<[number, number, string[]]> = [
    [32, 27, ['#ffc933', '#ff4a30']],
    [20, 36, ['#2fbfb4', '#ffc933', '#ff4a30']],
    [44, 41, ['#ff4a30']],
  ];
  return (
    <>
      <ellipse cx="32" cy="60" rx="27" ry="4.5" fill="#1a0c3c" opacity="0.5" />
      {slabs.map(([x, y, c]) => (
        <g key={x} stroke="#2a0f45" strokeWidth="1.2" strokeLinejoin="round">
          {[...c].reverse().map((col, i) => (
            <path
              key={col}
              d={wall(x, y + (c.length - 1 - i) * 5, 5)}
              fill={col}
              style={{ filter: 'brightness(0.72)' }}
            />
          ))}
          <path d={top(x, y)} fill={c[0]} />
        </g>
      ))}
      <path d="M40 37 L44 41 L42 45 M44 41 L50 42" stroke="#3c0a2a" strokeWidth="1.8" fill="none" />
      <g transform="translate(2.5 7) scale(0.92)">
        <g strokeLinecap="round" strokeWidth="4" fill="none">
          <path d="M30 14 L24 20 M31 15 L37 20" stroke="#f3c69a" />
          <path d="M31 6 L22 3 M33 6 L42 2" stroke="#ffd34d" />
        </g>
        <rect x="27.5" y="4" width="9" height="12" rx="4" fill="#ffd34d" stroke="#2a0f45" />
        <circle
          cx="32.5"
          cy="0.5"
          r="5"
          fill="#f3c69a"
          stroke="#2a0f45"
          transform="translate(0 1)"
        />
      </g>
    </>
  );
}

/** Our own striped ball over the net, sun behind it. */
function BeachVolley() {
  return (
    <>
      <circle cx="32" cy="30" r="27" fill="#ff9d6b" />
      <circle cx="32" cy="30" r="27" fill="#ffd98c" opacity="0.55" />
      <path d="M6 44 Q32 34 58 44 V52 Q32 64 6 52 Z" fill="#f0c284" stroke="#a8693f" />
      <g stroke="#fff" strokeWidth="1.3" opacity="0.95">
        <path d="M8 34 H56 M8 39 H56 M8 44 H56 M14 30 V48 M22 30 V48 M30 30 V48 M38 30 V48 M46 30 V48" />
      </g>
      <rect x="6" y="28" width="52" height="4.4" rx="2" fill="#fff" stroke="#6b2b46" />
      <rect x="4" y="25" width="4.5" height="31" rx="2.2" fill="#ffb03b" stroke="#6b2b46" />
      <rect x="55.5" y="25" width="4.5" height="31" rx="2.2" fill="#ffb03b" stroke="#6b2b46" />
      <circle cx="34" cy="17" r="13.5" fill="#fff4d8" stroke="#6b2b46" strokeWidth="1.6" />
      <g fill="none" strokeWidth="4" strokeLinecap="round">
        <path d="M24 10 Q34 15 33 28" stroke="#ff6b5e" />
        <path d="M43 9 Q35 14 45 23" stroke="#23b3a8" />
      </g>
      <ellipse cx="30" cy="9.5" rx="4" ry="2.4" fill="#fff" opacity="0.85" />
    </>
  );
}

function PongRing() {
  const arc = (a0: number, a1: number, r: number) => {
    const at = (a: number) =>
      `${(32 + Math.cos((a * Math.PI) / 180) * r).toFixed(2)} ${(
        31 +
        Math.sin((a * Math.PI) / 180) * r
      ).toFixed(2)}`;
    return `M${at(a0)} A${r} ${r} 0 0 1 ${at(a1)}`;
  };
  const parts: Array<[number, number, string, string]> = [
    [-84, 0, '#2f8bff', '#154a94'],
    [6, 84, '#ffb21f', '#96600a'],
    [96, 174, '#31c96b', '#13713a'],
    [186, 264, '#ff3b5c', '#93142b'],
  ];
  return (
    <>
      <circle cx="32" cy="34" r="28" fill="#0c0628" />
      <circle cx="32" cy="31" r="27" fill="#2b1c6e" />
      {parts.map(([a, b, c, dark]) => (
        <g key={a} fill="none" strokeWidth="5.5">
          <path d={arc(a, b, 27)} stroke={dark} transform="translate(0 3)" />
          <path d={arc(a, b, 27)} stroke={c} />
        </g>
      ))}
      <g fill="none" strokeLinecap="round" strokeWidth="5">
        <path d={arc(28, 62, 20)} stroke="#96600a" transform="translate(0 2)" />
        <path d={arc(28, 62, 20)} stroke="#ffe08a" />
      </g>
      <path
        d="M16 17 L31 32"
        stroke="#8ff0ff"
        strokeWidth="4"
        strokeLinecap="round"
        opacity="0.45"
      />
      <circle cx="33" cy="34" r="5.2" fill="#8ff0ff" />
      <circle cx="31.6" cy="32.4" r="2.2" fill="#fff" />
    </>
  );
}

/** Stage 18, עצירה מושלמת: a stopwatch whose numbers are gone into the fog. */
function PerfectStop() {
  return (
    <>
      <defs>
        <radialGradient id="gi-stop-glass" cx="0.4" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c9d6ff" />
        </radialGradient>
      </defs>
      <rect x="27" y="2" width="10" height="9" rx="2.5" fill="#e0142f" />
      <rect x="29" y="10" width="6" height="6" fill="#8a93b5" />
      <rect x="49" y="11" width="8" height="7" rx="2" fill="#8a93b5" transform="rotate(42 53 14)" />
      <circle cx="32" cy="38" r="24" fill="#3a4268" />
      <circle cx="32" cy="36.5" r="24" fill="#aab4d8" />
      <circle cx="32" cy="36.5" r="19.5" fill="url(#gi-stop-glass)" />
      <path d="M32 36.5 L32 17 A19.5 19.5 0 0 1 50.6 42.5 Z" fill="#ff3b4e" />
      <path d="M32 36.5 L47 30" stroke="#1b2140" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="32" cy="36.5" r="3.4" fill="#1b2140" />
      <text
        x="24"
        y="50"
        fontSize="15"
        fontWeight="900"
        textAnchor="middle"
        fill="#1b2140"
        fontFamily="Arial"
      >
        ?
      </text>
    </>
  );
}

/** Stage 23, הכוסות של הקוסם: one cup up, the ball under it, and a wand's star. */
function MagicCups() {
  const cup = 'M-7 -20 Q0 -23 7 -20 L11 6 Q0 10 -11 6 Z';
  const band = 'M-10.4 1.5 Q0 5.5 10.4 1.5 L11 6 Q0 10 -11 6 Z';
  return (
    <>
      <ellipse cx="32" cy="54" rx="30" ry="7.5" fill="#4a2d92" />
      {[
        { x: 14, y: 48, r: 0 },
        { x: 50, y: 48, r: 0 },
        { x: 33, y: 32, r: 16 },
      ].map((c) => (
        <g key={c.x} transform={`translate(${c.x} ${c.y}) rotate(${c.r})`}>
          <path d={cup} fill="#2257d8" stroke="#122f80" strokeWidth="1.4" />
          <path d={band} fill="#f2c14e" />
          <path d="M-4.6 -18 L-6.6 0" stroke="#9dbcff" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      ))}
      <circle cx="32" cy="50" r="7" fill="#e0142f" />
      <circle cx="29.8" cy="47.6" r="2.2" fill="#ff9aa6" />
      <path
        d="M52 4 L54 10 L60 12 L54 14 L52 20 L50 14 L44 12 L50 10 Z"
        fill="#ffd257"
        stroke="#a86f00"
        strokeWidth="1"
      />
    </>
  );
}

/** Stage 19, סמל כפול: two cards, and the one thing they share. */
function DoubleCards() {
  const star = 'M0 -7 L2 -2.2 L7 -2 L3 1.3 L4.4 6.4 L0 3.4 L-4.4 6.4 L-3 1.3 L-7 -2 L-2 -2.2 Z';
  return (
    <>
      {[
        { x: 22, y: 24, edge: '#a5178f', fill: '#fff' },
        { x: 42, y: 39, edge: '#1f6fe0', fill: '#fffaf0' },
      ].map((c) => (
        <g key={c.x} transform={`translate(${c.x} ${c.y})`}>
          <rect x="-20.5" y="-17.5" width="41" height="41" rx="12" fill="#1b1030" />
          <rect x="-20.5" y="-20.5" width="41" height="41" rx="12" fill={c.edge} />
          <rect x="-17.5" y="-17.5" width="35" height="35" rx="9.5" fill={c.fill} />
        </g>
      ))}
      <path d="M12 12 q5 -5 8 1 q5 -4 6 2 q-2 7 -9 9 q-6 -5 -5 -12 Z" fill="#e0142f" />
      <circle cx="12" cy="32" r="4.6" fill="#139a4a" />
      <rect x="47" y="25" width="8" height="8" rx="2" fill="#ff8a1f" transform="rotate(18 51 29)" />
      <path d="M42 54 l6 -10 l6 10 Z" fill="#7a3ff2" />
      <circle cx="33" cy="32" r="11" fill="#ffe45c" />
      <path d={star} fill="#e07a00" transform="translate(33 32) scale(1.25)" />
    </>
  );
}

/** Stage 19, עיירה: roofs under the moon, and somebody with a red spark. */
function NightTown() {
  return (
    <>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#1b1a4e" />
      <circle cx="45" cy="18" r="9.5" fill="#fff0b8" />
      <circle cx="41" cy="15.5" r="2" fill="#e5d08a" />
      <path d="M2 44 V32 L11 23 L20 32 V28 L27 20 L34 28 V44 Z" fill="#3c2f7c" />
      <path d="M40 46 V36 L51 27 L62 36 V46 Z" fill="#4a3a92" />
      <g fill="#ffd45e">
        <rect x="8" y="33" width="5" height="6" rx="1" />
        <rect x="24" y="29" width="5" height="6" rx="1" />
        <rect x="48" y="36" width="5" height="6" rx="1" />
      </g>
      <path d="M2 43 H62 V48 A14 14 0 0 1 48 62 H16 A14 14 0 0 1 2 48 Z" fill="#0f0d30" />
      <circle cx="34" cy="37" r="7.6" fill="#05040f" />
      <path d="M22 62 V55 A12 11 0 0 1 46 55 V62 Z" fill="#05040f" />
      <circle cx="37" cy="36" r="4.4" fill="#ff2f45" opacity="0.4" />
      <circle cx="37" cy="36" r="2.4" fill="#ff5c6c" />
    </>
  );
}

/** הכי אני: a hand mirror, and it is me in it. */
function HandMirror() {
  return (
    <>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#5a35d6" />
      <path d="M2 40 L40 2 H48 A14 14 0 0 1 58 6 L6 58 A14 14 0 0 1 2 48 Z" fill="#7a56f0" />
      <g transform="rotate(24 32 32)">
        <rect x="28" y="42" width="8" height="19" rx="4" fill="#d98a12" />
        <rect x="28" y="42" width="4" height="19" rx="2" fill="#ffc64a" />
        <circle cx="32" cy="26" r="20" fill="#a85f00" />
        <circle cx="32" cy="24.5" r="20" fill="#ffc64a" />
        <circle cx="32" cy="24.5" r="15.5" fill="#d8f4ff" />
        <path d="M20 21 A13 13 0 0 1 31 11.5 L22 31 A13 13 0 0 1 20 21 Z" fill="#fff" />
      </g>
      <g fill="#2a1a55">
        <circle cx="30.5" cy="23" r="2.3" />
        <circle cx="40" cy="23" r="2.3" />
      </g>
      <path d="M28.5 28.5 A7 7 0 0 0 42 28.5 Z" fill="#e0304f" />
    </>
  );
}

/** גבוה או נמוך: a card between two arrows. */
function HighLow() {
  return (
    <>
      <rect x="13" y="11" width="30" height="44" rx="6" fill="#120a30" />
      <rect x="13" y="8" width="30" height="44" rx="6" fill="#fff" />
      <path
        d="M28 18 C22 25 18 28 18 33 A5 5 0 0 0 27 35.5 L25 41 H31 L29 35.5 A5 5 0 0 0 38 33 C38 28 34 25 28 18 Z"
        fill="#1b1430"
      />
      <path
        d="M50 4 L62 20 H55 V29 H45 V20 H38 Z"
        fill="#2fd27c"
        stroke="#0a5a33"
        strokeWidth="1.5"
      />
      <path
        d="M50 60 L62 44 H55 V35 H45 V44 H38 Z"
        fill="#3d86ff"
        stroke="#12327e"
        strokeWidth="1.5"
      />
    </>
  );
}

/** כרטיסי גירוד: a card, half rubbed by a coin. */
function ScratchIcon() {
  return (
    <>
      <g transform="rotate(-8 32 32)">
        <rect x="5" y="14" width="50" height="40" rx="7" fill="#5a1236" />
        <rect x="5" y="10" width="50" height="40" rx="7" fill="#ff5a78" />
        <path d="M11 14 H49" stroke="#ffd257" strokeWidth="4" strokeLinecap="round" />
        <rect x="10" y="21" width="40" height="23" rx="4" fill="#fff6df" />
        <path
          d="M10 25 A4 4 0 0 1 14 21 H46 A4 4 0 0 1 50 25 V30 L42 26 L38 36 L30 27 L25 40 L18 30 L10 42 Z"
          fill="#a9a6c4"
        />
        <path
          d="M33 31 l2 4.5 l5 0.5 l-3.800 3.300 l1.200 4.900 l-4.400 -2.700 l-4.400 2.700 l1.200 -4.900 l-3.800 -3.300 l5 -0.5 Z"
          fill="#ffb400"
        />
      </g>
      <circle cx="50" cy="48" r="12" fill="#a86f00" />
      <circle cx="50" cy="46" r="12" fill="#ffd257" />
      <circle cx="50" cy="46" r="7.5" fill="none" stroke="#c98a00" strokeWidth="2" />
    </>
  );
}

type Icon = { svg: () => React.ReactElement } | { emoji: string };

export const GAME_ICONS: Readonly<Record<GameId, Icon>> = {
  dummy: { emoji: '🧪' },
  dummy_pure: { emoji: '⚗️' },
  dummy_house: { emoji: '🏦' },
  poker: { svg: Poker },
  blackjack: { svg: Blackjack },
  roulette: { svg: Roulette },
  crash: { svg: Crash },
  hilo: { svg: HighLow },
  scratch: { svg: ScratchIcon },
  trivia: { svg: Quiz },
  trivia_geography: { emoji: '🌍' },
  trivia_history: { emoji: '🏛️' },
  trivia_bible: { emoji: '📜' },
  trivia_israel: { emoji: '🕎' },
  trivia_sports: { emoji: '⚽' },
  trivia_math: { emoji: '➗' },
  trivia_mix: { emoji: '🔀' },
  memory: { svg: Memory },
  race: { svg: Race },
  capture_flag: { svg: StolenFlag },
  sketch: { svg: DrawnHouse },
  most_me: { svg: HandMirror },
  pong: { svg: PongRing },
  hexfall: { svg: BreakingFloor },
  volleyball: { svg: BeachVolley },
  perfect_stop: { svg: PerfectStop },
  cups: { svg: MagicCups },
  double: { svg: DoubleCards },
  town: { svg: NightTown },
  impostor: { svg: ImpostorCards },
  impostor_questions: { svg: TwoQuestions },
  wavelength: { svg: ScalePin },
  colour_cue: { svg: ColourHive },
  clue: { svg: ClueBoard },
  triples: { svg: Triples },
  grab: { svg: Grab },
  liar: { svg: DiceCup },
  yaniv: { svg: Yaniv },
  queen: { svg: BlackQueen },
  cheat: { svg: Cheat },
  president: { svg: President },
  snake: { svg: Snake },
  shooter: { svg: Shooter },
  soccer: { svg: Soccer },
  brawl: { svg: Brawl },
};

/**
 * Stage 8: the roulette wheel of the icon, spinning, with the ball running the other
 * way round the track and slowing down (the phone while the ball is rolling).
 */
export function SpinningRoulette({ size = '9rem' }: { size?: string }) {
  return (
    <span className="mg-roulette-spin" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 64 64" className="mg-roulette-wheel">
        <Roulette ball={false} />
      </svg>
      <svg viewBox="0 0 64 64" className="mg-roulette-ball">
        <circle cx="32" cy="10.5" r="2.6" fill="#fff" stroke="#bbb" strokeWidth="0.5" />
      </svg>
    </span>
  );
}

/** A game's own icon, 1em square by default so it sits inside text. */
export function GameIcon({
  id,
  size = '1em',
  className,
}: {
  id: GameId | string | null | undefined;
  size?: string;
  className?: string;
}) {
  const icon = id ? GAME_ICONS[id as GameId] : undefined;
  if (!icon) return null;
  const style: React.CSSProperties = {
    display: 'inline-block',
    width: size,
    height: size,
    verticalAlign: '-0.15em',
    flex: '0 0 auto',
  };
  if ('emoji' in icon)
    return (
      <span
        className={className}
        style={{ ...style, lineHeight: 1, fontSize: size, width: 'auto' }}
        aria-hidden
      >
        {icon.emoji}
      </span>
    );
  const Svg = icon.svg;
  return (
    <svg className={className} style={style} viewBox="0 0 64 64" aria-hidden>
      <Svg />
    </svg>
  );
}
