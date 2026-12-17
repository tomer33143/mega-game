'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { countText, TEAM, winnerText } from '@/components/clue/clueStyle';
import { ClueTeam, PublicClueState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './ClueStage.module.css';

/**
 * Stage 5, "מבצע רמז" on the TV: the 5×5 board with flipping cards, the team in
 * turn with its clue and guesses left, the word up for a vote, and a fixed side
 * panel with every clue so far (outside the board, it never covers a card).
 */
export function ClueStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicClueState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? '?') : '—');

  // Music and sounds.
  useEffect(() => {
    tableMusic.setFlavor('neon');
    tableMusic.setMood('lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  // A sound per uncovered card: right word, someone else's, or a bystander.
  const prevRevealed = useRef(view.revealed);
  const [boom, setBoom] = useState(false);
  useEffect(() => {
    const before = prevRevealed.current;
    prevRevealed.current = view.revealed;
    if (view.stage === 'over') return;
    const i = view.revealed.findIndex((c, k) => c !== null && before[k] === null);
    if (i < 0) return;
    const by = view.revealedBy[i];
    soundManager.effect(view.revealed[i] === by ? 'correct' : by === 'board' ? 'card' : 'wrong');
  }, [view.revealed, view.revealedBy, view.stage]);
  useEffect(() => {
    if (view.stage !== 'over') return;
    if (view.winReason === 'bomb') {
      setBoom(true);
      soundManager.effect('boom');
      const t = setTimeout(() => setBoom(false), 1600);
      return () => clearTimeout(t);
    }
    if (view.winner) soundManager.effect('jackpot');
  }, [view.stage, view.winReason, view.winner]);
  const clueKey = view.clue ? `${view.clue.team}:${view.history.length}` : '';
  useEffect(() => {
    if (clueKey) soundManager.effect('shimmer');
  }, [clueKey]);

  // Stage 6.5: a sleeping commander's role moved to an awake agent: say so for a while.
  const swap = view.captainSwap;
  const swapKey = swap ? `${swap.team}:${swap.at}` : '';
  const [swapShown, setSwapShown] = useState('');
  useEffect(() => {
    if (!swapKey) return;
    setSwapShown(swapKey);
    soundManager.effect('shimmer');
    const t = setTimeout(() => setSwapShown(''), 6000);
    return () => clearTimeout(t);
  }, [swapKey]);

  if (view.stage === 'teams')
    return <TeamsLobby view={view} byId={byId} onHostAction={onHostAction} />;

  const candidate = view.vote && view.vote.target !== 'end' ? view.vote.target : null;
  const lastPick = view.clue?.picks.at(-1) ?? view.history.at(-1)?.picks.at(-1) ?? null;
  const turn = TEAM[view.turn];
  const agents = (t: ClueTeam) =>
    Object.keys(view.teams).filter((id) => view.teams[id] === t && view.captains[t] !== id);
  const live = agents(view.turn).filter((id) => byId.get(id)?.connected);
  const needed = Math.floor((live.length || agents(view.turn).length) / 2) + 1;

  return (
    <div
      className={styles.stage}
      data-turn={view.turn}
      data-boom={boom ? '' : undefined}
      style={{ ['--tc' as string]: turn.color }}
    >
      {swap && swapShown === swapKey && (
        <div className={styles.swap} style={{ ['--sc' as string]: TEAM[swap.team].color }}>
          📵 הטלפון של {nameOf(swap.from)} נרדם. {nameOf(swap.to)} מפקד/ת עכשיו את{' '}
          {TEAM[swap.team].short}
        </div>
      )}
      <div className={styles.main}>
        <div className={styles.top}>
          {(['red', 'blue'] as ClueTeam[]).map((t) =>
            view.solo && view.solo !== t ? (
              <div key={t} className={styles.teamBox} data-team={t}>
                <span className={styles.teamLeft}>{view.left[t]}</span>
                <span className={styles.teamName}>🎲 הלוח</span>
              </div>
            ) : (
              <div
                key={t}
                className={styles.teamBox}
                data-team={t}
                data-active={view.turn === t && view.stage !== 'over' ? '' : undefined}
              >
                <span className={styles.teamLeft}>{view.left[t]}</span>
                <span className={styles.teamName}>{TEAM[t].short}</span>
                <span className={styles.teamPeople}>
                  {Object.keys(view.teams)
                    .filter((id) => view.teams[id] === t)
                    .map((id) => (
                      <span
                        key={id}
                        className={styles.person}
                        data-off={byId.get(id)?.connected ? undefined : ''}
                      >
                        <Avatar value={byId.get(id)?.avatar ?? '❔'} color={byId.get(id)?.color} />
                        {view.captains[t] === id && <i className={styles.cap}>🎖️</i>}
                      </span>
                    ))}
                </span>
              </div>
            ),
          )}
          <div className={styles.status}>
            {view.stage === 'over' ? (
              <span className={styles.statusText}>
                {view.winner ? `🏆 ${winnerText(view.winner, view.solo)}!` : 'המשחק נעצר'}
              </span>
            ) : view.stage === 'board' ? (
              <span className={styles.statusText}>🎲 הלוח הופך קלף...</span>
            ) : view.stage === 'clue' ? (
              <span className={styles.statusText}>
                🎖️ {nameOf(view.captains[view.turn])} חושב/ת על רמז...
              </span>
            ) : view.clue ? (
              <span className={styles.clueNow} key={clueKey}>
                <b className={styles.clueWord}>{view.clue.word}</b>
                <b className={styles.clueCount}>{countText(view.clue.count)}</b>
                <span className={styles.guesses}>
                  {view.guessesLeft === null
                    ? 'ניחושים בלי הגבלה'
                    : `נשארו ${view.guessesLeft} ניחושים`}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.board} data-over={view.stage === 'over' ? '' : undefined}>
          {view.words.map((w, i) => {
            const cell = view.revealed[i];
            const isCandidate = candidate === i;
            return (
              <div
                key={i}
                className={styles.card}
                data-cell={cell ?? undefined}
                data-flip={cell ? '' : undefined}
                data-candidate={isCandidate ? '' : undefined}
                data-last={lastPick === i && view.stage !== 'over' ? '' : undefined}
                data-bomb={view.bombAt === i ? '' : undefined}
                style={{
                  animationDelay:
                    view.stage === 'over'
                      ? `${(i % 5) * 0.06 + Math.floor(i / 5) * 0.06}s`
                      : undefined,
                }}
              >
                <div className={styles.face}>
                  <span className={styles.word}>{w}</span>
                </div>
                <div className={styles.back}>
                  {cell === 'bomb' ? (
                    <span className={styles.bombIcon}>💣</span>
                  ) : cell === 'neutral' ? (
                    <span className={styles.icon}>🚶</span>
                  ) : (
                    <span className={styles.icon}>🕵️</span>
                  )}
                  <span className={styles.backWord}>{w}</span>
                </div>
                {isCandidate && view.vote && (
                  <span className={styles.voteTag}>
                    🗳️ {view.vote.yes.length}/{needed}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {view.vote && view.vote.target === 'end' && (
          <p className={styles.endVote}>
            🗳️ מצביעים על סיום התור: בעד {view.vote.yes.length}/{needed}
          </p>
        )}
        {view.stopAfterRound && <p className={styles.endVote}>🚪 המשחק ייגמר בסוף התור הזה</p>}
      </div>

      <aside className={styles.side}>
        <h3 className={styles.sideTitle}>📜 רמזים</h3>
        <ol className={styles.history}>
          {[...(view.clue ? [view.clue] : []), ...[...view.history].reverse()].map((h, k) => (
            <li
              key={`${h.team}-${view.history.length - k}`}
              data-team={h.team}
              data-now={k === 0 && view.clue ? '' : undefined}
            >
              <span className={styles.hWord}>
                {h.word} · {countText(h.count)}
              </span>
              <span className={styles.hBy}>{nameOf(h.by)}</span>
              <span className={styles.hPicks}>
                {h.picks.map((p) => (
                  <i key={p} data-cell={view.revealed[p] ?? undefined}>
                    {view.words[p]}
                  </i>
                ))}
              </span>
            </li>
          ))}
          {!view.clue && view.history.length === 0 && (
            <li className={styles.hEmpty}>עוד אין רמזים</li>
          )}
        </ol>
      </aside>

      {view.stage === 'over' && view.winner && (
        <div className={styles.winBanner} data-team={view.winner}>
          {view.winReason === 'bomb'
            ? `💣 בום! ${winnerText(view.winner, view.solo)}`
            : view.winReason === 'board'
              ? '🎲 הלוח ניצח הפעם'
              : `🏆 ${TEAM[view.winner].name} השלימה את המבצע!`}
        </div>
      )}
      {boom && <div className={styles.flash} />}
    </div>
  );
}

function TeamsLobby({
  view,
  byId,
  onHostAction,
}: {
  view: PublicClueState;
  byId: Map<string, PublicPlayer>;
  onHostAction?: (action: unknown) => void;
}) {
  const none = [...byId.keys()].filter((id) => !view.teams[id]);
  return (
    <div className={styles.lobby}>
      <h2 className={styles.lobbyTitle}>🕵️ מבצע רמז</h2>
      <p className={styles.lobbySub}>
        בוחרים קבוצה בטלפון. בכל קבוצה מפקד/ת אחד/ת, וכל השאר סוכנים.
      </p>
      <div className={styles.lobbyTeams}>
        {(['red', 'blue'] as ClueTeam[]).map((t) => {
          const members = Object.keys(view.teams).filter((id) => view.teams[id] === t);
          return (
            <section key={t} className={styles.lobbyTeam} data-team={t}>
              <h3>{TEAM[t].name}</h3>
              <ul>
                {members.length === 0 && <li className={styles.hEmpty}>מחכים לשחקנים...</li>}
                {members.map((id) => (
                  <li key={id}>
                    <Avatar value={byId.get(id)?.avatar ?? '❔'} color={byId.get(id)?.color} />
                    <span className={styles.lobbyName}>{byId.get(id)?.name}</span>
                    {view.captains[t] === id && <span className={styles.capTag}>🎖️ מפקד/ת</span>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {none.length > 0 && (
        <p className={styles.lobbySub}>
          עוד לא בחרו: {none.map((id) => byId.get(id)?.name).join(', ')}
        </p>
      )}
      <div className={styles.lobbyFoot}>
        <span className={styles.problem}>{view.teamsProblem ?? '✓ הקבוצות מוכנות'}</span>
        {onHostAction && (
          <button
            type="button"
            className={styles.startBtn}
            disabled={view.teamsProblem !== null}
            onClick={() => onHostAction({ type: 'start' })}
          >
            🚀 יוצאים למבצע
          </button>
        )}
      </div>
    </div>
  );
}
