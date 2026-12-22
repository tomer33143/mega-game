'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { SecretCard } from '@/components/detective/SecretCard';
import { QUESTIONS_ANSWER_MAX_CHARS } from '@/lib/economy/config';
import type {
  PrivateQuestionsState,
  PublicPlayer,
  PublicQuestionsState,
  QuestionAnswerKind,
} from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './Detective.module.css';
import { Center, Countdown, Shell, VotePick } from './shared';

/**
 * Stage 13, "אימפוסטר שאלות" on the phone: my question on the face-down card, a field that
 * fits its kind of answer, "your turn to explain", and the vote. The odd one out has
 * exactly the same screen as everyone, and learns it from the TV.
 */
export function QuestionsPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicQuestionsState;
  me: PrivateQuestionsState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const speaking = view.stage === 'explain' && view.order[view.index] === meId;
  useEffect(() => {
    if (!speaking) return;
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, [speaking]);

  if (view.stage === 'countdown' || !me?.question)
    return <Countdown now={view.now} endsAt={view.endsAt} />;

  const front = (
    <>
      <span className={styles.hint}>השאלה שלך</span>
      <b className={styles.question}>{me.question}</b>
    </>
  );
  const small = <SecretCard>{front}</SecretCard>;

  if (view.stage === 'answering')
    return (
      <AnswerForm
        kind={me.answerKind}
        front={front}
        mine={me.myAnswer}
        people={view.playerIds.map((id) => byId.get(id)).filter((p): p is PublicPlayer => !!p)}
        onSend={(value) => onAction({ type: 'answer', value })}
      />
    );

  if (view.vote)
    return (
      <Shell
        card={small}
        title={view.vote.runoff ? '⚖️ תיקו! מצביעים שוב' : '🗳️ מי קיבל/ה שאלה אחרת?'}
        sub={view.vote.runoff ? 'רק בין מי שקיבל הכי הרבה קולות' : 'אולי זה בכלל את/ה'}
      >
        <VotePick
          vote={view.vote}
          meId={meId}
          myVote={me.myVote}
          byId={byId}
          onVote={(target) => onAction({ type: 'vote', target })}
        />
      </Shell>
    );

  if (view.stage === 'explain') {
    const now = view.order[view.index];
    const mine = me.myAnswer;
    if (speaking)
      return (
        <Shell card={small} title="🎤 תורך להסביר" sub="למה ענית ככה? בלי להקריא את השאלה!">
          <Center>
            <p>התשובה שלך</p>
            <p className={styles.answer}>
              {mine === null ? 'לא ענית' : view.answerKind === 'person' ? name(mine) : mine}
            </p>
          </Center>
          <button
            type="button"
            className={styles.main}
            onClick={() => {
              triggerSuccessHaptic();
              onAction({ type: 'next', index: view.index });
            }}
          >
            סיימתי, הבא/ה בתור
          </button>
        </Shell>
      );
    const place = view.order.indexOf(meId) - view.index;
    return (
      <Shell
        card={small}
        title={`עכשיו מסביר/ה: ${name(now)}`}
        sub={place === 1 ? 'התור הבא שלך' : 'מקשיבים: מה לא מסתדר?'}
      >
        <Center>
          <span className={styles.emoji}>👂</span>
        </Center>
      </Shell>
    );
  }

  const known = view.reveal?.impostor ?? null;
  if (known)
    return (
      <Center>
        <span className={styles.emoji}>
          {known === meId ? '🤯' : view.winner === 'citizens' ? '🏆' : '😵'}
        </span>
        <h2>{known === meId ? 'השאלה האחרת הייתה אצלך!' : `זה היה אצל ${name(known)}`}</h2>
        <p className={styles.big}>
          {(view.winner === 'impostors') === (known === meId) ? 'ניצחת!' : 'הפעם לא ניצחת'}
        </p>
      </Center>
    );

  return (
    <Shell card={small} title="📺 מסתכלים בטלוויזיה">
      <Center>
        <span className={styles.emoji}>{view.stage === 'answers' ? '👀' : '🥁'}</span>
        <p>{view.stage === 'answers' ? 'כל התשובות על המסך' : 'ההצבעות נחשפות'}</p>
      </Center>
    </Shell>
  );
}

function AnswerForm({
  kind,
  front,
  mine,
  people,
  onSend,
}: {
  kind: QuestionAnswerKind;
  front: React.ReactNode;
  mine: string | null;
  people: PublicPlayer[];
  onSend: (value: string) => void;
}) {
  const [value, setValue] = useState(mine ?? '');
  const [seen, setSeen] = useState(mine !== null);
  const clean = value.trim();
  const sent = mine !== null && clean === mine;
  return (
    <form
      className={styles.answerForm}
      onSubmit={(e) => {
        e.preventDefault();
        if (!clean || sent) return;
        triggerSuccessHaptic();
        soundManager.effect('lock');
        onSend(clean);
      }}
    >
      <div className={styles.cardSide}>
        <SecretCard big onPeeked={() => setSeen(true)} label="להחזיק כדי לקרוא את השאלה">
          {front}
        </SecretCard>
      </div>
      <div className={styles.fieldSide}>
        <p className={styles.note}>🤫 לא מקריאים את השאלה בקול</p>
        {kind === 'scale' ? (
          <div className={styles.scale}>
            {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
              <button
                key={n}
                type="button"
                data-on={value === n ? '' : undefined}
                onClick={() => setValue(n)}
              >
                {n}
              </button>
            ))}
          </div>
        ) : kind === 'person' ? (
          <div className={styles.people} data-many="">
            {people.map((p) => (
              <button
                key={p.id}
                type="button"
                style={{ ['--c' as string]: p.color }}
                data-on={value === p.id ? '' : undefined}
                onClick={() => setValue(p.id)}
              >
                <Avatar value={p.avatar} color={p.color} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <input
            value={value}
            onChange={(e) =>
              setValue(kind === 'number' ? e.target.value.replace(/\D/g, '') : e.target.value)
            }
            inputMode={kind === 'number' ? 'numeric' : 'text'}
            maxLength={kind === 'number' ? 9 : QUESTIONS_ANSWER_MAX_CHARS}
            placeholder={kind === 'number' ? 'מספר' : 'תשובה קצרה'}
            aria-label="התשובה שלי"
            enterKeyHint="send"
            autoComplete="off"
          />
        )}
        <button type="submit" className={styles.main} disabled={!clean || sent || !seen}>
          {!seen ? 'קודם מציצים בשאלה' : sent ? '✓ נשלח. מחכים לכולם' : 'שליחה'}
        </button>
      </div>
    </form>
  );
}
