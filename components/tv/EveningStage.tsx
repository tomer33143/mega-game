'use client';

import { clockText } from '@/lib/clock';
import { ltr } from '@/lib/ltr';
import { ALL_ASLEEP_SCREEN_SECONDS, WAIT_NUDGE_SECONDS } from '@/lib/economy/config';
import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, FitBox } from '@/components/ui';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { houseProfit, triviaMinted } from '@/lib/economy';
import {
  canPause,
  EveningState,
  GAME_CATALOG,
  type GameId,
  gameTitle,
  isRealtimeGame,
  mostWins,
  newLeader,
  type NightMove,
  nightMoves,
  type NightStats,
  toPublicEvening,
} from '@/lib/evening';
import {
  PublicBlackjackState,
  PublicCrashState,
  PublicHiloState,
  PublicScratchState,
  PublicEveningState,
  PublicPlayer,
  PublicPokerState,
  PublicRouletteState,
  PublicTriviaState,
} from '@/lib/protocol';
import { TowerCard } from './BetReveal';
import { GameVote } from './GameVote';
import { GamePicker } from './GamePicker';
import { BarButton, InBar } from './TvBar';
import { JoinPanel } from './JoinPanel';
import type { BotLevel } from '@/lib/bots/brain';
import { PokerStage } from './poker/PokerStage';
import { TriviaStage } from './trivia/TriviaStage';
import { ClueStage } from './clue/ClueStage';
import { MemoryStage } from './memory/MemoryStage';
import { MostMeStage } from './mostme/MostMeStage';
import { SketchStage } from './sketch/SketchStage';
import { CupsStage } from './cups/CupsStage';
import { StopStage } from './stop/StopStage';
import { DoubleStage } from './double/DoubleStage';
import { TownStage } from './town/TownStage';
import type { TownState } from '@/lib/games/town/module';
import { ImpostorStage } from './detective/ImpostorStage';
import { QuestionsStage } from './detective/QuestionsStage';
import { AimStage } from './aim/AimStage';
import { TriplesStage } from './triples/TriplesStage';
import { GrabStage } from './grab/GrabStage';
import { MiniStage } from './minigames/MiniStage';
import { LiarStage } from './liar/LiarStage';
import { CheatStage } from './cards/CheatStage';
import { PresidentStage } from './cards/PresidentStage';
import { QueenStage } from './cards/QueenStage';
import { YanivStage } from './cards/YanivStage';
import type {
  PublicMiniState,
  PublicMostMeState,
  PublicSketchState,
  PublicClueState,
  PublicImpostorState,
  PublicMemoryState,
  PublicCupsState,
  PublicStopState,
  PublicDoubleState,
  PublicTownState,
  PublicQuestionsState,
  PublicAimState,
  PublicGrabState,
  PublicLiarState,
  PublicYanivState,
  PublicQueenState,
  PublicCheatState,
  PublicPresidentState,
  PublicTriplesState,
} from '@/lib/protocol';
import { CrashStage } from './house/CrashStage';
import { HiloStage } from './hilo/HiloStage';
import { ScratchStage } from './scratch/ScratchStage';
import { RouletteStage } from './house/RouletteStage';
import { BlackjackStage } from './blackjack/BlackjackStage';
import { PotPile, payoutLandAt } from './PotPile';
import { useCountUp } from './BetReveal';
import { FinalPodium } from './StageFx';
import { AudienceStrip, ExtrasResults } from './ExtrasTv';
import { WheelStage, isWheelPrizeHidden } from './WheelStage';
import { ReactionLayer, TvFilm, WalletRace, WinBanner } from './ShowFx';
import type { TvReaction } from './useEveningHost';
import { TvDialog } from './TvDialog';
import { DuelStage } from './full/DuelStage';
import { BoostTags, FullClock, News } from './full/FullBar';
import { FullCards } from './full/FullCards';
import { FullSummary, Halftime } from './full/Summary';
import fullStyles from './full/Full.module.css';
import styles from './EveningStage.module.css';
import { Avatar, joinNodes, PlayerTag } from '@/components/avatar';
import { GameIcon } from '@/components/games/GameIcon';
import { GameRules } from '@/components/rules/GameRules';

interface EveningStageProps {
  evening: EveningState;
  players: PublicPlayer[];
  onCancelGame: () => void;
  /** Stage 4.5: "exit the game" (now between rounds, or at the end of this round). */
  onExitGame?: () => void;
  /** Close the vote / leave the results without waiting for everyone. */
  onAdvance?: () => void;
  /** Stage 4: the host picks the next game. */
  onPickGame?: (gameId: string) => void;
  /** Stage 5: a game action from the TV itself ("start" in מבצע רמז). */
  onHostGameAction?: (action: unknown) => void;
  /** Stage 4.5 M6: emojis from the phones. */
  reactions?: TvReaction[];
  /** Stage 7.5: "▶ התחל משחק" on the rules screen, and back to the picker. */
  onStartGame?: () => void;
  onUnpickGame?: () => void;
  /** Stage 7.5: the stop button: pause, resume, end the game now. */
  onPause?: () => void;
  onResume?: () => void;
  onEndGameNow?: () => void;
  /** Stage 9: the way in (QR and code) beside the game picker. */
  roomCode?: string;
  joinUrl?: string;
  /** Stage 10: "🤖 הוסף בוט" beside the picker (absent when the room is full). */
  onAddBot?: (level: BotLevel) => void;
  /** Stage 10: remove a bot from its circle beside the picker. */
  onRemoveBot?: (botId: string) => void;
  /** A player's circle was pressed (name them manager). */
  onProfile?: (playerId: string) => void;
  /** Stage 20: "ערב שלם", from the picker. */
  onFullEvening?: () => void;
  /** On the podium: free games again, with the same chips. */
  onCarryOn?: () => void;
  /** Stage 20: "להוציא מהמשחק הזה". */
  onBench?: (playerId: string) => void;
}

