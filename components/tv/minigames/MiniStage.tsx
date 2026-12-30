'use client';

import { inkOf } from '@/lib/avatar';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PublicBrawlWorld,
  PublicMiniState,
  PublicPlayer,
  PublicFlagWorld,
  PublicHexWorld,
  PublicPongWorld,
  PublicRaceWorld,
  PublicShooterWorld,
  PublicSnakeWorld,
  PublicSoccerWorld,
  PublicVolleyWorld,
  SoccerSide,
} from '@/lib/protocol';
import { STEP_MS, type RtInput } from '@/lib/minigames/core';
import {
  BRAWL_RADIUS,
  SHOOTER_TEAM,
  SNAKE_FINAL_SECONDS,
  SOCCER_REPLAY,
  VOLLEY_SCORE,
  WEAK_NET,
} from '@/lib/economy/config';
import { frames, linkInfo, liveInputs } from '@/components/minigames/feed';
import { Avatar } from '@/components/avatar';
import { MAP_NAME } from '@/lib/games/shooter/map';
import { debugEnabled } from '@/lib/debug/log';
import { BoardFinal, LiveMoments, leaderOf } from './LiveMoments';
import { drawSnake, resetSnakeCamera } from './drawSnake';
import { drawShooter, resetShooterFx } from './drawShooter';
import {
  RoundDots,
  ShooterRound,
  ShooterSetup,
  ShooterStorm,
  ShooterTeamsFinal,
} from './ShooterPanels';
import { drawSoccer, resetSoccerPitch, TEAM_COLOR } from './drawSoccer';
import { PenaltyStage, SoccerBreak, SoccerSetup } from './SoccerPanels';
import soccerStyles from './Soccer.module.css';
import { WeakWifiIcon } from '@/components/ui/WeakWifi';
import { FitBox } from '@/components/ui/FitBox';
import { drawBrawl, resetBrawlFx } from './drawBrawl';
import { BrawlCards, BrawlFinal, BrawlTable } from './BrawlPanels';
import { drawRace, resetRaceFx } from './drawRace';
import { Lights, RaceFinal, RaceList, RaceSetup, RaceTable, TrackCard } from './RacePanels';
import { drawFlag, resetFlagFx } from './drawFlag';
import { FlagFinal, FlagOverlay, FlagScoreDots } from './FlagPanels';
import { drawPong, resetPongFx } from './drawPong';
import { drawHex, resetHexFx, shapeName } from './drawHex';
import { HexCards, HexFinal, HexTable } from './HexPanels';
import { drawVolley, resetVolleyFx } from './drawVolley';
import { VolleyFinal, VolleyOverlay } from './VolleyPanels';
import { PongBanner, PongHow, PongFinal, PongOut, PongTags } from './PongPanels';
import { MINI_SONG, MiniSound } from '@/lib/minigames/sound';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './MiniStage.module.css';

/**
 * Stage 11: the TV's arena for the realtime mini games. A 2D canvas (the plan offered
 * PixiJS; one canvas with a pre-drawn background keeps 60 fps with 8 players and adds
 * no library) redrawn every animation frame from the host's live feed: the world is
 * 30 steps a second, and the frame is drawn one step behind, between the last two
 * steps, so movement is smooth at 60 fps. Around it, plain React: the clock, the
 * scoreboard, the kill feed and the ready / countdown / over covers.
 */

export interface DrawCtx<W> {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
  cur: W;
  prev: W | null;
  /** 0..1 between `prev` and `cur`. */
  t: number;
  /** Host time of `cur`, and the time being drawn. */
  curAt: number;
  renderAt: number;
  /** Host time now (for timers and blinking). */
  now: number;
  /** The newest input of every phone (the race draws with it). */
  live: Readonly<Record<string, RtInput>>;
  /** The first place alone (a crown), or null. */
  leader: string | null;
  colorOf: (id: string) => string;
  nameOf: (id: string) => string;
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const TEAM_NAME: Record<SoccerSide, string> = { red: 'האדומים', blue: 'הכחולים' };

export function MiniStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicMiniState;
  players: PublicPlayer[];
  /** The TV's own game actions (soccer: "split us"). */
  onHostAction?: (action: unknown) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [fps, setFps] = useState(0);
  const debug = useMemo(() => debugEnabled(), []);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const lookRef = useRef(byId);
  lookRef.current = byId;

