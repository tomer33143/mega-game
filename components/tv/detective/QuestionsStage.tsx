'use client';

import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import type { PublicPlayer, PublicQuestionsState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './Detective.module.css';
import { ById, CountdownTv, nameOf, Person, useRevealSounds, VotePanel, VoteRing } from './shared';

/**
 * Stage 13, "אימפוסטר שאלות" on the TV: how many answered (never what), then every answer at
 * once as a card. The cards stay until the end; the explaining, the vote and the reveal
 * come in beside them. The questions themselves show only in the reveal: everyone's
 * first, two seconds, then the other one.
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
    if (view.stage === 'answers') soundManager.effect('reveal');
    if (view.stage === 'voting' || view.stage === 'runoff') soundManager.effect('turn');
  }, [view.stage]);
  const speaker = view.stage === 'explain' ? view.order[view.index] : null;
  useEffect(() => {
    if (speaker) soundManager.effect('whoosh');
  }, [speaker]);
  useRevealSounds(r ? r.step : null, { at: 3, good: view.winner === 'citizens' });
  // The keyboard moves the explaining along, like the button.
  const index = view.index;
  useEffect(() => {
    if (!speaker || !onHostAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      onHostAction({ type: 'next', index });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [speaker, index, onHostAction]);

  if (view.stage === 'countdown') return <CountdownTv now={view.now} endsAt={view.endsAt} />;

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

  const side = view.vote ? 'vote' : r ? 'reveal' : speaker ? 'explain' : undefined;
  const next = view.order[view.index + 1];
  return (
    <div className={styles.stage}>
      <div className={styles.split} data-side={side}>
        <div className={styles.answers} data-many={view.playerIds.length > 9 ? '' : undefined}>
          {view.playerIds.map((id, i) => {
            const a = view.answers![id];
            return (
              <div
                key={id}
                className={styles.answer}
                style={{ ['--c' as string]: byId.get(id)?.color, animationDelay: `${i * 0.04}s` }}
                data-turn={speaker === id ? '' : undefined}
                data-dim={speaker && speaker !== id ? '' : undefined}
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

        {speaker && (
          <div className={styles.speaker} style={{ ['--c' as string]: byId.get(speaker)?.color }}>
            <p className={styles.sub}>
              מסבירים את התשובה · {view.index + 1} מתוך {view.order.length}
            </p>
            <div className={styles.speakerFace} key={speaker}>
              <Avatar value={byId.get(speaker)?.avatar} color={byId.get(speaker)?.color} />
              <b>{nameOf(byId, speaker)}</b>
            </div>
            <p className={styles.lead}>למה ענית ככה?</p>
            <p className={styles.sub}>
              {next ? `אחר כך: ${nameOf(byId, next)}` : 'אחרון/ה, ואז מצביעים'}
            </p>
            {onHostAction && (
              <button type="button" onClick={() => onHostAction({ type: 'next', index })}>
                {next ? 'הבא/ה בתור ←' : 'להצבעה ←'}
              </button>
            )}
          </div>
        )}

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
                  <b>{r.main}</b>
                </div>
                <div className={styles.qCard} data-red="" data-wait={r.other ? undefined : ''}>
                  <small>
                    {r.impostor ? `השאלה של ${nameOf(byId, r.impostor)}` : 'והשאלה האחרת...'}
                  </small>
                  <b>{r.other ?? '?'}</b>
                </div>
                {view.winner && (
                  <h2 data-winner={view.winner}>
                    {view.winner === 'citizens'
                      ? '🎉 תפסתם! האזרחים ניצחו'
                      : `🎭 ${nameOf(byId, r.impostor)} ניצח/ה בלי לדעת`}
                  </h2>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {view.stopAfterRound && (
        <footer className={styles.foot}>
          <span>🚪 המשחק ייגמר אחרי ההצבעה</span>
        </footer>
      )}
    </div>
  );
}
