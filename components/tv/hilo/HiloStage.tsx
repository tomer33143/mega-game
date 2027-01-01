'use client';

import React, { useEffect } from 'react';
import { Avatar } from '@/components/avatar';
import { cardDataUrl } from '@/components/poker/cardSvg';
import { useHostClock } from '@/components/ui/useHostClock';
import { HILO_FLIP_SECONDS } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import type { HiloDir, PublicHiloState, PublicPlayer } from '@/lib/protocol';
import { soundManager, type EffectName } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { FinalTable, winnerTitle, type FinalRow } from '../FinalTable';
import styles from './Hilo.module.css';

const fmt = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => ltr(n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');

/** Seconds between two cards coming down. */
const DROP = 0.28;

/**
 * גבוה או נמוך on the TV: a lit panel of seven cards. Under it everyone gathers under
 * "higher" or "lower" with their chips, the next card trembles, turns, and only then does
 * the screen say who was right.
 */
export function HiloStage({
  view,
  players,
  pausedAt,
}: {
  view: PublicHiloState;
  players: PublicPlayer[];
  pausedAt?: number | null;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const { stage, open, stageStartedAt, seats, results, guesses } = view;
  const paused = !!pausedAt;
  const hostNow = useHostClock(view.now, !paused, 100);
  const now = pausedAt ?? hostNow;
  const t = (now - stageStartedAt) / 1000;
  const left = Math.max(0, Math.ceil((view.stageEndsAt - now) / 1000));

  useEffect(() => {
    tableMusic.setFlavor('casino');
    return () => tableMusic.stop();
  }, []);
  useEffect(() => {
    tableMusic.setMood(stage === 'lock' || (stage === 'guess' && open >= 5) ? 'tension' : 'lounge');
  }, [stage, open]);

  const wins = Object.values(results ?? {}).filter((r) => r.right).length;
  useEffect(() => {
    if (paused) return;
    const list: Array<[number, EffectName]> = [];
    if (stage === 'deal') {
      for (let i = 0; i < view.cards.length; i++) list.push([0.2 + i * DROP, 'card']);
      list.push([0.3 + view.cards.length * DROP + 0.5, 'reveal']);
    } else if (stage === 'guess') list.push([0, 'turn']);
    else if (stage === 'lock') list.push([0, 'lock'], [0.5, 'drumroll']);
    else if (stage === 'reveal')
      list.push([0.15, 'card'], [HILO_FLIP_SECONDS + 0.1, wins ? 'tada' : 'aww']);
    if (stage === 'reveal' && wins) list.push([HILO_FLIP_SECONDS + 0.6, 'coins']);
    const timers = list
      .map(([s, name]) => [stageStartedAt + s * 1000 - Date.now(), name] as const)
      .filter(([ms]) => ms > -150)
      .map(([ms, name]) => setTimeout(() => soundManager.effect(name), Math.max(0, ms)));
    return () => timers.forEach(clearTimeout);
    // Once per stage (and again after a pause).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, open, paused]);
  useEffect(() => {
    if (stage === 'guess' && left > 0 && left <= 3 && !paused) soundManager.effect('count');
  }, [stage, left, paused]);

  const ids = Object.keys(seats);
  if (stage === 'over') {
    const net = (id: string) => seats[id].chips - seats[id].buyIn;
    const rows: FinalRow[] = [...ids]
      .sort((a, b) => net(b) - net(a))
      .map((id) => ({
        id,
        place: ids.filter((x) => net(x) > net(id)).length + 1,
        total: signed(net(id)),
        note: `נכנס/ה עם ${fmt(seats[id].buyIn)}, יצא/ה עם ${fmt(seats[id].chips)}`,
      }));
    const best = rows.length ? net(rows[0].id) : 0;
    return (
      <div className={styles.stage}>
        <FinalTable
          title={best > 0 ? winnerTitle(rows, byId, 'הרוויח/ה הכי הרבה!') : 'הבית ניצח הפעם!'}
          rows={rows}
          byId={byId}
        >
          <div className={styles.allCards}>
            {view.cards.map(
              (c, i) =>
                c && (
                  // eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL
                  <img key={i} src={cardDataUrl(c, false, false)} alt="" />
                ),
            )}
          </div>
        </FinalTable>
      </div>
    );
  }

  const shown = stage === 'reveal' && t >= HILO_FLIP_SECONDS;
  // The card everybody looks at: the one being guessed, or the one just turned.
  const focus = stage === 'reveal' ? open - 1 : stage === 'guess' || stage === 'lock' ? open : -1;
  const last = stage === 'reveal' ? view.cards[open - 2] : null;
  const same = shown && !!last && view.cards[open - 1]?.[0] === last[0];
  const waiting = ids.filter((id) => !seats[id].out && !view.ready.includes(id));
  const line =
    stage === 'buyin'
      ? 'כמה צ׳יפים מכניסים למשחק?'
      : stage === 'deal'
        ? 'שבעה קלפים על הלוח'
        : stage === 'guess'
          ? view.lastCard
            ? 'הקלף האחרון! גבוה או נמוך?'
            : 'הקלף הבא: גבוה או נמוך?'
          : stage === 'lock'
            ? 'נעול. ועכשיו...'
            : !shown
              ? 'והקלף הוא...'
              : same
                ? 'אותו קלף! כולם מפסידים'
                : wins
                  ? view.cards[open - 1] && upFrom(view) === 'up'
                    ? 'גבוה!'
                    : 'נמוך!'
                  : `${upFrom(view) === 'up' ? 'גבוה' : 'נמוך'}. אף אחד לא צדק!`;

  const people = stage === 'buyin' ? view.eligible : ids;
  return (
    <div className={styles.stage}>
      <header className={styles.band}>
        <span>
          {open > 0
            ? `קלף ${Math.min(view.cards.length, stage === 'reveal' ? open : open + 1)} מתוך ${view.cards.length}`
            : 'צדקתם? ההימור מוכפל'}
        </span>
        <b key={line}>{line}</b>
        <span>
          {view.stopAfterRound
            ? '🚪 הקלף האחרון למשחק'
            : stage === 'guess' && waiting.length > 0
              ? `מחכים ל-${waiting.length}`
              : `${view.strikes} פסילות וחוץ`}
        </span>
      </header>

      <div className={styles.panel}>
        <div className={styles.lamps} aria-hidden />
        <div className={styles.cards}>
          {view.cards.map((c, i) => (
            <Card
              key={i}
              card={c}
              mode={
                stage === 'deal'
                  ? i === 0
                    ? 'first'
                    : 'drop'
                  : i === focus
                    ? stage === 'reveal'
                      ? 'turn'
                      : stage === 'lock'
                        ? 'tremble'
                        : 'next'
                    : c
                      ? i === open - 1 && stage !== 'buyin'
                        ? 'now'
                        : 'past'
                      : 'closed'
              }
              delay={stage === 'deal' ? 0.2 + i * DROP : 0}
              verdict={shown && i === focus ? (same ? 'same' : upFrom(view)) : null}
            />
          ))}
        </div>
        {/* Over the two camps: which card ends each way. */}
        <div className={styles.middle}>
          <p data-dir="up">
            <i>A</i> אס הוא הקלף הכי גבוה
          </p>
          <div
            className={styles.clock}
            data-late={left <= 5 ? '' : undefined}
            data-off={stage === 'guess' || stage === 'buyin' ? undefined : ''}
          >
            {left}
          </div>
          <p data-dir="down">
            <i>2</i> הוא הקלף הכי נמוך
          </p>
        </div>
        <div className={styles.camps}>
          {(['up', 'down'] as const).map((dir) => (
            <Camp
              key={dir}
              dir={dir}
              on={guesses !== null}
              state={shown ? (!same && upFrom(view) === dir ? 'right' : 'wrong') : null}
            >
              {guesses &&
                ids
                  .filter((id) => guesses[id]?.dir === dir)
                  .map((id, k) => {
                    const p = byId.get(id);
                    const { bet } = guesses[id];
                    return (
                      <li key={id} style={{ animationDelay: `${k * 0.07}s` }}>
                        <Avatar value={p?.avatar} color={p?.color} />
                        <b>
                          {shown && bet > 0
                            ? signed(results?.[id]?.delta ?? 0)
                            : bet
                              ? fmt(bet)
                              : 'רק ניחוש'}
                        </b>
                      </li>
                    );
                  })}
            </Camp>
          ))}
        </div>
      </div>

      <ol className={styles.people} data-many={people.length > 8 ? '' : undefined}>
        {people.map((id) => {
          const p = byId.get(id);
          const seat = seats[id];
          const r = results?.[id];
          // Chips and strikes move only when the face of the card is seen.
          const early = stage === 'reveal' && !shown && r;
          const chips = seat ? seat.chips - (early ? r.delta : 0) : 0;
          const strikes = seat ? seat.strikes - (early && !r.right ? 1 : 0) : 0;
          const out = seat?.out && !early ? seat.out : null;
          const state =
            stage === 'buyin'
              ? seat
                ? 'in'
                : view.skipped.includes(id)
                  ? 'out'
                  : 'wait'
              : out
                ? out === 'cap'
                  ? 'safe'
                  : 'out'
                : stage === 'guess'
                  ? view.ready.includes(id)
                    ? 'in'
                    : 'wait'
                  : shown && r
                    ? r.right
                      ? 'right'
                      : 'wrong'
                    : undefined;
          return (
            <li key={id} data-state={state}>
              <Avatar value={p?.avatar} color={p?.color} />
              <b dir="auto">{p?.name ?? '?'}</b>
              <span>
                {seat ? `${fmt(chips)} 🪙` : view.skipped.includes(id) ? 'לא הפעם' : 'בוחר/ת...'}
              </span>
              {seat && (
                <em
                  aria-label={`${strikes} פסילות`}
                  className={shown && r && !r.right ? styles.struck : undefined}
                >
                  {out === 'cap'
                    ? '🧢 בתקרה'
                    : Array.from({ length: view.strikes }, (_, k) => (
                        <i key={k} data-on={k < strikes ? '' : undefined}>
                          ✕
                        </i>
                      ))}
                </em>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const RANKS = '23456789TJQKA';
/** Which way the last card went (only asked when it is not the same card). */
function upFrom(view: PublicHiloState): HiloDir {
  const a = view.cards[view.open - 2];
  const b = view.cards[view.open - 1];
  return a && b && RANKS.indexOf(b[0]) > RANKS.indexOf(a[0]) ? 'up' : 'down';
}

type CardMode = 'closed' | 'drop' | 'first' | 'past' | 'now' | 'next' | 'tremble' | 'turn';

function Card({
  card,
  mode,
  delay,
  verdict,
}: {
  card: string | null;
  mode: CardMode;
  delay: number;
  verdict: HiloDir | 'same' | null;
}) {
  return (
    <div className={styles.slot} data-mode={mode} style={{ ['--d' as string]: `${delay}s` }}>
      <div className={styles.card}>
        <div className={styles.back} aria-hidden>
          <span>
            <i>▲</i>
            <i>▼</i>
          </span>
        </div>
        {card && (
          <div className={styles.face}>
            {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL */}
            <img src={cardDataUrl(card, false, false)} alt={card} />
          </div>
        )}
      </div>
      {mode === 'next' && <b className={styles.ask}>?</b>}
      {verdict && (
        <b className={styles.verdict} data-v={verdict}>
          {verdict === 'up' ? '▲' : verdict === 'down' ? '▼' : '='}
        </b>
      )}
    </div>
  );
}

function Camp({
  dir,
  on,
  state,
  children,
}: {
  dir: HiloDir;
  on: boolean;
  state: 'right' | 'wrong' | null;
  children: React.ReactNode;
}) {
  const many = React.Children.count(children) > 5;
  return (
    <section
      className={styles.camp}
      data-dir={dir}
      data-on={on ? '' : undefined}
      data-state={state ?? undefined}
    >
      <h3>
        <i>{dir === 'up' ? '▲' : '▼'}</i>
        {dir === 'up' ? 'גבוה' : 'נמוך'}
      </h3>
      <ul data-many={many ? '' : undefined}>{children}</ul>
    </section>
  );
}