function useNow(intervalMs = 200): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const chips = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? ltr(`+${chips(n)}`) : n < 0 ? ltr(`−${chips(-n)}`) : '0');

/** A payout that counts up when its chips land in the row. */
function LandingAmount({ amount, landAt }: { amount: number; landAt: number | null }) {
  const shown = useCountUp(amount, 700, landAt === null ? 0 : landAt * 1000);
  return <>{chips(landAt === null ? amount : shown)}</>;
}

/**
 * Stage 6.5: a short "back in the game" note when a sleeping phone wakes up during the
 * evening (one at a time; the newest wins).
 */
function useWelcomeBack(
  players: PublicPlayer[],
  active: boolean,
): { name: string; key: number } | null {
  const prev = useRef<Map<string, boolean>>(new Map());
  const [back, setBack] = useState<{ name: string; key: number } | null>(null);
  useEffect(() => {
    const was = prev.current;
    let woke: PublicPlayer | undefined;
    for (const p of players) if (active && p.connected && was.get(p.id) === false) woke = p;
    prev.current = new Map(players.map((p) => [p.id, p.connected]));
    if (!woke) return;
    setBack({ name: woke.name, key: Date.now() });
  }, [players, active]);
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(null), 3200);
    return () => clearTimeout(t);
  }, [back]);
  return back;
}

/**
 * Stage 6.5: every phone asleep for a while (went to get food): a calm waiting screen
 * instead of a game that seems stuck. Not right away, so a TV refresh (phones come
 * back within seconds) does not flash it.
 */
