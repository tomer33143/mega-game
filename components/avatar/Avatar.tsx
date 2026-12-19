'use client';

import React from 'react';
import { Character, paletteEntry, parseCharacter } from '@/lib/avatar';
import styles from './Avatar.module.css';

interface AvatarProps {
  /** Emoji or a built character code (`c:b-e-m-t`). */
  value: string | null | undefined;
  /** Player neon color: the body color of a built character. */
  color?: string;
  className?: string;
  title?: string;
}

/**
 * A player's avatar, sized 1em so it sits in text like an emoji.
 * Scale it with `font-size` on the parent.
 */
export function Avatar({ value: raw, color = '#00F0FF', className, title }: AvatarProps) {
  // Stage 10: a bot's avatar is `b:` + an emoji, and wears a small 🤖 everywhere.
  const isBot = !!raw && raw.startsWith('b:');
  const value = isBot ? raw!.slice(2) : raw;
  const ch = value ? parseCharacter(value) : null;
  const botMark = isBot ? (
    <span className={styles.bot} aria-label="בוט">
      🤖
    </span>
  ) : null;
  // Stage 4.5: the palette color's symbol on the frame, for color-blind players.
  const sym = paletteEntry(color)?.symbol;
  const badge = sym ? (
    <span className={styles.sym} style={{ color }} aria-hidden>
      {sym}
    </span>
  ) : null;
  if (!ch) {
    return (
      <span className={`${styles.emoji} ${className ?? ''}`} title={title} aria-hidden={!title}>
        {value || '❔'}
        {badge}
        {botMark}
      </span>
    );
  }
  return (
    <span className={`${styles.char} ${className ?? ''}`} title={title} aria-hidden={!title}>
      <CharacterSvg character={ch} color={color} />
      {badge}
      {botMark}
    </span>
  );
}

const INK = '#0b0e1e';
const WHITE = '#ffffff';

export function CharacterSvg({ character, color }: { character: Character; color: string }) {
  const id = `g${character.body}${character.eyes}${character.mouth}${character.top}${color.slice(1)}`;
  return (
    <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
      <defs>
        <radialGradient id={id} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="35%" stopColor={color} stopOpacity="1" />
          <stop offset="100%" stopColor={color} stopOpacity="1" />
        </radialGradient>
      </defs>
      <Top kind={character.top} behind />
      <Body kind={character.body} fill={`url(#${id})`} color={color} />
      <Eyes kind={character.eyes} />
      <Mouth kind={character.mouth} />
      <Top kind={character.top} />
    </svg>
  );
}

function Body({ kind, fill, color }: { kind: number; fill: string; color: string }) {
  const stroke = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round' as const };
  switch (kind) {
    case 1: // robot
      return (
        <g>
          <rect x="14" y="24" width="72" height="64" rx="14" fill={fill} {...stroke} />
          <rect x="6" y="46" width="9" height="20" rx="4" fill={color} {...stroke} />
          <rect x="85" y="46" width="9" height="20" rx="4" fill={color} {...stroke} />
        </g>
      );
    case 2: // ghost
      return (
        <path
          d="M16 92 V52 a34 34 0 0 1 68 0 V92 l-11.3 -9 l-11.3 9 l-11.4 -9 l-11.3 9 l-11.4 -9 z"
          fill={fill}
          {...stroke}
        />
      );
    case 3: // cat
      return (
        <g>
          <path d="M18 46 L20 10 L44 28 Z" fill={color} {...stroke} />
          <path d="M82 46 L80 10 L56 28 Z" fill={color} {...stroke} />
          <circle cx="50" cy="56" r="36" fill={fill} {...stroke} />
        </g>
      );
    case 4: // drop
      return (
        <path
          d="M50 8 C66 32 88 46 88 64 a38 30 0 0 1 -76 0 C12 46 34 32 50 8 Z"
          fill={fill}
          {...stroke}
        />
      );
    case 5: // alien
      return (
        <path
          d="M50 12 C80 12 92 34 88 56 C84 78 64 92 50 92 C36 92 16 78 12 56 C8 34 20 12 50 12 Z"
          fill={fill}
          {...stroke}
        />
      );
    case 6: // gem
      return <path d="M50 8 L88 32 L88 70 L50 94 L12 70 L12 32 Z" fill={fill} {...stroke} />;
    case 7: // bear
      return (
        <g>
          <circle cx="22" cy="26" r="13" fill={color} {...stroke} />
          <circle cx="78" cy="26" r="13" fill={color} {...stroke} />
          <circle cx="50" cy="56" r="37" fill={fill} {...stroke} />
          <ellipse cx="50" cy="70" rx="17" ry="12" fill="#ffffff" opacity="0.35" />
        </g>
      );
    default: // ball
      return <circle cx="50" cy="54" r="38" fill={fill} {...stroke} />;
  }
}

