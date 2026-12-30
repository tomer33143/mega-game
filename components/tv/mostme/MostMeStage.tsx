'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import { GameIcon } from '@/components/games/GameIcon';
import { Question } from '@/components/mostme/Question';
import { MOST_ME_TURN_MINUTES } from '@/lib/economy/config';
import type { PublicMostMeState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { FinalTable, winnerTitle, type FinalRow } from '../FinalTable';
import styles from './MostMe.module.css';

/**
 * הכי אני on the TV: the question about one player, who already wrote (never what), the
 * answers one by one with their numbers, and after the pick who wrote each of them.
 */
export function MostMeStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicMostMeState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const { stage, turn, picked } = view;
  const about = byId.get(view.subject);
  const named = stage === 'reveal' && view.options.some((o) => o.by);
  const host = (type: string) => onHostAction?.({ type, turn, stage });

  useEffect(() => {
    tableMusic.setFlavor('rules');
    return () => tableMusic.stop();
  }, []);
  useEffect(() => {
    tableMusic.setMood(stage === 'pick' ? 'tension' : 'lounge');
    if (stage === 'write') soundManager.effect('turn');
    if (stage === 'pick') soundManager.effect('shimmer');
    if (stage === 'reveal') soundManager.effect('reveal');
    if (stage === 'skip') soundManager.effect('aww');
  }, [stage, turn]);
  useEffect(() => {
    if (named) soundManager.effect('tada');
  }, [named]);
  const answered = view.answered.length;
  useEffect(() => {
    if (answered) soundManager.effect('pop');
  }, [answered]);
  const up = stage === 'show' ? view.options.length : 0;
  useEffect(() => {
    if (up) soundManager.effect('knock');
  }, [up]);

  // Enter does what the main button does.
  const canNext = stage === 'setup' || named || (stage === 'write' && answered > 0);
  const enterNext = canNext && stage !== 'write';
  useEffect(() => {
    if (!enterNext || !onHostAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      onHostAction({ type: 'next', turn, stage });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enterNext, turn, stage, onHostAction]);

  if (stage === 'setup')
    return (
      <div className={styles.full}>
        <h2>
          <GameIcon id="most_me" /> הכי אני
        </h2>
        <ol className={styles.order}>
          {view.order.map((id, i) => (
            <li key={id} style={{ ['--c' as string]: byId.get(id)?.color }}>
              <i>{i + 1}</i>
              <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
              <b dir="auto">{byId.get(id)?.name ?? '?'}</b>
            </li>
          ))}
        </ol>
        <p className={styles.lead}>כמה סיבובים? בכל סיבוב יש שאלה אחת על כל אחד/ת</p>
        <div className={styles.rounds}>
          {view.roundOptions.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={view.rounds === n}
              onClick={() => {
                soundManager.effect('pop');
                onHostAction?.({ type: 'rounds', turn, rounds: n });
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <p className={styles.dim}>
          {view.totalTurns} שאלות, בערך {Math.round(view.totalTurns * MOST_ME_TURN_MINUTES)} דקות
        </p>
        <button
          type="button"
          className={styles.go}
          data-remote-main=""
          onClick={() => host('next')}
        >
          ▶ מתחילים
        </button>
      </div>
    );

  if (stage === 'over') {
    const rows: FinalRow[] = [...view.playerIds]
      .sort((a, b) => view.scores[b] - view.scores[a])
      .map((id) => ({
        id,
        place: 1 + view.playerIds.filter((x) => view.scores[x] > view.scores[id]).length,
        total: view.scores[id],
        note: view.scores[id] === 1 ? 'תשובה אחת נבחרה' : 'תשובות נבחרו',
      }));
    return (
      <FinalTable title={winnerTitle(rows, byId, 'מכיר/ה את כולם!')} rows={rows} byId={byId} />
    );
  }

  const writing = stage === 'write';
  return (
    <div className={styles.stage}>
      <header
        className={styles.band}
        data-big={writing || stage === 'skip' ? '' : undefined}
        style={{ ['--c' as string]: about?.color }}
        key={turn}
      >
        <span className={styles.face}>
          <Avatar value={about?.avatar} color={about?.color} />
        </span>
        <h2 className={styles.question}>
          <Question view={view} players={players} />
        </h2>
        <span className={styles.count}>
          שאלה {turn + 1} מתוך {view.totalTurns}
          {view.rounds > 1 && (
            <small>
              סיבוב {view.round} מתוך {view.rounds}
            </small>
          )}
        </span>
      </header>

      {stage === 'skip' ? (
        <div className={styles.middle}>
          <p className={styles.lead}>⏭️ מדלגים, עוברים לשאלה הבאה</p>
        </div>
      ) : writing ? (
        <div className={styles.middle}>
          <p className={styles.lead}>
            ✍️ כולם כותבים בטלפון מה הכי מתאים ל
            <b style={{ color: inkOf(about?.color) }}>{about?.name ?? '?'}</b>
          </p>
          <ul className={styles.writers}>
            {view.playerIds
              .filter((id) => id !== view.subject)
              .map((id) => {
                const p = byId.get(id);
                const done = view.answered.includes(id);
                return (
                  <li
                    key={id}
                    data-done={done ? '' : undefined}
                    style={{ ['--c' as string]: p?.color }}
                  >
                    <Avatar value={p?.avatar} color={p?.color} />
                    <b dir="auto">{p?.name ?? '?'}</b>
                    <i>{done ? '✓' : p?.connected === false ? '📵' : '✎'}</i>
                  </li>
                );
              })}
          </ul>
          {onHostAction && (
            <div className={styles.tools}>
              {answered ? (
                <button type="button" data-remote-main="" onClick={() => host('next')}>
                  ממשיכים בלי מי שלא ענה ←
                </button>
              ) : (
                <button type="button" data-remote-main="" onClick={() => host('swap')}>
                  🔄 שאלה אחרת
                </button>
              )}
              <button type="button" onClick={() => host('skip')}>
                ⏭️ לדלג על התור
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <ol
            className={styles.options}
            data-n={
              view.optionCount > 9
                ? 'xl'
                : view.optionCount > 6
                  ? 'l'
                  : view.optionCount > 4
                    ? 'm'
                    : 's'
            }
          >
            {view.options.map((o) => (
              <li
                key={o.n}
                data-won={picked === o.n ? '' : undefined}
                data-lost={picked !== null && picked !== o.n ? '' : undefined}
                data-long={o.text.length > 28 ? '' : undefined}
              >
                <i>{o.n}</i>
                <b dir="auto">{o.text}</b>
                <span className={styles.by}>
                  {o.by?.map((id) => (
                    <span key={id} style={{ ['--c' as string]: byId.get(id)?.color }}>
                      <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
                      <em dir="auto">{byId.get(id)?.name ?? '?'}</em>
                    </span>
                  ))}
                  {picked === o.n && o.by && !!o.by.length && <strong dir="ltr">+1</strong>}
                </span>
              </li>
            ))}
          </ol>
          <div className={styles.line}>
            {stage === 'show' ? (
              <p className={styles.lead}>👀 מי כתב מה? עוד לא מגלים</p>
            ) : stage === 'pick' ? (
              <>
                <p className={styles.lead}>
                  👉 <b style={{ color: inkOf(about?.color) }}>{about?.name ?? '?'}</b> בוחר/ת
                  בטלפון: מה הכי אני?
                </p>
                {onHostAction && about?.connected === false && (
                  <button type="button" onClick={() => host('skip')}>
                    ⏭️ לדלג
                  </button>
                )}
              </>
            ) : (
              <>
                <p className={styles.lead}>
                  {named ? `🏆 תשובה ${picked} ניצחה!` : `נבחרה תשובה ${picked}. מי כתב/ה אותה?`}
                </p>
                {named && onHostAction && !view.stopAfterRound && (
                  <button type="button" data-remote-main="" onClick={() => host('next')}>
                    {turn + 1 < view.totalTurns ? 'לשאלה הבאה ←' : 'לתוצאות ←'}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      <footer className={styles.scores}>
        {[...view.playerIds]
          .sort((a, b) => view.scores[b] - view.scores[a])
          .map((id) => (
            <span key={id}>
              <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
              {view.playerIds.length <= 8 && <i dir="auto">{byId.get(id)?.name}</i>}
              <b>{view.scores[id]}</b>
            </span>
          ))}
        {view.stopAfterRound && <em>🚪 המשחק נגמר אחרי השאלה הזו</em>}
      </footer>
    </div>
  );
}