  // --- the draw loop ------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current!;
    const box = boxRef.current!;
    const g = canvas.getContext('2d', { alpha: false })!;
    let raf = 0;
    let w = 0;
    let h = 0;
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = box.clientWidth;
      h = box.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(box);
    resetSnakeCamera();
    resetSoccerPitch();
    resetShooterFx();
    resetBrawlFx();
    resetRaceFx();
    resetPongFx();
    resetFlagFx();
    resetHexFx();
    resetVolleyFx();
    const sound = new MiniSound(soundManager);
    let frameCount = 0;
    let fpsAt = performance.now();
    const colorOf = (id: string) => lookRef.current.get(id)?.color ?? '#999';
    const nameOf = (id: string) => lookRef.current.get(id)?.name ?? '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = Date.now();
      const { prev, cur } = frames<PublicMiniState>();
      const v = viewRef.current;
      const curView = cur?.view ?? v;
      sound.frame(curView, now);
      const world = curView.world;
      if (!world) return;
      // The shootout has a scene of its own over this canvas.
      if ((world as Partial<PublicSoccerWorld>).pens && curView.kind === 'soccer') return;
      const renderAt = now - STEP_MS;
      let t = 1;
      if (prev && cur && cur.at > prev.at)
        t = Math.max(0, Math.min(1, (renderAt - prev.at) / (cur.at - prev.at)));
      const base = {
        g,
        w,
        h,
        live: liveInputs(),
        prev: (prev?.view.world ?? null) as never,
        t,
        curAt: cur?.at ?? now,
        renderAt,
        now,
        leader: v.fight === 'teams' ? null : leaderOf(v),
        colorOf,
        nameOf,
      };
      if (curView.kind === 'snake') drawSnake({ ...base, cur: world as PublicSnakeWorld });
      else if (curView.kind === 'soccer') drawSoccer({ ...base, cur: world as PublicSoccerWorld });
      else if (curView.kind === 'brawl') drawBrawl({ ...base, cur: world as PublicBrawlWorld });
      else if (curView.kind === 'race') drawRace({ ...base, cur: world as PublicRaceWorld });
      else if (curView.kind === 'capture_flag')
        drawFlag({ ...base, cur: world as PublicFlagWorld });
      else if (curView.kind === 'pong') drawPong({ ...base, cur: world as PublicPongWorld });
      else if (curView.kind === 'hexfall') drawHex({ ...base, cur: world as PublicHexWorld });
      else if (curView.kind === 'volleyball')
        drawVolley({ ...base, cur: world as PublicVolleyWorld });
      else drawShooter({ ...base, cur: world as PublicShooterWorld });
      frameCount += 1;
      const pn = performance.now();
      if (pn - fpsAt >= 1000) {
        setFps(Math.round((frameCount * 1000) / (pn - fpsAt)));
        frameCount = 0;
        fpsAt = pn;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // --- around the arena --------------------------------------------------------------------------
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);
  const now = Date.now();
  const brawl = view.kind === 'brawl' ? (view.world as PublicBrawlWorld | undefined) : undefined;
  const race = view.kind === 'race' ? (view.world as PublicRaceWorld | undefined) : undefined;
  const pong = view.kind === 'pong' ? (view.world as PublicPongWorld | undefined) : undefined;
  const flag = view.kind === 'capture_flag';
  const fw = flag ? (view.world as PublicFlagWorld | undefined) : undefined;
  const hex = view.kind === 'hexfall' ? (view.world as PublicHexWorld | undefined) : undefined;
  const volley = view.kind === 'volleyball';
  const vw = volley ? (view.world as PublicVolleyWorld | undefined) : undefined;
  const shooter = view.kind === 'shooter';
  const roof = shooter ? (view.world as PublicShooterWorld | undefined) : undefined;
  /** The roof in teams: rounds instead of one clock. */
  const squads = shooter && view.fight === 'teams';
  const leadLap = race ? Math.max(0, ...race.cars.map((c) => c.lap)) : 0;
  const lastLap = !!race && race.moment === 'race' && leadLap >= race.laps - 1;
  const soccer = view.kind === 'soccer';
  // Brawl and the race have rounds of their own, not one clock.
  const left =
    view.phase === 'play' && !brawl && !race && !pong && !flag && !hex && !volley && !squads
      ? soccer
        ? view.until
          ? view.until - now
          : null
        : view.endsAt - now
      : view.phase === 'play' && fw
        ? fw.until - now
        : null;
  const final = view.kind === 'snake' && left !== null && left <= SNAKE_FINAL_SECONDS * 1000;
  // The song gets busier as the round does: waiting, playing, the last half minute.
  const heat =
    view.phase === 'play'
      ? (left !== null && left < 30_000) ||
        (brawl && (brawl.round === brawl.rounds || brawl.radius < 9)) ||
        lastLap ||
        (pong && pong.layout.shape === 'square') ||
        (hex && (hex.rush || hex.round === hex.rounds)) ||
        !!vw?.matchPoint ||
        (squads && roof && Math.max(roof.score.red, roof.score.blue) === SHOOTER_TEAM.toWin - 1)
        ? 3
        : 2
      : view.phase === 'over'
        ? 3
        : 1;
  useEffect(() => {
    tableMusic.setFlavor(MINI_SONG[view.kind] ?? 'arcade');
    tableMusic.setHeat(heat);
    tableMusic.setMood('lounge');
  }, [view.kind, heat]);
  useEffect(() => () => tableMusic.stop(), []);
  const board = view.board;
  const events = (
    view.kind === 'soccer' || flag || volley
      ? []
      : ((view.world as { events?: Array<{ at: number; killer: string | null; victim: string }> })
          ?.events ?? [])
  )
    .filter((e) => now - e.at < 6000)
    .slice(-5);
  const links = linkInfo();
  const slow = view.playerIds.filter((id) => {
    const l = links.get(id);
    return l && now - l.lastInputAt < 3000 && l.rttMs !== null && l.rttMs > WEAK_NET.rttMs;
  });
  /** Two teams, picked before the start. */
  const sides = soccer || flag || volley || squads;
  const sw = soccer ? (view.world as PublicSoccerWorld | undefined) : undefined;
  const lastGoal = sw && sw.moment === 'goal' ? sw.events[sw.events.length - 1] : null;
  const teams = view.teams ?? {};
  const score = view.score ?? { red: 0, blue: 0 };

