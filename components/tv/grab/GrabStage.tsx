'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GrabCardBack, GrabCardFace, grabMatchLabel } from '@/components/grab/GrabCard';
import { PET_NAME, Statue, UnderCount } from '@/components/grab/Statue';
import { useHostClock } from '@/components/ui/useHostClock';
import { grabCard } from '@/lib/games/grab/module';
import { PublicGrabState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { layoutOutside } from '../outsideLabels';
import styles from './GrabStage.module.css';

/**
 * Stage 6, "חטוף!" on the TV: an oval table with the statue (a cat or a dog) in the
 * exact middle,
 * and a station for every player around it: avatar, cards in hand, and the
 * face-up top card, big and sharp for the couch. A grab sends an energy hand in the
 * grabber's colour to the statue with a shock wave and a shake (a giant red X when nothing
 * matched), and flies the collected cards.
 *
 * Stage 11: an arm shoots out of the grabber's station and closes on the statue; the cards
 * fly, face down, to whoever collects them (or under the statue on "חטוף!"); the cards under it are always shown
 * and counted (`Statue`).
 *
 * Stage 6.5, clarity: a status line on top ("X's turn to flip", "now by colour!",
 * "everyone flips!"), a line after every grab that says why ("X was first on the
 * triangles", "wrong! no match"), two labelled counters per seat (cards in hand and
 * face-up cards: you win when both are empty), a glow on whoever is close to winning,
 * a neon ring round the table while a "צבע!" card is face up, and sleeping phones
 * dimmed with 📵.
 */
/**
 * Seats evenly spaced along the edge of the oval (by length, not by angle, so the
 * ends of a wide oval are not crowded). An even table is turned by half a seat, so that
 * nobody sits right behind the statue; an odd one has its first seat at the bottom.
 * In % of the table.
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
    const want = ((i + (n % 2 ? 0 : 0.5)) / n) * len;
    const a = pts.find((q) => q.len >= want)?.a ?? 0;
    return { x: 50 - 43 * Math.sin(a), y: 50 + 38 * Math.cos(a) };
  });
  seatCache.set(n, out);
  return out;
}

/**
 * Stage 10: the felt's half-width and half-height (in % of the table) for each card size
 * (matches `.felt` in the CSS). Bigger stations (fewer players) get a smaller felt, so
 * every station fits outside it and never covers the statue.
 */
const FELT: Record<string, { rx: number; ry: number }> = {
  big: { rx: 24, ry: 17 },
  mid: { rx: 25, ry: 17 },
  small: { rx: 26, ry: 18 },
  tiny: { rx: 27, ry: 19 },
};

/** Where the line from the centre through a seat crosses the felt's edge (in %). */
function rimPoint(p: { x: number; y: number }, felt: { rx: number; ry: number }) {
  const dx = p.x - 50;
  const dy = p.y - 50;
  const t = 1 / Math.max(1e-6, Math.hypot(dx / felt.rx, dy / felt.ry));
  return { x: 50 + dx * t, y: 50 + dy * t };
}

type Pt = { x: number; y: number };
interface Flight {
  id: string;
  from: Pt;
  to: Pt;
  delay: number;
}
/** Where the arm closes on the statue, and where the cards under it lie (in % of the table). */
const STATUE: Pt = { x: 50, y: 41 };
const UNDER_STATUE: Pt = { x: 50, y: 52 };

export function GrabStage({ view, players }: { view: PublicGrabState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const hostNow = useHostClock(view.now, view.stage === 'play', 100);

  useEffect(() => {
    tableMusic.setFlavor('playroom');
    tableMusic.setMood('lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  // Seats around an ellipse.
  const n = view.seats.length;
  // Stage 10: every station outside the felt (measured after each render); `placed` keeps
  // where each one ended up (in %), for the neon lines and the grabbing hand.
  const tableRef = useRef<HTMLDivElement | null>(null);
  const seatEls = useRef(new Map<string, HTMLElement>());
  const [placed, setPlaced] = useState<Record<string, { x: number; y: number }>>({});
  const placedKey = useRef('');
  const [, setBoxSize] = useState('');
  const sizeKey = n <= 5 ? 'big' : n <= 7 ? 'mid' : n <= 9 ? 'small' : 'tiny';
  // Runs after every render on purpose (a station grows with its counters); `setPlaced`
  // only fires when a position really moved, so it settles.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const box = tableRef.current;
    if (!box) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    const felt = FELT[sizeKey];
    const items = view.seats
      .map((s, i) => {
        const el = seatEls.current.get(s.id);
        const rim = rimPoint(seatPositions(n)[i] ?? { x: 50, y: 50 }, felt);
        return el
          ? {
              id: s.id,
              el,
              rim: { x: (rim.x / 100) * w, y: (rim.y / 100) * h },
              w: el.offsetWidth,
              h: el.offsetHeight,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    const at = layoutOutside(items, { x: w / 2, y: h / 2 }, w, h, { gap: 10, side: 4 });
    const pct: Record<string, { x: number; y: number }> = {};
    for (const it of items) {
      const q = at[it.id];
      it.el.style.transform = `translate(${q.x}px, ${q.y}px) translate(-50%, -50%)`;
      pct[it.id] = { x: (q.x / w) * 100, y: (q.y / h) * 100 };
    }
    const key = Object.entries(pct)
      .map(([id, q]) => `${id}${q.x.toFixed(1)},${q.y.toFixed(1)}`)
      .join('|');
    if (key !== placedKey.current) {
      placedKey.current = key;
      setPlaced(pct);
    }
  });
  useEffect(() => {
    const box = tableRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxSize(`${box.clientWidth}x${box.clientHeight}`));
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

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
  // The table as it was just before the grab (whose face-up cards were where).
  const before = useRef(view);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [arm, setArm] = useState<{ x: number; y: number; len: number; angle: number } | null>(null);
  useEffect(() => {
    if (!gKey || gKey === seen.current) return;
    seen.current = gKey;
    soundManager.effect(g?.kind === 'wrong' ? 'buzz' : 'grab');
    setMoment(gKey);
    if (g) {
      const at = (id: string) => placed[id] ?? { x: 50, y: 50 };
      const prev = before.current;
      const pileOf = (id: string) => prev.seats.find((x) => x.id === id)?.pile ?? 0;
      const out: Flight[] = [];
      const add = (from: Pt, to: Pt, n: number) => {
        for (let k = 0; k < n; k++)
          out.push({ id: `${gKey}:${out.length}`, from, to, delay: 0.5 + out.length * 0.07 });
      };
      if (g.kind === 'free') add(at(g.by), UNDER_STATUE, Math.min(6, g.toMiddle));
      else if (g.kind === 'duel') {
        for (const m of g.matched) {
          const n = Math.min(6, g.collected[m] ?? 0);
          const fromMine = Math.min(n, pileOf(g.by) > 0 ? Math.ceil(n / 2) : 0);
          add(at(g.by), at(m), prev.middle > 0 ? fromMine : n);
          if (prev.middle > 0) add(UNDER_STATUE, at(m), n - fromMine);
        }
      } else {
        for (const p of prev.seats)
          if (p.pile > 0) add(at(p.id), at(g.by), Math.min(p.id === g.by ? 2 : 3, p.pile));
      }
      setFlights(out);
      const box = tableRef.current;
      if (box) {
        const w = box.clientWidth;
        const h = box.clientHeight;
        const from = at(g.by);
        const x = (from.x / 100) * w;
        const y = (from.y / 100) * h;
        const tx = (STATUE.x / 100) * w;
        const ty = (STATUE.y / 100) * h;
        setArm({ x, y, len: Math.hypot(tx - x, ty - y), angle: Math.atan2(ty - y, tx - x) });
      }
    }
    // The line and the explanation stay up for the whole pause (at least 2 seconds).
    const t = setTimeout(() => {
      setMoment(null);
      setFlights([]);
      setArm(null);
    }, 2700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gKey]);
  useEffect(() => {
    before.current = view;
  });

  // Special cards.
  const specialKey = view.lastDraw ? grabCard(view.lastDraw.card).type : 'symbol';
  useEffect(() => {
    if (specialKey !== 'symbol' && drawKey) soundManager.effect('shimmer');
  }, [specialKey, drawKey]);

  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('jackpot');
  }, [view.stage]);

  const grabber = g ? byId.get(g.by) : null;
  const gColor = grabber?.color ?? '#ff5fa8';
  const live = moment && g;
  const cardSize = sizeKey;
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
    if (g.kind === 'free') return `✋ ${name(g.by)} חטף/ה ראשון/ה, ${g.toMiddle} קלפים מתחת לפסל`;
    const what = grabMatchLabel(g.card ?? null, g.rule ?? 'symbol');
    const losers = g.matched.map(name).join(' ו');
    return `✋ ${name(g.by)} הקדים/ה ${what}! ${losers} ${g.matched.length > 1 ? 'אוספים' : 'אוסף/ת'} ${n} קלפים`;
  })();

  return (
    <div className={styles.stage} data-shake={live ? '' : undefined}>
      <div className={styles.banner} data-color={colorMode ? '' : undefined}>
        {view.stage === 'intro' ? (
          <span>
            {view.pet === 'cat' ? '🐱' : '🐶'} חטוף! הופכים בתור, סמל זהה: חוטפים את{' '}
            {PET_NAME[view.pet]}
          </span>
        ) : view.stage === 'over' ? (
          <span className={styles.win}>
            🏆 {view.winner ? `${name(view.winner)} ניצח/ה!` : 'נגמר הזמן'}
          </span>
        ) : live ? (
          <span style={{ color: g.kind === 'wrong' ? '#ff6b88' : gColor }}>{explain}</span>
        ) : view.freeUntil ? (
          <span className={styles.hot}>✋ קלף חטוף! כולם חוטפים!</span>
        ) : view.outAt ? (
          <span className={styles.hot}>🃏 קלף שלוף! כולם שולפים!</span>
        ) : waiting ? (
          <span>😴 מחכים שעוד שחקנים יחזרו...</span>
        ) : view.turn ? (
          <span>
            {colorMode && <b className={styles.colorWord}>🎨 עכשיו לפי צבע! · </b>}
            תורו/ה של <b style={{ color: inkOf(byId.get(view.turn)?.color) }}>
              {name(view.turn)}
            </b>{' '}
            לשלוף
          </span>
        ) : null}
      </div>

      <div className={styles.table} data-size={cardSize} ref={tableRef}>
        <div className={styles.felt} />
        {/* A "צבע!" card face up: a ring round the table for as long as they are. */}
        <div className={styles.colorRing} data-on={colorMode ? '' : undefined} />

        <div className={styles.center}>
          <Statue pet={view.pet} hit={gKey} color={live ? gColor : '#ff5fa8'} under={view.middle} />
          {live && (
            <span key={gKey} className={styles.shock} style={{ ['--c' as string]: gColor }} />
          )}
        </div>

        {/* On the felt in front of the statue, and above everything that is dealt or flies. */}
        <UnderCount n={view.middle} color={live ? gColor : '#ff5fa8'} className={styles.count} />

        {/* The grabber's arm shoots out of the station and closes on the statue. */}
        {live && arm && (
          <div
            key={`a${gKey}`}
            className={styles.arm}
            style={
              {
                left: arm.x,
                top: arm.y,
                width: arm.len,
                transform: `rotate(${arm.angle}rad)`,
                '--c': gColor,
                '--a': `${-arm.angle}rad`,
              } as React.CSSProperties
            }
          >
            <span className={styles.armBeam} />
            <span className={styles.armHand}>
              <span className={styles.open}>✋</span>
              <span className={styles.fist}>✊</span>
            </span>
          </div>
        )}

        {/* The collected cards fly, face down, to whoever takes them. */}
        {flights.map((f) => (
          <span
            key={f.id}
            className={styles.flyCard}
            style={
              {
                '--x1': `${f.from.x}%`,
                '--y1': `${f.from.y}%`,
                '--x2': `${f.to.x}%`,
                '--y2': `${f.to.y}%`,
                animationDelay: `${f.delay}s`,
              } as React.CSSProperties
            }
          >
            <GrabCardBack />
          </span>
        ))}
        {live && g.kind === 'wrong' && <div className={styles.bigX}>✖</div>}

        {view.seats.map((s, i) => {
          const p = byId.get(s.id);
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
              ref={(el) => {
                if (el) seatEls.current.set(s.id, el);
                else seatEls.current.delete(s.id);
              }}
              style={{ '--c': p?.color ?? '#888' } as React.CSSProperties}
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
