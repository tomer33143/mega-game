'use client';

import React, { useEffect, useState } from 'react';
import { GameIcon } from '@/components/games/GameIcon';
import { Question } from '@/components/mostme/Question';
import { MOST_ME_ANSWER_MAX_CHARS } from '@/lib/economy/config';
import { cleanMostMe } from '@/lib/games/mostme/module';
import type { PrivateMostMeState, PublicMostMeState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './MostMe.module.css';

/**
 * הכי אני on the phone. A question about someone else: one line to write in. A question about
 * me: wait, and then pick the number of the answer that is most me.
 */
export function MostMePhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicMostMeState;
  me: PrivateMostMeState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const { stage, turn } = view;
  const name = (id: string) => players.find((p) => p.id === id)?.name ?? '?';
  const mine = view.subject === meId;
  const wake = (stage === 'write' && !mine) || (stage === 'pick' && mine);
  useEffect(() => {
    if (!wake) return;
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, [wake, turn]);
  const won = view.options.find((o) => o.n === view.picked)?.by ?? null;
  const iWon = !!won?.includes(meId);
  useEffect(() => {
    if (iWon) triggerSuccessHaptic();
  }, [iWon]);

  const points = view.scores[meId] ?? 0;
  const place = 1 + Object.values(view.scores).filter((v) => v > points).length;
  const score = `${points === 1 ? 'נקודה אחת' : `${points} נקודות`} · מקום ${place}`;
  const question = (
    <p className={styles.question}>
      <Question view={view} players={players} />
    </p>
  );

  if (stage === 'setup')
    return (
      <Center emoji={<GameIcon id="most_me" />} title="הכי אני">
        <p>בוחרים בטלוויזיה כמה סיבובים יהיו</p>
      </Center>
    );
  if (stage === 'over')
    return (
      <Center emoji="🏁" title={`מקום ${place}`}>
        <p>{points === 1 ? 'תשובה אחת שלך נבחרה' : `${points} תשובות שלך נבחרו`}</p>
      </Center>
    );
  if (stage === 'skip')
    return (
      <Center emoji="⏭️" title="מדלגים">
        <p>עוברים לשאלה הבאה</p>
      </Center>
    );

  if (stage === 'write') {
    if (mine)
      return (
        <Center emoji="🤫" title="השאלה הזו עליך!">
          {question}
          <p>כולם כותבים עכשיו מה הכי מתאים לך. לא עוזרים ולא רומזים</p>
          <p className={styles.strong}>
            ענו {view.answered.length} מתוך {view.playerIds.length - 1}
          </p>
        </Center>
      );
    return (
      <Write
        // A swapped question starts from an empty line too.
        key={`${turn}:${view.question}`}
        question={question}
        sent={me?.myAnswer ?? null}
        onSend={(text) => onAction({ type: 'answer', turn, text })}
      />
    );
  }

  if (stage === 'show')
    return (
      <Center emoji="📺" title="התשובות עולות לטלוויזיה">
        {question}
        <p>{mine ? 'עוד רגע בוחרים. בינתיים קוראים הכול' : 'ששש, לא מגלים מה כתבת'}</p>
      </Center>
    );

  if (stage === 'pick')
    return mine ? (
      <Pick view={view} question={question} onPick={(n) => onAction({ type: 'pick', turn, n })} />
    ) : (
      <Center emoji="🤞" title={`${name(view.subject)} בוחר/ת`}>
        {me?.myAnswer && <p className={styles.mine}>{me.myAnswer}</p>}
        <p>{score}</p>
      </Center>
    );

  const winners = (won ?? []).map(name).join(' ו');
  if (!won)
    return (
      <Center emoji="🥁" title={`נבחרה תשובה ${view.picked}`}>
        <p>מי כתב/ה אותה?</p>
      </Center>
    );
  return (
    <Center
      emoji={iWon ? '🏆' : mine ? '😎' : '👏'}
      title={iWon ? 'בחרו בתשובה שלך!' : mine ? 'התשובה שבחרת' : 'הפעם לא נבחרת'}
    >
      <p className={styles.mine}>{view.options.find((o) => o.n === view.picked)?.text}</p>
      {!iWon && winners && <p className={styles.strong}>כתב/ה: {winners}</p>}
      {iWon && <p className={styles.strong}>נקודה אחת בשבילך</p>}
      <p>{score}</p>
    </Center>
  );
}

function Center({
  emoji,
  title,
  children,
}: {
  emoji: React.ReactNode;
  title: React.ReactNode;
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

function Write({
  question,
  sent,
  onSend,
}: {
  question: React.ReactNode;
  sent: string | null;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState(sent ?? '');
  const clean = cleanMostMe(text);
  const same = sent !== null && clean === sent;
  const send = () => {
    if (!clean || same) return;
    triggerSuccessHaptic();
    soundManager.effect('lock');
    onSend(clean);
  };
  return (
    <form
      className={styles.write}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {question}
      <div className={styles.field}>
        <textarea
          rows={2}
          value={text}
          maxLength={MOST_ME_ANSWER_MAX_CHARS}
          placeholder="התשובה שהכי מתאימה"
          aria-label="התשובה שלי"
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
        />
        <button type="submit" className={styles.main} disabled={!clean || same}>
          {same ? '✓ נשלח. מחכים לכולם' : sent !== null ? 'לשלוח במקום' : 'שליחה'}
        </button>
        <p className={styles.note}>
          {same ? 'אפשר עוד לשנות עד שכולם עונים' : '🤫 אף אחד לא יודע מי כתב עד הבחירה'}
        </p>
      </div>
    </form>
  );
}

/** Tap a number, then confirm: a slip of the finger must not decide. */
function Pick({
  view,
  question,
  onPick,
}: {
  view: PublicMostMeState;
  question: React.ReactNode;
  onPick: (n: number) => void;
}) {
  const [n, setN] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const chosen = view.options.some((o) => o.n === n) ? n : null;
  return (
    <div className={styles.pick}>
      {question}
      <div className={styles.numbers} data-many={view.options.length > 6 ? '' : undefined}>
        {view.options.map((o) => (
          <button
            key={o.n}
            type="button"
            aria-pressed={chosen === o.n}
            onClick={() => {
              vibrate(12);
              setSent(false);
              setN(o.n);
            }}
          >
            <b>{o.n}</b>
            <span dir="auto">{o.text}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.main}
        disabled={chosen === null || sent}
        onClick={() => {
          triggerSuccessHaptic();
          soundManager.effect('lock');
          setSent(true);
          onPick(chosen!);
        }}
      >
        {chosen === null ? 'איזו תשובה הכי אני?' : `${chosen} זה הכי אני!`}
      </button>
    </div>
  );
}
