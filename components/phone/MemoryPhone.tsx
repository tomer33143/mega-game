'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameIcon } from '@/components/games/GameIcon';
import { useHostClock } from '@/components/ui/useHostClock';
import {
  MEMORY_REPEAT_DELAY_MS,
  MEMORY_REPEAT_MS,
  MEMORY_TURN_SECONDS,
} from '@/lib/economy/config';
import { stepCursor, type Arrow } from '@/lib/games/memory/board';
import type { PublicMemoryState, PublicPlayer } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './MemoryPhone.module.css';

/**
 * Stage 17, "זיכרון" on the phone: four arrows and one big button. The little map says
 * where the cursor is and which places are empty, and nothing else: the phone does not
 * know what is on a card, not even on an open one. The eyes stay on the TV.
 *
 * The cursor moves here first and the TV follows (`sent`), so a slow network never makes
 * the arrows feel heavy.
 */
const KEYS: Array<{ a: Arrow; d: string; name: string }> = [
  { a: 'up', d: 'M12 5 L20 17 H4 Z', name: 'למעלה' },
  { a: 'left', d: 'M5 12 L17 4 V20 Z', name: 'שמאלה' },
  { a: 'right', d: 'M19 12 L7 4 V20 Z', name: 'ימינה' },
  { a: 'down', d: 'M12 19 L4 7 H20 Z', name: 'למטה' },
];

