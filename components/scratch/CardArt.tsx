import React from 'react';
import type { ScratchCardId } from '@/lib/protocol/scratch';

/** Two colours for each card: the paper and the foil on it. */
export const CARD_LOOK: Record<ScratchCardId, { a: string; b: string; foil: string }> = {
  fruit: { a: '#ff7a59', b: '#d92f5c', foil: '#ffd0b8' },
  dice: { a: '#3f7cff', b: '#2338b8', foil: '#c3d3ff' },
  island: { a: '#16b7c9', b: '#0a6c94', foil: '#f0d9a0' },
  climb: { a: '#6fa6e8', b: '#33509c', foil: '#e4f1ff' },
  lucky: { a: '#25b765', b: '#0d6e45', foil: '#c9f0c4' },
  palace: { a: '#a14cf0', b: '#57199e', foil: '#f3d98a' },
};

/** The drawing on each card, all of it ours. */
export function CardArt({ card }: { card: ScratchCardId }) {
  return (
    <svg viewBox="0 0 200 110" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {ART[card]()}
    </svg>
  );
}

const die = (x: number, y: number, r: number, fill: string, ink: string, dots: number[][]) => (
  <g transform={`translate(${x} ${y}) rotate(${r})`}>
    <rect x="-24" y="-20" width="48" height="48" rx="11" fill="#0a1450" opacity="0.5" />
    <rect x="-24" y="-24" width="48" height="48" rx="11" fill={fill} />
    <rect x="-24" y="-24" width="48" height="14" rx="9" fill="#fff" opacity="0.18" />
    {dots.map(([cx, cy], i) => (
      <circle key={i} cx={cx} cy={cy} r="4.6" fill={ink} />
    ))}
  </g>
);