function useAllAsleep(all: boolean): boolean {
  const [show, setShow] = useState(false);
  // Only once a phone was here since the TV started: a TV restored with nobody around
  // yet shows the game itself (and its "who is missing" bar).
  const seen = useRef(false);
  if (!all) seen.current = true;
  useEffect(() => {
    if (!all || !seen.current) {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), ALL_ASLEEP_SCREEN_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [all]);
  return show;
}

export function EveningStage({
  evening,
  players,
  onCancelGame,
  onExitGame,
  onAdvance,
  onPickGame,
  onHostGameAction,
  reactions = [],
  onStartGame,
  onUnpickGame,
  onPause,
  onResume,
  onEndGameNow,
  roomCode,
  joinUrl,
  onAddBot,
  onRemoveBot,
  onProfile,
  onFullEvening,
  onCarryOn,
  onBench,
}: EveningStageProps) {
  const now = useNow();
  const pub = toPublicEvening(evening, now);
  const towerRowRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? '?') : '');
  const secondsLeft = pub.remainingMs === null ? null : Math.ceil(pub.remainingMs / 1000);
  const progress =
    pub.remainingMs !== null && pub.phaseDurationMs
      ? Math.max(0, Math.min(1, pub.remainingMs / pub.phaseDurationMs))
      : null;
  // Don't let the scoreboard spoil the wheel before it stops.
  if (isWheelPrizeHidden(evening, now) && evening.wheel.current) {
    const { playerId, chips: won } = evening.wheel.current;
    pub.wallets = { ...pub.wallets, [playerId]: pub.wallets[playerId] - (won ?? 0) };
  }
  const standings = [...evening.playerIds].sort((a, b) => pub.wallets[b] - pub.wallets[a]);
  const footerRef = useRef<HTMLDivElement | null>(null);
  const full = pub.full ?? null;
  // Stage 20: a break is possible at any moment of a full evening.
  const canStop = canPause(evening);
  // The crowned one stands on top, also when the first place was a tie.
  const king = full?.summary?.king;
  const podium = king ? [king, ...standings.filter((id) => id !== king)] : standings;
  const [benching, setBenching] = useState(false);
  const canBench = ['playing', 'buyin'].includes(pub.phase);
  useEffect(() => {
    if (!canBench) setBenching(false);
  }, [canBench]);
  // "משחק אחר" on the rules screen goes back to that game's category, not to all of them.
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  useEffect(() => {
    if (pub.phase !== 'choosing') setCameFrom(null);
  }, [pub.phase]);
  const canCancel = ['betting', 'buyin', 'reveal', 'playing'].includes(pub.phase);
  const [confirmExit, setConfirmExit] = useState(false);
  const exit = onExitGame ?? onCancelGame;
  const paused = !!pub.paused;
  const [confirmEndNow, setConfirmEndNow] = useState(false);
  useEffect(() => {
    if (!paused) setConfirmEndNow(false);
  }, [paused]);
  // Stage 7.5: "P" pauses and resumes; Space resumes from the pause screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canStop) return;
      const k = e.key.toLowerCase();
      if (k === 'p' || k === 'פ') {
        if (paused) onResume?.();
        else if (!confirmExit) onPause?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canStop, paused, confirmExit, onPause, onResume]);
  // Esc opens the exit confirmation (or cancels a pending exit); Esc again closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !canCancel) return;
      if (paused) return setConfirmEndNow(false);
      if (pub.exitPending) exit();
      else setConfirmExit((c) => !c);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCancel, pub.exitPending, exit, paused]);
  useEffect(() => {
    if (!canCancel) setConfirmExit(false);
  }, [canCancel]);
  const back = useWelcomeBack(players, pub.phase !== 'lobby' && pub.phase !== 'finished');
  const allAsleep = useAllAsleep(
    players.length > 0 &&
      players.every((p) => !p.connected) &&
      pub.phase !== 'lobby' &&
      pub.phase !== 'finished',
  );

  return (
    <Card className={styles.stage}>
      {/* Not over the colour board: its shades must be exactly the phone's. */}
      {!(pub.phase === 'playing' && pub.game?.kind === 'colour_cue') && <TvFilm />}
      {back && (
        <div key={back.key} className={styles.welcomeBack} role="status">
          👋 {back.name} חזר/ה למשחק
        </div>
      )}
      {allAsleep && (
        <div className={styles.allAsleep} role="status">
          <span>😴</span>
          <b>מחכים לשחקנים...</b>
          <small>כל הטלפונים נרדמו. כשמישהו חוזר, ממשיכים מאותו מקום.</small>
        </div>
      )}
      {pub.exitPending && (
        <div className={styles.lastRound} role="status">
          🏁 סיבוב אחרון: בסוף הסיבוב יוצאים מהמשחק, והמארח בוחר משחק אחר
        </div>
      )}
      {benching && canBench && !paused && (
        <TvDialog wide title="💤 מי מעכב/ת את כולם?" onClose={() => setBenching(false)}>
          <p>
            מרגע הלחיצה המשחק ממשיך בלעדיו/ה, בלי לחכות לתור, וחוזרים כרגיל במשחק הבא. הימור פתוח
            חוזר לארנק.
          </p>
          <div className={fullStyles.benchList}>
            {(pub.gamePlayers ?? pub.table?.seated ?? [])
              .filter((id) => !evening.benched?.includes(id))
              .map((id) => (
                <Button
                  key={id}
                  variant="secondary"
                  size="lg"
                  onClick={() => {
                    onBench?.(id);
                    setBenching(false);
                  }}
                >
                  <PlayerTag player={byId.get(id)} />
                </Button>
              ))}
          </div>
        </TvDialog>
      )}
      {paused && canStop && (
        <div className={styles.pausedOverlay} role="dialog" aria-modal="true">
          <div className={styles.pausedBox}>
            <span className={styles.pausedIcon}>⏸</span>
            <h3>{full ? 'הפסקה' : 'המשחק עצור'}</h3>
            {confirmEndNow ? (
              <>
                <p>
                  {pub.phase === 'playing'
                    ? 'המשחק נגמר עכשיו, בלי לחכות לסוף הסיבוב. מה שכבר הרווחתם נשאר, והימורים פתוחים חוזרים.'
                    : 'המשחק עוד לא התחיל: כל ההימורים חוזרים לארנקים.'}
                </p>
                <div className={styles.confirmButtons}>
                  <Button variant="primary" size="lg" autoFocus onClick={onEndGameNow}>
                    כן, לסיים עכשיו
                  </Button>
                  <Button variant="ghost" size="lg" onClick={() => setConfirmEndNow(false)}>
                    חזרה
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p>
                  {full ? 'גם שעון הערב עצר. ' : ''}כל הזמנים קפואים, ואף אחד לא יכול לשחק עד
                  שממשיכים.
                </p>
                <div className={styles.confirmButtons}>
                  <Button variant="primary" size="lg" autoFocus onClick={onResume}>
                    ▶ המשך (P)
                  </Button>
                  {canCancel && (
                    <Button variant="ghost" size="lg" onClick={() => setConfirmEndNow(true)}>
                      ⏹ סיום המשחק עכשיו
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {confirmExit && canCancel && !paused && (
        <div className={styles.confirmExit} role="dialog" aria-modal="true">
          <div className={styles.confirmBox}>
            <h3>לצאת מהמשחק?</h3>
            <p>
              {pub.phase === 'playing'
                ? 'סיבוב שכבר התחיל נגמר ומשולם כרגיל, ואז חוזרים לבחירת משחק.'
                : 'המשחק עוד לא התחיל: כל ההימורים חוזרים לארנקים.'}
            </p>
            <div className={styles.confirmButtons}>
              <Button
                variant="primary"
                size="lg"
                autoFocus
                onClick={() => {
                  setConfirmExit(false);
                  exit();
                }}
              >
                כן, לצאת
              </Button>
              <Button variant="ghost" size="lg" onClick={() => setConfirmExit(false)}>
                להמשיך לשחק (Esc)
              </Button>
            </div>
          </div>
        </div>
      )}
      <InBar at="game">
        <div className={styles.gameCounter} data-bar="">
          {pub.currentGame && pub.phase !== 'finished' ? (
            <>
              <span className={styles.gameName}>
                <GameIcon id={pub.currentGame.id} /> {pub.currentGame.name}
              </span>
              <small>משחק {pub.gameNumber}</small>
            </>
          ) : pub.phase === 'finished' ? (
            'הערב הסתיים'
          ) : (
            `משחק ${pub.gameNumber}`
          )}
        </div>
        {full && pub.phase !== 'finished' && <FullClock full={full} />}
        {pub.pendingIds.length > 0 && (
          <span className={styles.pending} title="נכנסים במשחק הבא">
            ⏳{' '}
            {pub.pendingIds.length === 1 ? (
              <PlayerTag player={byId.get(pub.pendingIds[0])} />
            ) : (
              `${pub.pendingIds.length} שחקנים`
            )}{' '}
            במשחק הבא
          </span>
        )}
      </InBar>
      <InBar at="buttons">
        {secondsLeft !== null && (
          <div className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
            <svg viewBox="0 0 36 36" className={styles.timerRing}>
              <circle cx="18" cy="18" r="16" className={styles.timerTrack} />
              <circle
                cx="18"
                cy="18"
                r="16"
                className={styles.timerFill}
                strokeDasharray={`${(progress ?? 0) * 100.5} 100.5`}
              />
            </svg>
            <span data-long={secondsLeft >= 90 ? '' : undefined}>{clockText(secondsLeft)}</span>
          </div>
        )}
        {canStop && onPause && !paused && (
          <BarButton icon="⏸" label={full ? 'הפסקה' : 'עצור'} onClick={onPause} />
        )}
        {canBench && onBench && !paused && (
          <BarButton
            icon="💤"
            label="להוציא"
            full="להוציא שחקן/ית מהמשחק הזה"
            onClick={() => setBenching(true)}
          />
        )}
        {canCancel && (
          <BarButton
            icon={pub.exitPending ? '↩' : '🚪'}
            label={pub.exitPending ? 'להישאר' : 'יציאה'}
            full={pub.exitPending ? 'להישאר במשחק' : 'יציאה מהמשחק'}
            onClick={() => (pub.exitPending ? exit() : setConfirmExit(true))}
          />
        )}
      </InBar>
      {full && ['playing', 'buyin'].includes(pub.phase) && (
        <div className={styles.boosts}>
          <BoostTags full={full} byId={byId} />
        </div>
      )}

      {/* Stage 7.5: the header and the scores stay put at full size; only the middle
          fits itself, and within one screen it only ever shrinks (no pulsing). */}
      <FitBox
        className={styles.bodyFit}
        minScale={0.35}
        label={`tv:${pub.phase}`}
        stickyKey={`${pub.phase}:${full?.duel?.step ?? ''}:${pub.gameNumber}:${pub.choice?.picked ?? ''}:${pub.choice?.rules ? 'r' : ''}`}
      >
        <section className={styles.body}>
          {pub.phase === 'choosing' &&
            pub.choice &&
            (pub.choice.rules && pub.choice.picked ? (
              <GameRules
                gameId={pub.choice.picked}
                onStart={onStartGame}
                onBack={
                  full || !onUnpickGame
                    ? undefined
                    : () => {
                        setCameFrom(pub.choice?.picked ?? null);
                        onUnpickGame();
                      }
                }
              >
                {full && (
                  <div className={fullStyles.setupRow}>
                    <BoostTags full={full} byId={byId} />
                    {full.jokers.length > 0 && (
                      <span className={fullStyles.tag} data-tone="lime">
                        🃏 אפשר לשים ג׳וקר בטלפון עד שמתחילים
                      </span>
                    )}
                  </div>
                )}
              </GameRules>
            ) : pub.choice.chooser === 'host' || full ? (
              <div className={styles.pickerRow}>
                {/* Stage 10: the way in on the right (RTL start), the categories on the left. */}
                {roomCode && joinUrl && (
                  <div className={styles.pickerSide}>
                    <JoinPanel
                      code={roomCode}
                      joinUrl={joinUrl}
                      players={players}
                      wallets={pub.wallets}
                      net={evening.lastResult?.refunded ? undefined : evening.lastResult?.net}
                      onAddBot={onAddBot}
                      onRemoveBot={onRemoveBot}
                      onProfile={onProfile}
                    />
                  </div>
                )}
                <div className={styles.pickerMain}>
                  {full ? (
                    <div className={fullStyles.root}>
                      <News full={full} byId={byId} />
                      <FullCards
                        choice={pub.choice}
                        full={full}
                        players={players.filter((p) => p.id in pub.wallets)}
                        byId={byId}
                        onAdvance={onAdvance}
                      />
                    </div>
                  ) : (
                    <GamePicker
                      choice={pub.choice}
                      onPick={onPickGame}
                      players={Object.keys(pub.wallets).length}
                      lastPlayed={evening.lastPlayed ?? null}
                      played={pub.night?.played}
                      backTo={cameFrom}
                      above={
                        onFullEvening && (
                          <button
                            type="button"
                            className={styles.fullButton}
                            onClick={onFullEvening}
                          >
                            <span>🌙</span>
                            <b>התחל ערב שלם</b>
                            <small>הטלוויזיה מנהלת את כל הערב לפי השעון</small>
                          </button>
                        )
                      }
                    />
                  )}
                </div>
              </div>
            ) : (
              <GameVote choice={pub.choice} byId={byId} />
            ))}
          {pub.waitForPlayers &&
            ((pub.phase === 'choosing' &&
              pub.choice &&
              !pub.choice.picked &&
              pub.choice.chooser !== 'host' &&
              !full) ||
              pub.phase === 'halftime' ||
              pub.phase === 'results') && (
              <WaitBar
                title={
                  pub.phase === 'choosing'
                    ? 'מצביעים בטלפון. כשכולם הצביעו, ממשיכים'
                    : 'לוחצים "המשך" בטלפון כשמוכנים למשחק הבא'
                }
                done={
                  pub.phase === 'choosing' ? Object.keys(pub.choice?.votes ?? {}) : pub.readyIds
                }
                players={players.filter((p) => p.id in pub.wallets && !full?.asleep.includes(p.id))}
                onAdvance={onAdvance}
              />
            )}
          {full && pub.phase === 'results' && (
            <>
              <News full={full} byId={byId} />
              {full.again.on ? (
                <span className={fullStyles.tag}>🔁 הרוב החליט: עוד פעם!</span>
              ) : full.again.votes.length > 0 ? (
                <span className={fullStyles.tag}>
                  🔁 רוצים עוד פעם: {full.again.votes.map(nameOf).join(', ')}
                </span>
              ) : null}
            </>
          )}

          {full?.duel && pub.phase === 'duel' && (
            <DuelStage
              duel={full.duel}
              extras={pub.extras}
              wallets={pub.wallets}
              byId={byId}
              onAdvance={onAdvance}
            />
          )}
          {full && pub.phase === 'halftime' && <Halftime full={full} byId={byId} />}

          {pub.phase === 'buyin' && pub.table && (
            <>
              <h2 className={styles.phaseTitle}>
                <GameIcon id={pub.currentGame?.id} /> קונים צ׳יפים לשולחן! כמה מביאים?
              </h2>
              <div className={styles.towerRow}>
                {pub.table.seated.map((id) => (
                  <TowerCard
                    key={id}
                    player={byId.get(id)}
                    mode={pub.table?.locked[id] ? 'locked' : 'choosing'}
                    wallet={pub.wallets[id]}
                  />
                ))}
              </div>
              {pub.table.spectators.length > 0 && (
                <p className={styles.spectators}>
                  👀 צופים:{' '}
                  {joinNodes(
                    pub.table.spectators.map((id) => <PlayerTag key={id} player={byId.get(id)} />),
                    ' · ',
                  )}
                </p>
              )}
            </>
          )}

          {pub.phase === 'betting' && pub.betting && (
            <>
              <h2 className={styles.phaseTitle}>💰 הימרו בטלפון!</h2>
              <div className={styles.towerRow}>
                {evening.playerIds.map((id) => (
                  <TowerCard
                    key={id}
                    player={byId.get(id)}
                    mode={pub.betting?.status[id] === 'locked' ? 'locked' : 'choosing'}
                    wallet={pub.wallets[id]}
                  />
                ))}
              </div>
            </>
          )}

          {pub.phase === 'reveal' && pub.betting?.amounts && (
            <>
              <PotPile amount={pub.betting.pot ?? 0} flyFrom={towerRowRef} />
              <div className={styles.towerRow} ref={towerRowRef}>
                {evening.playerIds.map((id) => (
                  <TowerCard
                    key={id}
                    player={byId.get(id)}
                    mode="revealed"
                    amount={pub.betting!.amounts![id]}
                    maxAmount={Math.max(1, ...Object.values(pub.betting!.amounts!))}
                  />
                ))}
              </div>
              <AudienceStrip audience={pub.extras.audience} byId={byId} />
            </>
          )}

          {/* Stage 6.5: a crash in one game screen shows a card with a way out, never a
            blank TV. */}
          <ErrorBoundary
            key={`game-${pub.gameNumber}`}
            label={`game ${pub.game?.kind ?? ''}`}
            fallback={(retry) => (
              <div className={styles.gameCrash} role="alert">
                <span>🛠️</span>
                <b>תקלה במסך של המשחק</b>
                <small>המשחק עצמו ממשיך. אפשר לנסות שוב או לצאת ולבחור משחק אחר.</small>
                <div>
                  <Button variant="secondary" onClick={retry}>
                    🔄 לנסות שוב
                  </Button>
                  {canCancel && (
                    <Button variant="primary" onClick={exit}>
                      🚪 יציאה מהמשחק
                    </Button>
                  )}
                </div>
              </div>
            )}
          >
            {pub.phase === 'playing' && (
              <div className={styles.extrasRow}>
                <AudienceStrip audience={pub.extras.audience} byId={byId} />
                {pub.tables && Object.values(pub.tables).some((t) => t.capped) && (
                  <span className={fullStyles.tag}>
                    🧢 הגיעו לתקרת הזכייה וצופים:{' '}
                    {Object.keys(pub.tables)
                      .filter((id) => pub.tables![id].capped)
                      .map(nameOf)
                      .join(', ')}
                  </span>
                )}
              </div>
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'blackjack' && (
              <BlackjackStage view={pub.game.view as PublicBlackjackState} players={players} />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'roulette' && (
              <RouletteStage view={pub.game.view as PublicRouletteState} players={players} />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'crash' && (
              <CrashStage view={pub.game.view as PublicCrashState} players={players} />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'hilo' && (
              <HiloStage
                key={pub.gameNumber}
                view={pub.game.view as PublicHiloState}
                players={players}
                pausedAt={evening.paused?.at ?? null}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'scratch' && (
              <ScratchStage
                key={pub.gameNumber}
                view={pub.game.view as PublicScratchState}
                players={players}
                pausedAt={evening.paused?.at ?? null}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'trivia' && (
              <TriviaStage
                key={pub.gameNumber}
                view={pub.game.view as PublicTriviaState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'clue' && (
              <ClueStage
                key={pub.gameNumber}
                view={pub.game.view as PublicClueState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'memory' && (
              <MemoryStage
                key={pub.gameNumber}
                view={pub.game.view as PublicMemoryState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'perfect_stop' && (
              <StopStage
                key={pub.gameNumber}
                view={pub.game.view as PublicStopState}
                players={players}
                pausedAt={evening.paused?.at ?? null}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'cups' && (
              <CupsStage
                key={pub.gameNumber}
                view={pub.game.view as PublicCupsState}
                players={players}
                pausedAt={evening.paused?.at ?? null}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'double' && (
              <DoubleStage
                key={pub.gameNumber}
                view={pub.game.view as PublicDoubleState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'town' && (
              <TownStage
                key={pub.gameNumber}
                view={pub.game.view as PublicTownState}
                saved={!!(evening.game as unknown as TownState | null)?.morning?.saved}
                players={players}
                pausedAt={evening.paused?.at ?? null}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'sketch' && (
              <SketchStage
                key={pub.gameNumber}
                view={pub.game.view as PublicSketchState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'most_me' && (
              <MostMeStage
                key={pub.gameNumber}
                view={pub.game.view as PublicMostMeState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'impostor' && (
              <ImpostorStage
                key={pub.gameNumber}
                view={pub.game.view as PublicImpostorState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'impostor_questions' && (
              <QuestionsStage
                key={pub.gameNumber}
                view={pub.game.view as PublicQuestionsState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' &&
              (pub.game?.kind === 'wavelength' || pub.game?.kind === 'colour_cue') && (
                <AimStage
                  key={pub.gameNumber}
                  kind={pub.game.kind}
                  view={pub.game.view as PublicAimState}
                  players={players}
                  onHostAction={onHostGameAction}
                />
              )}

            {pub.phase === 'playing' && pub.game?.kind === 'triples' && (
              <TriplesStage
                key={pub.gameNumber}
                view={pub.game.view as PublicTriplesState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && isRealtimeGame(pub.game?.kind) && (
              <MiniStage
                key={pub.gameNumber}
                view={pub.game!.view as PublicMiniState}
                players={players}
                onHostAction={onHostGameAction}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'grab' && (
              <GrabStage
                key={pub.gameNumber}
                view={pub.game.view as PublicGrabState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'liar' && (
              <LiarStage
                key={pub.gameNumber}
                view={pub.game.view as PublicLiarState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'yaniv' && (
              <YanivStage
                key={pub.gameNumber}
                view={pub.game.view as PublicYanivState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'queen' && (
              <QueenStage
                key={pub.gameNumber}
                view={pub.game.view as PublicQueenState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'president' && (
              <PresidentStage
                key={pub.gameNumber}
                view={pub.game.view as PublicPresidentState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'cheat' && (
              <CheatStage
                key={pub.gameNumber}
                view={pub.game.view as PublicCheatState}
                players={players}
              />
            )}

            {pub.phase === 'playing' && pub.game?.kind === 'poker' && (
              <PokerStage
                key={pub.gameNumber}
                view={pub.game.view as PublicPokerState}
                players={players}
              />
            )}
          </ErrorBoundary>

          {pub.phase === 'playing' && evening.game?.kind === 'dummy_pure' && pub.table?.buyIns && (
            <>
              <PotPile
                amount={Object.values(pub.table.buyIns).reduce((a, b) => a + b, 0)}
                size="medium"
              />
              <p className={styles.playing}>🎰 השולחן מערבב את הצ׳יפים...</p>
            </>
          )}

          {pub.phase === 'playing' && !evening.game && pub.betting?.amounts && (
            <>
              <PotPile amount={pub.betting.pot ?? 0} size="medium" />
              <p className={styles.playing}>🎲 המשחק רץ... (משחק דמה עם דירוג אקראי)</p>
            </>
          )}

          {pub.phase === 'results' &&
            pub.result &&
            (() => {
              const result = pub.result;
              const isHouse = result.mode === 'house';
              const isPrize = result.mode === 'prize';
              // Only a real shared pot flies to the winners (a prize, or bets in one pot). Against
              // the house or at the poker table each one wins from the others or the house, so no pile.
              const paid = !result.refunded && result.potTotal > 0 && !isHouse && !result.pure;
              // Payees in table order: their chips leave the pile one after the other.
              const payees = result.ranking.flat().filter((id) => paid && result.payouts[id] > 0);
              const dense = result.ranking.flat().length > 6;
              const moves = nightMoves(pub.wallets, result.net);
              return (
                <>
                  <div className={styles.resultsHead}>
                    {paid && <PotPile amount={result.potTotal} size="medium" flyTo={resultsRef} />}
                    <h2 className={styles.phaseTitle}>
                      {!result.refunded &&
                        (isPrize || result.pure || (isHouse && !result.ranking.length)) && (
                          <>
                            <GameIcon id={result.game.id} />{' '}
                          </>
                        )}
                      {result.refunded
                        ? '↩️ המשחק בוטל — ההימורים הוחזרו'
                        : isPrize
                          ? result.potTotal === 0
                            ? '⏹ המשחק נעצר מוקדם, אין פרס הפעם'
                            : `חלוקת הפרס: ${chips(result.potTotal)} 🪙`
                          : isHouse
                            ? result.ranking.length === 0
                              ? `אף אחד לא הימר הפעם`
                              : `🏦 סיכום מול הבית: ${(() => {
                                  const n = Object.values(result.net).reduce((a, b) => a + b, 0);
                                  return n >= 0
                                    ? `השחקנים לקחו ${chips(n)} 🪙`
                                    : `הבית לקח ${chips(-n)} 🪙`;
                                })()}`
                            : result.pure
                              ? `השולחן נסגר: כל אחד לוקח את הערימה שלו`
                              : `🏆 חלוקת הקופה: ${chips(result.potTotal)} 🪙`}
                    </h2>
                  </div>
                  {/* Stage 7.5: the table and the wallet race side by side (no tall column). */}
                  <div className={styles.resultsRow}>
                    <div className={styles.resultsCol}>
                      {(() => {
                        // Stage 7.5: more than 6 players: two tables side by side (no tall list).
                        const all = result.ranking.flatMap((group, gi) => {
                          const place = result.ranking
                            .slice(0, gi)
                            .reduce((n, g) => n + g.length, 1);
                          return group.map((id) => {
                            const bet = result.bets[id];
                            const net = result.net[id];
                            const payeeIndex = payees.indexOf(id);
                            const landAt = payeeIndex >= 0 ? payoutLandAt(payeeIndex) : null;
                            return (
                              <tr
                                key={id}
                                data-winner={result.potWinnerId === id ? '' : undefined}
                                data-near={result.extras?.nearMiss.includes(id) ? '' : undefined}
                                data-landing={landAt !== null ? '' : undefined}
                                style={
                                  landAt !== null
                                    ? { ['--land' as string]: `${landAt}s` }
                                    : undefined
                                }
                              >
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  <span
                                    className={styles.medal}
                                    data-place={place <= 3 ? place : undefined}
                                  >
                                    {place}
                                  </span>
                                  {group.length > 1 && <small className={styles.tie}>תיקו</small>}
                                </td>
                                <td>
                                  <Avatar
                                    value={byId.get(id)?.avatar ?? '❔'}
                                    color={byId.get(id)?.color}
                                  />{' '}
                                  {byId.has(id) ? nameOf(id) : 'יצא/ה מהחדר'}
                                  {result.potWinnerId === id ? ' 👑' : ''}
                                  {result.extras?.nearMiss.includes(id) ? ' 😱' : ''}
                                </td>
                                <td>
                                  {isPrize
                                    ? chips(result.scores?.[id] ?? 0)
                                    : bet
                                      ? chips(bet)
                                      : '—'}
                                </td>
                                <td
                                  data-payee={landAt !== null ? result.payouts[id] : undefined}
                                  data-color={byId.get(id)?.color}
                                >
                                  {bet || isPrize ? (
                                    <>
                                      <LandingAmount amount={result.payouts[id]} landAt={landAt} />
                                      <BonusMarks bonus={result.bonuses?.[id]} />
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td data-sign={net > 0 ? 'up' : net < 0 ? 'down' : undefined}>
                                  {bet || isPrize ? signed(net) : '—'}
                                </td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  {/* Who left the room took the wallet along. */}
                                  {id in pub.wallets ? chips(pub.wallets[id]) : '—'}
                                  <PlaceMove move={moves[id]} />
                                </td>
                              </tr>
                            );
                          });
                        });
                        const half = all.length > 6 ? Math.ceil(all.length / 2) : all.length;
                        const parts =
                          half < all.length ? [all.slice(0, half), all.slice(half)] : [all];
                        return (
                          <div
                            ref={resultsRef}
                            className={styles.resultsTables}
                            data-split={parts.length > 1 ? '' : undefined}
                          >
                            {parts.map((part, pi) => (
                              <table
                                key={pi}
                                className={styles.resultsTable}
                                data-dense={dense ? '' : undefined}
                              >
                                <thead>
                                  <tr>
                                    <th>מקום</th>
                                    <th>שחקן</th>
                                    <th>
                                      {isPrize
                                        ? 'ניקוד'
                                        : isHouse
                                          ? 'הימורים'
                                          : result.pure
                                            ? 'כניסה'
                                            : 'הימור'}
                                    </th>
                                    <th>
                                      {isPrize
                                        ? 'פרס'
                                        : isHouse
                                          ? 'חזר'
                                          : result.pure
                                            ? 'יציאה'
                                            : 'זכייה'}
                                    </th>
                                    <th>רווח</th>
                                    <th>ארנק</th>
                                  </tr>
                                </thead>
                                <tbody>{part}</tbody>
                              </table>
                            ))}
                          </div>
                        );
                      })()}
                      {result.extras && <ExtrasResults extras={result.extras} byId={byId} />}
                    </div>
                    {!result.refunded && result.ranking.flat().length <= 6 && (
                      <div className={styles.resultsCol}>
                        <WalletRace
                          key={`race${pub.gameNumber}`}
                          wallets={Object.fromEntries(
                            evening.playerIds.map((id) => [id, pub.wallets[id]]),
                          )}
                          net={result.net}
                          players={byId}
                        />
                      </div>
                    )}
                  </div>
                  {!result.refunded && !full && (
                    <NightNews
                      night={pub.night ?? null}
                      result={result}
                      wallets={pub.wallets}
                      byId={byId}
                    />
                  )}
                  {!result.refunded && (
                    <WinBanner net={result.net} players={byId} gameKey={`g${pub.gameNumber}`} />
                  )}
                </>
              );
            })()}

          {pub.phase === 'wheel' && pub.wheel?.current && (
            <WheelStage
              evening={evening}
              players={players}
              prizes={pub.wheel.prizes}
              chances={pub.wheel.chances}
            />
          )}

          {pub.phase === 'finished' && (
            <div className={full ? styles.finale : styles.finalePlain}>
              <div className={styles.finalePodium}>
                <FinalPodium
                  standings={podium.slice(0, 3).map((id) => ({
                    player: byId.get(id),
                    chips: pub.wallets[id],
                  }))}
                />
                {!full && (
                  <PodiumRest
                    ids={podium.slice(3)}
                    wallets={pub.wallets}
                    night={pub.night ?? null}
                    byId={byId}
                  />
                )}
                <EveningSummary
                  house={houseProfit(evening.economy)}
                  prizes={triviaMinted(evening.economy)}
                />
                {onCarryOn && (
                  <div className={styles.goOn}>
                    <div>
                      <Button variant="success" size="xl" onClick={onCarryOn} data-remote-main="">
                        🎮 ממשיכים לשחק
                      </Button>
                      <Button variant="secondary" size="xl" onClick={onFullEvening}>
                        🌙 עוד ערב שלם
                      </Button>
                    </div>
                    <small>הצ׳יפים של כולם נשארים</small>
                  </div>
                )}
              </div>
              {full && <FullSummary full={full} byId={byId} />}
            </div>
          )}
        </section>
      </FitBox>

      {/* Stage 10: no names bar at the bottom (the wallets are beside the game picker), so
          the game gets the room. Reactions still rise from the bottom edge, one point per
          player (invisible anchors). */}
      <div className={styles.reactionStrip}>
        <ReactionLayer reactions={reactions} anchor={footerRef} players={byId} />
        <div className={styles.reactionAnchors} ref={footerRef}>
          {standings.map((id) => (
            <span key={id} data-pid={id} />
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Who we are still waiting for (no timer between games), with a host "go now" button. */
function WaitBar({
  title,
  done,
  players,
  onAdvance,
}: {
  title: string;
  done: string[];
  players: PublicPlayer[];
  onAdvance?: () => void;
}) {
  const missing = players.filter((p) => p.connected && !done.includes(p.id)).length;
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!missing || missing > 3) return;
    const t = setTimeout(() => setLate(true), WAIT_NUDGE_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [missing]);
  return (
    <div className={styles.waitBar}>
      <span className={styles.waitTitle}>
        {title}{' '}
        <b>
          ({players.filter((p) => done.includes(p.id)).length}/{players.length})
        </b>
      </span>
      <div className={styles.waitPlayers}>
        {players.map((p) => {
          const ok = done.includes(p.id);
          return (
            <span
              key={p.id}
              className={styles.waitPlayer}
              data-done={ok ? '' : undefined}
              data-off={p.connected ? undefined : ''}
              // The last ones are nudged by name: it is easier to call out to someone.
              data-nudge={!ok && p.connected && late ? '' : undefined}
              style={{ ['--c' as string]: p.color }}
              title={p.name}
            >
              <Avatar value={p.avatar} color={p.color} />
              {!ok && p.connected && late && <em>{p.name}</em>}
              <i>{ok ? '✓' : '…'}</i>
            </span>
          );
        })}
      </div>
      {onAdvance && (
        <Button variant="secondary" size="sm" onClick={onAdvance} data-remote-main="">
          ⏭ להמשיך עכשיו
        </Button>
      )}
    </div>
  );
}

/** Beside the wallet: places climbed or lost in the evening's table. */
function PlaceMove({ move }: { move?: NightMove }) {
  if (!move?.up) return null;
  return (
    <small className={styles.move} data-sign={move.up > 0 ? 'up' : 'down'}>
      {move.up > 0 ? '▲' : '▼'}
      {Math.abs(move.up)}
    </small>
  );
}

/** Under the results: what this game changed in the evening (a new leader, a record). */
function NightNews({
  night,
  result,
  wallets,
  byId,
}: {
  night: NightStats | null;
  result: NonNullable<PublicEveningState['result']>;
  wallets: Record<string, number>;
  byId: Map<string, PublicPlayer>;
}) {
  const leader = newLeader(wallets, result.net);
  const record = night?.best && night.best.game === result.gameNumber ? night.best : null;
  const wins = night && result.potWinnerId ? (night.wins[result.potWinnerId] ?? 0) : 0;
  const games = night ? Object.values(night.played).reduce((a, b) => a + b, 0) : 0;
  const lines = [
    leader && byId.has(leader) && { id: leader, icon: '👑', text: 'עלה/תה למקום הראשון בערב' },
    // (The first game is a record by definition.)
    record &&
      games > 1 &&
      byId.has(record.id) && {
        id: record.id,
        icon: '🚀',
        text: `שיא הערב: ${ltr(`+${chips(record.chips)}`)} במשחק אחד`,
      },
    result.potWinnerId &&
      wins > 1 &&
      byId.has(result.potWinnerId) && {
        id: result.potWinnerId,
        icon: '🏅',
        text: `כבר ${wins} ניצחונות הערב`,
      },
  ].filter((l): l is { id: string; icon: string; text: string } => !!l);
  if (!lines.length) return null;
  return (
    <div className={styles.nightNews}>
      {lines.map((l, i) => (
        <span key={l.icon} style={{ animationDelay: `${1.2 + i * 0.35}s` }}>
          {l.icon} <PlayerTag player={byId.get(l.id)} /> {l.text}
        </span>
      ))}
    </div>
  );
}

/** Everyone who is not on the podium, and the evening's own records. */
function PodiumRest({
  ids,
  wallets,
  night,
  byId,
}: {
  ids: string[];
  wallets: Record<string, number>;
  night: NightStats | null;
  byId: Map<string, PublicPlayer>;
}) {
  const top = night ? mostWins(night) : null;
  const best = night?.best && byId.has(night.best.id) ? night.best : null;
  const games = night ? Object.values(night.played).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      {ids.length > 0 && (
        <ol className={styles.rest} start={4}>
          {ids.map((id, i) => (
            <li key={id} style={{ ['--c' as string]: byId.get(id)?.color }}>
              <b>{i + 4}</b> <PlayerTag player={byId.get(id)} /> {chips(wallets[id])}
            </li>
          ))}
        </ol>
      )}
      {(best || top || games > 1) && (
        <div className={styles.eveningSummary}>
          {games > 1 && (
            <span>
              🎮 שיחקנו <strong>{games}</strong> משחקים
            </span>
          )}
          {top && byId.has(top.id) && (
            <span>
              🏅 הכי הרבה ניצחונות: <PlayerTag player={byId.get(top.id)} /> ({top.wins})
            </span>
          )}
          {best && (
            <span>
              🚀 הזכייה הגדולה: <PlayerTag player={byId.get(best.id)} />{' '}
              <strong>{ltr(`+${chips(best.chips)}`)}</strong> ב
              {gameTitle(GAME_CATALOG[best.gameId as GameId])}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/** Stage 20: what came on top of the pot (already inside the prize). */
function BonusMarks({ bonus }: { bonus?: { moment?: number; joker?: number; bounty?: number } }) {
  if (!bonus) return null;
  const parts = [
    bonus.moment ? `✨${bonus.moment}` : '',
    bonus.joker ? `🃏${bonus.joker}` : '',
    bonus.bounty ? `🎯${bonus.bounty}` : '',
  ].filter(Boolean);
  return parts.length ? <small className={styles.bonus}> ({parts.join(' ')})</small> : null;
}

/** Under the podium: how the house did tonight and what the prize games gave (stage 4 M6). */
function EveningSummary({ house, prizes }: { house: number; prizes: number }) {
  if (house === 0 && prizes === 0) return null;
  return (
    <div className={styles.eveningSummary}>
      {house !== 0 && (
        <span>
          🏦 {house > 0 ? 'הבית הרוויח הערב' : 'הבית הפסיד הערב'}{' '}
          <strong>{Math.abs(house).toLocaleString('he-IL')}</strong> 🪙
        </span>
      )}
      {prizes > 0 && (
        <span>
          🎁 המשחקים חילקו <strong>{prizes.toLocaleString('he-IL')}</strong> 🪙
        </span>
      )}
    </div>
  );
}
