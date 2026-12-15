'use client';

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
import styles from './TriviaPhone.module.css';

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
  const myScore = view.scores[meId] ?? me?.score ?? 0;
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
        שאלה {view.index + 1}/{view.total} · רמה {LEVEL_NAMES[view.level]}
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
              {q.type === 'slider' && myAnswer !== correct ? 'קרוב!' : 'צדקת!'} +{fmtNum(pts)}
            </p>
          ) : pts > 0 ? (
            <p className={styles.big} data-good="">
              קרוב! +{fmtNum(pts)}
            </p>
          ) : (
            <p className={styles.big} data-bad="">
              כמעט...
            </p>
          )}
          {correct !== undefined && (
            <p className={styles.sub}>
              התשובה:{' '}
              <strong>
                {q.type === 'mc'
                  ? q.options?.[correct as number]
                  : q.type === 'tf'
                    ? TF_STYLES[String(correct) as 'true' | 'false'].label
                    : `${fmtNum(correct as number)} ${q.unit ?? ''}`}
              </strong>
            </p>
          )}
          <p className={styles.sub}>
            יש לך {fmtNum(myScore)} נקודות · מקום {place}
          </p>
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
              ) : q.type === 'tf' ? (
                TF_STYLES[String(myAnswer) as 'true' | 'false'].label
              ) : (
                `${fmtNum(myAnswer as number)} ${q.unit ?? ''}`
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
      <p className={styles.question}>{q.text}</p>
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