const ART: Record<ScratchCardId, () => React.ReactElement> = {
  fruit: () => (
    <>
      <path d="M0 84 Q100 62 200 84 V110 H0 Z" fill="#8f1740" opacity="0.6" />
      {/* a slice of watermelon */}
      <path d="M78 40 A44 44 0 0 0 158 74 Z" fill="#138a4a" />
      <path d="M81 42 A39 39 0 0 0 153 72 Z" fill="#eaffd8" />
      <path d="M85 43.5 A35 35 0 0 0 148 70 Z" fill="#ff3b57" />
      <g fill="#3a0a18">
        <ellipse cx="104" cy="62" rx="2" ry="3.4" transform="rotate(20 104 62)" />
        <ellipse cx="118" cy="70" rx="2" ry="3.4" />
        <ellipse cx="116" cy="60" rx="2" ry="3.4" transform="rotate(-15 116 60)" />
        <ellipse cx="131" cy="72" rx="2" ry="3.4" transform="rotate(-25 131 72)" />
      </g>
      {/* cherries */}
      <path
        d="M52 72 Q56 38 82 22 M80 76 Q80 44 82 22"
        stroke="#1f7a3a"
        strokeWidth="4"
        fill="none"
      />
      <path d="M82 22 Q100 8 112 20 Q98 32 82 22 Z" fill="#39b45f" />
      <circle cx="50" cy="80" r="17" fill="#c5102f" />
      <circle cx="81" cy="85" r="17" fill="#e3183a" />
      <circle cx="44" cy="74" r="4.5" fill="#ff9aa8" />
      <circle cx="75" cy="79" r="4.5" fill="#ffb1bc" />
      {/* a lemon */}
      <g transform="translate(164 38) rotate(-24)">
        <ellipse rx="25" ry="17" fill="#ffd21f" />
        <path d="M22 -6 Q32 0 22 6 Z M-22 -6 Q-32 0 -22 6 Z" fill="#ffd21f" />
        <ellipse cx="-6" cy="-7" rx="10" ry="4" fill="#fff6b8" />
      </g>
    </>
  ),
  dice: () => (
    <>
      <path
        d="M100 0 L118 40 L104 44 L122 110 L82 54 L97 50 L84 0 Z"
        fill="#ffd21f"
        opacity="0.9"
      />
      {die(50, 56, -14, '#ffd257', '#3a2300', [
        [-12, -12],
        [12, -12],
        [-12, 0],
        [12, 0],
        [-12, 12],
        [12, 12],
      ])}
      {die(152, 58, 13, '#e0304f', '#fff', [
        [-11, -11],
        [11, 11],
      ])}
    </>
  ),
  island: () => (
    <>
      <circle cx="34" cy="26" r="14" fill="#ffe27a" />
      <path d="M0 80 Q50 70 100 80 T200 80 V110 H0 Z" fill="#0a5a86" />
      <path d="M36 88 Q100 46 166 88 Q100 104 36 88 Z" fill="#f4cf82" />
      <path d="M36 88 Q100 60 166 88 Q100 104 36 88 Z" fill="#e2b45e" />
      <path d="M128 76 Q134 48 124 26" stroke="#8a5426" strokeWidth="7" fill="none" />
      <g fill="#1fa155">
        <path d="M124 26 Q100 10 84 28 Q106 22 124 28 Z" />
        <path d="M124 26 Q130 4 154 10 Q138 14 126 28 Z" />
        <path d="M124 26 Q150 20 162 40 Q142 28 124 30 Z" />
        <path d="M124 26 Q106 30 100 50 Q112 34 125 30 Z" />
      </g>
      <g transform="translate(78 74)">
        <rect x="-19" y="-8" width="38" height="22" rx="3" fill="#7a4318" />
        <path d="M-19 -8 A19 13 0 0 1 19 -8 Z" fill="#a05c25" />
        <path d="M-19 -9 H19 V-4 H-19 Z" fill="#ffc93c" />
        <rect x="-5" y="-9" width="10" height="11" rx="2" fill="#ffe27a" />
      </g>
    </>
  ),
  climb: () => (
    <>
      <path d="M0 110 L44 46 L74 80 L118 10 L176 84 L200 66 V110 Z" fill="#28407f" />
      <path d="M118 10 L98 42 L110 38 L118 48 L128 38 L141 40 Z" fill="#fff" />
      <path d="M44 46 L32 63 L42 60 L50 66 L56 60 Z" fill="#fff" />
      <path d="M118 10 V-6" stroke="#fff" strokeWidth="2.5" />
      <path d="M118 -8 V8 L136 1 Z" fill="#ff3b57" transform="translate(0 2)" />
      <path
        d="M20 104 L62 92 L58 78 L96 66 L94 54 L112 46"
        stroke="#ffe27a"
        strokeWidth="3"
        strokeDasharray="5 5"
        fill="none"
      />
      <g transform="translate(97 60)">
        <circle cx="0" cy="-9" r="5" fill="#ffcf9f" />
        <path d="M-5 -10 A5 5 0 0 1 5 -10 Z" fill="#ff7a1f" />
        <rect x="-4.5" y="-5" width="9" height="11" rx="4" fill="#ff7a1f" />
      </g>
      <g fill="#fff" opacity="0.9">
        <circle cx="24" cy="18" r="2.5" />
        <circle cx="74" cy="28" r="2" />
        <circle cx="168" cy="24" r="2.5" />
        <circle cx="188" cy="46" r="2" />
      </g>
    </>
  ),
  lucky: () => (
    <>
      <g transform="translate(46 50)" fill="#0a5a36">
        {[0, 90, 180, 270].map((r) => (
          <path
            key={r}
            transform={`rotate(${r + 45})`}
            d="M0 0 C-22 -10 -20 -36 0 -28 C20 -36 22 -10 0 0 Z"
          />
        ))}
      </g>
      {[
        { x: 98, y: 66, n: 7, c: '#ffd21f' },
        { x: 138, y: 40, n: 21, c: '#ff5a78' },
        { x: 166, y: 78, n: 38, c: '#5fb4ff' },
      ].map((b) => (
        <g key={b.n} transform={`translate(${b.x} ${b.y})`}>
          <circle r="23" cy="3" fill="#063d25" opacity="0.6" />
          <circle r="23" fill={b.c} />
          <circle r="13" fill="#fff" />
          <circle cx="-9" cy="-13" r="4" fill="#fff" opacity="0.7" />
          <text
            y="5.5"
            textAnchor="middle"
            fontSize="16"
            fontWeight="900"
            fill="#12241b"
            direction="ltr"
          >
            {b.n}
          </text>
        </g>
      ))}
    </>
  ),
  palace: () => (
    <>
      <circle cx="100" cy="42" r="46" fill="#ffd257" opacity="0.25" />
      <g fill="#ffe7a8">
        <rect x="44" y="52" width="112" height="58" rx="4" />
        <rect x="34" y="40" width="24" height="70" rx="4" />
        <rect x="142" y="40" width="24" height="70" rx="4" />
      </g>
      <g fill="#ffb703">
        <path d="M30 42 Q46 4 62 42 Z" />
        <path d="M138 42 Q154 4 170 42 Z" />
        <path d="M66 54 Q100 6 134 54 Z" />
      </g>
      <g fill="#6a22b8">
        <path d="M62 110 V88 A9 9 0 0 1 80 88 V110 Z" />
        <path d="M91 110 V84 A9 9 0 0 1 109 84 V110 Z" />
        <path d="M120 110 V88 A9 9 0 0 1 138 88 V110 Z" />
        <circle cx="46" cy="62" r="5" />
        <circle cx="154" cy="62" r="5" />
      </g>
      <g transform="translate(100 34)">
        <path d="M-17 -6 L-9 -16 H9 L17 -6 L0 16 Z" fill="#6ff0ff" />
        <path d="M-17 -6 H17 L0 16 Z" fill="#27b8e6" />
        <path d="M-7 -6 L0 16 L7 -6 L0 -16 Z" fill="#c9fbff" />
      </g>
    </>
  ),
};
