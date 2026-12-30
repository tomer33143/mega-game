'use client';

import { clockText } from '@/lib/clock';
import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import type { PublicPlayer, PublicQuestionsState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './Detective.module.css';
import {
  ById,
  CountdownTv,
  MatchLine,
  nameOf,
  Person,
  SetupTv,
  useRevealSounds,
  VotePanel,
  VoteRing,
} from './shared';

/**
 * Stage 13, "אימפוסטר שאלות" on the TV: how many answered (never what), then every answer at
 * once as a card, together with everyone's question: now the odd one out understands.
 * Half a minute to talk, the vote, and the reveal, all beside the same cards.
 */
export function QuestionsStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicQuestionsState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId: ById = new Map(players.map((p) => [p.id, p]));
  const r = view.reveal;
  useEffect(() => {
    tableMusic.setFlavor('noir');
    tableMusic.setMood(view.stage === 'reveal' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  const answered = view.answered.length;
  useEffect(() => {
    if (answered) soundManager.effect('pop');
  }, [answered]);
  useEffect(() => {
    if (view.stage === 'answering') soundManager.effect('shimmer');
    if (view.stage === 'talk') soundManager.effect('reveal');
    if (view.stage === 'voting' || view.stage === 'runoff') soundManager.effect('turn');
  }, [view.stage]);
  useRevealSounds(r ? r.step : null, { at: 2, good: view.winner === 'citizens' });
  const talking = view.stage === 'talk';
  // The keyboard opens the vote, like the button.
  useEffect(() => {
    if (!talking || !onHostAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      onHostAction({ type: 'next' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [talking, onHostAction]);

  if (view.stage === 'setup')
    return (
      <SetupTv
        title="❓ אימפוסטר שאלות"
        note="בכל סבב שאלה חדשה ואימפוסטר חדש. הפרס מתחלק בין הסבבים"
        onStart={(rounds) => onHostAction?.({ type: 'deal', rounds })}
      />
    );
  if (view.stage === 'countdown')
    return <CountdownTv now={view.now} endsAt={view.endsAt} match={view.match} />;

  if (view.stage === 'answering' || !view.answers)
    return (
      <div className={styles.full}>
        <h2 className={styles.title}>✍️ כותבים תשובה בטלפון</h2>
        <p className={styles.lead}>לכולם אותה שאלה, חוץ מאחד/ת. ואף אחד לא יודע אם זה הוא</p>
        <ul className={styles.writers}>
          {view.playerIds.map((id) => (
            <li key={id} data-done={view.answered.includes(id) ? '' : undefined}>
              <Person id={id} byId={byId} />
              <i>
                {view.answered.includes(id) ? '✓' : byId.get(id)?.connected === false ? '📵' : '✎'}
              </i>
            </li>
          ))}
        </ul>
        <p className={styles.voteCount}>
          ענו {answered} מתוך {view.playerIds.length}
        </p>
        <p className={styles.sub}>🤫 לא מקריאים את השאלה בקול</p>
      </div>
    );

  const side = view.vote ? 'vote' : r ? 'reveal' : talking ? 'explain' : undefined;
  const both = !!r && r.step >= 2;
  return (
    <div className={styles.stage}>
      {!both && (
        <p className={styles.mainQ}>
          <small>השאלה של כולם</small>
          <b>{view.main}</b>
        </p>
      )}
      <div className={styles.split} data-side={side}>
        <div className={styles.answers} data-many={view.playerIds.length > 9 ? '' : undefined}>
          {view.playerIds.map((id, i) => {
            const a = view.answers![id];
            return (
              <div
                key={id}
                className={styles.answer}
                style={{ ['--c' as string]: byId.get(id)?.color, animationDelay: `${i * 0.04}s` }}
                data-red={r?.impostor === id ? '' : undefined}
              >
                <Person id={id} byId={byId} />
                <b
                  data-none={a === null ? '' : undefined}
                  data-long={a && a.length > 14 ? '' : undefined}
                >
                  {a === null ? (
                    'לא ענה/תה'
                  ) : view.answerKind === 'person' ? (
                    nameOf(byId, a)
                  ) : view.answerKind === 'number' ? (
                    Number(a).toLocaleString('he-IL')
                  ) : view.answerKind === 'scale' ? (
                    <>
                      {a}
                      <small> מתוך 10</small>
                    </>
                  ) : (
                    a
                  )}
                </b>
              </div>
            );
          })}
        </div>

        {talking && <Talk view={view} onHostAction={onHostAction} />}

        {view.vote && <VotePanel vote={view.vote} byId={byId} title="🗳️ מי קיבל/ה שאלה אחרת?" />}

        {r && (
          <div className={styles.reveal}>
            {r.step < 2 ? (
              <VoteRing ballots={r.ballots} players={view.playerIds} out={r.out} byId={byId}>
                {r.step >= 1 && (
                  <div className={styles.verdict}>
                    {r.out ? (
                      <>
                        <span className={styles.bigFace}>
                          <Avatar value={byId.get(r.out)?.avatar} color={byId.get(r.out)?.color} />
                        </span>
                        <p>{nameOf(byId, r.out)} בחוץ</p>
                      </>
                    ) : (
                      <p>⚖️ שוב תיקו. אף אחד לא יוצא</p>
                    )}
                  </div>
                )}
              </VoteRing>
            ) : (
              <div className={styles.questions}>
                <div className={styles.qCard}>
                  <small>השאלה של כולם</small>
                  <b>{view.main}</b>
                </div>
                <div className={styles.qCard} data-red="">
                  <small>השאלה של {nameOf(byId, r.impostor)}</small>
                  <b>{r.other}</b>
                </div>
                {view.winner && (
                  <h2 data-winner={view.winner}>
                    {view.winner === 'citizens'
                      ? '🎉 תפסתם! האזרחים ניצחו'
                      : `🎭 ${nameOf(byId, r.impostor)} לא נתפס/ה, וניצח/ה!`}
                  </h2>
                )}
                {view.stage === 'over' && view.match.no < view.match.of && !view.stopAfterRound && (
                  <button
                    type="button"
                    autoFocus
                    className={styles.go}
                    onClick={() => onHostAction?.({ type: 'next' })}
                  >
                    לסבב הבא ←
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {(view.stopAfterRound || view.match.of > 1) && (
        <footer className={styles.foot}>
          <MatchLine match={view.match} byId={byId} />
          {view.stopAfterRound && <span>🚪 המשחק ייגמר אחרי ההצבעה</span>}
        </footer>
      )}
    </div>
  );
}

/** Half a minute to talk; the vote opens by itself. */
function Talk({
  view,
  onHostAction,
}: {
  view: PublicQuestionsState;
  onHostAction?: (action: unknown) => void;
}) {
  const clock = useHostClock(view.now, true, 200);
  const left = Math.max(0, Math.ceil(((view.endsAt ?? 0) - clock) / 1000));
  useEffect(() => {
    if (left > 0 && left <= 5) soundManager.tick(1 - left / 6);
  }, [left]);
  return (
    <div className={styles.speaker}>
      <p className={styles.lead}>💬 מדברים! מי ענה על שאלה אחרת?</p>
      <b className={styles.talkClock} data-low={left <= 5 ? '' : undefined}>
        {clockText(left)}
      </b>
      <p className={styles.sub}>ההצבעה נפתחת לבד כשהזמן נגמר</p>
      {onHostAction && (
        <button type="button" onClick={() => onHostAction({ type: 'next' })}>
          להצבעה ←
        </button>
      )}
    </div>
  );
}
