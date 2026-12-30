'use client';

import { clockText } from '@/lib/clock';
import React, { useEffect, useRef } from 'react';
import { Avatar } from '@/components/avatar';
import { Dial } from '@/components/aim/Dial';
import { useHostClock } from '@/components/ui/useHostClock';
import type { PublicAimState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { ColourBoard } from './ColourBoard';
import styles from './Aim.module.css';

type ById = Map<string, PublicPlayer>;

/** The one line that tells the two games apart, all through the clue giver's turn. */
const MEDALS = ['🥇', '🥈', '🥉'];
const GOAL = {
  wavelength: 'רמז טוב: שכולם יכוונו הכי קרוב',
  colour_cue: 'רמז טוב: שכולם יבינו',
};

/** 1, 1, 3…: tied players share a place. */
const placeIn = (scores: Record<string, number>, id: string) =>
  Object.values(scores).filter((v) => v > scores[id]).length + 1;
const ranked = (view: PublicAimState) =>
  [...view.playerIds].sort((a, b) => view.scores[b] - view.scores[a]);

/**
 * Stage 15, על הסקאלה and רמז הצבע on the TV. A band on top (who, the clue, the clock), the board
 * under it, always in the same place, and a narrow table at the side. While people guess it
 * shows who locked and never where.
 */
export function AimStage({
  kind,
  view,
  players,
  onHostAction,
}: {
  kind: 'wavelength' | 'colour_cue';
  view: PublicAimState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId: ById = new Map(players.map((p) => [p.id, p]));
  const { stage, turn, reveal } = view;
  const step = reveal ? reveal.step : null;

  useEffect(() => {
    tableMusic.setFlavor(kind === 'wavelength' ? 'rules' : 'world');
    return () => tableMusic.stop();
  }, [kind]);
  useEffect(() => {
    tableMusic.setMood(step !== null && step < 2 ? 'tension' : 'lounge');
  }, [step]);
  useEffect(() => {
    if (stage === 'clue') soundManager.effect('turn');
    if (stage === 'guess') soundManager.effect('reveal');
    if (stage === 'skip') soundManager.effect('aww');
    if (stage === 'table') soundManager.effect('shimmer');
    if (stage === 'over') soundManager.effect('tada');
  }, [stage, turn]);
  const locked = view.locked.length;
  const lastLocked = useRef(locked);
  useEffect(() => {
    if (locked > lastLocked.current) soundManager.effect('lock');
    lastLocked.current = locked;
  }, [locked]);
  const best = reveal?.points
    ? Math.max(0, ...view.guessers.map((p) => reveal.points![p] ?? 0))
    : 0;
  useEffect(() => {
    if (step === 0) soundManager.effect('whoosh');
    if (step === 1) soundManager.effect('slam');
    if (step === 2) soundManager.effect(best >= 10 ? 'cheer' : best ? 'correct' : 'aww');
    // `best` comes together with step 2.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Enter moves on, like the button.
  const canNext = stage === 'setup' || stage === 'table' || (stage === 'reveal' && step === 2);
  useEffect(() => {
    if (!canNext || !onHostAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      onHostAction({ type: 'next', turn });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canNext, turn, onHostAction]);
  const next = (label: string) =>
    onHostAction && (
      <button
        type="button"
        className={styles.next}
        onClick={() => onHostAction({ type: 'next', turn })}
      >
        {label}
      </button>
    );

  if (stage === 'setup')
    return (
      <div className={styles.full}>
        <h2>סדר התורות</h2>
        <ol className={styles.order}>
          {view.order.map((id, i) => (
            <li key={id} style={{ ['--c' as string]: byId.get(id)?.color }}>
              <i>{i + 1}</i>
              <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
              <b dir="auto">{byId.get(id)?.name ?? '?'}</b>
            </li>
          ))}
        </ol>
        <div className={styles.rounds}>
          <span>כמה סיבובים?</span>
          {view.roundOptions.map((n) => (
            <button
              key={n}
              type="button"
              data-on={view.rounds === n ? '' : undefined}
              onClick={() => onHostAction?.({ type: 'rounds', turn, rounds: n })}
            >
              {n}
            </button>
          ))}
          <span className={styles.dim}>{view.totalTurns} תורות</span>
        </div>
        <p className={styles.goal}>{GOAL[kind]}</p>
        {next('▶ מתחילים')}
        <Clock view={view} label="מתחילים לבד בעוד" />
      </div>
    );

  const firsts = view.playerIds.filter((id) => placeIn(view.scores, id) === 1);
  if (stage === 'table' || stage === 'over')
    return (
      <div className={styles.full}>
        <h2>
          {stage !== 'over'
            ? `סוף סיבוב ${view.round}`
            : firsts.length === 1
              ? `🏆 ${byId.get(firsts[0])?.name ?? ''} ניצח/ה!`
              : '🏆 תיקו בפסגה!'}
        </h2>
        <ol className={styles.table} data-two={view.playerIds.length > 6 ? '' : undefined}>
          {ranked(view).map((id, i) => (
            <li
              key={id}
              style={{ ['--c' as string]: byId.get(id)?.color, animationDelay: `${i * 0.06}s` }}
              data-first={placeIn(view.scores, id) === 1 ? '' : undefined}
            >
              <i>{MEDALS[placeIn(view.scores, id) - 1] ?? placeIn(view.scores, id)}</i>
              <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
              <b dir="auto">{byId.get(id)?.name ?? '?'}</b>
              <em>{view.scores[id]}</em>
            </li>
          ))}
        </ol>
        {stage === 'table' && next('לסיבוב הבא ←')}
      </div>
    );

  const giver = byId.get(view.giver);
  const marks = reveal
    ? Object.entries(reveal.guesses).map(([id, value]) => ({
        id,
        value,
        color: byId.get(id)?.color,
        avatar: byId.get(id)?.avatar,
        points: reveal.points ? reveal.points[id] : null,
      }))
    : [];
  // על הסקאלה has room over the scale: the clue is the biggest thing there until the reveal.
  const bigClue = kind === 'wavelength' && (stage === 'clue' || stage === 'guess');
  return (
    <div className={styles.stage}>
      <div className={styles.main}>
        <header className={styles.band} style={{ ['--c' as string]: giver?.color }}>
          <div className={styles.giver}>
            <Avatar value={giver?.avatar} color={giver?.color} />
            <span>
              <small>
                תור {turn + 1} מתוך {view.totalTurns}
              </small>
              <b dir="auto">{giver?.name ?? '?'}</b>
            </span>
          </div>
          <div
            className={styles.clue}
            key={`${view.clue ?? stage}:${bigClue}`}
            data-line={bigClue ? '' : undefined}
          >
            {bigClue ? null : stage === 'skip' ? (
              <b data-soft="">אין רמז, עוברים הלאה</b>
            ) : view.clue ? (
              <b dir="auto" data-long={view.clue.length > 14 ? '' : undefined}>
                {view.clue}
              </b>
            ) : (
              <b data-soft="">חושב/ת על רמז...</b>
            )}
            <small>
              {reveal?.points
                ? `הבינו ${reveal.hits} מתוך ${marks.length} · ${giver?.name ?? ''} מקבל/ת ${reveal.points[view.giver] ?? 0}`
                : stage === 'guess'
                  ? `נעלו ${locked} מתוך ${view.guessers.length}`
                  : reveal
                    ? '👀 ומה היה היעד?'
                    : GOAL[kind]}
            </small>
          </div>
          <div className={styles.clockBox}>
            {(stage === 'clue' || stage === 'guess') && <Clock view={view} ticking />}
            {stage === 'reveal' && step === 2 && next('הלאה ←')}
          </div>
        </header>
        {kind === 'wavelength' ? (
          view.scale && (
            <Dial key={turn} tv scale={view.scale} target={reveal?.target ?? null} marks={marks}>
              {bigClue && (
                <p
                  className={styles.big}
                  key={view.clue}
                  dir="auto"
                  data-soft={view.clue ? undefined : ''}
                >
                  {view.clue ?? `${giver?.name ?? ''} חושב/ת על רמז...`}
                </p>
              )}
            </Dial>
          )
        ) : (
          <ColourBoard target={reveal?.target ?? null} marks={marks} />
        )}
      </div>
      <aside className={styles.side}>
        <ol data-many={view.playerIds.length > 8 ? '' : undefined}>
          {ranked(view).map((id) => {
            const p = byId.get(id);
            const got = reveal?.points?.[id];
            return (
              <li
                key={id}
                style={{ ['--c' as string]: p?.color }}
                data-giver={id === view.giver ? '' : undefined}
                data-off={p && !p.connected ? '' : undefined}
              >
                <Avatar value={p?.avatar} color={p?.color} />
                <b dir="auto">{p?.name ?? '?'}</b>
                <i>
                  {got !== undefined
                    ? `+${got}`
                    : stage === 'guess' && id !== view.giver
                      ? view.locked.includes(id)
                        ? '🔒'
                        : p?.connected === false
                          ? '📵'
                          : ''
                      : id === view.giver
                        ? '💬'
                        : ''}
                </i>
                <em>{view.scores[id]}</em>
              </li>
            );
          })}
        </ol>
        <p>
          {view.stopAfterRound
            ? '🚪 המשחק ייגמר אחרי התור הזה'
            : view.next
              ? `אחר כך: ${byId.get(view.next)?.name ?? ''}`
              : 'התור האחרון'}
        </p>
      </aside>
    </div>
  );
}

/** The seconds left; the last five are heard. */
function Clock({
  view,
  label,
  ticking = false,
}: {
  view: PublicAimState;
  label?: string;
  ticking?: boolean;
}) {
  const now = useHostClock(view.now, true, 200);
  const left = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  useEffect(() => {
    if (ticking && left > 0 && left <= 5) soundManager.tick(1 - left / 6);
  }, [left, ticking]);
  return (
    <span className={styles.clock} data-low={ticking && left <= 5 ? '' : undefined}>
      {label && <small>{label} </small>}
      {clockText(left)}
    </span>
  );
}
