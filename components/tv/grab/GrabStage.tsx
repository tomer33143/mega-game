'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GrabCardBack, GrabCardFace } from '@/components/grab/GrabCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { grabCard } from '@/lib/games/grab/module';
import { PublicGrabState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './GrabStage.module.css';
import { TotemScene } from './TotemScene';

/**
 * Stage 6, "חטוף!" on the TV: an oval jungle table, the 3D stick in the middle,
 * and a station for every player around it: avatar, cards in hand, and the
 * face-up top card, big and sharp for the couch. A grab sends an energy hand in the
 * grabber's colour to the stick with a shock wave and a shake, draws a neon line
 * between the matching cards (or a giant red X), and flies the collected cards.
 */
/**
 * Seats evenly spaced along the edge of the oval (by length, not by angle, so the
 * ends of a wide oval are not crowded), the first at the bottom. In % of the table.
 */
const seatCache = new Map<number, Array<{ x: number; y: number }>>();
function seatPositions(n: number): Array<{ x: number; y: number }> {
  const hit = seatCache.get(n);
  if (hit) return hit;
  // The table box is about 16:7; measure the oval in those units.
  const rx = 43 * 16;
  const ry = 38 * 7;
  const steps = 720;
  const pts: Array<{ a: number; len: number }> = [];
  let len = 0;
  let prev = { x: 0, y: ry };
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI * 2;
    const p = { x: -rx * Math.sin(a), y: ry * Math.cos(a) };
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    pts.push({ a, len });
    prev = p;
  }
  const out = Array.from({ length: n }, (_, i) => {
    const want = (i / n) * len;
    const a = pts.find((q) => q.len >= want)?.a ?? 0;
    return { x: 50 - 43 * Math.sin(a), y: 50 + 38 * Math.cos(a) };
  });
  seatCache.set(n, out);
  return out;
}

