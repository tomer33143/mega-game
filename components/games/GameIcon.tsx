'use client';

import React from 'react';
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

function Coin() {
  return (
    <>
      <ellipse cx="32" cy="36" rx="24" ry="24" fill="#b8860b" />
      <circle cx="32" cy="32" r="24" fill={GOLD} stroke="#a77a16" strokeWidth="2" />
      <circle
        cx="32"
        cy="32"
        r="18"
        fill="none"
        stroke="#a77a16"
        strokeWidth="1.5"
        strokeDasharray="2 2"
      />
      <path d="M22 38 L24 26 L29 31 L32 23 L35 31 L40 26 L42 38 Z" fill="#a77a16" />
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
    '#e5484d',
    '#3b82f6',
    '#d9c7a3',
    '#e5484d',
    '#3b82f6',
    '#e5484d',
    '#d9c7a3',
    '#3b82f6',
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
        { x: 4, rot: -8, color: '#ff3b5c', shape: 'wave', fill: 'solid' },
        { x: 22, rot: 0, color: '#22c55e', shape: 'diamond', fill: 'stripe' },
        { x: 40, rot: 8, color: '#a855f7', shape: 'pill', fill: 'none' },
      ].map((k) => (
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
          {k.shape === 'wave' && (
            <path
              d={`M${k.x + 4} 36 C ${k.x + 6} 26 ${k.x + 11} 34 ${k.x + 13} 28 S ${k.x + 17} 26 ${k.x + 16} 30 C ${k.x + 14} 40 ${k.x + 9} 32 ${k.x + 7} 38 S ${k.x + 3} 40 ${k.x + 4} 36 Z`}
              fill={k.color}
            />
          )}
          {k.shape === 'diamond' && (
            <>
              <path
                d={`M${k.x + 10} 22 L${k.x + 16} 32 L${k.x + 10} 42 L${k.x + 4} 32 Z`}
                fill="none"
                stroke={k.color}
                strokeWidth="1.6"
              />
              {[25, 28, 31, 34, 37, 40].map((y) => (
                <line
                  key={y}
                  x1={k.x + 5}
                  y1={y}
                  x2={k.x + 15}
                  y2={y}
                  stroke={k.color}
                  strokeWidth="0.8"
                />
              ))}
            </>
          )}
          {k.shape === 'pill' && (
            <rect
              x={k.x + 6}
              y="21"
              width="8"
              height="22"
              rx="4"
              fill="none"
              stroke={k.color}
              strokeWidth="1.8"
            />
          )}
        </g>
      ))}
    </>
  );
}

/** חטוף!: the carved stick with neon rings, and a hand reaching for it. */
function Grab() {
  return (
    <>
      <ellipse cx="30" cy="56" rx="14" ry="3.5" fill="#0b2a14" />
      <path
        d="M24 56 L24 16 Q 30 6 36 16 L36 56 Z"
        fill="#9a5a28"
        stroke="#5c3212"
        strokeWidth="1"
      />
      {[22, 32, 42].map((y) => (
        <rect key={y} x="22.5" y={y} width="15" height="3" rx="1.5" fill="#7dff9a" />
      ))}
      <text x="50" y="36" fontSize="20" textAnchor="middle">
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
  return (
    <>
      <path
        d="M10 50 C 10 30, 30 30, 30 42 S 52 56, 52 34 S 40 14, 30 18"
        fill="none"
        stroke="#0a3a1c"
        strokeWidth="11"
        strokeLinecap="round"
      />
      <path
        d="M10 50 C 10 30, 30 30, 30 42 S 52 56, 52 34 S 40 14, 30 18"
        fill="none"
        stroke="#39ff88"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M10 50 C 10 30, 30 30, 30 42 S 52 56, 52 34 S 40 14, 30 18"
        fill="none"
        stroke="#b6ffd2"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="2 6"
      />
      <circle cx="29" cy="18" r="6.5" fill="#39ff88" />
      <circle cx="27" cy="16" r="1.8" fill="#fff" />
      <circle cx="27.4" cy="16.2" r="0.9" fill="#111" />
      <circle cx="13" cy="14" r="3.4" fill="#ffcc33" />
      <circle cx="13" cy="14" r="5.5" fill="none" stroke="#ffcc33" strokeOpacity="0.4" />
    </>
  );
}

/** Stage 11, קרב על הגג: a top-down fighter firing across a rooftop, a water heater behind. */
function Shooter() {
  return (
    <>
      <rect x="4" y="40" width="20" height="14" rx="3" fill="#cfd6e4" stroke="#7a8499" />
      <circle cx="9" cy="47" r="2" fill="#7a8499" />
      <circle cx="19" cy="47" r="2" fill="#7a8499" />
      <circle cx="22" cy="22" r="10" fill="#ff8a1f" stroke="#6b2d00" strokeWidth="1.5" />
      <rect x="28" y="19" width="14" height="6" rx="2" fill="#2b2f3a" />
      <circle cx="19" cy="20" r="2" fill="#fff" />
      <path d="M46 22 h14" stroke="#ffe066" strokeWidth="3" strokeLinecap="round" />
      <path d="M50 16 l6 -4 M50 28 l6 4" stroke="#ffe066" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="52" cy="46" r="4" fill="#ff3b5c" />
      <path d="M52 39 v-3 M52 56 v-3 M45 46 h-3 M62 46 h-3" stroke="#ff3b5c" strokeWidth="1.6" />
    </>
  );
}

type Icon = { svg: () => React.ReactElement } | { emoji: string };

export const GAME_ICONS: Readonly<Record<GameId, Icon>> = {
  dummy: { emoji: '🧪' },
  dummy_pure: { emoji: '⚗️' },
  dummy_house: { emoji: '🏦' },
  coin_flip: { svg: Coin },
  poker: { svg: Poker },
  blackjack: { svg: Blackjack },
  roulette: { svg: Roulette },
  crash: { svg: Crash },
  trivia: { svg: Quiz },
  trivia_geography: { emoji: '🌍' },
  trivia_history: { emoji: '🏛️' },
  trivia_bible: { emoji: '📜' },
  trivia_israel: { emoji: '🕎' },
  trivia_sports: { emoji: '⚽' },
  trivia_math: { emoji: '➗' },
  trivia_mix: { emoji: '🔀' },
  impostor: { emoji: '🎭' },
  mafia: { emoji: '🔪' },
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