export function MemoryPhone({
  meId,
  view,
  players,
  onAction,
}: {
  meId: string;
  view: PublicMemoryState;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const mine = view.turn === meId;
  const canPick = mine && view.stage === 'turn' && !view.auto && view.open.length < 2;
  const canMove = mine && (view.stage === 'turn' || (view.stage === 'show' && !!view.last?.match));
  const who = view.turn ? byId.get(view.turn) : undefined;
  const now = useHostClock(view.now, mine && view.stage === 'turn', 200);

  const [cursor, setCursor] = useState(view.cursor);
  const at = useRef(view.cursor);
  const movedAt = useRef(0);
  const put = (to: number) => {
    at.current = to;
    setCursor(to);
  };
  // Not my turn, or I have been still for a while: the TV's cursor is the truth.
  useEffect(() => {
    if (!mine || Date.now() - movedAt.current > 1200) put(view.cursor);
  }, [mine, view.cursor, view.step]);

  useEffect(() => {
    if (!mine) return;
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
  }, [mine]);
  const lastKey = view.last ? view.step : 0;
  useEffect(() => {
    if (!lastKey || view.last?.by !== meId) return;
    vibrate(view.last.match ? [40, 40, 90] : 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey]);

  // --- the arrows: a tap is one step, a held one runs ------------------------------------------
  const live = useRef({ canMove, size: view.size, onAction });
  live.current = { canMove, size: view.size, onAction };
  const move = useCallback((a: Arrow) => {
    const l = live.current;
    if (!l.canMove) return;
    const to = stepCursor(l.size, at.current, a);
    if (to === at.current) return;
    movedAt.current = Date.now();
    at.current = to;
    setCursor(to);
    vibrate(6);
    l.onAction({ type: 'move', to });
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const release = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => {
    // A finger that left the screen in any way lets the arrow go.
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      release();
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, [release]);
  const press = (e: React.PointerEvent, a: Arrow) => {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    release();
    move(a);
    const again = () => {
      move(a);
      timer.current = setTimeout(again, MEMORY_REPEAT_MS);
    };
    timer.current = setTimeout(again, MEMORY_REPEAT_DELAY_MS);
  };

  const [no, setNo] = useState(0);
  const pickedAt = useRef({ step: -1, at: 0 });
  const pick = () => {
    if (!canPick) return;
    const cell = at.current;
    const waiting = pickedAt.current.step === view.step && Date.now() - pickedAt.current.at < 700;
    if (waiting) return;
    if (view.owners[cell] || view.open.includes(cell)) {
      setNo((n) => n + 1);
      vibrate([20, 30, 20]);
      return;
    }
    pickedAt.current = { step: view.step, at: Date.now() };
    movedAt.current = Date.now();
    vibrate(25);
    soundManager.effect('card');
    onAction({ type: 'pick', cell });
  };

  if (view.stage === 'setup' || view.stage === 'intro')
    return (
      <div className={styles.note}>
        <h2>
          <GameIcon id="memory" size="1.6em" /> זיכרון
        </h2>
        <p>
          {view.stage === 'setup'
            ? 'בוחרים בטלוויזיה כמה גדול הלוח...'
            : 'הקלפים מחולקים. מסתכלים בטלוויזיה!'}
        </p>
        <p className={styles.small}>
          בתורך: חיצים להזיז את הסמן, וכפתור אחד להפוך קלף. זוג? לוקחים ומשחקים שוב.
        </p>
      </div>
    );

  const myPairs = view.pairs[meId];
  if (view.stage === 'over') {
    const best = Math.max(...Object.values(view.pairs));
    return (
      <div className={styles.note}>
        <h2>{myPairs === best ? '🏆 ניצחת!' : '🏁 נגמר!'}</h2>
        <p>{myPairs === undefined ? 'נגמרו הזוגות' : `אספת ${myPairs} זוגות`}</p>
      </div>
    );
  }

  const left = view.turnEndsAt ? Math.max(0, view.turnEndsAt - now) : 0;
  const color = who?.color ?? '#fff';
  const row = [...view.playerIds].sort((a, b) => view.pairs[b] - view.pairs[a]);
  return (
    <div
      className={styles.root}
      data-mine={mine ? '' : undefined}
      style={{ ['--c' as string]: color }}
    >
      <div className={styles.top}>
        <p className={styles.head}>
          {mine ? (
            view.last ? (
              view.last.match ? (
                <b>זוג! עוד תור 🎉</b>
              ) : (
                <b>לא זוג...</b>
              )
            ) : view.auto ? (
              <b>נגמר הזמן</b>
            ) : (
              <b>{view.open.length ? 'ועכשיו השני' : 'תורך! קלף ראשון'}</b>
            )
          ) : (
            <span>
              תור <b dir="auto">{who?.name}</b>
            </span>
          )}
        </p>
        <div
          className={styles.map}
          dir="ltr"
          style={{ ['--n' as string]: view.size }}
          key={`no${no}`}
          data-no={no ? '' : undefined}
        >
          {view.owners.map((o, i) => (
            <i
              key={i}
              data-hole={i === view.hole ? '' : undefined}
              data-empty={o ? '' : undefined}
              data-open={view.open.includes(i) ? '' : undefined}
              data-at={i === cursor ? '' : undefined}
            />
          ))}
        </div>
        {mine && (
          <div className={styles.timer} data-low={left < 6000 && !view.last ? '' : undefined}>
            <i style={{ transform: `scaleX(${left / (MEMORY_TURN_SECONDS * 1000)})` }} />
          </div>
        )}
      </div>
      {mine ? (
        <div className={styles.controls}>
          <div className={styles.pad} dir="ltr">
            {KEYS.map((k) => (
              <button
                key={k.a}
                type="button"
                data-a={k.a}
                aria-label={k.name}
                disabled={!canMove}
                onPointerDown={(e) => press(e, k.a)}
                onPointerUp={release}
                onPointerCancel={release}
                onLostPointerCapture={release}
                onContextMenu={(e) => e.preventDefault()}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d={k.d} fill="currentColor" />
                </svg>
              </button>
            ))}
          </div>
          <button type="button" className={styles.pick} disabled={!canPick} onClick={pick}>
            הופכים!
          </button>
        </div>
      ) : (
        <ul className={styles.scores} data-many={row.length > 6 ? '' : undefined}>
          {row.map((id) => (
            <li
              key={id}
              style={{ ['--p' as string]: byId.get(id)?.color }}
              data-me={id === meId ? '' : undefined}
            >
              <span dir="auto">{byId.get(id)?.name}</span>
              <b>{view.pairs[id]}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
