'use client';

import { clockText } from '@/lib/clock';
import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import { plainWord } from '@/lib/games/roles/secret';
import type { PublicImpostorState, PublicPlayer } from '@/lib/protocol';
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

const HARD = ['מאוזן', 'קשה', 'אכזרי'];
const impostorsText = (n: number) => (n === 1 ? 'אימפוסטר אחד/ת' : `${n} אימפוסטרים`);
/** Older rounds slide away past this many columns. */
const MAX_COLS = 5;

/**
 * Stage 13, "אימפוסטר מילה" on the TV. The table of words is the screen: a row per player, a
 * column per round, always there from the first word to the end. Everything else (whose
 * turn, the vote, the reveal) comes in beside it. No statistics, no hints about words,
 * no timer for the argument.
 */
export function ImpostorStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicImpostorState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId: ById = new Map(players.map((p) => [p.id, p]));
  useEffect(() => {
    tableMusic.setFlavor('noir');
    tableMusic.setMood(view.stage === 'reveal' || view.stage === 'skip' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  const spoken = Object.values(view.said).reduce((n, w) => n + w.length, 0);
  useEffect(() => {
    if (spoken) soundManager.effect('card');
  }, [spoken]);
  useEffect(() => {
    if (view.dealt) soundManager.effect('shimmer');
  }, [view.dealt]);
  useEffect(() => {
    if (view.stage === 'voting' || view.stage === 'runoff') soundManager.effect('turn');
    if (view.stage === 'over') soundManager.effect(view.result?.winner ? 'crown' : 'land');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.stage]);
  const r = view.reveal;
  useRevealSounds(view.stage === 'reveal' ? r!.step : null, { at: 2, good: !!r?.wasImpostor });

  if (view.stage === 'setup')
    return (
      <SetupTv
        title="🎭 אימפוסטר מילה"
        note="בכל סבב מילה חדשה ואימפוסטר חדש. הפרס מתחלק בין הסבבים"
        counts={{ options: view.options, label: (n) => HARD[n - 1] }}
        onStart={(rounds, count) => onHostAction?.({ type: 'deal', count, rounds })}
      />
    );

  if (view.stage === 'dealing')
    return view.dealt ? (
      <div className={styles.full}>
        <h2 className={styles.title}>
          יש ביניכם <mark>{impostorsText(view.total ?? 1)}</mark>
        </h2>
        <div className={styles.dealt}>
          {view.playerIds.map((id, i) => (
            <i key={id} style={{ animationDelay: `${i * 0.05}s` }}>
              🔎
            </i>
          ))}
        </div>
        <p className={styles.lead}>📱 מחזיקים את הקלף, מציצים, ומשחררים</p>
        <p className={styles.sub}>
          הציצו {view.seenCount} מתוך {view.playerIds.length}
        </p>
      </div>
    ) : (
      <CountdownTv now={view.now} endsAt={view.endsAt} match={view.match} />
    );

  const side = view.vote
    ? 'vote'
    : view.stage === 'reveal' || view.stage === 'skip'
      ? 'reveal'
      : view.stage === 'over'
        ? 'over'
        : undefined;
  const alive = view.playerIds.filter((id) => !view.out.includes(id)).length;

  return (
    <div className={styles.stage}>
      {!side && <TurnBar view={view} byId={byId} />}
      <div className={styles.split} data-side={side}>
        <WordTable view={view} byId={byId} />
        {view.vote && <VotePanel vote={view.vote} byId={byId} title="🗳️ מי האימפוסטר?" />}

        {side === 'reveal' && r && (
          <div className={styles.reveal}>
            <VoteRing
              ballots={r.ballots}
              players={view.playerIds.filter((id) => id === r.out || !view.out.includes(id))}
              out={r.out}
              byId={byId}
            >
              {r.out && (
                <div className={styles.verdict}>
                  <p>
                    <Avatar value={byId.get(r.out)?.avatar} color={byId.get(r.out)?.color} />{' '}
                    {nameOf(byId, r.out)} בחוץ
                  </p>
                  <div className={styles.flip} data-open={r.step >= 2 ? '' : undefined}>
                    <span className={styles.flipBack}>🔎</span>
                    <span
                      className={styles.flipFront}
                      data-bad={r.wasImpostor === false ? '' : undefined}
                    >
                      {r.wasImpostor === null ? (
                        ''
                      ) : r.wasImpostor ? (
                        <b className={styles.red}>אימפוסטר</b>
                      ) : (
                        <>
                          <small>המילה</small>
                          <b>{r.word}</b>
                        </>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </VoteRing>
            <p className={styles.verdictLine}>
              {view.stage === 'skip'
                ? '⚖️ שוב תיקו. אף אחד לא יוצא הפעם'
                : r.step < 1
                  ? 'מי הצביע למי?'
                  : r.step < 2
                    ? 'והקלף אומר...'
                    : r.wasImpostor === false
                      ? '😱 זה היה אזרח/ית! האימפוסטרים מנצחים'
                      : view.left === 0
                        ? '🎉 נתפסו כולם!'
                        : `✅ תפסתם! ${view.left === 1 ? 'נשאר/ה עוד אחד/ת' : `נשארו עוד ${view.left}`}`}
            </p>
            {view.drawOffer && (
              <div className={styles.offer}>
                <span>פעמיים ברצף בלי החלטה. מסיימים בתיקו?</span>
                <button type="button" onClick={() => onHostAction?.({ type: 'continue' })}>
                  עוד סבב מילים
                </button>
                <button type="button" onClick={() => onHostAction?.({ type: 'draw' })}>
                  🤝 לסיים בתיקו
                </button>
              </div>
            )}
          </div>
        )}

        {side === 'over' && view.result && (
          <div className={styles.over} data-winner={view.result.winner ?? 'none'}>
            <h2>
              {view.result.winner === 'citizens'
                ? '🏆 האזרחים ניצחו!'
                : view.result.winner === 'impostors'
                  ? '🎭 האימפוסטרים ניצחו!'
                  : '🤝 נגמר בתיקו'}
            </h2>
            <div className={styles.pair}>
              <div>
                <small>המילה</small>
                <b>{view.result.word}</b>
              </div>
              <div data-red="">
                <small>הרמז לאימפוסטר</small>
                <b>{view.result.hint}</b>
              </div>
            </div>
            <ul className={styles.caught}>
              {view.result.impostors.map((id) => (
                <li key={id}>
                  <Person id={id} byId={byId} />
                  <span>
                    {(view.said[id] ?? []).map((w) => w ?? '—').join(' · ') || 'עוד לא אמר/ה מילה'}
                  </span>
                </li>
              ))}
            </ul>
            {view.match.no < view.match.of && !view.stopAfterRound && (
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
      <footer className={styles.foot}>
        <MatchLine match={view.match} byId={byId} />
        <span>👥 {alive} במשחק</span>
        {view.stage !== 'over' && (
          <span>
            🎭{' '}
            {view.left === null
              ? `התחלנו עם ${impostorsText(view.total ?? 1)}`
              : view.left === 0
                ? 'לא נשארו אימפוסטרים'
                : `נשארו: ${view.left}`}
          </span>
        )}
        {view.stopAfterRound && <span>🚪 המשחק ייגמר אחרי ההצבעה</span>}
      </footer>
    </div>
  );
}

function TurnBar({ view, byId }: { view: PublicImpostorState; byId: ById }) {
  const clock = useHostClock(view.now, true, 200);
  const id = view.order[view.index];
  const next = view.order[view.index + 1];
  const left = Math.max(0, Math.ceil(((view.endsAt ?? 0) - Math.max(clock, view.turnAt)) / 1000));
  useEffect(() => {
    if (id && left > 0 && left <= 5) soundManager.tick(1 - left / 6);
  }, [id, left]);
  if (!id)
    return (
      <header className={styles.turnBar}>
        <span className={styles.nowName}>🗳️ כולם אמרו מילה. מתכוננים להצביע...</span>
      </header>
    );
  return (
    <header className={styles.turnBar} style={{ ['--c' as string]: byId.get(id)?.color }}>
      <span className={styles.nowName} key={id}>
        <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} /> {nameOf(byId, id)}
        <small>אומר/ת מילה</small>
      </span>
      <span className={styles.clock} data-low={left <= 10 ? '' : undefined}>
        {clockText(left)}
      </span>
      <span className={styles.next}>
        {next ? <>אחר כך: {nameOf(byId, next)}</> : 'אחרון/ה בסבב'}
      </span>
    </header>
  );
}

function WordTable({ view, byId }: { view: PublicImpostorState; byId: ById }) {
  const first = Math.max(0, view.round - MAX_COLS);
  const cols = Array.from({ length: view.round - first }, (_, i) => first + i);
  const counts = new Map<string, number>();
  for (const words of Object.values(view.said))
    for (const w of words) if (w) counts.set(plainWord(w), (counts.get(plainWord(w)) ?? 0) + 1);
  const turn = view.stage === 'turn' ? view.order[view.index] : null;
  return (
    <div
      className={styles.table}
      data-many={view.playerIds.length > 8 ? '' : undefined}
      style={{ ['--cols' as string]: cols.length }}
    >
      <div className={styles.tHead}>
        <span />
        {cols.map((r) => (
          <span key={r}>מילה {r + 1}</span>
        ))}
      </div>
      {view.playerIds.map((id) => {
        const words = view.said[id] ?? [];
        return (
          <div
            key={id}
            className={styles.row}
            style={{ ['--c' as string]: byId.get(id)?.color }}
            data-turn={turn === id ? '' : undefined}
            data-out={view.out.includes(id) ? '' : undefined}
            data-red={view.result?.impostors.includes(id) ? '' : undefined}
          >
            <Person id={id} byId={byId} />
            {cols.map((r) => {
              const w = words[r];
              const waiting = turn === id && r === view.round - 1 && w === undefined;
              return (
                <span
                  key={r}
                  className={styles.cell}
                  data-wait={waiting ? '' : undefined}
                  data-none={w === null ? '' : undefined}
                  data-twice={w && counts.get(plainWord(w))! > 1 ? '' : undefined}
                >
                  {w === null ? 'לא אמר/ה כלום' : (w ?? '')}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
