'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import {
  fmtNum,
  LEVEL_COLORS,
  LEVEL_NAMES,
  MC_STYLES,
  TF_STYLES,
} from '@/components/trivia/answerStyle';
import { gameMinutes, potPerPlayer, TRIVIA_LEVEL_POINTS } from '@/lib/economy/config';
import { PublicPlayer, PublicTriviaState, TriviaAnswerValue } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { MusicFlavor, tableMusic } from '@/lib/sound/music';
import { TRIVIA_CATEGORIES, TriviaCategoryId } from '@/lib/games/trivia/categories';
import { TriviaMedia } from '@/components/trivia/TriviaMedia';

/** Stage 4.5 M6: the music's color per category. */
const MUSIC_FLAVOR: Partial<Record<string, MusicFlavor>> = {
  general: 'quiz',
  geography: 'world',
  history: 'ancient',
  bible: 'ancient',
  israel: 'home',
  sports: 'sport',
  math: 'neon',
};
import {
  addTriviaReport,
  loadTriviaFeedback,
  loadTriviaReports,
  TriviaReport,
} from '@/lib/storage';
import styles from './TriviaStage.module.css';

const catOf = (id: string | undefined) =>
  TRIVIA_CATEGORIES[(id ?? 'general') as TriviaCategoryId] ?? TRIVIA_CATEGORIES.general;

