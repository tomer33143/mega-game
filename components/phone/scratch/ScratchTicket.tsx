'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CARD_LOOK } from '@/components/scratch/CardArt';
import { FRUIT_FACES, TileFace } from '@/components/scratch/TileFace';
import {
  cardOf,
  digsLeft,
  FRUITS,
  LEDGES,
  LUCKY_NUMBERS,
  LUCKY_OWN,
  PALACE_DOORS,
  type Ticket,
} from '@/lib/games/scratch/cards';
import type { PrivateScratchTicket } from '@/lib/protocol/scratch';
import { soundManager, vibrate } from '@/lib/sound';
import { fmt, type SendAction } from '../house/HouseBet';
import styles from './ScratchTicket.module.css';

/** The foil is a grid of cells; when this many were rubbed, the rest falls off by itself. */
const CELLS = 6;
const CLEAN = 0.52;
/** The width of a finger on the glass. */
const BRUSH_PX = 38;

interface Foil {
  canvas: HTMLCanvasElement;
  cells: Set<number>;
}

function paint(canvas: HTMLCanvasElement, colour: string) {
  const w = Math.max(40, Math.round(canvas.clientWidth * 1.6));
  const h = Math.max(40, Math.round(canvas.clientHeight * 1.6));
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return;
  const shade = g.createLinearGradient(0, 0, w, h);
  shade.addColorStop(0, colour);
  shade.addColorStop(0.45, '#ffffff');
  shade.addColorStop(0.55, colour);
  shade.addColorStop(1, '#a29cbc');
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(60, 40, 110, 0.22)';
  const step = 26;
  for (let y = step / 2; y < h; y += step)
    for (let x = step / 2 + ((y / step) % 2 >= 1 ? step / 2 : 0); x < w; x += step) {
      g.beginPath();
      g.moveTo(x, y - 6);
      g.quadraticCurveTo(x, y, x + 6, y);
      g.quadraticCurveTo(x, y, x, y + 6);
      g.quadraticCurveTo(x, y, x - 6, y);
      g.quadraticCurveTo(x, y, x, y - 6);
      g.fill();
    }
}

/**
 * A card in the hand. The finger rubs the foil off, across as many places as it passes; in
 * the cards where one chooses, touching a place is the choice, and only it is rubbed.
 */
