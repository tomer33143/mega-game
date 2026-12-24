import React from 'react';
import { TOWN_SCENE_SPLIT_SECONDS } from '@/lib/economy/config';
import type { TownScene } from '@/lib/protocol/town';

/**
 * Stage 19: the mornings of עיירה. A scene is a plain function of the time since the morning
 * began: nothing is kept between frames, so it can be paused, restored or drawn at any
 * moment. Every scene is one and the same until `SPLIT`; only then does it say whether the
 * cop came. All the figures have the same body: a killer is only a red spark, a cop a blue one.
 */
export const SCENE_W = 1600;
export const SCENE_H = 800;
const G = 690; // the ground
const X = 800; // where the victim stands
const SPLIT = TOWN_SCENE_SPLIT_SECONDS;

const p = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const out = (k: number) => 1 - (1 - k) ** 3;
const inn = (k: number) => k * k * k;
const both = (k: number) => k * k * (3 - 2 * k);
const back = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const wave = (t: number, speed: number, size: number) => Math.sin(t * speed) * size;

const INK = '#0b0a14';

interface Pose {
  x: number;
  y?: number;
  rot?: number;
  sx?: number;
  sy?: number;
  /** Arms in degrees from hanging down: positive swings right. */
  l?: number;
  r?: number;
  /** Legs apart, in degrees. */
  step?: number;
  opacity?: number;
}
export type Head = (size: number) => React.ReactNode;

function Limb({ x, y, len, w, a }: { x: number; y: number; len: number; w: number; a: number }) {
  return (
    <line
      x1={x}
      y1={y}
      x2={x + Math.sin((a * Math.PI) / 180) * len}
      y2={y + Math.cos((a * Math.PI) / 180) * len}
      stroke={INK}
      strokeWidth={w}
      strokeLinecap="round"
    />
  );
}

