'use client';

import { clockText } from '@/lib/clock';
import React, { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useHostClock } from '@/components/ui/useHostClock';
import { TOWN_SCENE_SPLIT_SECONDS, TOWN_TWO_KILLERS } from '@/lib/economy/config';
import type { PublicPlayer } from '@/lib/protocol';
import type { PublicTownState } from '@/lib/protocol/town';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import shared from '../detective/Detective.module.css';
import {
  type ById,
  CountdownTv,
  nameOf,
  Person,
  useRevealSounds,
  VotePanel,
  VoteRing,
} from '../detective/shared';
import { drawScene, TownView, type Head } from './scene';
import styles from './TownStage.module.css';

const killersText = (n: number) => (n === 1 ? 'רוצח/ת אחד/ת' : `${n} רוצחים`);

/** An avatar as a figure's head, inside the drawing. */
const headOf = (p: PublicPlayer | undefined): Head =>
  function PersonHead(size) {
    return (
      <foreignObject x={-size / 2} y={-size / 2} width={size} height={size}>
        <div className={styles.head} style={{ fontSize: size * 0.88 }}>
          <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
        </div>
      </foreignObject>
    );
  };

/**
 * Stage 19, "עיירה" on the TV. At night it only says that it is night: not who is awake, not
 * how many chose, and not whether the cop still lives.
 */
export function TownStage({
  view,
  saved,
  players,
  pausedAt,
  onHostAction,
}: {
  view: PublicTownState;
  /** This morning's end, from the TV's own state: the public view tells it only when it shows. */
  saved: boolean;
  players: PublicPlayer[];
  pausedAt: number | null;
  onHostAction?: (action: unknown) => void;
}) {
  const byId: ById = new Map(players.map((p) => [p.id, p]));
  const { stage } = view;
  useEffect(() => {
    tableMusic.setFlavor('noir');
    tableMusic.setMood(['night', 'morning', 'reveal'].includes(stage) ? 'tension' : 'lounge');
  }, [stage]);
  useEffect(() => () => tableMusic.stop(), []);
  useEffect(() => {
    if (view.dealt) soundManager.effect('shimmer');
  }, [view.dealt]);
  const winner = view.result?.winner;
  useEffect(() => {
    if (stage === 'night') soundManager.effect('bell');
    if (stage === 'voting' || stage === 'runoff') soundManager.effect('turn');
    if (stage === 'over') soundManager.effect(winner ? 'crown' : 'land');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  const r = view.reveal;
  useRevealSounds(r ? r.step : null, { at: 2, good: !!r?.wasKiller });
  const goneAt = view.gone?.at;
  useEffect(() => {
    if (goneAt) soundManager.effect('aww');
  }, [goneAt]);

  if (stage === 'setup') return <Setup view={view} onHostAction={onHostAction} />;
  if (stage === 'dealing')
    return view.dealt ? (
      <div className={shared.full}>
        <h2 className={shared.title}>
          מסתתרים בעיירה <mark>{killersText(view.total ?? 1)}</mark>
        </h2>
        <div className={shared.dealt}>
          {view.playerIds.map((id, i) => (
            <i key={id} style={{ animationDelay: `${i * 0.05}s` }}>
              🔎
            </i>
          ))}
        </div>
        <p className={shared.lead}>📱 מחזיקים את הקלף, מציצים, ומשחררים</p>
        <p className={shared.sub}>
          הציצו {view.seenCount} מתוך {view.playerIds.length}
        </p>
      </div>
    ) : (
      <CountdownTv now={view.now} endsAt={view.endsAt} match={{ no: 1, of: 1, wins: {} }} />
    );

  const alive = view.playerIds.filter((id) => !view.out.includes(id));
  return (
    <div className={shared.stage}>
      {stage === 'night' && <Night view={view} pausedAt={pausedAt} />}
      {stage === 'morning' && view.morning && (
        <Morning
          key={view.night}
          view={view}
          saved={saved}
          victim={view.morning.victim ? byId.get(view.morning.victim) : undefined}
          pausedAt={pausedAt}
        />
      )}
      {stage === 'talk' && (
        <Talk
          view={view}
          alive={alive}
          byId={byId}
          pausedAt={pausedAt}
          onHostAction={onHostAction}
        />
      )}
      {view.vote && (
        <div className={styles.vote}>
          <VotePanel
            vote={view.vote}
            byId={byId}
            title="🗳️ מי הרוצח/ת?"
            sub="מצביעים בטלפון. מי שלא מצביע/ה, נמנע/ת"
          />
          <Clock view={view} pausedAt={pausedAt} />
        </div>
      )}
      {stage === 'reveal' && r && (
        <div className={`${shared.reveal} ${styles.grow}`}>
          <VoteRing
            ballots={r.ballots}
            players={view.playerIds.filter((id) => id === r.out || !view.out.includes(id))}
            out={r.out}
            byId={byId}
          >
            {r.out && (
              <div className={shared.verdict}>
                <p>
                  <Avatar value={byId.get(r.out)?.avatar} color={byId.get(r.out)?.color} />{' '}
                  {nameOf(byId, r.out)} בחוץ
                </p>
                <div className={shared.flip} data-open={r.step >= 2 ? '' : undefined}>
                  <span className={shared.flipBack}>🔎</span>
                  <span className={shared.flipFront}>
                    {r.wasKiller === null ? (
                      ''
                    ) : r.wasKiller ? (
                      <b className={shared.red}>רוצח/ת!</b>
                    ) : (
                      <b>לא רוצח/ת</b>
                    )}
                  </span>
                </div>
              </div>
            )}
          </VoteRing>
          <p className={shared.verdictLine}>
            {r.tied.length > 1
              ? r.again
                ? `⚖️ תיקו! מצביעים שוב, רק בין ${r.tied.map((id) => nameOf(byId, id)).join(' ו-')}`
                : '⚖️ שוב תיקו. אף אחד לא יוצא היום'
              : !Object.keys(r.ballots).length
                ? '🤐 אף אחד לא הצביע, אז אף אחד לא יוצא'
                : r.step < 1
                  ? 'מי הצביע למי?'
                  : r.step < 2
                    ? 'והקלף אומר...'
                    : r.wasKiller
                      ? '🎉 העפתם רוצח!'
                      : '😬 הוא לא היה רוצח'}
          </p>
        </div>
      )}
      {stage === 'over' && view.result && <Over view={view} byId={byId} />}
      <footer className={shared.foot}>
        <span>👥 {alive.length} בחיים</span>
        {stage !== 'over' && <span>🔪 התחלנו עם {killersText(view.total ?? 1)}</span>}
        {view.gone && stage !== 'over' && stage !== 'morning' && (
          <span>
            📵 {nameOf(byId, view.gone.id)} עזב/ה את העיירה,{' '}
            {view.gone.wasKiller ? 'והיה/תה רוצח/ת!' : 'ולא היה/תה רוצח/ת'}
          </span>
        )}
        {view.stopAfterRound && <span>🚪 המשחק ייגמר אחרי ההצבעה</span>}
      </footer>
    </div>
  );
}

function Setup({
  view,
  onHostAction,
}: {
  view: PublicTownState;
  onHostAction?: (action: unknown) => void;
}) {
  const [count, setCount] = useState(1);
  const two = view.options.includes(2);
  return (
    <div className={shared.full}>
      <h2 className={shared.title}>🏘️ עיירה</h2>
      <div className={shared.setting}>
        <p className={shared.lead}>כמה רוצחים?</p>
        <div className={shared.options}>
          {view.options.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={count === n}
              onClick={() => {
                soundManager.effect('pop');
                setCount(n);
              }}
            >
              <b>{n}</b>
            </button>
          ))}
        </div>
        <p className={shared.sub}>
          {two
            ? `2 רוצחים מומלץ מ-${TOWN_TWO_KILLERS.recommended}`
            : `2 רוצחים אפשר מ-${TOWN_TWO_KILLERS.from} שחקנים`}
        </p>
      </div>
      <p className={shared.lead}>ועוד שוטר/ת אחד/ת. כל השאר תושבים</p>
      <button
        type="button"
        autoFocus
        className={shared.go}
        onClick={() => onHostAction?.({ type: 'deal', count })}
      >
        ▶ מתחילים
      </button>
    </div>
  );
}