export function ScratchTicket({
  ticket,
  onAction,
}: {
  ticket: PrivateScratchTicket;
  onAction: SendAction;
}) {
  const card = cardOf(ticket.card);
  const { no, tiles, picked, opened, prize } = ticket;
  const over = prize !== null;
  const foils = useRef(new Map<number, Foil>());
  const [clean, setClean] = useState<ReadonlySet<number>>(() => new Set(opened));
  const [touched, setTouched] = useState<number | null>(null);
  const sent = useRef(new Set<number>());
  const finger = useRef<{ x: number; y: number; only: number | null } | null>(null);
  const buzz = useRef(0);

  // What the finger did, and the TV has not heard yet.
  useEffect(() => {
    if (over) return;
    clean.forEach((i) => {
      if (opened.includes(i) || sent.current.has(i)) return;
      if (card.choice && !picked.includes(i)) return;
      sent.current.add(i);
      onAction({ type: 'open', no, i }, (r) => {
        if (!r.ok) sent.current.delete(i);
      });
    });
  }, [clean, picked, opened, over, card, no, onAction]);
  useEffect(() => {
    if (touched !== null && picked.includes(touched)) setTouched(null);
  }, [picked, touched]);

  const canPick = (i: number) =>
    !over && touched === null && !!card.canPick?.(ticket as unknown as Ticket, i);

  const wipe = useCallback((i: number) => {
    setClean((s) => (s.has(i) ? s : new Set(s).add(i)));
    soundManager.effect('pop');
    vibrate(18);
  }, []);

  /** One stroke of the finger, on every foil it passed over. */
  const rub = (x: number, y: number) => {
    const f = finger.current;
    if (!f) return;
    foils.current.forEach(({ canvas, cells }, i) => {
      if (f.only !== null && f.only !== i) return;
      if (clean.has(i) || opened.includes(i)) return;
      const r = canvas.getBoundingClientRect();
      const near = BRUSH_PX / 2;
      if (
        Math.max(x, f.x) < r.left - near ||
        Math.min(x, f.x) > r.right + near ||
        Math.max(y, f.y) < r.top - near ||
        Math.min(y, f.y) > r.bottom + near
      )
        return;
      const g = canvas.getContext('2d');
      if (!g || !r.width) return;
      const k = canvas.width / r.width;
      const [x0, y0, x1, y1] = [
        (f.x - r.left) * k,
        (f.y - r.top) * k,
        (x - r.left) * k,
        (y - r.top) * k,
      ];
      const brush = Math.max(BRUSH_PX * k, canvas.width * 0.32);
      g.globalCompositeOperation = 'destination-out';
      g.lineWidth = brush;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1 + 0.01, y1);
      g.stroke();
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(len / (canvas.width / CELLS / 2)));
      for (let s = 0; s <= steps; s++) {
        const px = x0 + ((x1 - x0) * s) / steps;
        const py = y0 + ((y1 - y0) * s) / steps;
        for (let c = 0; c < CELLS * CELLS; c++) {
          const cx = (((c % CELLS) + 0.5) * canvas.width) / CELLS;
          const cy = ((Math.floor(c / CELLS) + 0.5) * canvas.height) / CELLS;
          if (Math.hypot(cx - px, cy - py) <= brush / 2) cells.add(c);
        }
      }
      if (cells.size >= CELLS * CELLS * CLEAN) wipe(i);
      else if (Date.now() - buzz.current > 70) {
        buzz.current = Date.now();
        vibrate(4);
      }
    });
    finger.current = { ...f, x, y };
  };

  const down = (e: React.PointerEvent) => {
    if (over) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    let only: number | null = null;
    if (card.choice) {
      foils.current.forEach(({ canvas }, i) => {
        const r = canvas.getBoundingClientRect();
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        )
          only = i;
      });
      if (only === null) return;
      if (!picked.includes(only) && touched !== only) {
        if (!canPick(only)) return;
        const i = only;
        setTouched(i);
        onAction({ type: 'pick', no, i }, (r) => {
          if (!r.ok) setTouched(null);
        });
      }
    }
    finger.current = { x: e.clientX, y: e.clientY, only };
    rub(e.clientX, e.clientY);
  };

  const cell = (i: number, label?: React.ReactNode) => {
    const x = tiles[i];
    const gone = clean.has(i) || opened.includes(i) || over;
    const missed = over && card.choice && !picked.includes(i);
    return (
      <div
        key={i}
        className={styles.tile}
        data-can={canPick(i) ? '' : undefined}
        data-off={
          card.choice && !over && !gone && !canPick(i) && touched !== i && !picked.includes(i)
            ? ''
            : undefined
        }
        data-missed={missed ? '' : undefined}
        data-win={over && !missed && wins(ticket, i) ? '' : undefined}
      >
        {x ? <TileFace tile={x} i={i} /> : <span className={styles.wait}>…</span>}
        <FoilCanvas
          colour={CARD_LOOK[ticket.card].foil}
          gone={gone}
          reset={touched === i || picked.includes(i)}
          onCanvas={(canvas) => {
            if (canvas) foils.current.set(i, { canvas, cells: new Set() });
            else foils.current.delete(i);
          }}
        />
        {label && !gone && <b className={styles.label}>{label}</b>}
      </div>
    );
  };

  return (
    <div
      className={styles.ticket}
      data-card={ticket.card}
      data-over={over ? '' : undefined}
      style={{
        ['--a' as string]: CARD_LOOK[ticket.card].a,
        ['--b' as string]: CARD_LOOK[ticket.card].b,
      }}
      onPointerDown={down}
      onPointerMove={(e) => {
        const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
        if (all.length) all.forEach((p) => rub(p.clientX, p.clientY));
        else rub(e.clientX, e.clientY);
      }}
      onPointerUp={() => (finger.current = null)}
      onPointerCancel={() => (finger.current = null)}
    >
      <Board ticket={ticket} cell={cell} />
    </div>
  );
}

function FoilCanvas({
  colour,
  gone,
  reset,
  onCanvas,
}: {
  colour: string;
  gone: boolean;
  /** Taken back: the choice was refused, so the foil grows again. */
  reset: boolean;
  onCanvas: (c: HTMLCanvasElement | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const was = useRef(reset);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    paint(c, colour);
    onCanvas(c);
    return () => onCanvas(null);
    // Once: a repaint would put rubbed foil back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (was.current && !reset && !gone && ref.current) {
      paint(ref.current, colour);
      onCanvas(ref.current);
    }
    was.current = reset;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reset]);
  return <canvas ref={ref} data-gone={gone ? '' : undefined} aria-hidden />;
}

