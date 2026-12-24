'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useHostClock } from '@/components/ui/useHostClock';
import { SKETCH_GUESS_GAP_MS, SKETCH_GUESS_MAX_CHARS } from '@/lib/economy/config';
import { cleanGuess } from '@/lib/games/sketch/words';
import { ltr } from '@/lib/ltr';
import type { PrivateSketchState, PublicPlayer, PublicSketchState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import type { PhoneRtc } from '../EveningPanel';
import { DrawPad } from './DrawPad';
import styles from './Sketch.module.css';

/**
 * Stage 18, רמז הציור on the phone. My turn: the drawing board, full screen and sideways.
 * Else: one line to type in, at the very top, so no keyboard covers it.
 */
export function SketchPhone({
  meId,
  view,
  me,
  players,
  onAction,
  rtc,
}: {
  meId: string;
  view: PublicSketchState;
  me: PrivateSketchState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
  rtc: PhoneRtc;
}) {
  const { stage, turn, drawer } = view;
  const name = players.find((p) => p.id === drawer)?.name ?? '?';
  const mine = drawer === meId;
  const myTurn = mine && stage === 'word';
  useEffect(() => {
    if (!myTurn) return;
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, [myTurn]);
  const guessing = !mine && stage === 'draw';
  useEffect(() => {
    if (guessing) vibrate(30);
  }, [guessing]);

  const place = Object.values(view.scores).filter((v) => v > (view.scores[meId] ?? 0)).length + 1;
  const score = `${view.scores[meId] ?? 0} נקודות · מקום ${place}`;

  if (stage === 'setup') {
    const at = view.order.indexOf(meId);
    return (
      <Center emoji="✏️" title="עוד רגע מתחילים">
        <p>{at === 0 ? 'את/ה מצייר/ת ראשון/ה!' : `תורך לצייר: מספר ${at + 1}`}</p>
      </Center>
    );
  }
  if (stage === 'over')
    return (
      <Center emoji="🏁" title={`מקום ${place}`}>
        <p>{view.scores[meId] ?? 0} נקודות</p>
      </Center>
    );
  if (stage === 'skip')
    return (
      <Center emoji="📵" title={`הטלפון של ${name} התנתק`}>
        <p>עוברים לציור הבא</p>
      </Center>
    );
  if (stage === 'reveal') {
    const gain = view.gains?.[meId] ?? 0;
    return (
      <Center emoji={gain > 20 ? '🎉' : '🖼️'} title={view.word ?? ''}>
        <b className={styles.gain}>{ltr(`+${gain}`)}</b>
        <p>{score}</p>
      </Center>
    );
  }
  if (mine)
    return me?.word ? (
      <DrawPad key={turn} view={view} me={me} onAction={onAction} rtc={rtc} />
    ) : (
      <Center emoji="⏳" title="רגע..." />
    );
  if (stage === 'word')
    return (
      <Center emoji="✏️" title={`${name} מתכונן/ת לצייר`}>
        <p>מסתכלים בטלוויזיה ומנחשים מהר</p>
        <p>{score}</p>
      </Center>
    );
  return <Guess key={turn} view={view} me={me} name={name} onAction={onAction} />;
}

function Guess({
  view,
  me,
  name,
  onAction,
}: {
  view: PublicSketchState;
  me: PrivateSketchState | null;
  name: string;
  onAction: (action: unknown) => void;
}) {
  const now = useHostClock(view.now, true, 200);
  const left = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  const [text, setText] = useState('');
  const [sent, setSent] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const got = !!me?.got;
  const tries = me?.tries ?? 0;
  const [almost, setAlmost] = useState(false);
  useEffect(() => {
    if (!got) return;
    triggerSuccessHaptic();
    soundManager.effect('correct');
    input.current?.blur();
  }, [got]);
  const close = !!me?.close;
  useEffect(() => {
    if (!close || got) return;
    setAlmost(true);
    vibrate([30, 40, 30]);
    const t = setTimeout(() => setAlmost(false), 2200);
    return () => clearTimeout(t);
  }, [close, tries, got]);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setWaiting(false), SKETCH_GUESS_GAP_MS + 80);
    return () => clearTimeout(t);
  }, [waiting]);
  const guess = cleanGuess(text);
  const send = () => {
    if (!guess || waiting || got) return;
    onAction({ type: 'guess', turn: view.turn, text: guess });
    setSent((s) => [guess, ...s].slice(0, 6));
    setText('');
    setWaiting(true);
    vibrate(15);
  };
  return (
    <div className={styles.guess}>
      <form
        className={styles.line}
        data-got={got ? '' : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {got ? (
          <b className={styles.right}>✔ ניחשת נכון!</b>
        ) : (
          <>
            <input
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={SKETCH_GUESS_MAX_CHARS}
              placeholder="מה מצויר שם?"
              aria-label="הניחוש שלי"
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="off"
            />
            <button
              type="submit"
              disabled={!guess || waiting}
              // The keyboard stays open for the next guess.
              onPointerDown={(e) => e.preventDefault()}
            >
              שלח
            </button>
          </>
        )}
      </form>
      <div className={styles.status}>
        <span className={styles.blanks}>
          {view.blanks.map((n, i) => (
            <span key={i}>
              {Array.from({ length: n }, (_, j) => (
                <i key={j} />
              ))}
            </span>
          ))}
        </span>
        <b data-low={left <= 10 ? '' : undefined}>{left}</b>
      </div>
      {almost && !got ? (
        <b className={styles.almost} key={tries}>
          🔥 כמעט!
        </b>
      ) : (
        <p>
          {name} מצייר/ת · ניחשו {view.got.length} מתוך {view.playerIds.length - 1}
        </p>
      )}
      {!got && (
        <ul className={styles.sent}>
          {sent.map((s, i) => (
            <li key={sent.length - i} dir="auto">
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Center({
  emoji,
  title,
  children,
}: {
  emoji: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.center}>
      <span className={styles.emoji}>{emoji}</span>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