  const shooterSetup = shooter && view.phase === 'ready' && (
    <ShooterSetup
      mode={view.fight ?? 'solo'}
      picked={!!view.picked}
      canTeams={view.playerIds.length >= SHOOTER_TEAM.minPlayers}
      roof={view.roof ?? 'any'}
      onAction={onHostAction}
    />
  );

  return (
    <div className={styles.stage} data-kind={view.kind} data-squads={squads || undefined}>
      <div className={styles.top}>
        <div
          className={styles.sign}
          data-empty={
            !sides && (view.phase === 'ready' || (view.phase === 'over' && !brawl && !hex))
              ? ''
              : undefined
          }
        >
          {sides && (
            <span className={styles.scoreBox} dir="ltr">
              <i style={{ background: TEAM_COLOR.red }}>{TEAM_NAME.red}</i>
              {flag && <FlagScoreDots n={score.red} />}
              {squads && <RoundDots n={score.red} />}
              <b>{score.red}</b>
              <span>:</span>
              <b>{score.blue}</b>
              {flag && <FlagScoreDots n={score.blue} />}
              {squads && <RoundDots n={score.blue} />}
              <i style={{ background: TEAM_COLOR.blue }}>{TEAM_NAME.blue}</i>
            </span>
          )}
          <span className={styles.clock} data-final={final ? '' : undefined}>
            {left !== null ? `⏱ ${fmt(left)}` : ''}
            {soccer && view.phase === 'play' && view.part === 'extra' && left !== null && (
              <b className={styles.finalTag}>הארכה</b>
            )}
            {soccer && view.moment === 'pens' && view.phase === 'play' && '🥅 פנדלים'}
            {brawl && view.phase !== 'ready' && (
              <>
                סיבוב {brawl.round} מתוך {brawl.rounds}
                <small
                  className={styles.shrink}
                  data-hot={brawl.radius < BRAWL_RADIUS[0][1] ? '' : undefined}
                >
                  {brawl.moment !== 'fight' || view.phase !== 'play'
                    ? ''
                    : brawl.t < BRAWL_RADIUS[1][0]
                      ? `הזירה מתכווצת בעוד ${Math.ceil(BRAWL_RADIUS[1][0] - brawl.t)}`
                      : '⚠️ הזירה מתכווצת!'}
                </small>
              </>
            )}
            {squads && roof && view.phase !== 'ready' && (
              <>
                סיבוב {roof.round} מתוך {roof.rounds}
                <small className={styles.shrink}>{MAP_NAME[roof.map]}</small>
              </>
            )}
            {hex && view.phase !== 'ready' && (
              <>
                סיבוב {hex.round} מתוך {hex.rounds} · {shapeName(hex.shape)}
                <small className={styles.shrink} data-hot={hex.rush ? '' : undefined}>
                  {hex.moment !== 'fight' || view.phase !== 'play'
                    ? ''
                    : hex.rush
                      ? '⚠️ הקצוות נשברים לבד!'
                      : `נשארו ${hex.players.filter((p) => p.alive).length}`}
                </small>
              </>
            )}
            {pong &&
              view.phase === 'play' &&
              (pong.layout.shape === 'square'
                ? pong.players.length > 2
                  ? '🏆 גמר'
                  : 'אחד על אחד'
                : `נשארו ${pong.layout.ring.length}`)}
            {race && view.phase === 'play' && (
              <>
                מרוץ {race.race} מתוך {race.races}
                {race.moment === 'race' && (
                  <small className={styles.shrink} data-hot={race.graceUntil ? '' : undefined}>
                    {race.graceUntil
                      ? `⏱ עוד ${Math.max(0, Math.ceil((race.graceUntil - now) / 1000))} שניות לסיים`
                      : lastLap
                        ? '🏁 הקפה אחרונה!'
                        : `הקפה ${leadLap + 1} מתוך ${race.laps}`}
                  </small>
                )}
              </>
            )}
            {final && <b className={styles.finalTag}>🔥 אוכל כפול!</b>}
          </span>
        </div>
        <span className={styles.hint} data-known={now - view.startedAt > 25_000 ? '' : undefined}>
          {soccer && view.moment === 'pens'
            ? ''
            : soccer
              ? 'האדומים תוקפים ימינה, הכחולים שמאלה'
              : volley
                ? `ראשונים ל-${VOLLEY_SCORE.to} · הטבעת מראה איפה הכדור ייפול`
                : hex
                  ? '3 שכבות לכל אריח, ואז חור'
                  : flag
                    ? '3 דגלים מנצחים · תופסים רק בחצי שלכם'
                    : pong
                      ? '3 החמצות וחוץ · קצה המחבט מסובב את הכדור'
                      : race
                        ? 'ברקס לפני פנייה חדה · ⚡ לישורת'
                        : brawl
                          ? 'יותר אחוזים = עפים רחוק יותר 🥊'
                          : squads
                            ? 'אין חזרה באמצע סיבוב · הקבוצה האחרונה על הגג לוקחת אותו'
                            : shooter
                              ? '🎯 נקודה על כל פגיעה · 💀 פחות נקודה כשנפסלים'
                              : 'הנקודות: האורך הכי גדול'}
        </span>
      </div>

      <div className={styles.main}>
        <div ref={boxRef} className={styles.arena}>
          <canvas ref={canvasRef} className={styles.canvas} />
          {events.length > 0 && (
            <ul className={styles.feed}>
              {events.map((e) => (
                <li key={`${e.at}-${e.victim}`}>
                  {e.killer ? (
                    <>
                      <b style={{ color: inkOf(byId.get(e.killer)?.color) }}>
                        {byId.get(e.killer)?.name}
                      </b>
                      {shooter ? ' 🔫 ' : brawl ? ' 🥊 ' : hex ? ' 🫸 ' : ' ✂️ '}
                      <b style={{ color: inkOf(byId.get(e.victim)?.color) }}>
                        {byId.get(e.victim)?.name}
                      </b>
                    </>
                  ) : (
                    <>
                      <b style={{ color: inkOf(byId.get(e.victim)?.color) }}>
                        {byId.get(e.victim)?.name}
                      </b>{' '}
                      {brawl || hex ? '🕳️' : '💥'}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {slow.length > 0 && (
            <div className={styles.slow}>
              <WeakWifiIcon size="1.6em" /> חיבור חלש:{' '}
              {slow.map((id) => byId.get(id)?.name).join(', ')}
            </div>
          )}
          <LiveMoments view={view} left={left} byId={byId} />
          {soccer && view.phase === 'play' && left !== null && left > 0 && left <= 10_000 && (
            <div className={soccerStyles.last} key={Math.ceil(left / 1000)} aria-hidden>
              {Math.ceil(left / 1000)}
            </div>
          )}
          {sw && view.phase === 'play' && sw.moment === 'break' && (
            <SoccerBreak world={sw} now={now} />
          )}
          {sw?.pens && view.phase === 'play' && <PenaltyStage view={view} byId={byId} />}
          {lastGoal && now - lastGoal.at > SOCCER_REPLAY.fromMs && (
            <div className={soccerStyles.replay}>↺ הילוך חוזר</div>
          )}
          {lastGoal && (
            <div
              className={styles.goal}
              data-small={now - lastGoal.at > SOCCER_REPLAY.fromMs - 200 ? '' : undefined}
              key={lastGoal.at}
              style={{ ['--team' as string]: TEAM_COLOR[lastGoal.team] }}
            >
              <b>{lastGoal.own ? 'גול עצמי!' : 'גוֹל!'}</b>
              <span>
                {lastGoal.scorer && (
                  <span style={{ color: inkOf(byId.get(lastGoal.scorer)?.color) }}>
                    {byId.get(lastGoal.scorer)?.name}
                  </span>
                )}
                {lastGoal.assist && <> · בישול: {byId.get(lastGoal.assist)?.name}</>}
              </span>
              <small dir="ltr">
                {score.red} : {score.blue}
              </small>
            </div>
          )}
          {sides && view.phase === 'ready' && (
            <Cover key="teams">
              <b>
                {flag ? '🚩' : volley ? '🏐' : squads ? '🛡️' : '⚽'} בוחרים קבוצה בטלפון, ומסובבים
                לרוחב
              </b>
              <div className={styles.teams}>
                {(['red', 'blue'] as const).map((side) => (
                  <div
                    key={side}
                    className={styles.teamCol}
                    style={{ ['--team' as string]: TEAM_COLOR[side] }}
                  >
                    <h3>{side === 'red' ? 'הקבוצה האדומה' : 'הקבוצה הכחולה'}</h3>
                    {view.playerIds
                      .filter((id) => teams[id] === side)
                      .map((id) => {
                        const p = byId.get(id);
                        const ok = view.ready.includes(id);
                        return (
                          <span key={id} className={styles.teamChip}>
                            <span className={styles.av34}>
                              {p && <Avatar value={p.avatar} color={p.color} />}
                            </span>
                            <span>{p?.name}</span>
                            <i>{ok ? '✅' : '⏳'}</i>
                          </span>
                        );
                      })}
                  </div>
                ))}
              </div>
              {view.teamsProblem && <span className={styles.problem}>⚠️ {view.teamsProblem}</span>}
              {soccer && (
                <SoccerSetup
                  mode={view.mode ?? 'regular'}
                  picked={!!view.picked}
                  onPick={onHostAction && ((mode) => onHostAction({ type: 'mode', mode }))}
                />
              )}
              {squads && shooterSetup}
              {onHostAction && (
                <button
                  type="button"
                  className={styles.splitBtn}
                  onClick={() => onHostAction({ type: 'split' })}
                >
                  🎲 חלק אותנו
                </button>
              )}
              <small>
                {soccer && !view.picked
                  ? 'בוחרים סוג משחק, ומתחילים כשכולם מוכנים, או בעוד'
                  : 'מתחילים כשכולם מוכנים והקבוצות הוגנות, או בעוד'}{' '}
                {Math.max(0, Math.ceil((view.readyUntil - now) / 1000))} שניות
              </small>
            </Cover>
          )}
          {race && view.phase === 'ready' && (
            <RaceSetup
              world={race}
              onPick={onHostAction && ((races) => onHostAction({ type: 'races', races }))}
            />
          )}
          {!sides && view.phase === 'ready' && (
            <Cover race={!!race}>
              <b>📱 מסך מלא ומסובבים את הטלפון לרוחב</b>
              {pong && <PongHow square={pong.layout.shape === 'square'} />}
              {shooterSetup}
              <div className={styles.readyRow}>
                {view.playerIds.map((id) => {
                  const p = byId.get(id);
                  const ok = view.ready.includes(id);
                  return (
                    <span key={id} className={styles.readyChip} data-ok={ok ? '' : undefined}>
                      {p && (
                        <span className={styles.av44}>
                          <Avatar value={p.avatar} color={p.color} />
                        </span>
                      )}
                      <small>{p?.name}</small>
                      <i>{ok ? '✅' : '⏳'}</i>
                    </span>
                  );
                })}
              </div>
              <small>
                {(race && !race.picked) || (shooter && view.picked === false)
                  ? 'מתחילים כשבוחרים וכולם מוכנים, או בעוד'
                  : 'מתחילים כשכולם מוכנים, או בעוד'}{' '}
                {Math.max(0, Math.ceil((view.readyUntil - now) / 1000))} שניות
              </small>
            </Cover>
          )}
          {race && view.phase === 'countdown' && <TrackCard id={race.track} laps={race.laps} />}
          {race && view.phase === 'play' && <Lights world={race} />}
          {race && view.phase === 'play' && race.moment === 'table' && (
            <RaceTable key={race.race} world={race} byId={byId} />
          )}
          {race && view.phase === 'over' && <RaceFinal board={board} byId={byId} />}
          {pong && view.phase !== 'ready' && view.phase !== 'over' && (
            <>
              <PongTags world={pong} byId={byId} />
              <PongOut world={pong} byId={byId} />
              {(view.phase === 'countdown' ||
                now - view.startedAt < 9000 ||
                pong.moment === 'final') && (
                <PongHow sides square={pong.layout.shape === 'square'} />
              )}
              {view.phase === 'play' && <PongBanner world={pong} byId={byId} now={now} />}
            </>
          )}
          {hex && view.phase === 'play' && hex.moment === 'countdown' && (
            <div className={styles.countdown} key={Math.ceil((hex.momentUntil - now) / 1000)}>
              {Math.max(1, Math.ceil((hex.momentUntil - now) / 1000))}
            </div>
          )}
          {hex && view.phase === 'play' && hex.moment === 'table' && (
            <HexTable key={hex.round} world={hex} byId={byId} />
          )}
          {hex && view.phase === 'over' && <HexFinal board={board} byId={byId} />}
          {squads && roof && view.phase === 'play' && (
            <>
              <ShooterStorm at={roof.stormAt} now={now} />
              {roof.moment === 'countdown' && (
                <div className={styles.countdown} key={Math.ceil((roof.momentUntil - now) / 1000)}>
                  {Math.max(1, Math.ceil((roof.momentUntil - now) / 1000))}
                </div>
              )}
              {roof.moment === 'table' && (
                <ShooterRound key={roof.round} world={roof} byId={byId} now={now} />
              )}
            </>
          )}
          {squads && roof && view.phase === 'over' && <ShooterTeamsFinal view={view} byId={byId} />}
          {vw && view.phase === 'play' && <VolleyOverlay world={vw} byId={byId} />}
          {vw && view.phase === 'over' && <VolleyFinal view={view} byId={byId} />}
          {fw && view.phase === 'play' && <FlagOverlay world={fw} byId={byId} now={now} />}
          {fw && view.phase === 'over' && <FlagFinal view={view} byId={byId} />}
          {pong && view.phase === 'over' && <PongFinal board={board} byId={byId} />}
          {!race && view.phase === 'countdown' && (
            <div className={styles.countdown} key={Math.ceil((view.countdownEnds - now) / 1000)}>
              {Math.max(1, Math.ceil((view.countdownEnds - now) / 1000))}
            </div>
          )}
          {brawl && view.phase === 'play' && brawl.moment === 'countdown' && (
            <div className={styles.countdown} key={Math.ceil((brawl.momentUntil - now) / 1000)}>
              {Math.max(1, Math.ceil((brawl.momentUntil - now) / 1000))}
            </div>
          )}
          {brawl && view.phase === 'play' && brawl.moment === 'table' && (
            <BrawlTable key={brawl.round} world={brawl} byId={byId} />
          )}
          {brawl && view.phase === 'over' && <BrawlFinal board={board} byId={byId} />}
          {soccer && view.phase === 'over' && (
            <SoccerSummary log={sw?.log ?? []} score={score} pens={sw?.pens ?? null} byId={byId} />
          )}
          {!sides && !brawl && !race && !pong && !hex && view.phase === 'over' && (
            <BoardFinal view={view} byId={byId} />
          )}
          {debug && (
            <div className={styles.debug}>
              {fps} fps ·{' '}
              {view.playerIds
                .map((id) => {
                  const l = links.get(id);
                  if (!l) return null;
                  return `${byId.get(id)?.name}: ${l.rttMs !== null ? `${l.rttMs}ms ` : ''}${l.rate}/s`;
                })
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
        </div>

        {brawl && <BrawlCards world={brawl} board={board} byId={byId} />}
        {hex && <HexCards world={hex} board={board} byId={byId} />}
        {race && <RaceList world={race} byId={byId} />}
        {!sides && !brawl && !race && !pong && !hex && (
          <ol className={styles.board}>
            {board.map((r, i) => {
              const p = byId.get(r.id);
              return (
                <li key={r.id} data-dead={r.alive ? undefined : ''}>
                  <span className={styles.place}>{i + 1}</span>
                  <span className={styles.av34}>
                    {p && <Avatar value={p.avatar} color={p.color} />}
                  </span>
                  <span className={styles.name} style={{ color: inkOf(p?.color) }}>
                    {soccer && (
                      <i
                        className={styles.teamDot}
                        style={{ background: TEAM_COLOR[teams[r.id] ?? 'red'] }}
                      />
                    )}
                    {p?.name}
                  </span>
                  <b className={styles.score} dir="ltr">
                    {r.score < 0 ? `−${-r.score}` : r.score}
                  </b>
                  <small className={styles.sub}>
                    {soccer
                      ? `🅰️${r.deaths}`
                      : shooter
                        ? `🎯${r.kills} 💀${r.deaths}`
                        : `⚔️${r.kills}`}
                    {!r.alive && ' ⏳'}
                  </small>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

/** The star of the match: goals count twice as much as passes. Alone at the top, or nobody. */
function starOf(log: PublicSoccerWorld['log']): string | null {
  const worth = new Map<string, number>();
  const add = (id: string | null, n: number) => id && worth.set(id, (worth.get(id) ?? 0) + n);
  for (const g of log) {
    if (!g.own) add(g.scorer, 2);
    add(g.assist, 1);
  }
  const [a, b] = [...worth.entries()].sort((x, y) => y[1] - x[1]);
  return a && a[1] > (b?.[1] ?? 0) ? a[0] : null;
}

/** One line for each player who had a part in the goals of a team, the best first. */
function scorersOf(goals: PublicSoccerWorld['log']) {
  const all = new Map<
    string | null,
    { id: string | null; goals: number[]; own: number[]; assists: number }
  >();
  const of = (id: string | null) => {
    const p = all.get(id) ?? { id, goals: [], own: [], assists: 0 };
    all.set(id, p);
    return p;
  };
  for (const g of goals) {
    of(g.scorer)[g.own ? 'own' : 'goals'].push(g.t);
    if (g.assist) of(g.assist).assists += 1;
  }
  return [...all.values()].sort(
    (a, b) =>
      b.goals.length - a.goals.length || b.assists - a.assists || a.own.length - b.own.length,
  );
}

/** What is said over the arena before a round: it shrinks when a small TV has no room for it. */
function Cover({ race = false, children }: { race?: boolean; children: React.ReactNode }) {
  if (race)
    return (
      <div className={styles.cover} data-race="">
        {children}
      </div>
    );
  return (
    <div className={styles.cover} data-fit="">
      <FitBox label="mini-ready" minScale={0.4}>
        <div className={styles.coverBody}>{children}</div>
      </FitBox>
    </div>
  );
}

/** Up to this many goals of one team are told one by one. */
const SUM_ONE_LIST = 5;

/** Soccer's end screen: the final score, who won, and every goal by team, with its time. */
function SoccerSummary({
  log,
  score,
  pens,
  byId,
}: {
  log: PublicSoccerWorld['log'];
  pens: PublicSoccerWorld['pens'];
  score: Record<SoccerSide, number>;
  byId: Map<string, PublicPlayer>;
}) {
  const winner =
    pens?.winner ?? (score.red > score.blue ? 'red' : score.blue > score.red ? 'blue' : null);
  const teamGoals = (side: SoccerSide) => log.filter((g) => g.team === side);
  const tag = (id: string | null) => {
    const p = id ? byId.get(id) : undefined;
    if (!p) return <span>?</span>;
    return (
      <span className={styles.sumWho}>
        <span className={styles.av34}>
          <Avatar value={p.avatar} color={p.color} />
        </span>
        <b style={{ color: inkOf(p.color) }}>{p.name}</b>
      </span>
    );
  };
  const star = starOf(log);
  // Many goals: a line for each player instead of one for each goal. `FitBox` does the rest.
  const most = Math.max(...(['red', 'blue'] as const).map((s) => teamGoals(s).length));
  const many = most > SUM_ONE_LIST;
  return (
    <div className={styles.summary}>
      <FitBox label="soccer-summary" minScale={0.4}>
        <div className={styles.sumBody} data-many={many ? '' : undefined}>
          <div className={styles.sumHead}>
            <span className={styles.sumTitle}>
              {winner ? `🏆 ${TEAM_NAME[winner]} ניצחו!` : '🤝 תיקו!'}
            </span>
            <span className={styles.scoreBox} dir="ltr">
              <i style={{ background: TEAM_COLOR.red }}>{TEAM_NAME.red}</i>
              <b>{score.red}</b>
              <span>:</span>
              <b>{score.blue}</b>
              <i style={{ background: TEAM_COLOR.blue }}>{TEAM_NAME.blue}</i>
            </span>
            {pens && (
              <span className={styles.sumPens}>
                🥅 בפנדלים{' '}
                <b dir="ltr">
                  {pens.score.red} : {pens.score.blue}
                </b>
              </span>
            )}
          </div>
          {star && <span className={styles.star}>⭐ כוכב/ת המשחק: {tag(star)}</span>}
          <div className={styles.sumCols}>
            {(['red', 'blue'] as const).map((side) => {
              const goals = teamGoals(side);
              return (
                <div
                  key={side}
                  className={styles.sumCol}
                  data-win={winner === side ? '' : undefined}
                  style={{ ['--team' as string]: TEAM_COLOR[side] }}
                >
                  <h3>
                    {side === 'red' ? 'הקבוצה האדומה' : 'הקבוצה הכחולה'} · {goals.length} ⚽
                  </h3>
                  {goals.length === 0 && <small>בלי גולים הפעם</small>}
                  <div className={styles.sumList}>
                    {many
                      ? scorersOf(goals).map((p) => (
                          <div key={p.id ?? '?'} className={styles.sumGoal}>
                            {tag(p.id)}
                            {p.goals.length > 0 && <b>⚽ {p.goals.length}</b>}
                            {p.assists > 0 && <b>🅰️ {p.assists}</b>}
                            {p.own.length > 0 && <b>🙈 גול עצמי {p.own.length}</b>}
                            <span className={styles.sumTimes} dir="ltr">
                              {[...p.goals, ...p.own].map((t, i) => (
                                <time key={i}>{fmt(t)}</time>
                              ))}
                            </span>
                          </div>
                        ))
                      : goals.map((g, i) => (
                          <div key={`${g.t}-${i}`} className={styles.sumGoal}>
                            <time dir="ltr">{fmt(g.t)}</time>
                            {g.extra && <small>הארכה</small>}
                            {g.own ? (
                              <>
                                <span>🙈 גול עצמי של</span>
                                {tag(g.scorer)}
                              </>
                            ) : (
                              <>
                                <span>⚽</span>
                                {tag(g.scorer)}
                                {g.assist && (
                                  <>
                                    <span className={styles.sumAssist}>🅰️ בישול:</span>
                                    {tag(g.assist)}
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </FitBox>
    </div>
  );
}
