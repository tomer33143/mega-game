'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useRef, useState } from 'react';
import { PrivateTriviaState, PublicTriviaState, TriviaAnswerValue } from '@/lib/protocol';
import { triggerSuccessHaptic, vibrate } from '@/lib/sound';
import {
  fmtNum,
  LEVEL_COLORS,
  LEVEL_NAMES,
  MC_STYLES,
  TF_STYLES,
} from '@/components/trivia/answerStyle';
import { TRIVIA_CATEGORIES, TriviaCategoryId } from '@/lib/games/trivia/categories';
import { TriviaMedia } from '@/components/trivia/TriviaMedia';
import styles from './TriviaPhone.module.css';

/** An answer as text (locked screen and the reveal). */
function answerText(q: NonNullable<PublicTriviaState['question']>, v: TriviaAnswerValue): string {
  if (q.type === 'mc') return q.options?.[v as number] ?? '';
  if (q.type === 'tf') return TF_STYLES[String(v) as 'true' | 'false'].label;
  if (q.type === 'order')
    return (v as number[]).map((i, k) => `${k + 1}. ${q.items?.[i] ?? ''}`).join('  ');
  return `${fmtNum(v as number)} ${q.unit ?? ''}`.trim();
}

/** Seconds left of a stage, counted on the phone's own clock from the last update. */
function useSecondsLeft(remainingMs: number | null, key: string): number | null {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setDeadline(remainingMs === null ? null : Date.now() + remainingMs);
    // Only re-anchor when the stage changes, not on every broadcast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

/**
 * Trivia on the phone (stage 4): four coloured answer buttons (same colours
 * and shapes as the TV), two huge true/false buttons, or a number slider with
 * ±1 buttons. After answering: a "locked" screen; on the reveal: the result.
 */
export function TriviaPhone({
  view,
  me,
  meId,
  onAction,
}: {
  view: PublicTriviaState;
  me: PrivateTriviaState | null;
  meId: string;
  onAction: (action: unknown) => void;
}) {
  const stageKey = `${view.index}:${view.stage}`;
  const secondsLeft = useSecondsLeft(view.remainingMs, stageKey);
  const q = view.question;
  const [sent, setSent] = useState<{ index: number; value: TriviaAnswerValue } | null>(null);
  const myAnswer =
    me && me.index === view.index && me.answer !== null
      ? me.answer
      : sent?.index === view.index
        ? sent.value
        : null;
  const color = LEVEL_COLORS[view.level];
  const cat = TRIVIA_CATEGORIES[(view.category ?? 'general') as TriviaCategoryId];
  const qCat =
    view.category === 'mix' && q ? TRIVIA_CATEGORIES[q.category as TriviaCategoryId] : null;
  const myScore = view.scores[meId] ?? me?.score ?? 0;
  /** Points missing to the place above. */
  const above = Object.values(view.scores).filter((v) => v > (view.scores[meId] ?? 0));
  const ahead = above.length ? Math.min(...above) - (view.scores[meId] ?? 0) : 0;
  const place = Object.values(view.scores).filter((v) => v > (view.scores[meId] ?? 0)).length + 1;

  // Reveal feedback: a happy buzz when right, a short one when not.
  const buzzed = useRef<string>('');
  useEffect(() => {
    if (view.stage !== 'reveal' || !me || me.index !== view.index) return;
    if (buzzed.current === stageKey) return;
    buzzed.current = stageKey;
    if (me.points && me.points > 0) triggerSuccessHaptic();
    else vibrate(60);
  }, [view.stage, view.index, me, stageKey]);

  const answer = (value: TriviaAnswerValue) => {
    if (myAnswer !== null || view.stage !== 'question') return;
    setSent({ index: view.index, value });
    triggerSuccessHaptic();
    onAction({ type: 'answer', index: view.index, value });
  };

  const header = (
    <div className={styles.head} style={{ ['--lvl' as string]: color }}>
      <span>
        {cat?.emoji} שאלה {view.index + 1}/{view.total} · רמה {LEVEL_NAMES[view.level]}
      </span>
      <span className={styles.score}>⭐ {fmtNum(myScore)}</span>
      {view.stage === 'question' && secondsLeft !== null && (
        <span className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
          ⏱ {secondsLeft}
        </span>
      )}
    </div>
  );

  if (view.stage === 'level') {
    return (
      <div className={styles.root} style={{ ['--lvl' as string]: color }}>
        <div className={styles.center}>
          <p className={styles.levelTitle}>רמה {LEVEL_NAMES[view.level]}</p>
          <p className={styles.sub}>
            שאלה {view.index + 1} מתוך {view.total}. הביטו בטלוויזיה!
          </p>
        </div>
      </div>
    );
  }

  if (view.stage === 'final') {
    return (
      <div className={styles.root}>
        <div className={styles.center}>
          <p className={styles.big}>🏁 סיימנו!</p>
          <p className={styles.sub}>
            {fmtNum(myScore)} נקודות · מקום {place}. הפרס מתחלק עוד רגע
          </p>
        </div>
      </div>
    );
  }

  if (!q) return null;

  if (view.stage === 'reveal' || view.stage === 'board') {
    const pts = me?.points ?? 0;
    const correct = view.reveal?.correct;
    return (
      <div className={styles.root}>
        {header}
        <div className={styles.center}>
          {myAnswer === null ? (
            <p className={styles.big}>⌛ לא הספקת</p>
          ) : pts > 0 && me?.correct ? (
            <p className={styles.big} data-good="">
              {(q.type === 'slider' || q.type === 'order') &&
              JSON.stringify(myAnswer) !== JSON.stringify(correct)
                ? 'קרוב!'
                : 'צדקת!'}{' '}
              {ltr(`+${fmtNum(pts)}`)}
            </p>
          ) : pts > 0 ? (
            <p className={styles.big} data-good="">
              קרוב! {ltr(`+${fmtNum(pts)}`)}
            </p>
          ) : (
            <p className={styles.big} data-bad="">
              כמעט...
            </p>
          )}
          {correct !== undefined && (
            <p className={styles.sub}>
              התשובה: <strong>{answerText(q, correct)}</strong>
            </p>
          )}
          <p className={styles.sub}>
            יש לך {fmtNum(myScore)} נקודות · {place === 1 ? '👑 מקום ראשון' : `מקום ${place}`}
          </p>
          {ahead > 0 && (
            <p className={styles.sub}>עוד {fmtNum(ahead)} נקודות ועוקפים את המקום שמעליך</p>
          )}
          <FeedbackRow key={view.index} index={view.index} onAction={onAction} />
        </div>
      </div>
    );
  }

  // --- question -------------------------------------------------------------------
  if (myAnswer !== null) {
    return (
      <div className={styles.root}>
        {header}
        <div className={styles.center}>
          <p className={styles.lock}>🔒</p>
          <p className={styles.big}>נעול!</p>
          <p className={styles.sub}>
            בחרת:{' '}
            <strong>
              {q.type === 'mc' ? (
                <span style={{ color: MC_STYLES[myAnswer as number].color }}>
                  {MC_STYLES[myAnswer as number].shape} {q.options?.[myAnswer as number]}
                </span>
              ) : (
                answerText(q, myAnswer)
              )}
            </strong>
          </p>
          <p className={styles.sub}>מחכים לשאר...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root} data-type={q.type}>
      {header}
      {qCat && (
        <p className={styles.qCat} style={{ ['--cat' as string]: qCat.color }}>
          {qCat.emoji} {qCat.name}
        </p>
      )}
      <p className={styles.question}>{q.text}</p>
      {q.media && (
        <div className={styles.media}>
          <TriviaMedia media={q.media} revealed={false} color={(qCat ?? cat).color} />
        </div>
      )}
      {q.type === 'mc' && q.options && (
        <div className={styles.mcGrid}>
          {q.options.map((opt, i) => (
            <button
              key={i}
              type="button"
              className={styles.mcBtn}
              style={{ ['--c' as string]: MC_STYLES[i].color }}
              onClick={() => answer(i)}
            >
              <span className={styles.shape}>{MC_STYLES[i].shape}</span>
              <span className={styles.optText}>{opt}</span>
            </button>
          ))}
        </div>
      )}
      {q.type === 'tf' && (
        <div className={styles.tfRow}>
          {([true, false] as const).map((v) => {
            const st = TF_STYLES[String(v) as 'true' | 'false'];
            return (
              <button
                key={String(v)}
                type="button"
                className={styles.tfBtn}
                style={{ ['--c' as string]: st.color }}
                onClick={() => answer(v)}
              >
                <span className={styles.tfShape}>{st.shape}</span>
                {st.label}
              </button>
            );
          })}
        </div>
      )}
      {q.type === 'slider' && q.min !== null && q.max !== null && (
        <SliderAnswer
          key={view.index}
          min={q.min}
          max={q.max}
          unit={q.unit ?? ''}
          onLock={(v) => answer(v)}
        />
      )}
      {q.type === 'order' && q.items && (
        <OrderAnswer key={view.index} items={q.items} onLock={(v) => answer(v)} />
      )}
      {q.type === 'keypad' && (
        <KeypadAnswer key={view.index} unit={q.unit ?? ''} onLock={(v) => answer(v)} />
      )}
    </div>
  );
}

/**
 * Chronological order (stage 4.5): drag a row by its handle, or use the
 * arrows. Top = earliest. The value sent is the shown items' indexes in the
 * chosen order.
 */
function OrderAnswer({ items, onLock }: { items: string[]; onLock: (v: number[]) => void }) {
  const [order, setOrder] = useState(() => items.map((_, i) => i));
  const [drag, setDrag] = useState<{ item: number; startY: number; dy: number } | null>(null);
  const rowH = useRef(60);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    vibrate(8);
    setOrder(next);
  };
  return (
    <div className={styles.order}>
      <p className={styles.orderHint}>⬆️ הכי מוקדם למעלה · גררו או השתמשו בחצים</p>
      <ol className={styles.orderList}>
        {order.map((item, pos) => {
          const dragging = drag?.item === item;
          return (
            <li
              key={item}
              className={styles.orderRow}
              data-drag={dragging ? '' : undefined}
              style={dragging ? { transform: `translateY(${drag!.dy}px)` } : undefined}
            >
              <span
                className={styles.handle}
                onPointerDown={(e) => {
                  (e.target as HTMLElement).setPointerCapture(e.pointerId);
                  const row = (e.currentTarget.parentElement as HTMLElement).offsetHeight;
                  rowH.current = row + 8;
                  setDrag({ item, startY: e.clientY, dy: 0 });
                }}
                onPointerMove={(e) => {
                  if (!drag || drag.item !== item) return;
                  const dy = e.clientY - drag.startY;
                  const steps = Math.round(dy / rowH.current);
                  if (steps !== 0) {
                    const to = Math.max(0, Math.min(order.length - 1, pos + steps));
                    if (to !== pos) {
                      move(pos, to);
                      setDrag({
                        item,
                        startY: drag.startY + (to - pos) * rowH.current,
                        dy: dy - (to - pos) * rowH.current,
                      });
                      return;
                    }
                  }
                  setDrag({ ...drag, dy });
                }}
                onPointerUp={() => setDrag(null)}
                onPointerCancel={() => setDrag(null)}
                aria-hidden
              >
                ⠿
              </span>
              <span className={styles.orderNum}>{pos + 1}</span>
              <span className={styles.orderText}>{items[item]}</span>
              <span className={styles.arrows}>
                <button
                  type="button"
                  className={styles.arrow}
                  disabled={pos === 0}
                  onClick={() => move(pos, pos - 1)}
                  aria-label="למעלה"
                >
                  ▲
                </button>
                <button
                  type="button"
                  className={styles.arrow}
                  disabled={pos === order.length - 1}
                  onClick={() => move(pos, pos + 1)}
                  aria-label="למטה"
                >
                  ▼
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <button type="button" className={styles.lockBtn} onClick={() => onLock(order)}>
        🔒 נעילה
      </button>
    </div>
  );
}

/** Exact number (stage 4.5, math): a big numpad. */
function KeypadAnswer({ unit, onLock }: { unit: string; onLock: (v: number) => void }) {
  const [text, setText] = useState('');
  const press = (k: string) => {
    vibrate(6);
    if (k === '⌫') return setText((t) => t.slice(0, -1));
    if (k === '±') return setText((t) => (t.startsWith('-') ? t.slice(1) : `-${t}`));
    setText((t) =>
      t.replace('-', '').length >= 9 ? t : t === '0' ? k : t === '-0' ? `-${k}` : t + k,
    );
  };
  const value = text === '' || text === '-' ? null : Number(text);
  return (
    <div className={styles.keypad}>
      <p className={styles.keypadValue} dir="ltr">
        {text === '' ? <span className={styles.placeholder}>כתבו תשובה</span> : text}{' '}
        {unit && <span className={styles.unit}>{unit}</span>}
      </p>
      <div className={styles.keys} dir="ltr">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', '⌫'].map((k) => (
          <button
            key={k}
            type="button"
            className={styles.key}
            data-fn={k === '±' || k === '⌫' ? '' : undefined}
            onClick={() => press(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.lockBtn}
        disabled={value === null}
        onClick={() => value !== null && onLock(value)}
      >
        🔒 נעילה
      </button>
    </div>
  );
}

function SliderAnswer({
  min,
  max,
  unit,
  onLock,
}: {
  min: number;
  max: number;
  unit: string;
  onLock: (v: number) => void;
}) {
  const [value, setValue] = useState(() => Math.round((min + max) / 2));
  const set = (v: number) => {
    const next = Math.min(max, Math.max(min, Math.round(v)));
    if (next !== value) vibrate(6);
    setValue(next);
  };
  return (
    <div className={styles.slider}>
      <p className={styles.sliderValue}>
        {fmtNum(value)} <span className={styles.unit}>{unit}</span>
      </p>
      <div className={styles.sliderRow} dir="ltr">
        <button
          type="button"
          className={styles.step}
          onClick={() => set(value - 1)}
          aria-label="פחות 1"
        >
          −1
        </button>
        <input
          type="range"
          dir="ltr"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => set(Number(e.target.value))}
          className={styles.range}
          aria-label="בחירת מספר"
        />
        <button
          type="button"
          className={styles.step}
          onClick={() => set(value + 1)}
          aria-label="עוד 1"
        >
          +1
        </button>
      </div>
      <div className={styles.rangeEnds} dir="ltr">
        <span>{fmtNum(min)}</span>
        <span>{fmtNum(max)}</span>
      </div>
      <button type="button" className={styles.lockBtn} onClick={() => onLock(value)}>
        🔒 נעילה
      </button>
    </div>
  );
}

/**
 * Stage 5.5: a quiet "how was this question?" after the reveal. The TV keeps the
 * ratings to tune the levels from real evenings.
 */
function FeedbackRow({ index, onAction }: { index: number; onAction: (a: unknown) => void }) {
  const [sent, setSent] = useState<string | null>(null);
  const options: Array<[string, string]> = [
    ['easy', 'קלה מדי'],
    ['hard', 'קשה מדי'],
    ['wrong', 'יש טעות'],
  ];
  return (
    <div className={styles.feedback}>
      {options.map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          className={styles.feedbackBtn}
          data-on={sent === kind ? '' : undefined}
          onClick={() => {
            setSent(kind);
            onAction({ type: 'feedback', index, kind });
          }}
        >
          {sent === kind ? `✓ ${label}` : label}
        </button>
      ))}
    </div>
  );
}