/** Was this place part of the win? */
function wins(t: PrivateScratchTicket, i: number): boolean {
  const x = t.tiles[i];
  if (!x) return false;
  switch (t.card) {
    case 'fruit':
      return t.tiles.filter((y) => y?.v === x.v).length >= 3;
    case 'dice': {
      const row = Math.floor(i / 2) * 2;
      return i === row && x.v > (t.tiles[row + 1]?.v ?? 9);
    }
    case 'lucky':
      return (
        (x.k === 'number' && t.tiles.some((y) => y?.k === 'lucky' && y.v === x.v)) ||
        (x.k === 'lucky' && t.tiles.some((y) => y?.k === 'number' && y.v === x.v))
      );
    default:
      return x.v > 0 && x.k !== 'mult';
  }
}

const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);

/** Every card has its own board. */
function Board({
  ticket: t,
  cell,
}: {
  ticket: PrivateScratchTicket;
  cell: (i: number, label?: React.ReactNode) => React.ReactNode;
}) {
  switch (t.card) {
    case 'fruit':
      return (
        <>
          <p>3 פירות זהים מנצחים</p>
          <div className={styles.grid} data-cols="3">
            {range(9).map((i) => cell(i))}
          </div>
          <ul className={styles.legend}>
            {FRUITS.map((n, f) => (
              <li key={n}>
                {FRUIT_FACES[f]} <b>{n}</b>
              </li>
            ))}
          </ul>
        </>
      );
    case 'dice':
      return (
        <>
          <p>הקובייה הצהובה שלך. גבוהה מהאדומה? הפרס שלך</p>
          <div className={styles.duels}>
            {range(4).map((r) => {
              const [a, b] = [t.tiles[r * 2], t.tiles[r * 2 + 1]];
              const seen = t.opened.includes(r * 2) && t.opened.includes(r * 2 + 1) && a && b;
              return (
                <div key={r} data-state={seen ? (a.v > b.v ? 'won' : 'lost') : undefined}>
                  {cell(r * 2)}
                  <i>מול</i>
                  {cell(r * 2 + 1)}
                  <b>{fmt(t.print[r])}</b>
                </div>
              );
            })}
          </div>
        </>
      );
    case 'island': {
      const left = t.prize === null ? digsLeft(t) : 0;
      return (
        <>
          <p>
            {t.prize !== null
              ? 'וזה מה שהיה על האי'
              : left > 0
                ? left === 1
                  ? 'איפה לחפור? נשארה חפירה אחת'
                  : `איפה לחפור? נשארו ${left} חפירות`
                : 'החפירה האחרונה!'}
          </p>
          <div className={styles.grid} data-cols="4">
            {range(16).map((i) => cell(i))}
          </div>
        </>
      );
    }
    case 'climb':
      return (
        <>
          <p>
            {t.prize !== null
              ? t.prize
                ? 'ירדת בזמן!'
                : 'המפולת לקחה הכול'
              : t.opened.length
                ? 'לקחת, או לגרד את המדף הבא?'
                : 'מגרדים את המדף הראשון'}
          </p>
          <div className={styles.climb}>
            {range(LEDGES.length).map((i) => cell(i, fmt(LEDGES[i])))}
          </div>
        </>
      );
    case 'lucky':
      return (
        <>
          <p>מספרי המזל</p>
          <div className={styles.lucky}>
            <div data-part="lucky">{range(LUCKY_NUMBERS).map((i) => cell(i))}</div>
            <small>המספרים שלך</small>
            <div data-part="own">{range(LUCKY_OWN, LUCKY_NUMBERS).map((i) => cell(i))}</div>
            <div data-part="mult">
              <span>ומכפיל:</span>
              {cell(LUCKY_NUMBERS + LUCKY_OWN)}
            </div>
          </div>
        </>
      );
    case 'palace':
      return (
        <>
          <p>
            {t.prize !== null
              ? 'וזה מה שהסתירו הדלתות'
              : [`קומה ראשונה: איזו דלת?`, 'קומה שנייה: איזו דלת?', 'למעלה: הדלת של המכפיל'][
                  Math.min(2, t.opened.length)
                ]}
          </p>
          <div className={styles.grid} data-cols="3">
            {[2, 1, 0].flatMap((f) => range(PALACE_DOORS, f * PALACE_DOORS).map((i) => cell(i)))}
          </div>
        </>
      );
  }
}
