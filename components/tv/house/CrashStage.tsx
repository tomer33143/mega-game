'use client';

import { ltr, multText } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { multAt, multColor } from '@/components/phone/house/CrashPhone';
import { PublicCrashState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './CrashStage.module.css';

const fmt = (n: number) => n.toLocaleString('he-IL');

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}

/**
 * Crash on the TV (stage 4): a rocket climbs through clouds into the stars with
 * a glowing graph behind it, a giant multiplier shifting white → gold → orange →
 * red, players who cashed out hanging on parachutes at their multiplier, and a
 * screen-filling explosion. Drawn on a 2D canvas for a steady 60 fps.
 */
export function CrashStage({ view, players }: { view: PublicCrashState; players: PublicPlayer[] }) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const key = `${view.round}:${view.stage}`;

  // Host-clock anchor of the flight.
  const anchor = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (view.stage === 'flying' && view.elapsedMs !== null)
      anchor.current = Date.now() - view.elapsedMs;
    if (view.stage === 'betting') anchor.current = null;
  }, [view]);
  const crashMsRef = useRef<number>(0);
  useEffect(() => {
    if (view.stage === 'crashed' && view.crashedAt !== null)
      crashMsRef.current = (Math.log(view.crashedAt) / view.growth) * 1000;
  }, [view.stage, view.crashedAt, view.growth]);

  const flyingMs =
    view.stage === 'flying' && anchor.current !== null
      ? Date.now() - anchor.current
      : view.stage === 'crashed'
        ? crashMsRef.current
        : 0;
  const mult =
    view.stage === 'crashed' && view.crashedAt !== null
      ? view.crashedAt
      : Math.min(view.maxMultiplier, multAt(flyingMs, view.growth));

  // Re-render the DOM overlay a few times a second (the canvas runs every frame).
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 80);
    return () => clearInterval(t);
  }, []);
  void now;

  // Music and sounds.
  useEffect(() => {
    tableMusic.setFlavor('casino');
    // In flight the music steps aside: the climbing notes are the tension.
    tableMusic.setMood(view.stage === 'flying' ? 'off' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  useEffect(() => {
    if (view.stage === 'crashed') soundManager.effect('pop');
    if (view.stage === 'launch') soundManager.effect('liftoff');
  }, [key, view.stage]);
  // A soft note at each step of the multiplier: fast at first, then quicker and
  // higher the longer the rocket climbs (steps of 0.1x to 2x, then wider).
  const climb = useRef({ key: '', next: 1.1, step: 0, at: 0 });
  useEffect(() => {
    const c = climb.current;
    if (view.stage !== 'flying') {
      c.key = '';
      return;
    }
    if (c.key !== key) Object.assign(c, { key, next: 1.1, step: 0, at: 0 });
    const t = Date.now();
    if (mult >= c.next && t - c.at >= 140) {
      soundManager.climb(c.step++);
      c.at = t;
      const gap = c.next < 2 ? 0.1 : c.next < 5 ? 0.25 : c.next < 10 ? 0.5 : 1;
      while (c.next <= mult) c.next = Math.round((c.next + gap) * 100) / 100;
    }
  });
  const cashedCount = Object.keys(view.cashed).length;
  const prevCashed = useRef(0);
  useEffect(() => {
    if (cashedCount > prevCashed.current && view.stage !== 'betting')
      soundManager.effect('cashout');
    prevCashed.current = cashedCount;
  }, [cashedCount, view.stage]);
  const betCount = Object.keys(view.bets).length;
  const prevBets = useRef(0);
  useEffect(() => {
    if (betCount > prevBets.current) soundManager.chip(0.5);
    prevBets.current = betCount;
  }, [betCount]);

  // --- canvas: sky, clouds, stars, graph, rocket, explosion -----------------------
  const stateRef = useRef({ view, byId });
  stateRef.current = { view, byId };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const clouds = Array.from({ length: 9 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      s: 0.6 + Math.random() * 0.9,
      i,
    }));
    const stars = Array.from({ length: 140 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.6 + 0.3,
      tw: Math.random() * 6,
    }));
    let particles: Particle[] = [];
    let exploded = '';
    let scroll = 0;
    let last = performance.now();

    const draw = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const { view: v } = stateRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const ms =
        v.stage === 'flying' && anchor.current !== null
          ? Date.now() - anchor.current
          : v.stage === 'crashed'
            ? crashMsRef.current
            : 0;
      const m =
        v.stage === 'crashed' && v.crashedAt !== null
          ? v.crashedAt
          : Math.min(v.maxMultiplier, multAt(ms, v.growth));
      // Altitude 0..1: sky → dusk → space.
      const alt = Math.min(1, Math.log(m) / Math.log(20));
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      const mix = (a: number[], b: number[], k: number) =>
        `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(',')})`;
      sky.addColorStop(0, mix([40, 110, 200], [4, 4, 22], alt));
      sky.addColorStop(1, mix([120, 190, 240], [30, 12, 60], alt));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Stars fade in as we climb.
      ctx.globalAlpha = Math.max(0, alt * 1.4 - 0.2);
      ctx.fillStyle = '#fff';
      for (const s of stars) {
        const a = 0.5 + 0.5 * Math.sin(t / 600 + s.tw);
        ctx.globalAlpha = Math.max(0, alt * 1.4 - 0.2) * a;
        ctx.beginPath();
        ctx.arc(s.x * W, ((s.y + scroll * 0.05) % 1) * H, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const speed = v.stage === 'flying' ? 0.04 + Math.min(0.5, (m - 1) * 0.05) : 0.01;
      scroll += speed * dt * 10;
      // The world falls away under the rocket: planets come in, the ground goes out.
      drawPlanets(ctx, W, H, alt, t);
      drawGround(ctx, W, H, alt);

      // Clouds in two depths, streaming down faster as the rocket speeds up.
      ctx.globalAlpha = Math.max(0, 0.95 - alt * 1.1);
      for (const c of clouds) {
        const y = ((c.y + scroll * (0.08 + c.s * 0.16)) % 1.3) - 0.15;
        drawCloud(ctx, ((c.x + t * 0.000004 * c.s) % 1.2) * W - W * 0.1, y * H, 74 * c.s);
      }
      ctx.globalAlpha = 1;

      // Graph frame.
      const padL = 70;
      const padB = 50;
      const gw = W - padL - 40;
      const gh = H - padB - 40;
      const tSec = ms / 1000;
      const maxT = Math.max(10, tSec * 1.18);
      const maxM = Math.max(2, m * 1.22);
      const X = (s: number) => padL + (s / maxT) * gw;
      const Y = (mm: number) => 40 + gh - ((mm - 1) / (maxM - 1)) * gh;

      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      ctx.font = '600 16px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      const stepM = niceStep(maxM - 1);
      for (let g = 1; g <= maxM; g += stepM) {
        ctx.beginPath();
        ctx.moveTo(padL, Y(g));
        ctx.lineTo(padL + gw, Y(g));
        ctx.stroke();
        ctx.fillText(`${g.toFixed(stepM < 1 ? 1 : 0)}×`, 12, Y(g) + 5);
      }

      if (v.stage === 'flying' || v.stage === 'crashed') {
        // The curve with a glowing line and a soft fill.
        const pts: Array<[number, number]> = [];
        const N = 90;
        for (let i = 0; i <= N; i++) {
          const s = (tSec * i) / N;
          pts.push([X(s), Y(Math.exp(v.growth * s))]);
        }
        const fill = ctx.createLinearGradient(0, Y(m), 0, Y(1));
        fill.addColorStop(0, `${multColor(m)}55`);
        fill.addColorStop(1, `${multColor(m)}05`);
        ctx.beginPath();
        ctx.moveTo(X(0), Y(1));
        for (const [px, py] of pts) ctx.lineTo(px, py);
        ctx.lineTo(pts[pts.length - 1][0], Y(1));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.strokeStyle = v.stage === 'crashed' ? '#ff3b3b' : multColor(m);
        ctx.lineWidth = 6;
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 22;
        ctx.stroke();
        ctx.shadowBlur = 0;

        const [tx, ty] = pts[pts.length - 1];
        const [px, py] = pts[Math.max(0, pts.length - 4)];
        const ang = Math.atan2(ty - py, tx - px);
        if (v.stage === 'flying') {
          // Flame.
          for (let i = 0; i < 4; i++)
            particles.push({
              x: tx - Math.cos(ang) * 28,
              y: ty - Math.sin(ang) * 28,
              vx: -Math.cos(ang) * (90 + Math.random() * 120) + (Math.random() - 0.5) * 60,
              vy: -Math.sin(ang) * (90 + Math.random() * 120) + (Math.random() - 0.5) * 60,
              life: 0.5 + Math.random() * 0.3,
              color: Math.random() < 0.5 ? '#ffd34d' : '#ff6a00',
              size: 4 + Math.random() * 6,
            });
          ctx.save();
          ctx.translate(tx, ty + Math.sin(t / 60) * 1.5);
          ctx.rotate(ang);
          drawRocket(ctx, 46 + Math.min(16, (m - 1) * 3), t);
          ctx.restore();
        } else if (exploded !== `${v.round}`) {
          exploded = `${v.round}`;
          for (let i = 0; i < 160; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 120 + Math.random() * 700;
            particles.push({
              x: tx,
              y: ty,
              vx: Math.cos(a) * sp,
              vy: Math.sin(a) * sp,
              life: 0.8 + Math.random() * 1.2,
              color: ['#ffffff', '#ffd34d', '#ff6a00', '#ff2e2e'][i % 4],
              size: 4 + Math.random() * 10,
            });
          }
        }
      }

      // Particles.
      particles = particles.filter((p) => (p.life -= dt) > 0);
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 160 * dt;
        ctx.globalAlpha = Math.min(1, p.life * 1.6);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * Math.max(0.2, p.life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Where to hang the parachutes (read by the DOM overlay).
      geometry.current = { X, Y, growth: v.growth };
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  const geometry = useRef<{
    X: (s: number) => number;
    Y: (m: number) => number;
    growth: number;
  } | null>(null);

  const secs =
    view.remainingMs !== null && view.stage !== 'flying'
      ? Math.max(0, Math.ceil(view.remainingMs / 1000))
      : null;
  const bettors = Object.keys(view.bets);
  const aboard = bettors.filter((id) => !view.cashed[id]).length;
  // The bravest take of this game (kept as long as the stage is up).
  const record = useRef<{ id: string; mult: number } | null>(null);
  for (const [id, c] of Object.entries(view.cashed))
    if (c.mult > (record.current?.mult ?? 1)) record.current = { id, mult: c.mult };
  const top = record.current;
  // After the bang: who held on the longest and still got out.
  const brave =
    view.stage === 'crashed'
      ? Object.entries(view.cashed).sort((a, b) => b[1].mult - a[1].mult)[0]
      : undefined;
  const g = geometry.current;

  return (
    <div
      className={styles.stage}
      ref={wrapRef}
      data-crashed={view.stage === 'crashed' ? '' : undefined}
    >
      <div className={styles.historyRow} dir="ltr">
        {view.history.map((h, i) => (
          <span key={i} className={styles.histChip} style={{ ['--hc' as string]: multColor(h) }}>
            {h.toFixed(2)}×
          </span>
        ))}
        {top && (
          <span className={styles.record} dir="rtl">
            🏅 שיא: {byId.get(top.id)?.name} {multText(top.mult)}
          </span>
        )}
        <span className={styles.roundTag}>
          סיבוב {view.round}/{view.rounds}
        </span>
      </div>

      <canvas ref={canvasRef} className={styles.canvas} />

      {/* Parachutes: players who cashed, hung on the graph at their multiplier. */}
      {g &&
        (view.stage === 'flying' || view.stage === 'crashed') &&
        Object.entries(view.cashed).map(([id, c], i) => {
          const p = byId.get(id);
          const s = Math.log(c.mult) / g.growth;
          return (
            <div
              key={id}
              className={styles.chute}
              style={{
                left: g.X(s),
                top: g.Y(c.mult),
                ['--pc' as string]: p?.color ?? '#fff',
                animationDelay: `${(i % 3) * 0.3}s`,
              }}
            >
              <span className={styles.chuteCanopy}>🪂</span>
              <span className={styles.chuteAvatar}>
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              </span>
              <span className={styles.chuteLabel}>
                <b>{p?.name}</b>
                {multText(c.mult)} · {ltr(`+${fmt(c.payout)}`)}
              </span>
            </div>
          );
        })}

      <div className={styles.center}>
        {view.stage === 'betting' && (
          <div className={styles.betBox}>
            <p className={styles.betTitle}>🚀 הימורים פתוחים{secs !== null ? ` · ${secs}` : ''}</p>
            <p className={styles.betSub}>מהמרים בטלפון, ולוקחים לפני שהרקטה מתפוצצת!</p>
          </div>
        )}
        {view.stage === 'launch' && (
          <p className={styles.countdown} key={secs}>
            {secs && secs > 0 ? secs : '🚀'}
          </p>
        )}
        {(view.stage === 'flying' || view.stage === 'crashed') && (
          <p
            className={styles.mult}
            data-crashed={view.stage === 'crashed' ? '' : undefined}
            style={{ color: view.stage === 'crashed' ? '#ff3b3b' : multColor(mult) }}
            dir="ltr"
          >
            {view.stage === 'crashed'
              ? mult >= view.maxMultiplier
                ? `MAX ${mult.toFixed(2)}×`
                : `CRASHED @ ${mult.toFixed(2)}×`
              : `${mult.toFixed(2)}×`}
          </p>
        )}
        {view.stage === 'flying' && bettors.length > 0 && (
          <p className={styles.aboard}>
            {aboard > 0 ? `🚀 ${aboard} עוד על הרקטה` : '🪂 כולם קפצו בזמן!'}
          </p>
        )}
        {brave && (
          <p className={styles.aboard}>
            🦅 הכי אמיץ/ה: {byId.get(brave[0])?.name} ב-{multText(brave[1].mult)}
          </p>
        )}
      </div>

      {view.stage === 'crashed' && <div className={styles.flash} />}

      <div className={styles.players}>
        {view.eligible.length === 0 && <span className={styles.betSub}>אין לאף אחד צ׳יפים</span>}
        {view.eligible.map((id) => {
          const p = byId.get(id);
          const bet = view.bets[id];
          const c = view.cashed[id];
          const burnt = view.stage === 'crashed' && bet && !c;
          return (
            <div
              key={id}
              className={styles.player}
              data-in={bet ? '' : undefined}
              data-cashed={c ? '' : undefined}
              data-burnt={burnt ? '' : undefined}
              style={{ ['--pc' as string]: p?.color ?? '#888' }}
            >
              <span className={styles.pAvatar}>
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                {burnt && <span className={styles.fire}>🔥</span>}
              </span>
              <span className={styles.pName}>{p?.name ?? id}</span>
              <span className={styles.pBet}>
                {c
                  ? ltr(`+${fmt(c.payout)}`)
                  : bet
                    ? `${fmt(bet)} 🪙`
                    : view.stage === 'betting'
                      ? '...'
                      : '—'}
              </span>
            </div>
          );
        })}
        {bettors.length === 0 && view.stage !== 'betting' && (
          <span className={styles.betSub}>אף אחד לא הימר בסיבוב הזה</span>
        )}
      </div>
    </div>
  );
}

function niceStep(range: number): number {
  const raw = range / 5;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
}

/** A cloud with volume: a shaded belly, a white body and a lit crown. */
function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const puffs = [
    [0, 0, 1],
    [0.95, 0.16, 0.74],
    [-0.95, 0.2, 0.7],
    [0.35, -0.48, 0.72],
    [-0.42, -0.32, 0.62],
  ];
  const layer = (dy: number, k: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [px, py, pr] of puffs) {
      ctx.moveTo(x + px * r + pr * r * k, y + py * r + dy);
      ctx.arc(x + px * r, y + py * r + dy, pr * r * k, 0, Math.PI * 2);
    }
    ctx.fill();
  };
  layer(r * 0.16, 1, '#8fa9d8');
  layer(0, 0.98, '#dfeaff');
  layer(-r * 0.14, 0.8, '#ffffff');
}

/** A planet with a ring and a moon, low on the side, once the sky turns black. */
function drawPlanets(ctx: CanvasRenderingContext2D, W: number, H: number, alt: number, t: number) {
  const a = Math.max(0, Math.min(1, (alt - 0.3) * 2.2));
  if (a <= 0) return;
  ctx.globalAlpha = a;
  const ball = (x: number, y: number, r: number, c: string[]) => {
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
    c.forEach((col, i) => g.addColorStop(i / (c.length - 1), col));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const r = H * 0.13;
  const x = W * 0.2;
  const y = H * (0.02 + 0.3 * alt) + Math.sin(t / 2600) * 5;
  const ring = (from: number, to: number) => {
    ctx.strokeStyle = 'rgba(255,214,150,0.75)';
    ctx.lineWidth = r * 0.16;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.75, r * 0.42, -0.35, from, to);
    ctx.stroke();
  };
  ring(Math.PI, Math.PI * 2);
  ball(x, y, r, ['#ffd9a0', '#e8804a', '#8a2a6a', '#2a0a3c']);
  ring(0, Math.PI);
  ball(W * 0.62, H * (-0.08 + 0.24 * alt), H * 0.05, ['#f2f6ff', '#a8b4d8', '#3a4470']);
  ctx.globalAlpha = 1;
}

/** Mountains, hills and the launch tower: closest falls fastest. */
function drawGround(ctx: CanvasRenderingContext2D, W: number, H: number, alt: number) {
  if (alt > 0.75) return;
  const ridge = (base: number, amp: number, step: number, fall: number, c0: string, c1: string) => {
    const y0 = H * base + alt * H * fall;
    const g = ctx.createLinearGradient(0, y0 - amp, 0, y0 + amp * 1.4);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, H + 10);
    for (let x = 0; x <= W + step; x += step)
      ctx.lineTo(
        x,
        y0 - amp * (0.5 + 0.5 * Math.sin(x * 0.0071 + base * 40) * Math.cos(x * 0.0173)),
      );
    ctx.lineTo(W, H + 10);
    ctx.fill();
  };
  ridge(0.74, H * 0.24, 46, 0.55, '#a9c6f0', '#6f94d0');
  ridge(0.84, H * 0.16, 38, 0.9, '#6d8fc8', '#3f62a4');
  ridge(0.94, H * 0.12, 14, 1.5, '#4fae74', '#1f6a48');
}