function useLeft(view: PublicTownState, pausedAt: number | null): number {
  const now = useHostClock(view.now, pausedAt === null, 200);
  const left = Math.max(0, Math.ceil(((view.endsAt ?? 0) - (pausedAt ?? now)) / 1000));
  useEffect(() => {
    if (left > 0 && left <= 5) soundManager.tick(1 - left / 6);
  }, [left]);
  return left;
}

function Clock({ view, pausedAt }: { view: PublicTownState; pausedAt: number | null }) {
  const left = useLeft(view, pausedAt);
  return (
    <b className={shared.clock} data-low={left <= 10 ? '' : undefined}>
      {clockText(left)}
    </b>
  );
}

/** Seconds since the stage began, on every frame; it stands still while the game is paused. */
function useSceneTime(view: PublicTownState, pausedAt: number | null): number {
  const now = useHostClock(view.now, false);
  const [, frame] = useState(0);
  useEffect(() => {
    if (pausedAt !== null) return;
    let id = requestAnimationFrame(function next() {
      frame((n) => n + 1);
      id = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(id);
  }, [pausedAt]);
  return Math.max(0, ((pausedAt ?? now) - view.stageAt) / 1000);
}

function Night({ view, pausedAt }: { view: PublicTownState; pausedAt: number | null }) {
  const now = useHostClock(view.now, pausedAt === null, 100);
  return (
    <div className={styles.scene} data-testid="town-night">
      <TownView day={0} t={((pausedAt ?? now) % 1e7) / 1000} />
      <div className={styles.sky}>
        <p>לילה {view.night}</p>
        <h2>לילה בעיירה</h2>
        <p>כולם בוחרים בטלפון, בשקט</p>
      </div>
      <span className={styles.timer}>
        <Clock view={view} pausedAt={pausedAt} />
      </span>
    </div>
  );
}

function Morning({
  view,
  saved,
  victim,
  pausedAt,
}: {
  view: PublicTownState;
  saved: boolean;
  victim: PublicPlayer | undefined;
  pausedAt: number | null;
}) {
  const t = useSceneTime(view, pausedAt);
  const m = view.morning!;
  const told = t >= TOWN_SCENE_SPLIT_SECONDS + 1.6;
  // The sounds up to the split are the same whatever comes after it.
  const beat = !m.victim
    ? 0
    : [0.2, 2.2, TOWN_SCENE_SPLIT_SECONDS + 0.1, TOWN_SCENE_SPLIT_SECONDS + 1.6].filter(
        (x) => t >= x,
      ).length;
  useEffect(() => {
    if (!beat) return;
    const fx = ['knock', 'riser', saved ? 'siren' : 'slam', saved ? 'cheer' : 'aww'] as const;
    soundManager.effect(fx[beat - 1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat]);
  useEffect(() => {
    if (!m.victim) soundManager.effect('shimmer');
  }, [m.victim]);
  const day = Math.min(1, t / (m.victim ? 1.1 : 3.4));
  return (
    <div className={styles.scene} data-testid="town-morning">
      <TownView day={day * day * (3 - 2 * day)} t={t}>
        {m.victim && drawScene(m.scene, t, saved, headOf(victim))}
      </TownView>
      {m.victim ? (
        told ? (
          <div className={styles.caption} data-good={saved ? '' : undefined}>
            {saved ? (
              <>
                🚓 השוטר/ת הציל/ה את <bdi>{victim?.name}</bdi>!
              </>
            ) : (
              <>
                👻 <bdi>{victim?.name}</bdi> לא שרד/ה את הלילה
              </>
            )}
          </div>
        ) : (
          <div className={styles.name}>
            <bdi>{victim?.name}</bdi>
          </div>
        )
      ) : (
        <div className={styles.caption} data-good="">
          ☀️ הלילה עבר בשלום
        </div>
      )}
    </div>
  );
}

function Talk({
  view,
  alive,
  byId,
  pausedAt,
  onHostAction,
}: {
  view: PublicTownState;
  alive: string[];
  byId: ById;
  pausedAt: number | null;
  onHostAction?: (action: unknown) => void;
}) {
  return (
    <div className={`${shared.full} ${styles.grow} ${styles.talk}`}>
      <h2 className={shared.title}>💬 מי הרוצח/ת?</h2>
      <span className={styles.big}>
        <Clock view={view} pausedAt={pausedAt} />
      </span>
      <ul className={styles.living}>
        {alive.map((id) => (
          <li key={id}>
            <Person id={id} byId={byId} />
          </li>
        ))}
      </ul>
      <div className={styles.buttons}>
        <button
          type="button"
          className={shared.go}
          onClick={() => {
            soundManager.effect('pop');
            onHostAction?.({ type: 'more' });
          }}
        >
          ⏱ עוד 30 שניות
        </button>
        <button
          type="button"
          autoFocus
          className={shared.go}
          onClick={() => onHostAction?.({ type: 'vote' })}
        >
          🗳️ להצבעה
        </button>
      </div>
    </div>
  );
}

function Over({ view, byId }: { view: PublicTownState; byId: ById }) {
  const { winner, killers, cop, days } = view.result!;
  const name = (id: string) => <bdi>{nameOf(byId, id)}</bdi>;
  return (
    <div className={styles.over}>
      <h2 data-winner={winner ?? 'none'}>
        {winner === 'town'
          ? '🏆 העיירה ניצחה!'
          : winner === 'killers'
            ? killers.length > 1
              ? '🔪 הרוצחים ניצחו!'
              : '🔪 הרוצח/ת ניצח/ה!'
            : '🤝 נגמר בלי מנצחים'}
      </h2>
      <div className={styles.roles}>
        <span data-red="">
          <small>{killers.length > 1 ? 'הרוצחים' : 'הרוצח/ת'}</small>
          {killers.map((id) => (
            <Person key={id} id={id} byId={byId} />
          ))}
        </span>
        <span>
          <small>השוטר/ת</small>
          <Person id={cop} byId={byId} />
        </span>
      </div>
      <ol className={styles.days} data-many={days.length > 5 ? '' : undefined}>
        {days.map((d) => (
          <li key={d.night}>
            <b>לילה {d.night}</b>
            <span>
              {!d.target ? (
                'עבר בשלום'
              ) : d.saved ? (
                <>🚓 {name(d.target)} ניצל/ה</>
              ) : (
                <>👻 {name(d.target)}</>
              )}
              {d.guarded && !d.saved && <small> (השוטר/ת שמר/ה על {name(d.guarded)})</small>}
            </span>
            <span>
              {d.out ? <>🗳️ {name(d.out)} בחוץ</> : '🗳️ אף אחד'}
              {d.gone.map((id) => (
                <React.Fragment key={id}> · 📵 {name(id)}</React.Fragment>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