function Eyes({ kind }: { kind: number }) {
  const y = 48;
  switch (kind) {
    case 1: // big cute
      return (
        <g>
          {[36, 64].map((x) => (
            <g key={x}>
              <circle cx={x} cy={y} r="10" fill={WHITE} stroke={INK} strokeWidth="2.5" />
              <circle cx={x + 2} cy={y + 1} r="5.5" fill={INK} />
              <circle cx={x + 4} cy={y - 2} r="2" fill={WHITE} />
            </g>
          ))}
        </g>
      );
    case 2: // angry
      return (
        <g>
          <circle cx="37" cy={y + 2} r="5" fill={INK} />
          <circle cx="63" cy={y + 2} r="5" fill={INK} />
          <path d="M26 36 L44 43" stroke={INK} strokeWidth="4" strokeLinecap="round" />
          <path d="M74 36 L56 43" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        </g>
      );
    case 3: // cyclops
      return (
        <g>
          <circle cx="50" cy={y - 2} r="14" fill={WHITE} stroke={INK} strokeWidth="2.5" />
          <circle cx="51" cy={y - 1} r="7" fill={INK} />
          <circle cx="54" cy={y - 5} r="2.5" fill={WHITE} />
        </g>
      );
    case 4: // sleepy
      return (
        <g fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round">
          <path d={`M28 ${y} q8 7 16 0`} />
          <path d={`M56 ${y} q8 7 16 0`} />
        </g>
      );
    case 5: // hearts
      return (
        <g fill="#ff2e5b" stroke={INK} strokeWidth="2">
          {[36, 64].map((x) => (
            <path key={x} d={`M${x} ${y + 7} l-8 -8 a4.6 4.6 0 0 1 8 -5 a4.6 4.6 0 0 1 8 5 z`} />
          ))}
        </g>
      );
    case 6: // X
      return (
        <g stroke={INK} strokeWidth="4" strokeLinecap="round">
          <path d={`M30 ${y - 6} l12 12 M42 ${y - 6} l-12 12`} />
          <path d={`M58 ${y - 6} l12 12 M70 ${y - 6} l-12 12`} />
        </g>
      );
    case 7: // sunglasses
      return (
        <g>
          <path d={`M22 ${y - 7} H78`} stroke={INK} strokeWidth="4" />
          <rect x="24" y={y - 8} width="22" height="14" rx="6" fill={INK} />
          <rect x="54" y={y - 8} width="22" height="14" rx="6" fill={INK} />
          <path d={`M28 ${y - 4} l6 0`} stroke="#ffffff" strokeWidth="2" opacity="0.7" />
        </g>
      );
    default: // dots
      return (
        <g fill={INK}>
          <circle cx="37" cy={y} r="5.5" />
          <circle cx="63" cy={y} r="5.5" />
        </g>
      );
  }
}

function Mouth({ kind }: { kind: number }) {
  const y = 68;
  const line = { fill: 'none', stroke: INK, strokeWidth: 4, strokeLinecap: 'round' as const };
  switch (kind) {
    case 1: // grin with teeth
      return (
        <g>
          <path d={`M33 ${y - 4} H67 a17 15 0 0 1 -34 0 Z`} fill={INK} />
          <path d={`M36 ${y - 4} H64 V${y + 1} H36 Z`} fill={WHITE} />
        </g>
      );
    case 2: // O
      return <ellipse cx="50" cy={y + 1} rx="7" ry="9" fill={INK} />;
    case 3: // tongue
      return (
        <g>
          <path d={`M36 ${y - 3} q14 12 28 0`} {...line} />
          <path
            d={`M52 ${y + 1} q2 12 10 6 q2 -4 -2 -8`}
            fill="#ff6b9a"
            stroke={INK}
            strokeWidth="2"
          />
        </g>
      );
    case 4: // fangs
      return (
        <g>
          <path d={`M34 ${y - 4} q16 10 32 0`} {...line} />
          <path
            d={`M40 ${y - 1} l3 8 l3 -6 Z M54 ${y - 1} l3 6 l3 -8 Z`}
            fill={WHITE}
            stroke={INK}
            strokeWidth="1.5"
          />
        </g>
      );
    case 5: // flat
      return <path d={`M38 ${y} H62`} {...line} />;
    case 6: // smirk
      return <path d={`M38 ${y + 2} q14 2 24 -8`} {...line} />;
    case 7: // cat w
      return <path d={`M36 ${y - 3} q7 9 14 0 q7 9 14 0`} {...line} />;
    default: // smile
      return <path d={`M35 ${y - 4} q15 14 30 0`} {...line} />;
  }
}

function Top({ kind, behind }: { kind: number; behind?: boolean }) {
  const stroke = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round' as const };
  // Halo sits behind the head; everything else on top.
  if (behind) {
    return kind === 6 ? (
      <ellipse cx="50" cy="10" rx="22" ry="6" fill="none" stroke="#ffe066" strokeWidth="5" />
    ) : null;
  }
  switch (kind) {
    case 1: // antenna
      return (
        <g>
          <path d="M50 20 V4" stroke={INK} strokeWidth="3" />
          <circle cx="50" cy="5" r="5" fill="#ff2e93" {...stroke} />
        </g>
      );
    case 2: // horns
      return (
        <g fill="#f4f1e8" {...stroke}>
          <path d="M28 26 Q16 14 20 2 Q30 14 38 20 Z" />
          <path d="M72 26 Q84 14 80 2 Q70 14 62 20 Z" />
        </g>
      );
    case 3: // crown
      return (
        <path d="M30 22 L32 4 L41 14 L50 2 L59 14 L68 4 L70 22 Z" fill="#ffd23f" {...stroke} />
      );
    case 4: // party hat
      return (
        <g>
          <path d="M38 22 L52 0 L64 20 Z" fill="#a855f7" {...stroke} />
          <path d="M44 14 L58 10" stroke="#ffd23f" strokeWidth="3" />
          <circle cx="52" cy="2" r="4" fill="#ffd23f" {...stroke} />
        </g>
      );
    case 5: // hair tuft
      return (
        <path
          d="M38 20 Q40 4 50 10 Q54 0 62 8 Q70 4 66 20 Z"
          fill={INK}
          stroke={INK}
          strokeWidth="2"
        />
      );
    case 7: // bow
      return (
        <g>
          <path d="M50 18 L32 8 L32 28 Z M50 18 L68 8 L68 28 Z" fill="#ff2e93" {...stroke} />
          <circle cx="50" cy="18" r="5" fill="#ff2e93" {...stroke} />
        </g>
      );
    default:
      return null;
  }
}