/** The rocket, nose toward +x, `s` long to each side: a shaded body, fins, a window. */
function drawRocket(ctx: CanvasRenderingContext2D, s: number, t: number) {
  // Flame.
  const f = 1 + 0.25 * Math.sin(t / 28);
  for (const [k, c] of [
    [1, 'rgba(255,90,20,0.75)'],
    [0.7, 'rgba(255,190,50,0.9)'],
    [0.4, '#fffbe0'],
  ] as const) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(-s * 0.78, -s * 0.24 * k);
    ctx.quadraticCurveTo(-s * (1 + 1.1 * k * f), 0, -s * 0.78, s * 0.24 * k);
    ctx.fill();
  }
  const fin = (d: number, c: string) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(-s * 0.25, d * s * 0.28);
    ctx.quadraticCurveTo(-s * 0.7, d * s * 0.42, -s * 1.02, d * s * 0.72);
    ctx.lineTo(-s * 0.76, d * s * 0.2);
    ctx.fill();
  };
  fin(-1, '#ff6a7c');
  fin(1, '#a8122e');
  const body = ctx.createLinearGradient(0, -s * 0.34, 0, s * 0.34);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.45, '#dfe6f6');
  body.addColorStop(1, '#6f7fa8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.quadraticCurveTo(s * 0.45, -s * 0.4, -s * 0.8, -s * 0.25);
  ctx.lineTo(-s * 0.8, s * 0.25);
  ctx.quadraticCurveTo(s * 0.45, s * 0.4, s, 0);
  ctx.fill();
  const nose = ctx.createLinearGradient(0, -s * 0.25, 0, s * 0.25);
  nose.addColorStop(0, '#ff8090');
  nose.addColorStop(1, '#a8122e');
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.quadraticCurveTo(s * 0.72, -s * 0.2, s * 0.5, -s * 0.255);
  ctx.quadraticCurveTo(s * 0.58, 0, s * 0.5, s * 0.255);
  ctx.quadraticCurveTo(s * 0.72, s * 0.2, s, 0);
  ctx.fill();
  ctx.fillStyle = '#c81e44';
  ctx.beginPath();
  ctx.ellipse(-s * 0.5, s * 0.05, s * 0.42, s * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  const win = ctx.createRadialGradient(s * 0.11, -s * 0.07, 1, s * 0.16, 0, s * 0.16);
  win.addColorStop(0, '#e8fbff');
  win.addColorStop(0.5, '#4ac8ff');
  win.addColorStop(1, '#0c4a8a');
  ctx.fillStyle = win;
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  ctx.arc(s * 0.16, 0, s * 0.145, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
