'use client';

import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import { CUPS_LOOK_SECONDS, CUPS_REVEAL } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import type { PublicCupsState, PublicPlayer } from '@/lib/protocol';
import { soundManager, type EffectName } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { FinalTable, winnerTitle, type FinalRow } from '../FinalTable';
import { CupsScene } from './CupsScene';
import { GOLD_AT } from './pose';
import styles from './Cups.module.css';

/**
 * Stage 23, הכוסות של הקוסם on the TV: a magician behind five big cups. The scene shows
 * where the ball is and the shuffle; the strip below says who chose, and in the reveal
 * everyone's face stands by the cup they chose.
 */
export function CupsStage({
  view,
  players,
  pausedAt,
}: {
  view: PublicCupsState;
  players: PublicPlayer[];
  pausedAt?: number | null;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const { stage, round, stageStartedAt, gold, results } = view;
  const paused = !!pausedAt;
  const [slots, setSlots] = useState<Array<{ x: number; y: number }>>([]);
  const now = useHostClock(Date.now(), !paused, 100);
  const t = ((pausedAt ?? now) - stageStartedAt) / 1000;

  useEffect(() => {
    tableMusic.setFlavor('magic');
    return () => tableMusic.stop();
  }, []);
  useEffect(() => {
    tableMusic.setMood(stage === 'shuffle' && round >= 4 ? 'tension' : 'lounge');
  }, [stage, round]);

  // Every sound at its own moment on the clock.
  const anyRight = !!results?.some((r) => r.right);
  useEffect(() => {
    if (paused) return;
    const list: Array<[number, EffectName]> = [];
    if (stage === 'show') {
      list.push([0.1, round === 1 ? 'tada' : 'shimmer']);
      if (gold)
        list.push([GOLD_AT - 1.1, 'drumroll'], [GOLD_AT, 'powerup'], [GOLD_AT + 0.2, 'cheer']);
      list.push([(view.stageEndsAt - stageStartedAt) / 1000 - 0.35, 'land']);
    } else if (stage === 'shuffle')
      for (const m of view.world?.moves ?? []) list.push([m.at / 1000 + 0.02, 'swing']);
    else if (stage === 'pick') list.push([0, 'turn']);
    else if (stage === 'reveal')
      list.push(
        [0.1, 'drumroll'],
        [CUPS_REVEAL.empty, 'lift'],
        [CUPS_REVEAL.ball, anyRight ? (gold ? 'jackpot' : 'tada') : 'aww'],
      );
    const timers = list
      .map(([s, name]) => [stageStartedAt + s * 1000 - Date.now(), name] as const)
      .filter(([ms]) => ms > -120)
      .map(([ms, name]) => setTimeout(() => soundManager.effect(name), Math.max(0, ms)));
    return () => timers.forEach(clearTimeout);
    // Once per stage (and again after a pause).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, round, paused]);

  const left = Math.max(0, Math.ceil((view.stageEndsAt - (pausedAt ?? now)) / 1000));
  useEffect(() => {
    if (stage === 'pick' && left > 0 && left <= 3 && !paused) soundManager.effect('count');
  }, [stage, left, paused]);

  if (stage === 'over') {
    const rows: FinalRow[] = [...view.playerIds]
      .sort((a, b) => view.scores[b] - view.scores[a])
      .map((id, _, all) => ({
        id,
        place: all.filter((x) => view.scores[x] > view.scores[id]).length + 1,
        total: view.scores[id],
        note: `מצא/ה ${view.hits[id]} מתוך ${view.rounds}`,
      }));
    return (
      <div className={styles.stage}>
        <FinalTable title={winnerTitle(rows, byId)} rows={rows} byId={byId} />
      </div>
    );
  }

  const found = stage === 'reveal' && t > CUPS_REVEAL.ball;
  const turned = gold && (stage !== 'show' || t > GOLD_AT);
  const line =
    stage === 'show'
      ? turned
        ? '✨ הכדור הפך לזהב!'
        : t < CUPS_LOOK_SECONDS
          ? 'כאן נמצא הכדור. תזכרו!'
          : 'הכוסות יורדות...'
      : stage === 'shuffle'
        ? 'לא מורידים את העיניים!'
        : stage === 'pick'
          ? 'איפה הכדור? בוחרים בטלפון'
          : found
            ? anyRight
              ? 'הנה הוא!'
              : 'הקוסם ניצח הפעם!'
            : 'ובכן...';

  return (
    <div className={styles.stage}>
      <header className={styles.band} data-gold={turned ? '' : undefined}>
        <span>
          סיבוב {round} מתוך {view.rounds}
        </span>
        <b key={line}>{line}</b>
        <span>
          {view.stopAfterRound && <small>🚪 הסיבוב האחרון</small>}
          שווה <i>{view.points}</i> נקודות
        </span>
      </header>
      <div className={styles.scene} data-gold={turned ? '' : undefined}>
        <CupsScene view={view} pausedAt={pausedAt ?? null} onSlots={setSlots} />
        {stage === 'pick' && (
          <div className={styles.clock} data-late={left <= 3 ? '' : undefined}>
            {left}
          </div>
        )}
        {(stage === 'pick' || stage === 'reveal') &&
          slots.map((s, i) => {
            const here = (results ?? []).filter((r) => r.pick === i);
            return (
              <div
                key={i}
                className={styles.slot}
                dir="ltr"
                data-right={found && view.answer === i ? '' : undefined}
                data-off={found && view.answer !== i ? '' : undefined}
                style={{ left: `${s.x}%`, top: `${s.y}%` }}
              >
                <b>{i + 1}</b>
                {here.length > 0 && (
                  <span data-many={here.length > 4 ? '' : undefined}>
                    {here.map((r, k) => (
                      <i key={r.id} style={{ animationDelay: `${k * 0.06}s` }}>
                        <Avatar value={byId.get(r.id)?.avatar} color={byId.get(r.id)?.color} />
                      </i>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
      </div>
      <ol className={styles.people} data-many={view.playerIds.length > 8 ? '' : undefined}>
        {view.playerIds.map((id) => {
          const p = byId.get(id);
          const r = results?.find((x) => x.id === id);
          const state =
            stage === 'pick'
              ? view.picked.includes(id)
                ? 'in'
                : 'wait'
              : found
                ? r?.right
                  ? 'right'
                  : 'wrong'
                : undefined;
          // The new score only once the cup is up.
          const score = view.scores[id] - (stage === 'reveal' && !found ? (r?.points ?? 0) : 0);
          return (
            <li key={id} data-state={state} style={{ ['--c' as string]: p?.color ?? '#999' }}>
              <Avatar value={p?.avatar} color={p?.color} />
              <b dir="auto">{p?.name ?? '?'}</b>
              <span>
                {score}
                {state === 'right' && <em>{ltr(`+${r!.points}`)}</em>}
                {state === 'in' && <em>✓</em>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