/** Milliseconds left in the stage, counted locally from the last update. */
function useStageClock(remainingMs: number | null, key: string): number | null {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setDeadline(remainingMs === null ? null : Date.now() + remainingMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  return deadline === null ? null : Math.max(0, deadline - now);
}

/** Counts from `from` to `to` once `start` is true. */
function useTween(from: number, to: number, start: boolean, ms = 1100): number {
  const [v, setV] = useState(from);
  useEffect(() => {
    if (!start) {
      setV(from);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [from, to, start, ms]);
  return v;
}

/**
 * Trivia on the TV (stage 4): a game-show studio. Spotlights sweep, the question
 * board flips in, a time ring closes with an accelerating tick, avatars light up
 * as players answer (without showing what). The reveal dims the wrong answers
 * and bursts the right one, with who chose what; slider questions land the
 * avatars on a number line and plant a flag. A leaderboard follows each
 * question; level screens open the medium and hard parts (blue → purple → red).
 */
export function TriviaStage({
  view,
  players,
}: {
  view: PublicTriviaState;
  players: PublicPlayer[];
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const key = `${view.index}:${view.stage}`;
  const msLeft = useStageClock(view.remainingMs, key);
  const color = LEVEL_COLORS[view.level];
  const q = view.question;
  const cat = catOf(view.category);
  const qCat = view.category === 'mix' && q ? catOf(q.category) : null;
  // In the mix each question wears its own category's board.
  const look = qCat && view.stage !== 'level' ? qCat : cat;

  // Music: calm for the easy and medium parts, tense for the hard one.
  useEffect(() => {
    tableMusic.setFlavor(MUSIC_FLAVOR[look.id] ?? 'quiz');
    tableMusic.setMood(view.stage === 'final' ? 'off' : view.level === 3 ? 'tension' : 'lounge');
  }, [view.level, view.stage, look.id]);
  useEffect(() => () => tableMusic.stop(), []);

  // Stage sounds.
  useEffect(() => {
    if (view.stage === 'level') soundManager.effect('whoosh');
    if (view.stage === 'reveal') soundManager.effect('reveal');
    if (view.stage === 'final') soundManager.effect('win');
  }, [key, view.stage]);

  // Accelerating tick: once a second, twice a second in the last 5 seconds.
  const lastTick = useRef<number>(-1);
  useEffect(() => {
    if (view.stage !== 'question' || msLeft === null) return;
    const halfSecs = Math.ceil(msLeft / 500);
    const urgent = msLeft <= 5000;
    if (halfSecs !== lastTick.current && (urgent || halfSecs % 2 === 0) && msLeft > 0) {
      lastTick.current = halfSecs;
      soundManager.tick(urgent ? 0.5 + (5000 - msLeft) / 10000 : 0.05);
    }
  }, [msLeft, view.stage]);

  // An avatar lighting up as someone answers.
  const answeredCount = view.answered.length;
  const prevAnswered = useRef(0);
  useEffect(() => {
    if (view.stage === 'question' && answeredCount > prevAnswered.current) soundManager.chip(0.6);
    prevAnswered.current = answeredCount;
  }, [answeredCount, view.stage]);

  const progress =
    msLeft !== null && view.stageDurationMs ? Math.max(0, msLeft / view.stageDurationMs) : 0;

  return (
    <div
      className={styles.studio}
      style={{ ['--lvl' as string]: color, ['--cat' as string]: look.color }}
      data-level={view.level}
      data-category={look.id}
    >
      <div className={styles.beams} aria-hidden>
        <span />
        <span />
        <span />
      </div>

      {view.stage === 'level' && (
        <div className={styles.levelSplash} key={key}>
          {view.index === 0 ? (
            <div className={styles.catIntro}>
              <span className={styles.catDisc}>
                <span>{cat.emoji}</span>
              </span>
              <span className={styles.catTitle}>{cat.name}</span>
            </div>
          ) : (
            <span className={styles.levelKicker}>
              שאלה {view.index + 1} מתוך {view.total}
            </span>
          )}
          <span className={styles.levelName}>רמה {LEVEL_NAMES[view.level]}</span>
          <span className={styles.levelSub}>
            {fmtNum(TRIVIA_LEVEL_POINTS[view.level])} נקודות לשאלה · בונוס על מהירות
          </span>
        </div>
      )}

      {view.stage === 'final' && <FinalBoard view={view} byId={byId} />}

      {q && view.stage !== 'level' && view.stage !== 'final' && (
        <>
          <div className={styles.top}>
            <span className={styles.qNum}>
              שאלה {view.index + 1}/{view.total}
            </span>
            {qCat && (
              <span className={styles.catChip} style={{ ['--c' as string]: qCat.color }}>
                {qCat.emoji} {qCat.name}
              </span>
            )}
            <span className={styles.chip}>רמה {LEVEL_NAMES[view.level]}</span>
            <span className={styles.chip}>{q.topic}</span>
            {view.stage === 'question' && (
              <span className={styles.chip}>
                ✋ ענו {view.answered.length}/{view.playerIds.length}
              </span>
            )}
            {view.stage === 'reveal' && <Verdict view={view} byId={byId} />}
            {(view.stage === 'reveal' || view.stage === 'question') && (
              <ReportButton key={q.id} id={q.id} text={q.text} category={look.id} />
            )}
            {view.stage === 'question' && (
              <span
                className={styles.ring}
                data-urgent={msLeft !== null && msLeft <= 5000 ? '' : undefined}
              >
                <svg viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="16" className={styles.ringTrack} />
                  <circle
                    cx="18"
                    cy="18"
                    r="16"
                    className={styles.ringFill}
                    strokeDasharray={`${progress * 100.5} 100.5`}
                  />
                </svg>
                <b>{msLeft === null ? '' : Math.ceil(msLeft / 1000)}</b>
              </span>
            )}
          </div>

          <div className={styles.steps} aria-hidden>
            {Array.from({ length: view.total }, (_, i) => (
              <i
                key={i}
                data-now={i === view.index ? '' : undefined}
                data-done={i < view.index ? '' : undefined}
              />
            ))}
          </div>

          <div className={styles.board} key={`q${view.index}`}>
            <p className={styles.qText}>{q.text}</p>
          </div>

          {q.media && view.stage !== 'board' && (
            <div className={styles.media} data-kind={q.media.kind} key={`m${view.index}`}>
              <TriviaMedia
                media={q.media}
                revealed={view.stage === 'reveal'}
                color={(qCat ?? cat).color}
                big
              />
            </div>
          )}

          {view.stage === 'board' ? (
            <Leaderboard view={view} byId={byId} />
          ) : (
            <>
              {q.type === 'mc' && q.options && (
                <div className={styles.mcGrid}>
                  {q.options.map((opt, i) => (
                    <AnswerTile
                      key={i}
                      color={MC_STYLES[i].color}
                      shape={MC_STYLES[i].shape}
                      text={opt}
                      value={i}
                      view={view}
                      byId={byId}
                    />
                  ))}
                </div>
              )}
              {q.type === 'tf' && (
                <div className={styles.tfGrid}>
                  {([true, false] as const).map((v) => {
                    const st = TF_STYLES[String(v) as 'true' | 'false'];
                    return (
                      <AnswerTile
                        key={String(v)}
                        color={st.color}
                        shape={st.shape}
                        text={st.label}
                        value={v}
                        view={view}
                        byId={byId}
                        big
                      />
                    );
                  })}
                </div>
              )}
              {q.type === 'slider' && <SliderAxis view={view} byId={byId} />}
              {q.type === 'order' && <OrderBoard view={view} />}
              {q.type === 'keypad' && <KeypadBoard view={view} byId={byId} />}
              <AnswerRow view={view} byId={byId} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function AnswerTile({
  color,
  shape,
  text,
  value,
  view,
  byId,
  big,
}: {
  color: string;
  shape: string;
  text: string;
  value: TriviaAnswerValue;
  view: PublicTriviaState;
  byId: Map<string, PublicPlayer>;
  big?: boolean;
}) {
  const reveal = view.reveal;
  const right = reveal ? reveal.correct === value : null;
  const choosers = reveal
    ? Object.entries(reveal.answers)
        .filter(([, v]) => v === value)
        .map(([id]) => id)
    : [];
  const voters = reveal ? Object.keys(reveal.answers).length : 0;
  return (
    <div
      className={styles.tile}
      style={{ ['--c' as string]: color }}
      data-big={big ? '' : undefined}
      data-right={right === true ? '' : undefined}
      data-wrong={right === false ? '' : undefined}
    >
      <span className={styles.tileShape}>{shape}</span>
      <span className={styles.tileText}>{text}</span>
      {reveal && voters > 0 && (
        <span className={styles.share} dir="ltr">
          {Math.round((choosers.length / voters) * 100)}%
        </span>
      )}
      {right && <span className={styles.burst} aria-hidden />}
      {choosers.length > 0 && (
        <span className={styles.choosers}>
          {choosers.map((id, i) => {
            const p = byId.get(id);
            return (
              <span
                key={id}
                className={styles.chooser}
                style={{ animationDelay: `${0.3 + i * 0.08}s` }}
              >
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              </span>
            );
          })}
        </span>
      )}
    </div>
  );
}

/** How the room did, in a word: only one knew, everybody did, or nobody. */
function Verdict({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  const { reveal } = view;
  if (!reveal || view.playerIds.length < 2) return null;
  const type = view.question?.type;
  if (type === 'slider' || type === 'order') return null;
  const right = Object.entries(reveal.answers)
    .filter(([, v]) => v === reveal.correct)
    .map(([id]) => id);
  const text =
    right.length === 0
      ? '😮 אף אחד לא ידע!'
      : right.length === 1
        ? `🧠 רק ${byId.get(right[0])?.name ?? ''} ידע/ה!`
        : right.length === view.playerIds.length
          ? '🎉 כולם ידעו!'
          : null;
  return text ? <span className={styles.verdict}>{text}</span> : null;
}

/** Players along the bottom: lit once they answered; points on the reveal. */
function AnswerRow({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  return (
    <div className={styles.answerRow}>
      {view.playerIds.map((id) => {
        const p = byId.get(id);
        const lit = view.answered.includes(id);
        const pts = view.reveal?.points[id];
        return (
          <div
            key={id}
            className={styles.who}
            data-lit={lit ? '' : undefined}
            data-off={p?.connected === false ? '' : undefined}
            style={{ ['--pc' as string]: p?.color ?? '#888' }}
          >
            <span className={styles.whoAvatar}>
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              {lit && !view.reveal && <span className={styles.tick}>✓</span>}
            </span>
            <span className={styles.whoName}>{p?.name ?? id}</span>
            {pts !== undefined && (
              <span className={styles.pts} data-zero={pts === 0 ? '' : undefined}>
                {pts > 0 ? ltr(`+${fmtNum(pts)}`) : '0'}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Slider questions: a number line; on the reveal avatars land on their guesses and a flag marks the answer. */
function SliderAxis({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  const q = view.question!;
  const min = q.min ?? 0;
  const max = q.max ?? 1;
  const pos = (v: number) => ((v - min) / (max - min || 1)) * 100;
  const reveal = view.reveal;
  const guesses = reveal
    ? Object.entries(reveal.answers)
        .map(([id, v]) => ({ id, v: v as number }))
        .sort((a, b) => a.v - b.v)
    : [];
  // Stack avatars that land close to each other.
  const lanes: number[] = [];
  const placed = guesses.map((g) => {
    const x = pos(g.v);
    let lane = 0;
    while (lanes[lane] !== undefined && x - lanes[lane] < 4.5) lane++;
    lanes[lane] = x;
    return { ...g, x, lane };
  });
  return (
    <div className={styles.axisWrap}>
      <div className={styles.axis} dir="ltr">
        <span className={styles.axisLine} />
        <span className={styles.axisEnd} style={{ left: 0 }}>
          {fmtNum(min)}
        </span>
        <span className={styles.axisEnd} style={{ left: '100%' }}>
          {fmtNum(max)}
        </span>
        {!reveal && <span className={styles.axisQ}>? {q.unit}</span>}
        {placed.map((g, i) => {
          const p = byId.get(g.id);
          return (
            <span
              key={g.id}
              className={styles.landing}
              data-closest={reveal?.closest.includes(g.id) ? '' : undefined}
              style={{
                left: `${g.x}%`,
                bottom: `${30 + g.lane * 54}px`,
                animationDelay: `${0.15 + i * 0.12}s`,
              }}
            >
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              <small>{fmtNum(g.v)}</small>
            </span>
          );
        })}
        {reveal && (
          <span className={styles.flag} style={{ left: `${pos(reveal.correct as number)}%` }}>
            <span className={styles.flagLabel}>
              🚩 {fmtNum(reveal.correct as number)} {q.unit}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Chronological order (stage 4.5): the 4 items as cards on a timeline. While
 * answering they are shown shuffled (letters); on the reveal they slide into
 * the right order, earliest on the right, with how many got it exactly.
 */
function OrderBoard({ view }: { view: PublicTriviaState }) {
  const q = view.question!;
  const items = q.items ?? [];
  const reveal = view.reveal;
  const right = reveal ? (reveal.correct as number[]) : null;
  const exact = right
    ? Object.values(reveal!.answers).filter(
        (a) => Array.isArray(a) && a.every((x, i) => x === right[i]),
      ).length
    : 0;
  const LETTERS = ['א', 'ב', 'ג', 'ד'];
  return (
    <div className={styles.orderWrap}>
      <div className={styles.timeline} data-revealed={right ? '' : undefined}>
        <span className={styles.timeArrow}>
          {right ? (
            <>
              <span>1️⃣ ראשון בסדר</span>
              <span>אחרון בסדר 🏁</span>
            </>
          ) : (
            <span>מה הסדר הנכון?</span>
          )}
        </span>
        {items.map((text, i) => {
          const slot = right ? right.indexOf(i) : i;
          return (
            <div
              key={i}
              className={styles.orderCard}
              style={{ ['--slot' as string]: slot, animationDelay: `${i * 0.08}s` }}
            >
              <span className={styles.orderBadge}>{right ? slot + 1 : LETTERS[i]}</span>
              <span className={styles.orderText}>{text}</span>
            </div>
          );
        })}
      </div>
      {right && (
        <p className={styles.orderExact}>
          {exact === 0
            ? 'אף אחד לא סידר בדיוק'
            : exact === 1
              ? 'שחקן אחד סידר בדיוק!'
              : `${exact} שחקנים סידרו בדיוק!`}
        </p>
      )}
    </div>
  );
}

/** Exact number (math): a big "?" while answering; the answer and everyone's numbers on the reveal. */
function KeypadBoard({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  const q = view.question!;
  const reveal = view.reveal;
  const answers = reveal
    ? Object.entries(reveal.answers).sort(
        (a, b) =>
          Math.abs((a[1] as number) - (reveal.correct as number)) -
          Math.abs((b[1] as number) - (reveal.correct as number)),
      )
    : [];
  return (
    <div className={styles.keypadBoard}>
      {reveal ? (
        <span className={styles.keypadAnswer} data-revealed="" dir="ltr">
          {fmtNum(reveal.correct as number)} {q.unit}
        </span>
      ) : (
        <span className={styles.keypadAnswer} data-ask="">
          כתבו תשובה{q.unit ? ` (${q.unit})` : ''}
        </span>
      )}
      {reveal && (
        <div className={styles.keypadGuesses}>
          {answers.map(([id, v], i) => {
            const p = byId.get(id);
            return (
              <span
                key={id}
                className={styles.keypadGuess}
                data-right={v === reveal.correct ? '' : undefined}
                style={{ animationDelay: `${0.2 + i * 0.08}s` }}
              >
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                <b dir="ltr">{fmtNum(v as number)}</b>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function rankOf(scores: Record<string, number>, ids: string[]): string[] {
  return [...ids].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0));
}

const ROW_H = 58;

/** Leaderboard after each question: rows start in the old order and slide to the new one. */
function Leaderboard({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    setMoved(false);
    const t = setTimeout(() => setMoved(true), 450);
    return () => clearTimeout(t);
  }, [view.index]);
  const before = rankOf(view.prevScores, view.playerIds);
  const after = rankOf(view.scores, view.playerIds);
  const order = moved ? after : before;
  // Stage 5.5: everyone is shown; past 6 players in two columns (1-6 on the right).
  const all = view.playerIds;
  const perCol = all.length > 6 ? Math.ceil(all.length / 2) : all.length;
  return (
    <div
      className={styles.leader}
      data-cols={all.length > 6 ? 2 : 1}
      style={{ height: perCol * ROW_H }}
    >
      {all.map((id) => (
        <LeaderRow
          key={id}
          id={id}
          rank={order.indexOf(id)}
          perCol={perCol}
          view={view}
          p={byId.get(id)}
          moved={moved}
          climbed={before.indexOf(id) - after.indexOf(id)}
        />
      ))}
    </div>
  );
}

function LeaderRow({
  id,
  rank,
  perCol,
  view,
  p,
  moved,
  climbed,
}: {
  id: string;
  rank: number;
  perCol: number;
  view: PublicTriviaState;
  p: PublicPlayer | undefined;
  moved: boolean;
  /** Places gained by this question. */
  climbed: number;
}) {
  const score = useTween(view.prevScores[id] ?? 0, view.scores[id] ?? 0, moved);
  const gained = (view.scores[id] ?? 0) - (view.prevScores[id] ?? 0);
  return (
    <div
      className={styles.leaderRow}
      style={{
        transform: `translateY(${(rank % perCol) * ROW_H}px)`,
        ['--col' as string]: Math.floor(rank / perCol),
        ['--pc' as string]: p?.color ?? '#888',
      }}
      data-first={rank === 0 ? '' : undefined}
    >
      <span className={styles.rank}>{rank + 1}</span>
      <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
      <span className={styles.leaderName}>{p?.name ?? id}</span>
      {climbed > 0 && moved && <span className={styles.climb}>▲{climbed}</span>}
      {gained > 0 && <span className={styles.gain}>{ltr(`+${fmtNum(gained)}`)}</span>}
      <span className={styles.leaderScore}>{fmtNum(score)}</span>
    </div>
  );
}

function FinalBoard({ view, byId }: { view: PublicTriviaState; byId: Map<string, PublicPlayer> }) {
  const order = rankOf(view.scores, view.playerIds);
  const prize = potPerPlayer(gameMinutes('trivia')) * view.playerIds.length;
  return (
    <div className={styles.final}>
      <p className={styles.finalTitle}>🏁 סוף הטריוויה!</p>
      <div className={styles.podium}>
        {[1, 0, 2].map((place) => {
          const id = order[place];
          if (!id) return <span key={place} />;
          const p = byId.get(id);
          return (
            <div key={id} className={styles.step} data-place={place + 1}>
              <span className={styles.stepAvatar}>
                <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              </span>
              <span className={styles.stepName}>{p?.name}</span>
              <span className={styles.stepScore}>{fmtNum(view.scores[id] ?? 0)}</span>
              <span className={styles.stepBlock}>{place + 1}</span>
            </div>
          );
        })}
      </div>
      <p className={styles.prizeLine}>🎁 הפרס: {fmtNum(prize)} 🪙 מתחלק לפי הניקוד</p>
      <ReportsDownload />
    </div>
  );
}

/**
 * Stage 4.5 M6: the host flags a wrong or unclear question with the mouse. It is
 * kept on this TV (asked last from now on) and can be downloaded to fix the bank.
 */
function ReportButton({ id, text, category }: { id: string; text: string; category: string }) {
  const [done, setDone] = useState(() => loadTriviaReports().some((r) => r.id === id));
  return (
    <button
      type="button"
      className={styles.report}
      data-done={done ? '' : undefined}
      title="דיווח על שאלה שגויה או לא ברורה"
      disabled={done}
      onClick={() => {
        addTriviaReport({ id, text, category, at: Date.now() });
        setDone(true);
      }}
    >
      {done ? '🚩 דווח' : '🚩 דיווח'}
    </button>
  );
}

function ReportsDownload() {
  const [list] = useState<TriviaReport[]>(() => loadTriviaReports());
  const [ratings] = useState(() => loadTriviaFeedback());
  if (list.length === 0 && ratings.length === 0) return null;
  const download = () => {
    // Stage 5.5: the players' ratings ride along with the host's reports.
    const blob = new Blob([JSON.stringify({ reports: list, ratings }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'trivia-reports.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <button type="button" className={styles.reportsLink} onClick={download}>
      🚩 {list.length} שאלות דווחו · {ratings.length} דירוגים מהטלפונים · ⬇️ הורדה
    </button>
  );
}
