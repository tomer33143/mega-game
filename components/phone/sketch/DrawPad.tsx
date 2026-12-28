'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fillScreen, fsSupported, useLandscape } from '@/components/minigames/fullscreen';
import { usePhoneLink } from '@/components/minigames/usePhoneLink';
import { SketchPainter } from '@/components/sketch/painter';
import { useHostClock } from '@/components/ui/useHostClock';
import { line } from '@/lib/net/line';
import { SKETCH_RESEND_MS, SKETCH_SEND_MS, SKETCH_SEND_ROOM_MS } from '@/lib/economy/config';
import {
  applyOps,
  BOARD_H,
  BOARD_W,
  COLOURS,
  emptyBoard,
  ERASER,
  WIDTHS,
} from '@/lib/games/sketch/board';
import type { PrivateSketchState, PublicSketchState, SketchOp } from '@/lib/protocol';
import { triggerSuccessHaptic, vibrate } from '@/lib/sound';
import type { PhoneRtc } from '../EveningPanel';
import styles from './Sketch.module.css';

/** Closer points than this (of 1600) say nothing new. */
const STEP = 5;

/**
 * Stage 18: the drawer's phone, a layer over everything. The line is on this screen at
 * once; what was added leaves in a bundle every 50 ms on a direct, reliable link to the TV
 * (or every 100 ms through the room). The TV confirms every bundle: with no word from it
 * for a while the whole drawing is sent again, so what is here and what is there are the
 * same in the end.
 *
 * It never needs the phone to rotate: on an upright screen the whole layer is drawn turned a
 * quarter (`turned`), and the finger is turned back in `place`.
 */
