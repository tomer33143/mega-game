'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GrabCardBack, GrabCardFace, grabMatchLabel } from '@/components/grab/GrabCard';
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
 *
 * Stage 6.5, clarity: a status line on top ("X's turn to flip", "now by colour!",
 * "everyone flips!"), a line after every grab that says why ("X was first on the
 * triangles", "wrong! no match"), two labelled counters per seat (cards in hand and
 * face-up cards: you win when both are empty), a glow on whoever is close to winning,
 * a neon ring round the table while coloured arrows are face up, and sleeping phones
 * dimmed with 📵.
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
    // The line and the explanation stay up for the whole pause (at least 2 seconds).
    const t = setTimeout(() => setMoment(null), 2700);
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
  const asleep = new Set(view.asleep ?? []);
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  // Close to winning: few cards left in both piles together (and in play).
  const left = view.seats.map((s) => s.hand + s.pile);
  const fewest = Math.min(...left.filter((x) => x > 0));
  const closeLimit = Math.max(4, Math.min(8, fewest));
  const colorMode = view.mode === 'color' && view.stage === 'play';
  const waiting = view.stage === 'play' && view.turn === null && !view.outAt && !view.freeUntil;

  // Why the last grab went the way it did (shown for the whole pause).
  const explain = (() => {
    if (!g) return '';
    const n = Object.values(g.collected).reduce((a, b) => a + b, 0);
    if (g.kind === 'wrong') return `✖ טעות! אין התאמה. ${name(g.by)} אוסף/ת ${n} קלפים גלויים`;
    if (g.kind === 'free')
      return `✋ ${name(g.by)} חטף/ה ראשון/ה בחצים פנימה, ${g.toMiddle} קלפים מתחת למקל`;
    const what = grabMatchLabel(g.card ?? null, g.rule ?? 'symbol');
    const losers = g.matched.map(name).join(' ו');
    return `✋ ${name(g.by)} הקדים/ה ${what}! ${losers} ${g.matched.length > 1 ? 'אוספים' : 'אוסף/ת'} ${n} קלפים`;
  })();

  return (
    <div className={styles.stage} data-shake={live ? '' : undefined}>
      <div className={styles.banner} data-color={colorMode ? '' : undefined}>
        {view.stage === 'intro' ? (
          <span>🪵 חטוף! הופכים בתור, סמל זהה: חוטפים את המקל</span>
        ) : view.stage === 'over' ? (
          <span className={styles.win}>
            🏆 {view.winner ? `${name(view.winner)} ניצח/ה!` : 'נגמר הזמן'}
          </span>
        ) : live ? (
          <span style={{ color: g.kind === 'wrong' ? '#ff6b88' : gColor }}>{explain}</span>
        ) : view.freeUntil ? (
          <span className={styles.hot}>⬇️ חצים פנימה: כולם חוטפים!</span>
        ) : view.outAt ? (
          <span className={styles.hot}>⬆️ כולם שולפים!</span>
        ) : waiting ? (
          <span>😴 מחכים שעוד שחקנים יחזרו...</span>
        ) : view.turn ? (
          <span>
            {colorMode && <b className={styles.colorWord}>🎨 עכשיו לפי צבע! · </b>}
            תורו/ה של <b style={{ color: byId.get(view.turn)?.color }}>{name(view.turn)}</b> לשלוף
          </span>
        ) : null}
      </div>

      <div className={styles.table} data-size={cardSize}>
        <div className={styles.felt} />
        {/* Coloured arrows face up: a ring round the table for as long as they are. */}
        <div className={styles.colorRing} data-on={colorMode ? '' : undefined} />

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
          const sleeping = asleep.has(s.id) || p?.connected === false;
          const close =
            view.stage === 'play' &&
            s.hand + s.pile > 0 &&
            s.hand + s.pile <= closeLimit &&
            s.hand + s.pile === fewest;
          return (
            <div
              key={s.id}
              className={styles.seat}
              style={
                { left: `${x}%`, top: `${y}%`, '--c': p?.color ?? '#888' } as React.CSSProperties
              }
              data-turn={isTurn ? '' : undefined}
              data-hot={hot ? '' : undefined}
              data-off={sleeping ? '' : undefined}
              data-close={close ? '' : undefined}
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
                {sleeping && (
                  <span className={styles.asleep} title="הטלפון נרדם">
                    📵
                  </span>
                )}
              </div>
              <div className={styles.info}>
                <span className={styles.av}>
                  <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                </span>
                <span className={styles.name}>{p?.name ?? '?'}</span>
              </div>
              {/* Two piles, two labelled counters: in hand (face down) and face up. */}
              <div className={styles.counters}>
                <span className={styles.counter} title="קלפים ביד (הפוכים)">
                  <span className={styles.miniBack}>
                    <GrabCardBack />
                  </span>
                  <b key={`h${s.hand}`}>{s.hand}</b>
                  <small>ביד</small>
                </span>
                <span className={styles.counter} title="קלפים גלויים">
                  <span className={styles.miniUp} />
                  <b key={`p${s.pile}`}>{s.pile}</b>
                  <small>גלויים</small>
                </span>
              </div>
              {close && <span className={styles.closeTag}>🔥 קרוב לנצח</span>}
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
    </div>
  );
}