/** The one body everybody has. `y` is where the feet are. */
function Figure({
  x,
  y = G,
  rot = 0,
  sx = 1,
  sy = 1,
  l = -12,
  r = 12,
  step = 7,
  opacity = 1,
  head,
  spark,
  burnt,
}: Pose & { head?: Head; spark?: string; burnt?: boolean }) {
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${rot} 0 ${-120 * sy}) scale(${sx} ${sy})`}
      opacity={opacity}
    >
      <Limb x={-13} y={-74} len={64} w={23} a={-step} />
      <Limb x={13} y={-74} len={64} w={23} a={step} />
      <rect x={-35} y={-172} width={70} height={112} rx={33} fill={INK} />
      <Limb x={-29} y={-146} len={68} w={18} a={l} />
      <Limb x={29} y={-146} len={68} w={18} a={r} />
      {head ? (
        <g transform="translate(0 -216)">{head(108)}</g>
      ) : (
        <circle cx={0} cy={-212} r={45} fill={INK} />
      )}
      {spark && (
        <g transform="translate(17 -222)">
          <circle r={26} fill={spark} opacity={0.35} />
          <path
            d="M0 -17 L4 -4 L17 0 L4 4 L0 17 L-4 4 L-17 0 L-4 -4 Z"
            fill={spark}
            stroke="#fff"
            strokeWidth={2.5}
          />
        </g>
      )}
      {burnt && <circle cx={0} cy={-216} r={52} fill="rgba(10,8,18,0.66)" />}
    </g>
  );
}

const RED = '#ff2f45';
const BLUE = '#3aa0ff';

/** Tiptoes in from the left, does its thing, and leaves the way it came. */
function Killer({
  t,
  at = 330,
  saved,
  ...pose
}: { t: number; at?: number; saved: boolean } & Partial<Pose>) {
  const inK = out(p(t, 0.1, 1.2));
  const leave = saved ? p(t, SPLIT + 1.1, SPLIT + 1.9) : p(t, SPLIT + 1.8, SPLIT + 3.2);
  const moving = (t > 0.1 && t < 1.2) || (leave > 0 && leave < 1);
  // Caught in the act: a jump of surprise first.
  const jump = saved ? Math.sin(Math.PI * p(t, SPLIT + 0.55, SPLIT + 0.95)) * 60 : 0;
  return (
    <Figure
      x={mix(mix(-220, at, inK), -260, inn(leave))}
      step={moving ? wave(t, saved && leave ? 26 : 15, 30) : 8}
      spark={RED}
      {...pose}
      {...(leave > 0 && { l: wave(t, 20, 40), r: wave(t, 20, -40) })}
      y={(pose.y ?? G) - jump}
    />
  );
}

/** Bursts in from the right the moment the scene splits, and only then. */
function Cop({ t, x, quick = 0.45, ...pose }: { t: number; quick?: number } & Pose) {
  const u = t - SPLIT;
  if (u < -0.05) return null;
  const k = out(p(u, -0.05, quick));
  return (
    <Figure
      spark={BLUE}
      step={k < 1 ? wave(t, 30, 38) : 10}
      l={k < 1 ? wave(t, 30, 50) : -20}
      r={k < 1 ? wave(t, 30, -50) : 20}
      {...(k < 1 ? {} : pose)}
      x={mix(SCENE_W + 220, x, k)}
    />
  );
}

/** Stars around a hit, once. */
function Burst({
  t,
  at,
  x,
  y,
  n = 9,
  r = 170,
  color = '#ffe45c',
}: {
  t: number;
  at: number;
  x: number;
  y: number;
  n?: number;
  r?: number;
  color?: string;
}) {
  const k = p(t, at, at + 0.7);
  if (k <= 0 || k >= 1) return null;
  return (
    <g opacity={1 - inn(k)}>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + 0.4;
        const d = out(k) * r * (0.75 + 0.25 * (i % 2));
        return (
          <path
            key={i}
            d="M0 -20 L6 -6 L20 0 L6 6 L0 20 L-6 6 L-20 0 L-6 -6 Z"
            fill={color}
            stroke={INK}
            strokeWidth={3}
            transform={`translate(${x + Math.cos(a) * d} ${y + Math.sin(a) * d}) rotate(${k * 200}) scale(1.6)`}
          />
        );
      })}
    </g>
  );
}

function Smoke({
  t,
  at,
  x,
  y,
  r = 120,
}: {
  t: number;
  at: number;
  x: number;
  y: number;
  r?: number;
}) {
  const k = p(t, at, at + 1.1);
  if (k <= 0 || k >= 1) return null;
  return (
    <g opacity={0.9 * (1 - k)} fill="#efe7f5">
      {[-1, -0.5, 0, 0.5, 1].map((d) => (
        <circle
          key={d}
          cx={x + d * r * (0.5 + out(k))}
          cy={y - (1 - d * d) * 60 * k}
          r={mix(20, r * 0.42, out(k))}
        />
      ))}
    </g>
  );
}

/** After every way to go: a small ghost of the victim, on the way up, not very upset. */
function Ghost({ t, head, x = X, y = G - 130 }: { t: number; head: Head; x?: number; y?: number }) {
  const u = t - SPLIT - 1.5;
  if (u <= 0) return null;
  const k = Math.min(1, u / 0.5);
  return (
    <g
      opacity={k * 0.96}
      transform={`translate(${x + wave(u, 2.4, 26)} ${y - out(Math.min(1, u / 4)) * 210}) scale(${back(k)})`}
    >
      <path
        d="M-62 10 A62 66 0 0 1 62 10 L62 104 L38 84 L20 106 L0 86 L-20 106 L-38 84 L-62 104 Z"
        fill="#ffffff"
        stroke="#b9b3e6"
        strokeWidth={5}
      />
      <ellipse cx={0} cy={-72} rx={38} ry={10} fill="none" stroke="#ffd84d" strokeWidth={8} />
      <g transform="translate(0 14)">{head(82)}</g>
    </g>
  );
}

const SKY = 'rgba(255,255,255,0.75)';

type Draw = (t: number, saved: boolean, head: Head) => React.ReactNode;

/** How a rescued victim stands afterwards: hands up. */
const happy = (t: number): Partial<Pose> => ({
  l: -150 + wave(t, 12, 14),
  r: 150 - wave(t, 12, 14),
});
/** Slightly worried, looking around. */
const idle = (t: number): Partial<Pose> => ({
  l: -14 + wave(t, 3, 5),
  r: 14 - wave(t, 3, 5),
  rot: wave(t, 2.2, 2),
});

const piano: Draw = (t, saved, head) => {
  const cut = 3.3;
  // Swings on a rope, then falls: just over the head when the scene splits.
  const down = t < cut ? mix(-330, 130, out(p(t, 1.1, 2.2))) : 0;
  const y =
    t < cut
      ? down
      : t < SPLIT
        ? mix(130, 300, inn(p(t, cut, SPLIT)))
        : mix(300, G - 95, inn(p(t, SPLIT, SPLIT + (saved ? 0.42 : 0.28))));
  const hit = SPLIT + (saved ? 0.42 : 0.28);
  const sway = t < cut ? wave(t, 2.6, 4) : t < hit ? 5 : 0;
  const push = out(p(t, SPLIT + 0.18, SPLIT + 0.7));
  const bounce = t > hit ? Math.sin(Math.PI * p(t, hit, hit + 0.3)) * 26 : 0;
  const flat = !saved && t > hit;
  return (
    <>
      {t < cut && (
        <path
          d={`M272 ${G - 190} L460 -20 M${X} ${y - 80} L${X} -20`}
          stroke="#5b3a1c"
          strokeWidth={9}
        />
      )}
      <ellipse
        cx={X}
        cy={G + 8}
        rx={mix(20, 190, p(y, -300, 300))}
        ry={18}
        fill="#000"
        opacity={0.3}
      />
      {!flat && (
        <Figure
          x={X - (saved ? push * 400 : 0)}
          head={head}
          {...idle(t)}
          {...(saved && push > 0 && push < 1 && { rot: -push * 360 })}
          {...(saved && push >= 1 && happy(t))}
        />
      )}
      <Killer t={t} at={230} saved={saved} r={t < cut ? 150 : 40} />
      <g transform={`translate(${X} ${y - bounce}) rotate(${sway})`}>
        <path
          d="M-170 -80 H120 Q180 -80 180 -20 V60 H-170 Z"
          fill="#241533"
          stroke={INK}
          strokeWidth={7}
        />
        <path d="M-160 -70 H116 Q160 -70 166 -30 L-160 -30 Z" fill="#4a2d68" />
        <rect
          x={-186}
          y={22}
          width={350}
          height={34}
          rx={6}
          fill="#fff"
          stroke={INK}
          strokeWidth={6}
        />
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={-172 + i * 28} y={22} width={11} height={20} fill={INK} />
        ))}
        {[-140, 130].map((lx) => (
          <rect
            key={lx}
            x={lx}
            y={58}
            width={20}
            height={36}
            fill="#241533"
            stroke={INK}
            strokeWidth={5}
          />
        ))}
      </g>
      {flat && (
        <g transform={`translate(${X} ${G - 190 - bounce}) rotate(${wave(t, 9, 7)})`}>
          {head(96)}
          {/* A new smile, straight from the keyboard. */}
          <rect
            x={-20}
            y={16}
            width={40}
            height={14}
            rx={3}
            fill="#fff"
            stroke={INK}
            strokeWidth={3}
          />
          {[-10, 0, 10].map((k) => (
            <line key={k} x1={k} y1={16} x2={k} y2={30} stroke={INK} strokeWidth={3} />
          ))}
        </g>
      )}
      {t > hit &&
        [0, 1, 2, 3, 4, 5].map((i) => {
          const k = p(t, hit, hit + 1.1);
          return (
            <text
              key={i}
              x={X + (i - 2.5) * 130 * out(k)}
              y={G - 160 - Math.sin(k * Math.PI) * (170 + (i % 3) * 60)}
              fontSize={62}
              fill="#2b1746"
              opacity={1 - inn(k)}
            >
              {i % 2 ? '♪' : '♫'}
            </text>
          );
        })}
      {saved && <Cop t={t} quick={0.3} x={X - 90 - push * 190} l={-70} r={30} />}
      <Smoke t={t} at={hit} x={X} y={G - 10} r={210} />
    </>
  );
};

const aliens: Draw = (t, saved, head) => {
  const come = out(p(t, 0.9, 2));
  const u = t - SPLIT;
  const go = saved ? inn(p(u, 1.7, 2.6)) : inn(p(u, 1.3, 2.3));
  const ux = X + wave(t, 2, 14) + go * 1100;
  const uy = mix(-160, 130, come) - go * 330;
  const beam = p(t, 2, 2.4) * (1 - p(u, saved ? 1.3 : 1, saved ? 1.5 : 1.2));
  const lift = both(p(t, 2.4, SPLIT)) * 190;
  const up = saved
    ? mix(lift, 0, both(p(u, 0.5, 1.4))) + (u > 0.3 && u < 1.3 ? wave(t, 22, 12) : 0)
    : lift + inn(p(u, 0, 1)) * 320;
  const size = saved ? 1 : 1 - out(p(u, 0.4, 1)) * 0.85;
  const inside = !saved && u > 1;
  const floats = up > 8;
  return (
    <>
      <path
        d={`M${ux - 60} ${uy + 30} L${X - 190} ${G + 6} H${X + 190} L${ux + 60} ${uy + 30} Z`}
        fill="#b8ff7a"
        opacity={beam * (0.5 + wave(t, 18, 0.07))}
      />
      {!inside && (
        <Figure
          x={X}
          y={G - up}
          sx={size}
          sy={size}
          head={head}
          {...(floats
            ? {
                l: -110 + wave(t, 14, 30),
                r: 110 - wave(t, 14, 30),
                step: wave(t, 12, 28),
                rot: wave(t, 5, 10),
              }
            : saved && u > 1.4
              ? happy(t)
              : idle(t))}
        />
      )}
      {saved && u > -0.05 && (
        <Cop
          t={t}
          quick={0.35}
          x={X + 16 + both(p(u, 1.5, 1.9)) * 170}
          l={-178}
          r={178}
          step={u < 1.4 ? wave(t, 18, 16) : 8}
        />
      )}
      <Killer t={t} saved={saved} r={t > 1 && t < SPLIT + 1 ? 160 + wave(t, 8, 12) : 20} />
      <g transform={`translate(${ux} ${uy}) rotate(${wave(t, 3, 3) + go * 16})`}>
        <path d="M-84 -10 A84 84 0 0 1 84 -10 Z" fill="#bdf3ff" stroke={INK} strokeWidth={6} />
        {[-34, 0, 34].map((ax) => (
          <g key={ax} transform={`translate(${ax} ${-38 + wave(t + ax, 6, 3)})`}>
            <ellipse rx={15} ry={19} fill="#6bdc4f" />
            <ellipse cx={-5} cy={-2} rx={4} ry={6} fill={INK} />
            <ellipse cx={5} cy={-2} rx={4} ry={6} fill={INK} />
          </g>
        ))}
        <ellipse rx={190} ry={46} fill="#8d95c9" stroke={INK} strokeWidth={6} />
        <ellipse cy={-9} rx={168} ry={28} fill="#c9cff2" />
        {[-120, -60, 0, 60, 120].map((lx, i) => (
          <circle
            key={lx}
            cx={lx}
            cy={14}
            r={11}
            fill={Math.floor(t * 6 + i) % 2 ? '#ffe45c' : '#ff5f8f'}
          />
        ))}
      </g>
      {!saved && <Burst t={t} at={SPLIT + 2.2} x={X + 700} y={60} />}
    </>
  );
};

const vacuum: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const on = p(t, 1.6, 2) * (saved ? 1 - p(u, 0.55, 0.9) : 1 - p(u, 1, 1.3));
  const nose = 610;
  const pull = both(p(t, 2, SPLIT));
  const eat = saved ? 0 : inn(p(u, 0, 0.8));
  const free = saved ? out(p(u, 0.7, 1.3)) : 0;
  const x = mix(mix(X + 60, 730, pull), nose + 10, eat) + free * 140;
  const bump =
    !saved && u > 0.8 ? Math.sin(p(u, 0.8, 1.5) * Math.PI * 3) * 34 * (1 - p(u, 0.8, 1.7)) : 0;
  const shake = on * wave(t, 60, 4);
  return (
    <>
      <path
        d={`M150 ${G + 4} Q700 ${G + 46} ${mix(1330, saved ? 1210 : 1330, p(u, 0.5, 0.8))} ${G + (saved && u > 0.5 ? 6 : -60)}`}
        stroke="#2a2a3a"
        strokeWidth={11}
        fill="none"
      />
      <rect
        x={1330}
        y={G - 110}
        width={66}
        height={90}
        rx={10}
        fill="#f4eee0"
        stroke={INK}
        strokeWidth={5}
      />
      <circle cx={1352} cy={G - 66} r={6} fill={INK} />
      <circle cx={1374} cy={G - 66} r={6} fill={INK} />
      {/* The machine, with a bag that says what it ate. */}
      <g transform={`translate(${shake} 0)`}>
        <ellipse
          cx={200}
          cy={G - 270 - bump}
          rx={110 + bump}
          ry={120 + bump}
          fill="#c33a5b"
          stroke={INK}
          strokeWidth={7}
        />
        <ellipse cx={168} cy={G - 310 - bump} rx={30} ry={42} fill="#ff8aa4" opacity={0.7} />
        <rect
          x={80}
          y={G - 176}
          width={250}
          height={140}
          rx={40}
          fill="#e9ecf7"
          stroke={INK}
          strokeWidth={7}
        />
        <circle cx={130} cy={G - 24} r={26} fill={INK} />
        <circle cx={284} cy={G - 24} r={26} fill={INK} />
        <path
          d={`M326 ${G - 110} Q440 ${G - 330} 520 ${G - 150}`}
          stroke={INK}
          strokeWidth={48}
          fill="none"
        />
        <path
          d={`M326 ${G - 110} Q440 ${G - 330} 520 ${G - 150}`}
          stroke="#8b93b8"
          strokeWidth={34}
          strokeDasharray="12 7"
          fill="none"
        />
        <path
          d={`M505 ${G - 185} L${nose} ${G - 235} V${G - 20} L505 ${G - 95} Z`}
          fill="#3b4270"
          stroke={INK}
          strokeWidth={7}
        />
      </g>
      {on > 0 &&
        [0, 1, 2, 3, 4].map((i) => {
          const k = (t * 1.7 + i / 5) % 1;
          return (
            <path
              key={i}
              d={`M${mix(1050, nose, k)} ${G - 40 - i * 44} q-40 -14 -80 0`}
              stroke={SKY}
              strokeWidth={8}
              strokeLinecap="round"
              fill="none"
              opacity={on * Math.sin(k * Math.PI)}
            />
          );
        })}
      {eat < 1 && (
        <Figure
          x={x}
          y={G - eat * 100}
          sx={1 - eat * 0.8}
          sy={1 - eat * 0.8}
          head={head}
          {...(saved && free > 0.9
            ? happy(t)
            : pull > 0.02
              ? {
                  rot: mix(0, -34, pull * (1 - free)),
                  l: mix(10, 118, pull),
                  r: mix(20, 128, pull),
                  step: wave(t, 24, 26),
                }
              : idle(t))}
        />
      )}
      <Killer t={t} at={440} saved={saved} r={80} />
      {saved && <Cop t={t} quick={0.45} x={1240} l={-80} r={u < 0.75 ? 80 : -60} />}
      {saved && <Burst t={t} at={SPLIT + 0.5} x={1320} y={G - 66} r={120} color="#7fd4ff" />}
      {!saved && <Smoke t={t} at={SPLIT + 0.9} x={200} y={G - 390} r={70} />}
    </>
  );
};

const ice: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const spray = p(t, 1.4, 1.7) * (1 - p(t, 3.4, 3.7));
  const grown = both(p(t, 1.7, 3.6));
  const melt = saved ? both(p(u, 0.6, 2)) : 0;
  const slide = saved ? 0 : inn(p(u, 1, 2.3));
  const h = 330 * grown * (1 - melt);
  const x = X + slide * 1000;
  const solid = grown > 0.9 && melt < 0.35;
  return (
    <>
      {saved && melt > 0 && (
        <ellipse cx={X} cy={G + 10} rx={240 * melt} ry={20} fill="#7fd4ff" opacity={0.85} />
      )}
      <Figure
        x={x}
        head={head}
        {...(solid
          ? { l: -60, r: 60, step: 16 }
          : melt > 0.35 && melt < 1
            ? { rot: wave(t, 50, 3), l: -20, r: 20 }
            : melt >= 1
              ? happy(t)
              : idle(t))}
      />
      <g transform={`translate(${x} ${G + 6})`}>
        <path
          d={`M-135 0 V${-h * 0.92} L-100 ${-h} H104 L135 ${-h * 0.9} V0 Z`}
          fill="#a8e6ff"
          stroke="#f2fcff"
          strokeWidth={7}
          opacity={0.72 * grown}
        />
        <path
          d={`M-104 ${-h * 0.2} L-60 ${-h * 0.82} M-70 ${-h * 0.14} L-40 ${-h * 0.5} M84 ${-h * 0.84} L98 ${-h * 0.5}`}
          stroke="#fff"
          strokeWidth={13}
          strokeLinecap="round"
          opacity={0.85 * grown * (1 - melt)}
        />
      </g>
      <Killer t={t} at={420} saved={saved} r={t > 1.1 && u < 0.4 ? 88 : 20} />
      {t > 1.1 && u < 1.2 && (
        <g transform={`translate(${476} ${G - 148})`}>
          <rect
            x={-6}
            y={-22}
            width={104}
            height={40}
            rx={14}
            fill="#4aa3df"
            stroke={INK}
            strokeWidth={6}
          />
          <path d="M98 -30 L128 -42 V38 L98 26 Z" fill="#d6f3ff" stroke={INK} strokeWidth={6} />
        </g>
      )}
      {spray > 0 &&
        Array.from({ length: 12 }, (_, i) => {
          const k = (t * 2 + i / 12) % 1;
          return (
            <text
              key={i}
              x={mix(610, X - 20, k)}
              y={G - 140 + wave(i * 9, 1, 100) * k}
              fontSize={mix(20, 48, k)}
              fill="#fff"
              opacity={spray * (1 - k * 0.6)}
            >
              ❄
            </text>
          );
        })}
      {saved && <Cop t={t} x={1090} l={-88} r={16} />}
      {saved && u > 0.4 && u < 2.3 && (
        <g transform={`translate(${1010} ${G - 150})`}>
          <path d="M-30 -26 H36 Q58 0 36 26 H-30 Z" fill="#ff6fb0" stroke={INK} strokeWidth={6} />
          <rect
            x={4}
            y={22}
            width={22}
            height={52}
            rx={8}
            fill="#c93f80"
            stroke={INK}
            strokeWidth={5}
          />
          {[0, 1, 2].map((i) => {
            const k = (t * 2 + i / 3) % 1;
            return (
              <path
                key={i}
                d={`M${-40 - k * 90} -44 q-16 22 0 44 q16 22 0 44`}
                stroke="#ff9b3d"
                strokeWidth={10}
                strokeLinecap="round"
                fill="none"
                opacity={1 - k}
              />
            );
          })}
        </g>
      )}
      {!saved && <Burst t={t} at={SPLIT + 0.1} x={X} y={G - 330} color="#d6f3ff" />}
    </>
  );
};

const trapdoor: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const open = both(p(t, 2.7, 3)) * (1 - (saved ? p(u, 2.2, 2.5) : p(u, 1.1, 1.3)));
  const pulled = p(t, 2.3, 2.6);
  // Hangs in the air for a moment, as one does.
  const fall = saved
    ? mix(150 * inn(p(u, 0, 0.35)), -190, both(p(u, 0.55, 1.1)))
    : 520 * inn(p(u, 0, 0.6));
  const land = saved ? inn(p(u, 1.1, 1.6)) : 0;
  const x = X + (saved ? both(p(u, 0.7, 1.5)) * 230 : 0);
  const y = G + (land > 0 ? mix(-190, 0, land) : fall);
  return (
    <>
      <clipPath id="town-hole">
        <path d={`M-300 -900 H1900 V${G} H${X + 150} V${G + 34} H${X - 150} V${G} H-300 Z`} />
      </clipPath>
      <path
        d={`M${X - 150} ${G} H${X + 150} L${X + 128} ${G + 36} H${X - 128} Z`}
        fill="#05030c"
        opacity={open}
      />
      <g clipPath="url(#town-hole)">
        <Figure
          x={x}
          y={y}
          head={head}
          {...(t > 3 && (!saved || u < 1.5)
            ? { step: wave(t, 34, 40), l: -120 + wave(t, 30, 24), r: 120 - wave(t, 30, 24) }
            : saved && u >= 1.5
              ? happy(t)
              : idle(t))}
        />
      </g>
      {/* Two halves of the door. */}
      <g fill="#8a5a30" stroke={INK} strokeWidth={5}>
        <rect
          x={X - 150}
          y={G - 4}
          width={150}
          height={16}
          transform={`rotate(${open * 92} ${X - 150} ${G + 4})`}
        />
        <rect
          x={X}
          y={G - 4}
          width={150}
          height={16}
          transform={`rotate(${-open * 92} ${X + 150} ${G + 4})`}
        />
      </g>
      <g transform={`translate(440 ${G})`}>
        <rect
          x={-34}
          y={-26}
          width={68}
          height={28}
          rx={8}
          fill="#5d6488"
          stroke={INK}
          strokeWidth={6}
        />
        <g transform={`rotate(${mix(-32, 34, pulled)} 0 -20)`}>
          <line
            x1={0}
            y1={-20}
            x2={0}
            y2={-130}
            stroke="#c8cde6"
            strokeWidth={14}
            strokeLinecap="round"
          />
          <circle cx={0} cy={-134} r={19} fill="#ff2f45" stroke={INK} strokeWidth={5} />
        </g>
      </g>
      <Killer t={t} at={360} saved={saved} r={mix(60, 105, pulled)} />
      {saved && u > 0.1 && u < 1.6 && (
        <>
          <path
            d={`M1190 ${G - 160} Q${mix(1190, 1010, p(u, 0.1, 0.45))} ${G - 330} ${mix(1190, x, p(u, 0.1, 0.45))} ${mix(G - 160, y - 130, p(u, 0.1, 0.45))}`}
            stroke="#e2b872"
            strokeWidth={13}
            fill="none"
          />
          {u > 0.45 && (
            <ellipse
              cx={x}
              cy={y - 118}
              rx={50}
              ry={17}
              fill="none"
              stroke="#e2b872"
              strokeWidth={12}
            />
          )}
        </>
      )}
      {saved && (
        <Cop t={t} quick={0.3} x={1240} l={-90 + (u < 1.4 ? wave(t, 18, 14) : 0)} r={-70} />
      )}
      {!saved && <Smoke t={t} at={SPLIT + 0.65} x={X} y={G - 6} r={120} />}
    </>
  );
};

const BALLOONS: Array<[number, number, string]> = [
  [-74, -150, '#ff4d6d'],
  [-26, -196, '#ffd23f'],
  [30, -186, '#31c96b'],
  [78, -146, '#3aa0ff'],
  [2, -132, '#c06bff'],
];
const balloons: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const tie = back(p(t, 1.3, 1.9));
  const lift = both(p(t, 2.3, SPLIT)) * 170;
  const hooked = p(u, 0.55, 0.65);
  const y = saved
    ? G - mix(lift + 60 * p(u, 0, 0.55), 0, both(p(u, 0.75, 1.6)))
    : G - lift - inn(p(u, 0, 1.6)) * 800;
  const x = X + wave(t, 1.6, 18) * p(t, 2.3, 3) * (1 - (saved ? p(u, 0.75, 1.6) : 0));
  const free = saved ? inn(p(u, 1.6, 2.8)) * 900 : 0;
  const reach = saved ? out(p(u, 0.25, 0.6)) : 0;
  const hx = mix(1160, x + 34, reach);
  const hy = mix(G - 160, y - 140, reach);
  return (
    <>
      {tie > 0 && (
        <g transform={`translate(${x} ${y - 190 - free})`}>
          {BALLOONS.map(([bx, by, c], i) => (
            <g key={c}>
              <line
                x1={0}
                y1={free ? -40 : 50}
                x2={bx * tie}
                y2={by * tie + 46}
                stroke="#fff"
                strokeWidth={4}
              />
              <ellipse
                cx={bx * tie + wave(t + i, 2.6, 6)}
                cy={by * tie - 6}
                rx={42 * tie}
                ry={52 * tie}
                fill={c}
                stroke={INK}
                strokeWidth={5}
              />
              <ellipse
                cx={(bx - 13) * tie}
                cy={(by - 24) * tie}
                rx={8 * tie}
                ry={14 * tie}
                fill="#fff"
                opacity={0.7}
              />
            </g>
          ))}
        </g>
      )}
      <Figure
        x={x}
        y={y}
        head={head}
        {...(lift > 6 && (!saved || u < 1.6)
          ? {
              step: wave(t, 9, 24),
              l: -30 + wave(t, 7, 20),
              r: !saved && u > 0.2 ? 150 + wave(t, 12, 24) : 40,
              rot: wave(t, 2, 7),
            }
          : saved && u >= 1.6
            ? happy(t)
            : idle(t))}
      />
      <Killer
        t={t}
        at={t < 2.2 ? 640 : mix(640, 380, both(p(t, 2.2, 2.9)))}
        saved={saved}
        r={t > 1.2 && t < 2.2 ? 130 : u > 0 ? 150 + wave(t, 10, 20) : 16}
      />
      {saved && u > 0.2 && u < 1.7 && (
        <>
          <path
            d={`M1160 ${G - 160} Q1080 ${G - 120} ${hx} ${hy}`}
            stroke="#e8e0c8"
            strokeWidth={7}
            fill="none"
          />
          {/* A coat hanger, of all things. */}
          <g transform={`translate(${hx} ${hy}) rotate(${mix(260, 0, hooked)})`}>
            <path
              d="M0 -34 q-26 -4 -20 -28 q8 -22 32 -12 M0 -34 L-66 16 H66 Z"
              fill="none"
              stroke="#d98a2b"
              strokeWidth={12}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </g>
        </>
      )}
      {saved && (
        <Cop
          t={t}
          quick={0.25}
          x={1210}
          l={-92 + (u > 0.7 && u < 1.6 ? wave(t, 18, 16) : 0)}
          r={-60}
        />
      )}
      {saved && <Burst t={t} at={SPLIT + 0.55} x={x} y={y - 150} r={110} />}
    </>
  );
};

const BOLT = 'M20 0 L-46 170 L-4 170 L-52 330 L64 128 L16 128 L62 0 Z';
const storm: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const come = both(p(t, 1, 2.2));
  const dark = p(t, 2.2, 3.8) * (1 - p(u, 1.6, 2.6));
  const cx = mix(-300, X, come) + (u > 1.8 ? inn(p(u, 1.8, 3.2)) * 1200 : 0);
  const strike = saved ? 0.42 : 0.05;
  const flash = u > strike && u < strike + 0.34 && Math.floor((u - strike) * 18) % 2 === 0;
  const burnt = !saved && u > strike;
  const ash = burnt ? both(p(u, 0.9, 1.3)) : 0;
  const c = mix(235, 74, dark);
  const cloud = `rgb(${c},${c},${c + 14})`;
  return (
    <>
      <rect x={-300} width={2200} height={SCENE_H} fill="#0a0a26" opacity={dark * 0.45} />
      {ash < 1 && (
        <Figure
          x={X + (burnt ? wave(t, 70, 5) * (1 - p(u, 0.3, 0.6)) : 0)}
          sy={1 - ash * 0.9}
          head={head}
          {...(burnt
            ? { l: -100, r: 100, step: 22, burnt: true }
            : saved && u > 1.4
              ? happy(t)
              : idle(t))}
        />
      )}
      {ash > 0 && (
        <path
          d={`M${X - 100} ${G + 4} Q${X - 40} ${G - 78 * ash} ${X} ${G - 82 * ash} Q${X + 50} ${G - 74 * ash} ${X + 104} ${G + 4} Z`}
          fill="#3c3a4c"
          stroke={INK}
          strokeWidth={5}
        />
      )}
      <Killer
        t={t}
        at={330}
        saved={saved}
        r={t > 1 && u < 0.4 ? 165 + wave(t, 7, 10) : 20}
        l={t > 1 && u < 0.4 ? -165 : -12}
      />
      {saved && <Cop t={t} quick={0.3} x={X + 104} l={-160} r={14} />}
      {saved && u > 0.15 && (
        <g transform={`translate(${X + 40} ${G - 300}) scale(${back(p(u, 0.15, 0.4))})`}>
          <line
            x1={0}
            y1={0}
            x2={40}
            y2={120}
            stroke="#e8e0c8"
            strokeWidth={11}
            strokeLinecap="round"
          />
          <path
            d="M-190 14 A190 142 0 0 1 190 14 Q158 -14 127 14 Q95 -14 63 14 Q32 -14 0 14 Q-32 -14 -63 14 Q-95 -14 -127 14 Q-158 -14 -190 14 Z"
            fill="#ff5f8f"
            stroke={INK}
            strokeWidth={6}
          />
          <path
            d="M-63 14 Q-52 -94 0 -128 Q52 -94 63 14 Q32 -14 0 14 Q-32 -14 -63 14 Z"
            fill="#fff"
            opacity={0.75}
          />
        </g>
      )}
      {flash && (
        <path
          d={BOLT}
          fill="#fff27a"
          stroke="#fff"
          strokeWidth={9}
          transform={`translate(${X} ${200}) scale(${saved ? 0.62 : 0.85})`}
        />
      )}
      <g
        transform={`translate(${cx} ${150 + wave(t, 2, 8)})`}
        fill={cloud}
        stroke={INK}
        strokeWidth={dark > 0.5 ? 7 : 5}
      >
        <path d="M-170 60 A66 66 0 0 1 -150 -58 A92 92 0 0 1 18 -98 A84 84 0 0 1 150 -46 A58 58 0 0 1 172 60 Z" />
        {dark > 0.3 && (
          <g stroke="none" fill="#fff">
            <path d="M-72 -12 L-26 8 L-70 14 Z M72 -12 L26 8 L70 14 Z" />
          </g>
        )}
      </g>
      {flash && <rect x={-300} width={2200} height={SCENE_H} fill="#fff" opacity={0.42} />}
      <Smoke t={t} at={SPLIT + (saved ? 0.45 : 0.9)} x={X} y={saved ? G - 420 : G - 40} r={90} />
      {saved && <Burst t={t} at={SPLIT + 0.45} x={X + 40} y={G - 420} color="#fff27a" />}
    </>
  );
};

const book: Draw = (t, saved, head) => {
  const u = t - SPLIT;
  const come = both(p(t, 1, 1.9));
  // 1 is wide open; a little is left when the scene splits.
  const gap = saved
    ? mix(0.34, 1, back(p(u, 0.9, 1.5)))
    : t < SPLIT
      ? mix(1, 0.34, both(p(t, 2.4, SPLIT)))
      : 0.34 * (1 - inn(p(u, 0, 0.16)));
  const open =
    t < SPLIT ? gap : saved && u < 0.9 ? 0.34 + (u > 0.35 ? wave(t, 40, 0.012) : 0) : gap;
  const shut = !saved && u > 0.16;
  const w = 330 * open;
  const y = mix(-620, 0, come);
  const walk = saved ? both(p(u, 1.6, 2.4)) : 0;
  const stick = saved ? out(p(u, 0.12, 0.36)) : 0;
  const cover = (side: 1 | -1) => (
    <g>
      <path
        d={`M${X} ${G - 420 + y} L${X + side * w} ${G - 456 + y} V${G + 28 + y} L${X} ${G + 2 + y} Z`}
        fill={side > 0 ? '#fff6dd' : '#f3e4bd'}
        stroke="#7c2331"
        strokeWidth={18}
        strokeLinejoin="round"
      />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <line
          key={i}
          x1={X + side * w * 0.16}
          y1={G - 370 + i * 54 + y}
          x2={X + side * w * 0.84}
          y2={G - 384 + i * 57 + y}
          stroke="#c5ad79"
          strokeWidth={8}
        />
      ))}
    </g>
  );
  return (
    <>
      {!shut && (
        <>
          {cover(-1)}
          {cover(1)}
        </>
      )}
      {!shut && (
        <Figure
          x={X - walk * 420}
          y={G + 20}
          sx={Math.min(1, 0.45 + open * 0.9)}
          head={head}
          {...(walk > 0 && walk < 1
            ? { step: wave(t, 16, 28) }
            : walk >= 1
              ? happy(t)
              : t > 2.6
                ? { l: -92, r: 92, step: 12, rot: wave(t, 30, 1.5) }
                : idle(t))}
        />
      )}
      {stick > 0 && u < 1.55 && (
        <g transform={`translate(${mix(1200, X, stick)} ${G - 330}) rotate(${mix(200, 0, stick)})`}>
          <rect
            x={-w * 0.92}
            y={-15}
            width={w * 1.84}
            height={30}
            rx={13}
            fill="#b3743a"
            stroke={INK}
            strokeWidth={6}
          />
        </g>
      )}
      {shut && (
        <g transform={`translate(${X} ${G}) rotate(${wave(t, 34, 3) * (1 - p(u, 0.16, 0.7))} 0 0)`}>
          <rect
            x={-150}
            y={-446}
            width={300}
            height={450}
            rx={16}
            fill="#8d2236"
            stroke={INK}
            strokeWidth={9}
          />
          <rect x={-150} y={-446} width={42} height={450} rx={12} fill="#5f1322" />
          <rect
            x={-84}
            y={-420}
            width={208}
            height={398}
            rx={12}
            fill="none"
            stroke="#f2c94c"
            strokeWidth={6}
          />
          <g transform="translate(20 -262)">{head(140)}</g>
          <text x={20} y={-110} textAnchor="middle" fontSize={50} fontWeight={900} fill="#f2c94c">
            סוף
          </text>
        </g>
      )}
      <Killer
        t={t}
        at={350}
        saved={saved}
        r={t > 2.3 && u < 0.3 ? 100 : 20}
        l={t > 2.3 && u < 0.3 ? 80 : -12}
      />
      {saved && <Cop t={t} quick={0.35} x={1210} l={u < 0.7 ? -100 : -20} r={20} />}
      <Smoke t={t} at={SPLIT + 0.16} x={X} y={saved ? -400 : G - 10} r={200} />
      {!saved && <Burst t={t} at={SPLIT + 0.16} x={X} y={G - 230} r={320} />}
    </>
  );
};

const SCENES: Record<TownScene, Draw> = {
  piano,
  aliens,
  vacuum,
  ice,
  trapdoor,
  balloons,
  storm,
  book,
};

/** Everything that happens on the ground, `t` seconds into the morning. */
export function drawScene(scene: TownScene, t: number, saved: boolean, head: Head) {
  // Until the split nobody may guess: the scene itself gets no answer either.
  const known = t >= SPLIT - 0.05 && saved;
  return (
    <>
      {SCENES[scene](t, known, head)}
      {!saved && <Ghost t={t} head={head} x={scene === 'book' ? X + 280 : X} />}
    </>
  );
}

const HOUSES: Array<[number, number, number, number]> = [
  // x, width, height, roof
  [-330, 170, 170, 90],
  [-150, 120, 240, 60],
  [-20, 190, 190, 80],
  [190, 130, 260, 60],
  [340, 200, 170, 100],
  [560, 120, 230, 70],
  [700, 170, 150, 80],
  [890, 140, 270, 60],
  [1050, 200, 180, 100],
  [1270, 130, 240, 70],
  [1420, 200, 170, 90],
  [1640, 150, 230, 70],
];

/** The town: `day` 0 is deep night, 1 is full morning. */
export function TownView({
  day,
  t,
  children,
}: {
  day: number;
  t: number;
  children?: React.ReactNode;
}) {
  const sky = (night: number[], light: number[]) =>
    `rgb(${night.map((n, i) => Math.round(mix(n, light[i], day))).join(',')})`;
  const id = React.useId();
  return (
    <svg
      viewBox={`-120 0 ${SCENE_W + 240} ${SCENE_H}`}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky([8, 9, 34], [86, 148, 224])} />
          <stop offset="0.55" stopColor={sky([26, 24, 74], [255, 183, 140])} />
          <stop offset="0.88" stopColor={sky([58, 42, 104], [255, 226, 160])} />
        </linearGradient>
        <linearGradient id={`${id}ground`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky([34, 30, 72], [196, 148, 104])} />
          <stop offset="1" stopColor={sky([14, 12, 36], [118, 78, 62])} />
        </linearGradient>
      </defs>
      <rect x={-300} width={2200} height={SCENE_H} fill={`url(#${id}sky)`} />
      <g fill="#fff" opacity={1 - day}>
        {Array.from({ length: 46 }, (_, i) => (
          <circle
            key={i}
            cx={((i * 397) % (SCENE_W + 240)) - 120}
            cy={(i * 131) % 330}
            r={1.6 + (i % 3)}
            opacity={0.55 + wave(t + i * 2, 1.6, 0.4)}
          />
        ))}
      </g>
      <g transform={`translate(1290 ${mix(150, 460, day)})`} opacity={1 - day}>
        <circle r={78} fill="#fff4c9" />
        <circle r={112} fill="#fff4c9" opacity={0.16} />
        <circle cx={-24} cy={-16} r={14} fill="#e8d79c" />
        <circle cx={20} cy={24} r={20} fill="#e8d79c" />
      </g>
      <g transform={`translate(330 ${mix(700, 190, day)})`} opacity={day}>
        <circle r={190} fill="#fff1b0" opacity={0.3} />
        <circle r={92} fill="#fff3b8" />
      </g>
      <path
        d="M-300 560 Q140 400 520 530 T1050 500 T1900 540 V800 H-300 Z"
        fill={sky([22, 20, 60], [214, 140, 128])}
      />
      {HOUSES.map(([x, w, h, roof], i) => (
        <g key={x}>
          <rect
            x={x}
            y={640 - h}
            width={w}
            height={h + 20}
            fill={sky([20, 17, 50], [150, 92, 104])}
          />
          <path
            d={`M${x - 14} ${642 - h} L${x + w / 2} ${640 - h - roof} L${x + w + 14} ${642 - h} Z`}
            fill={sky([12, 10, 34], [112, 58, 78])}
          />
          {[0, 1].map((k) => {
            // A few windows go dark and light again; it means nothing.
            const lit = (Math.floor(t / 5) * 3 + i * 5 + k * 7) % 4 !== 0;
            return (
              <rect
                key={k}
                x={x + w * (0.2 + k * 0.38)}
                y={640 - h + 34}
                width={w * 0.22}
                height={44}
                rx={5}
                fill={lit && day < 0.6 ? '#ffd76a' : sky([10, 9, 30], [255, 232, 190])}
              />
            );
          })}
        </g>
      ))}
      <rect x={-300} y={640} width={2200} height={160} fill={`url(#${id}ground)`} />
      <path d="M-300 640 H1900" stroke={sky([60, 52, 110], [236, 190, 140])} strokeWidth={6} />
      {children}
    </svg>
  );
}
