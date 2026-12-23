'use client';

import React, { useEffect, useState } from 'react';
import { SecretCard } from '@/components/detective/SecretCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { IMPOSTOR_WORD_MAX_CHARS } from '@/lib/economy/config';
import { isOwnSecret } from '@/lib/games/roles/secret';
import type { PrivateImpostorState, PublicImpostorState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './Detective.module.css';
import { Center, Countdown, NextRound, Shell, VotePick } from './shared';

/**
 * Stage 13, "אימפוסטר מילה" on the phone: my card (big right after the deal, then small in
 * the corner), one word in my turn, the vote. The card is the only place that says who
 * I am: nothing else on this screen changes with the role.
 */
export function ImpostorPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicImpostorState;
  me: PrivateImpostorState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const card = me?.card ?? null;
  const secret = card ? (card.role === 'impostor' ? card.hint : card.word) : '';
  const front =
    card?.role === 'impostor' ? (
      <>
        <b className={styles.impostor}>אימפוסטר</b>
        <span className={styles.hint}>רמז: {card.hint}</span>
      </>
    ) : (
      <>
        <span className={styles.hint}>המילה שלך</span>
        <b className={styles.word}>{secret}</b>
      </>
    );
  const small = card && <SecretCard>{front}</SecretCard>;
  const isOut = view.out.includes(meId);

  if (view.stage === 'setup')
    return (
      <Center>
        <span className={styles.emoji}>🎭</span>
        <h2>אימפוסטר מילה</h2>
        <p>בוחרים בטלוויזיה כמה אימפוסטרים וכמה סבבים יהיו</p>
      </Center>
    );

  if (view.stage === 'dealing') {
    if (!view.dealt || !card) return <Countdown now={view.now} endsAt={view.endsAt} />;
    return (
      <Center>
        <h2>הקלף הסודי שלך</h2>
        <SecretCard big onPeeked={() => onAction({ type: 'seen' })}>
          {front}
        </SecretCard>
        <p>מכסים את המסך עם היד השנייה, מציצים ומשחררים</p>
      </Center>
    );
  }

  if (view.stage === 'over' && view.result) {
    const { winner, impostors, word, hint } = view.result;
    const wasImpostor = impostors.includes(meId);
    const won = winner !== null && (winner === 'impostors') === wasImpostor;
    return (
      <Center>
        <span className={styles.emoji}>{winner === null ? '🤝' : won ? '🏆' : '😵'}</span>
        <h2>{winner === null ? 'נגמר בתיקו' : won ? 'ניצחת!' : 'הפעם לא'}</h2>
        <p>
          {winner === 'citizens'
            ? 'כל האימפוסטרים נתפסו'
            : winner === 'impostors'
              ? 'האימפוסטרים ניצחו'
              : 'אף אחד לא מקבל פרס'}
        </p>
        <p className={styles.big}>
          המילה: <b>{word}</b> · הרמז: <b>{hint}</b>
        </p>
        <NextRound match={view.match} stopping={view.stopAfterRound} />
      </Center>
    );
  }

  if (isOut)
    return (
      <Center>
        <span className={styles.emoji}>🤐</span>
        <h2 className={styles.outTitle}>את/ה בחוץ</h2>
        <p className={styles.big}>לא לגלות כלום!</p>
        <p>גם לא בפרצוף. ממשיכים לראות הכל בטלוויזיה.</p>
      </Center>
    );

  if (view.vote)
    return (
      <Shell
        card={small}
        title={view.vote.runoff ? '⚖️ תיקו! מצביעים שוב' : '🗳️ מי האימפוסטר?'}
        sub={
          view.vote.runoff ? 'רק בין מי שקיבל הכי הרבה קולות' : 'מתווכחים כמה שרוצים, ואז מצביעים'
        }
      >
        <VotePick
          vote={view.vote}
          meId={meId}
          myVote={me?.myVote ?? null}
          byId={byId}
          onVote={(target) => onAction({ type: 'vote', target })}
        />
      </Shell>
    );

  if (view.stage === 'turn') {
    const now = view.order[view.index] ?? null;
    if (now === meId)
      return (
        <Shell card={small} title="🎤 תורך!" sub="אומרים מילה אחת בקול, כותבים ושולחים">
          <WordForm key={view.round} view={view} secret={secret} onAction={onAction} />
        </Shell>
      );
    const place = view.order.indexOf(meId) - view.index;
    return (
      <Shell
        card={small}
        title={now ? `עכשיו: ${name(now)}` : 'כולם אמרו מילה'}
        sub={
          !now
            ? 'עוד רגע מצביעים'
            : place === 1
              ? 'התור הבא שלך. חושבים על מילה!'
              : place > 1
                ? `עוד ${place} תורות עד אליך`
                : 'כבר אמרת. מקשיבים לאחרים'
        }
      >
        <Center>
          <span className={styles.emoji}>{place === 1 ? '⏳' : '👂'}</span>
          <p>שכחת מה קיבלת? מחזיקים את הקלף שבפינה.</p>
        </Center>
      </Shell>
    );
  }

  return (
    <Shell card={small} title="📺 מסתכלים בטלוויזיה" sub="ההצבעות נחשפות">
      <Center>
        <span className={styles.emoji}>🥁</span>
      </Center>
    </Shell>
  );
}

function WordForm({
  view,
  secret,
  onAction,
}: {
  view: PublicImpostorState;
  secret: string;
  onAction: (action: unknown) => void;
}) {
  const [word, setWord] = useState('');
  const now = useHostClock(view.now, true, 250);
  const left = Math.max(0, Math.ceil(((view.endsAt ?? now) - Math.max(now, view.turnAt)) / 1000));
  useEffect(() => {
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, []);
  const clean = word.trim();
  const problem = !clean
    ? null
    : isOwnSecret(clean, secret)
      ? 'זו המילה שלך, תגיד/י משהו אחר'
      : /\s/.test(clean)
        ? 'מילה אחת בלבד, בלי רווחים'
        : null;
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (!clean || problem) return;
        triggerSuccessHaptic();
        onAction({ type: 'word', word: clean });
      }}
    >
      <span className={styles.timer} data-low={left <= 10 ? '' : undefined}>
        ⏱ {left}
      </span>
      <input
        value={word}
        onChange={(e) => setWord(e.target.value)}
        placeholder="המילה שלי"
        maxLength={IMPOSTOR_WORD_MAX_CHARS}
        enterKeyHint="send"
        autoComplete="off"
        aria-label="המילה שלי"
      />
      <p className={styles.problem}>{problem}</p>
      <button type="submit" className={styles.main} disabled={!clean || !!problem}>
        שליחה
      </button>
    </form>
  );
}
