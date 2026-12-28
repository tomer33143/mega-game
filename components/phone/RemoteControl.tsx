'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePhoneLink } from '@/components/minigames/usePhoneLink';
import { line } from '@/lib/net/line';
import { REMOTE_SEND_MS, REMOTE_SEND_ROOM_MS } from '@/lib/economy/config';
import type { RemoteDir, RemoteOp, RtcAnswerMessage } from '@/lib/protocol';
import { vibrate } from '@/lib/sound';
import styles from './RemoteControl.module.css';

interface Props {
  onRtcOffer: (linkId: string, sdp: string) => void;
  rtcAnswer: RtcAnswerMessage | null;
  /** Through the room, when there is no direct link. */
  onSend: (ops: RemoteOp[]) => void;
}

/**
 * Only on the manager's phone: a button that opens the TV's remote over whatever the phone
 * shows. `floating`: a game or the drawing board covers the top bar, so the button floats.
 */
export function RemoteControl({ floating, ...props }: Props & { floating: boolean }) {
  const [open, setOpen] = useState(false);
  // Just made manager: say so for a moment.
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    vibrate([40, 60, 40]);
    const t = setTimeout(() => setFresh(false), 7000);
    return () => clearTimeout(t);
  }, []);
  const button = (
    <button
      type="button"
      className={styles.toggle}
      data-floating={floating ? '' : undefined}
      data-fresh={fresh ? '' : undefined}
      aria-label="שליטה מרחוק בטלוויזיה"
      onClick={() => {
        vibrate(12);
        setFresh(false);
        setOpen(true);
      }}
    >
      🎛️{fresh && <span>שליטה מרחוק</span>}
    </button>
  );
  return (
    <>
      {floating ? createPortal(button, document.body) : button}
      {open && createPortal(<Panel {...props} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const ARROWS: Array<[RemoteDir, string, string]> = [
  ['up', '▲', 'למעלה'],
  ['left', '◀', 'שמאלה'],
  ['right', '▶', 'ימינה'],
  ['down', '▼', 'למטה'],
];

function Panel({ onRtcOffer, rtcAnswer, onSend, onClose }: Props & { onClose: () => void }) {
  const [mode, setMode] = useState<'keys' | 'mouse'>('keys');
  const [label, setLabel] = useState('');
  const { linkRef, open } = usePhoneLink({
    onRtcOffer,
    rtcAnswer,
    reliable: true,
    onHint: (m) => {
      if (m[0] === 't') setLabel(String(m[1] ?? ''));
    },
  });
  const sendRef = useRef(onSend);
  sendRef.current = onSend;
  const send = useCallback(
    (ops: RemoteOp[]) => {
      const l = linkRef.current;
      if (!l?.alive() || !l.send(JSON.stringify(['r', ...ops]))) sendRef.current(ops);
    },
    [linkRef],
  );

  // The mouse: what the finger moved is collected and leaves many times a second.
  const moved = useRef({ x: 0, y: 0, at: 0 });
  const flush = useCallback(
    (now: boolean) => {
      const m = moved.current;
      const x = Math.round(m.x * 10) / 10;
      const y = Math.round(m.y * 10) / 10;
      const gap = linkRef.current?.alive() || line.alive() ? REMOTE_SEND_MS : REMOTE_SEND_ROOM_MS;
      if ((!x && !y) || (!now && Date.now() - m.at < gap - 5)) return;
      moved.current = { x: 0, y: 0, at: Date.now() };
      send([['move', x, y]]);
    },
    [linkRef, send],
  );
  useEffect(() => {
    if (mode !== 'mouse') return;
    const t = setInterval(() => flush(false), REMOTE_SEND_MS);
    return () => clearInterval(t);
  }, [mode, flush]);
  const tap = () => {
    vibrate(18);
    flush(true);
    send([['tap']]);
  };

  // A held arrow goes on by itself.
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const letGo = useCallback(() => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  }, []);
  useEffect(() => letGo, [letGo]);
  const go = (dir: RemoteDir) => {
    letGo();
    const step = (wait: number) => {
      vibrate(10);
      send([['go', dir]]);
      hold.current = setTimeout(() => step(190), wait);
    };
    step(420);
  };
  const act = (op: RemoteOp) => {
    vibrate(18);
    send([op]);
  };

  return (
    <div className={styles.panel} role="dialog" aria-label="שליטה מרחוק בטלוויזיה">
      <header className={styles.head}>
        <b>🎛️ שליטה בטלוויזיה</b>
        <span className={styles.net}>{open ? '⚡' : '🐢'}</span>
        <button type="button" onClick={onClose} aria-label="סגירה">
          ✕
        </button>
      </header>
      <div className={styles.side}>
        <div className={styles.tabs} role="tablist">
          {(
            [
              ['keys', '✥ חיצים'],
              ['mouse', '🖱️ עכבר'],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              data-on={mode === id ? '' : undefined}
              onClick={() => setMode(id)}
            >
              {text}
            </button>
          ))}
        </div>
        <p className={styles.label}>
          {label ? (
            <>
              מסומן: <b>{label}</b>
            </>
          ) : mode === 'keys' ? (
            'חיצים כדי לסמן כפתור, ו"לחיצה" כדי ללחוץ'
          ) : (
            'גוררים להזיז, נוגעים קצר כדי ללחוץ'
          )}
        </p>
        <div className={styles.extra}>
          <button type="button" onClick={() => act(['back'])}>
            ↩ חזרה
          </button>
          <button type="button" onClick={() => act(['pause'])}>
            ⏯ עצור / המשך
          </button>
        </div>
      </div>
      {mode === 'keys' ? (
        <div className={styles.keys}>
          {ARROWS.map(([dir, sign, text]) => (
            <button
              key={dir}
              type="button"
              data-dir={dir}
              aria-label={text}
              onPointerDown={() => go(dir)}
              onPointerUp={letGo}
              onPointerLeave={letGo}
              onPointerCancel={letGo}
              onContextMenu={(e) => e.preventDefault()}
            >
              {sign}
            </button>
          ))}
          <button type="button" className={styles.ok} onClick={() => act(['ok'])}>
            לחיצה
          </button>
        </div>
      ) : (
        <div className={styles.mouse}>
          <TouchPad
            onMove={(x, y) => {
              moved.current.x += x;
              moved.current.y += y;
            }}
            onTap={tap}
          />
          <button type="button" className={styles.click} onClick={tap}>
            לחיצה
          </button>
        </div>
      )}
    </div>
  );
}

/** A laptop's touch pad: slow is exact, fast goes far, and a short touch is a click. */
function TouchPad({
  onMove,
  onTap,
}: {
  onMove: (x: number, y: number) => void;
  onTap: () => void;
}) {
  const f = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    t0: number;
    far: number;
  } | null>(null);
  const end = (e: React.PointerEvent, click: boolean) => {
    const p = f.current;
    if (!p || p.id !== e.pointerId) return;
    f.current = null;
    if (click && p.far < 9 && e.timeStamp - p.t0 < 280) onTap();
  };
  return (
    <div
      className={styles.pad}
      onPointerDown={(e) => {
        if (f.current) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Gone already.
        }
        const t = e.timeStamp;
        f.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: t, t0: t, far: 0 };
      }}
      onPointerMove={(e) => {
        const p = f.current;
        if (!p || p.id !== e.pointerId) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        const d = Math.hypot(dx, dy);
        const speed = d / Math.max(4, e.timeStamp - p.at);
        p.x = e.clientX;
        p.y = e.clientY;
        p.at = e.timeStamp;
        p.far += d;
        // A finger that only touches trembles a little: the pointer stays for the click.
        if (p.far < 9) return;
        const gain = Math.min(5, 1.3 + speed * 2.2);
        onMove(dx * gain, dy * gain);
      }}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
    >
      🖱️
    </div>
  );
}
