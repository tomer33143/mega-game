'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { SecretCard } from '@/components/detective/SecretCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { QUESTIONS_ANSWER_MAX_CHARS } from '@/lib/economy/config';
import type {
  PrivateQuestionsState,
  PublicPlayer,
  PublicQuestionsState,
  QuestionAnswerKind,
} from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './Detective.module.css';
import { Center, Countdown, NextRound, Shell, VotePick } from './shared';

/**
 * Stage 13, "אימפוסטר שאלות" on the phone: my question on the face-down card, a field that
 * fits its kind of answer, everyone's question while they talk, and the vote. The odd one
 * out has exactly the same screen as everyone, and understands from the question alone.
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
  const talking = view.stage === 'talk';
  useEffect(() => {
    if (!talking) return;
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, [talking]);

  if (view.stage === 'setup')
    return (
      <Center>
        <span className={styles.emoji}>❓</span>
        <h2>אימפוסטר שאלות</h2>
        <p>בוחרים בטלוויזיה כמה סבבים יהיו</p>
      </Center>
    );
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
        sub={view.vote.runoff ? 'רק בין מי שקיבל הכי הרבה קולות' : `השאלה של כולם: ${view.main}`}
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

  if (talking)
    return (
      <Shell card={small} title="💬 מדברים!" sub="מי ענה על שאלה אחרת? עוד רגע מצביעים">
        <Center>
          <TalkClock now={view.now} endsAt={view.endsAt} />
          <p>השאלה של כולם</p>
          <p className={styles.answer}>{view.main}</p>
        </Center>
      </Shell>
    );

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
        <NextRound match={view.match} stopping={view.stopAfterRound} />
      </Center>
    );

  return (
    <Shell card={small} title="📺 מסתכלים בטלוויזיה">
      <Center>
        <span className={styles.emoji}>🥁</span>
        <p>ההצבעות נחשפות</p>
      </Center>
    </Shell>
  );
}

function TalkClock({ now, endsAt }: { now: number; endsAt: number | null }) {
  const clock = useHostClock(now, true, 200);
  return (
    <b className={styles.talkClock}>{Math.max(0, Math.ceil(((endsAt ?? clock) - clock) / 1000))}</b>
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