export function DrawPad({
  view,
  me,
  onAction,
  rtc,
}: {
  view: PublicSketchState;
  me: PrivateSketchState;
  onAction: (action: unknown) => void;
  rtc: PhoneRtc;
}) {
  const { turn, stage } = view;
  const drawing = stage === 'draw';
  const now = useHostClock(view.now, true, 200);
  const left = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  const turned = !useLandscape();
  const [colour, setColour] = useState(0);
  const [width, setWidth] = useState(1);
  const [erasing, setErasing] = useState(false);
  const [key] = useState(() => Math.random().toString(36).slice(2, 10));
  const actRef = useRef(onAction);
  actRef.current = onAction;

  // --- the drawing here -----------------------------------------------------------------
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const painter = useRef<SketchPainter | null>(null);
  const board = useRef(emptyBoard(turn));
  const paint = useCallback(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    painter.current ??= new SketchPainter(g);
    painter.current.sync(board.current);
  }, []);
  useEffect(() => {
    paint();
    // The phone took the picture's memory back (it may, on a big change of the screen).
    const again = () => {
      painter.current = null;
      paint();
    };
    const c = canvas.current;
    c?.addEventListener('contextrestored', again);
    return () => c?.removeEventListener('contextrestored', again);
  }, [paint]);

  // --- to the TV ------------------------------------------------------------------------
  const out = useRef<{ ops: SketchOp[]; n: number; ack: number; ackAt: number; sentAt: number }>({
    ops: [],
    n: 0,
    ack: 0,
    ackAt: 0,
    sentAt: 0,
  });
  const heard = useCallback((n: number) => {
    const o = out.current;
    if (n > o.ack) {
      o.ack = n;
      o.ackAt = Date.now();
    }
  }, []);
  const { linkRef } = usePhoneLink({
    ...rtc,
    reliable: true,
    onHint: (m) => {
      if (m[0] === 'd' && m[1] === key && typeof m[2] === 'number') heard(m[2]);
    },
  });
  const known = me.pen?.key === key;
  useEffect(() => {
    if (known) return;
    const hello = () => actRef.current({ type: 'hello', turn, key });
    hello();
    const t = setInterval(hello, 2000);
    return () => clearInterval(t);
  }, [known, turn, key]);
  // The phone was refreshed in the middle: the TV gives back what is on the board.
  const ready = useRef(false);
  const { restore } = me;
  useEffect(() => {
    if (!known || ready.current) return;
    ready.current = true;
    if (restore?.length) {
      board.current = applyOps(emptyBoard(turn), [['r', restore]]);
      board.current = applyOps(board.current, out.current.ops);
      paint();
    }
  }, [known, restore, turn, paint]);
  const penN = known ? me.pen!.n : 0;
  useEffect(() => heard(penN), [penN, heard]);

  const flush = useCallback(() => {
    const o = out.current;
    if (!ready.current) return;
    const t = Date.now();
    const alive = linkRef.current?.alive() ?? false;
    const late = o.n > o.ack && t - Math.max(o.ackAt, o.sentAt) > SKETCH_RESEND_MS;
    if (late) o.ops = [['r', board.current.strokes]];
    else if (!o.ops.length || (!alive && !line.alive() && t - o.sentAt < SKETCH_SEND_ROOM_MS - 5))
      return;
    const { ops } = o;
    o.ops = [];
    // From the first bundle that waits for a word from the TV.
    if (o.n === o.ack) o.ackAt = t;
    o.n += 1;
    o.sentAt = t;
    if (!alive || !linkRef.current!.send(JSON.stringify(['d', turn, key, o.n, ops])))
      actRef.current({ type: 'draw', turn, key, n: o.n, ops });
  }, [linkRef, turn, key]);
  useEffect(() => {
    if (!drawing) return;
    const t = setInterval(flush, SKETCH_SEND_MS);
    return () => clearInterval(t);
  }, [drawing, flush]);
  const say = useCallback(
    (op: SketchOp) => {
      board.current = applyOps(board.current, [op]);
      const { ops } = out.current;
      const last = ops[ops.length - 1];
      if (op[0] === 'p' && last?.[0] === 'p') last.push(...op.slice(1));
      else ops.push(op);
      paint();
    },
    [paint],
  );

  // --- the finger -----------------------------------------------------------------------
  const pen = useRef<{ id: number; x: number; y: number } | null>(null);
  const place = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.round(Math.max(0, Math.min(1, v)) * max);
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    // Turned clockwise: down the screen is along the board, and right is up.
    return turned
      ? [clamp(y, BOARD_W), clamp(1 - x, BOARD_H)]
      : [clamp(x, BOARD_W), clamp(y, BOARD_H)];
  };
  const lift = useCallback(() => {
    if (!pen.current) return;
    pen.current = null;
    say(['e']);
    flush();
  }, [say, flush]);
  // A finger can vanish without a word when the screen turns or changes size.
  useEffect(() => {
    lift();
    document.addEventListener('fullscreenchange', lift);
    document.addEventListener('visibilitychange', lift);
    return () => {
      document.removeEventListener('fullscreenchange', lift);
      document.removeEventListener('visibilitychange', lift);
    };
  }, [lift, turned]);
  const down = (e: React.PointerEvent) => {
    if (!drawing) return;
    if (pen.current) {
      // A second finger is ignored. A first finger means that the old one is long gone.
      if (!e.isPrimary) return;
      lift();
    }
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      // Gone already (a very quick tap).
    }
    const [x, y] = place(e);
    pen.current = { id: e.pointerId, x, y };
    say(['s', erasing ? ERASER : colour, erasing ? Math.min(3, width + 1) : width, x, y]);
  };
  const move = (e: React.PointerEvent) => {
    const p = pen.current;
    if (!p || p.id !== e.pointerId || !drawing) return;
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const pts: number[] = [];
    for (const ev of all.length ? all : [e.nativeEvent]) {
      const [x, y] = place(ev);
      if (Math.hypot(x - p.x, y - p.y) < STEP) continue;
      p.x = x;
      p.y = y;
      pts.push(x, y);
    }
    if (pts.length) say(['p', ...pts]);
  };
  const up = (e: React.PointerEvent) => {
    if (pen.current?.id === e.pointerId) lift();
  };
  const tool = (op: SketchOp) => {
    vibrate(12);
    say(op);
    flush();
  };

  // --- the screen -----------------------------------------------------------------------
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [],
  );
  // No bounce and no pull to refresh under the finger.
  const layer = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = layer.current;
    const stop = (e: TouchEvent) => {
      if (e.cancelable && !(e.target as Element).closest('button')) e.preventDefault();
    };
    el?.addEventListener('touchmove', stop, { passive: false });
    return () => el?.removeEventListener('touchmove', stop);
  }, []);
  const start = () => {
    if (fsSupported() && window.matchMedia('(pointer: coarse)').matches) void fillScreen();
    triggerSuccessHaptic();
    onAction({ type: 'start', turn });
  };

  return createPortal(
    <div
      ref={layer}
      className={styles.pad}
      data-stage={stage}
      data-turned={turned ? '' : undefined}
    >
      <header className={styles.top}>
        <span className={styles.got}>
          ✔ {view.got.length}/{view.playerIds.length - 1}
        </span>
        <b className={styles.secret}>{me.word}</b>
        <span className={styles.left} data-low={drawing && left <= 10 ? '' : undefined}>
          {left}
        </span>
      </header>
      <div className={styles.colours}>
        {COLOURS.slice(0, ERASER).map((c, i) => (
          <button
            key={c}
            type="button"
            aria-label={`צבע ${i + 1}`}
            style={{ ['--c' as string]: c }}
            data-on={!erasing && colour === i ? '' : undefined}
            onPointerDown={() => {
              vibrate(8);
              setColour(i);
              setErasing(false);
            }}
          />
        ))}
      </div>
      <div className={styles.paper}>
        <canvas
          ref={canvas}
          width={BOARD_W}
          height={BOARD_H}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
        />
        {!drawing && (
          <div className={styles.begin}>
            <small>{turned ? '📱 מחזיקים את הטלפון לרוחב. המילה שלך:' : 'המילה שלך'}</small>
            <b>{me.word}</b>
            <button type="button" className={styles.go} onClick={start}>
              מתחילים לצייר
            </button>
            {me.canSwap && (
              <button
                type="button"
                className={styles.swap}
                onClick={() => onAction({ type: 'swap', turn })}
              >
                🔄 מילה אחרת (פעם אחת)
              </button>
            )}
          </div>
        )}
      </div>
      <div className={styles.tools}>
        <div className={styles.sizes}>
          {WIDTHS.map((w, i) => (
            <button
              key={w}
              type="button"
              aria-label={`עובי ${i + 1}`}
              data-on={width === i ? '' : undefined}
              onPointerDown={() => {
                vibrate(8);
                setWidth(i);
              }}
            >
              <i
                style={{
                  width: `${5 + i * 6}px`,
                  background: erasing ? '#fff' : COLOURS[colour],
                }}
              />
            </button>
          ))}
        </div>
        <button
          type="button"
          data-on={erasing ? '' : undefined}
          onPointerDown={() => {
            vibrate(8);
            setErasing((v) => !v);
          }}
        >
          <span>🧽</span>מחק
        </button>
        <button type="button" onPointerDown={() => tool(['u'])}>
          <span>↩️</span>ביטול
        </button>
        <button type="button" onPointerDown={() => tool(['x'])}>
          <span>🗑️</span>נקה הכל
        </button>
      </div>
    </div>,
    document.body,
  );
}