export function GrabStage({ view, players }: { view: PublicGrabState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const hostNow = useHostClock(view.now, view.stage === 'play', 100);

  useEffect(() => {
    tableMusic.setFlavor('jungle');
    tableMusic.setMood('lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  // Seats around an ellipse, the first at the bottom.
  const n = view.seats.length;
  const pos = (i: number) => seatPositions(n)[i] ?? { x: 50, y: 50 };
  const seatIndex = new Map(view.seats.map((s, i) => [s.id, i]));

  // A flip: the slash sound.
  const drawKey = view.lastDraw ? `${view.lastDraw.by}:${view.lastDraw.at}` : '';
  useEffect(() => {
    if (drawKey) soundManager.effect('slash');
  }, [drawKey]);

  // The grab moment.
  const g = view.grab;
  const gKey = g ? `${g.by}:${g.at}` : '';
  const seen = useRef(gKey);
  const [moment, setMoment] = useState<string | null>(null);
  useEffect(() => {
    if (!gKey || gKey === seen.current) return;
    seen.current = gKey;
    soundManager.effect(g?.kind === 'wrong' ? 'buzz' : 'grab');
    setMoment(gKey);
    const t = setTimeout(() => setMoment(null), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gKey]);

  // Special cards.
  const specialKey = view.lastDraw ? grabCard(view.lastDraw.card).type : 'symbol';
  useEffect(() => {
    if (specialKey !== 'symbol' && drawKey) soundManager.effect('shimmer');
  }, [specialKey, drawKey]);

  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('jackpot');
  }, [view.stage]);

  const grabber = g ? byId.get(g.by) : null;
  const gColor = grabber?.color ?? '#7dff9a';
  const live = moment && g;
  const cardSize = n <= 5 ? 'big' : n <= 7 ? 'mid' : n <= 9 ? 'small' : 'tiny';
  const turnLeft = view.turnEndsAt ? Math.max(0, view.turnEndsAt - hostNow) : 0;

  return (
    <div className={styles.stage} data-shake={live ? '' : undefined}>
      <div className={styles.table} data-size={cardSize}>
        <div className={styles.felt} />

        <div className={styles.center}>
          <div className={styles.cssStick} />
          <TotemScene hit={gKey} hitColor={gColor} />
          {live && (
            <span key={gKey} className={styles.shock} style={{ ['--c' as string]: gColor }} />
          )}
          {live && g.kind !== 'wrong' && (
            <span
              key={`h${gKey}`}
              className={styles.hand}
              style={
                {
                  '--c': gColor,
                  '--fx': `${pos(seatIndex.get(g.by) ?? 0).x - 50}%`,
                  '--fy': `${pos(seatIndex.get(g.by) ?? 0).y - 50}%`,
                } as React.CSSProperties
              }
            >
              ✋
            </span>
          )}
          {view.middle > 0 && <span className={styles.middle}>🂠 {view.middle}</span>}
        </div>

        {/* Neon line between the matching cards. */}
        {live && g.kind === 'duel' && (
          <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none">
            {g.matched.map((m) => {
              const a = pos(seatIndex.get(g.by) ?? 0);
              const b = pos(seatIndex.get(m) ?? 0);
              return (
                <line
                  key={m}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="#ff2d55"
                  strokeWidth={0.8}
                  vectorEffect="non-scaling-stroke"
                  className={styles.line}
                />
              );
            })}
          </svg>
        )}
        {live && g.kind === 'wrong' && <div className={styles.bigX}>✖</div>}

        {view.seats.map((s, i) => {
          const p = byId.get(s.id);
          const { x, y } = pos(i);
          const isTurn = view.turn === s.id && view.stage === 'play';
          const got = live ? (g.collected[s.id] ?? 0) : 0;
          const hot = live && (g.by === s.id || g.matched.includes(s.id));
          return (
            <div
              key={s.id}
              className={styles.seat}
              style={
                { left: `${x}%`, top: `${y}%`, '--c': p?.color ?? '#888' } as React.CSSProperties
              }
              data-turn={isTurn ? '' : undefined}
              data-hot={hot ? '' : undefined}
              data-off={p?.connected ? undefined : ''}
              data-winner={view.winner === s.id ? '' : undefined}
            >
              <div className={styles.cardSlot}>
                {s.top !== null ? (
                  <div
                    key={s.top}
                    className={styles.faceUp}
                    data-fresh={view.lastDraw?.card === s.top ? '' : undefined}
                  >
                    <GrabCardFace id={s.top} />
                  </div>
                ) : (
                  <div className={styles.emptySlot} />
                )}
                {s.pile > 1 && <span className={styles.pileCount}>{s.pile}</span>}
              </div>
              <div className={styles.info}>
                <span className={styles.av}>
                  <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                </span>
                <span className={styles.name}>{p?.name ?? '?'}</span>
                <span className={styles.handCount}>
                  <span className={styles.miniBack}>
                    <GrabCardBack />
                  </span>
                  {s.hand}
                </span>
              </div>
              {isTurn && (
                <span className={styles.turnBar}>
                  <i style={{ width: `${(turnLeft / 4000) * 100}%` }} />
                </span>
              )}
              {got > 0 && (
                <span key={gKey} className={styles.got}>
                  +{got}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className={styles.banner}>
        {view.stage === 'intro' ? (
          <span>🪵 חטוף! הופכים בתור, סמל זהה: חוטפים את המקל</span>
        ) : view.stage === 'over' ? (
          <span className={styles.win}>
            🏆 {view.winner ? `${byId.get(view.winner)?.name} ניצח/ה!` : 'נגמר הזמן'}
          </span>
        ) : live ? (
          <span style={{ color: g.kind === 'wrong' ? '#ff6b88' : gColor }}>
            {g.kind === 'wrong'
              ? `✖ ${grabber?.name} חטף/ה בלי התאמה ואוסף/ת הכל`
              : g.kind === 'free'
                ? `✋ ${grabber?.name} חטף/ה ראשון/ה!`
                : `✋ ${grabber?.name} מנצח/ת בדו-קרב!`}
          </span>
        ) : view.freeUntil ? (
          <span className={styles.hot}>⬇️ חצים פנימה: כולם חוטפים!</span>
        ) : view.outAt ? (
          <span className={styles.hot}>⬆️ חצים החוצה: כולם הופכים!</span>
        ) : view.mode === 'color' ? (
          <span className={styles.hot}>🎨 חצים צבעוניים: מתאימים לפי צבע</span>
        ) : view.turn ? (
          <span>תור של {byId.get(view.turn)?.name}</span>
        ) : null}
      </div>
    </div>
  );
}
