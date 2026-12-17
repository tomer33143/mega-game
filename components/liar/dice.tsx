'use client';

import React from 'react';

/**
 * Stage 7, "שקרן!": one look for the dice on the phone (SVG) and the TV (a canvas
 * texture): a body in the player's colour, white pips, and the 1 drawn as a gold
 * star, the joker of a normal round.
 */

/** Pip centres on a 0..1 face. */
export function pips(face: number): Array<[number, number]> {
  const a = 0.25;
  const m = 0.5;
  const b = 0.75;
  switch (face) {
    case 1:
      return [[m, m]];
    case 2:
      return [
        [a, a],
        [b, b],
      ];
    case 3:
      return [
        [a, a],
        [m, m],
        [b, b],
      ];
    case 4:
      return [
        [a, a],
        [b, a],
        [a, b],
        [b, b],
      ];
    case 5:
      return [
        [a, a],
        [b, a],
        [m, m],
        [a, b],
        [b, b],
      ];
    default:
      return [
        [a, a],
        [b, a],
        [a, m],
        [b, m],
        [a, b],
        [b, b],
      ];
  }
}

const GOLD = '#f6c945';

function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rr * Math.cos(ang)).toFixed(2)},${(cy + rr * Math.sin(ang)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** Pips light enough to read on a dark body, dark on a light one. */
function pipColor(body: string): string {
  const hex = body.replace('#', '');
  if (hex.length !== 6) return '#fff';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#16161c' : '#fff';
}

export function DieFace({
  face,
  color = '#f4f1ea',
  joker = true,
  size = '1em',
  glow,
  className,
}: {
  face: number;
  color?: string;
  /** Draw the 1 as the joker star. */
  joker?: boolean;
  size?: string;
  glow?: boolean;
  className?: string;
}) {
  const pip = pipColor(color);
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      style={{
        width: size,
        height: size,
        display: 'inline-block',
        verticalAlign: '-0.15em',
        filter: glow ? `drop-shadow(0 0 0.25em ${GOLD})` : undefined,
      }}
      aria-label={face === 1 && joker ? 'ג׳וקר' : String(face)}
    >
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="20"
        fill={color}
        stroke="rgba(0,0,0,.35)"
        strokeWidth="3"
      />
      <rect x="10" y="8" width="80" height="30" rx="14" fill="rgba(255,255,255,.18)" />
      {face === 1 && joker ? (
        <path d={starPath(50, 52, 30)} fill={GOLD} stroke="#8a6410" strokeWidth="3" />
      ) : (
        pips(face).map(([x, y], i) => (
          <circle key={i} cx={8 + x * 84} cy={8 + y * 84} r="9.5" fill={pip} />
        ))
      )}
    </svg>
  );
}

/** A face as a canvas, for the Three.js dice. */
export function dieCanvas(
  face: number,
  color: string,
  joker: boolean,
  px = 128,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, px, px);
  // A soft bevel so the edges read.
  const grad = g.createRadialGradient(px / 2, px / 2, px * 0.2, px / 2, px / 2, px * 0.75);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  if (face === 1 && joker) {
    g.fillStyle = GOLD;
    g.strokeStyle = '#8a6410';
    g.lineWidth = px * 0.03;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = (i % 2 ? 0.45 : 1) * px * 0.34;
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = px / 2 + rr * Math.cos(ang);
      const y = px * 0.52 + rr * Math.sin(ang);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } else {
    g.fillStyle = pipColor(color);
    for (const [x, y] of pips(face)) {
      g.beginPath();
      g.arc(px * (0.08 + x * 0.84), px * (0.08 + y * 0.84), px * 0.095, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

/** A face in words, for banners: "4 קוביות של 5" / "3 ג׳וקרים". */
export function bidText(count: number, face: number, jokers: boolean): string {
  if (face === 1 && jokers) return `${count} ${count === 1 ? 'ג׳וקר' : 'ג׳וקרים'}`;
  return `${count} ${count === 1 ? 'קובייה' : 'קוביות'} של ${face}`;
}
