'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import {
  BetAckMessage,
  GamePrivateMessage,
  PrivatePokerState,
  PrivateTriviaState,
  PrivateBlackjackState,
  PrivateCrashState,
  PublicBlackjackState,
  PublicMiniState,
  PrivateRouletteState,
  PublicRouletteState,
  PublicCrashState,
  PrivateHiloState,
  PublicHiloState,
  PrivateScratchState,
  PublicScratchState,
  PublicTriviaState,
  PublicPokerState,
  PublicEveningState,
  PublicPlayer,
  WalletStateMessage,
} from '@/lib/protocol';
import { isRealtimeGame } from '@/lib/evening/games';
import { triggerSuccessHaptic } from '@/lib/sound';
import { BetTower, LockedTower } from './BetTower';
import { AudienceBox, ExtrasResultLines } from './ExtrasPhone';
import { WheelPull, isPhonePrizeHidden } from './WheelPull';
import { WalletCounter } from './WalletCounter';
import { PokerPhone } from './PokerPhone';
import { TriviaPhone } from './TriviaPhone';
import { CluePhone } from './CluePhone';
import { TriplesPhone } from './TriplesPhone';
import { MemoryPhone } from './MemoryPhone';
import { StopPhone } from './StopPhone';
import { CupsPhone } from './CupsPhone';
import { DoublePhone } from './DoublePhone';
import { TownPhone } from './detective/TownPhone';
import { ImpostorPhone } from './detective/ImpostorPhone';
import { QuestionsPhone } from './detective/QuestionsPhone';
import { AimPhone } from './aim/AimPhone';
import { MostMePhone } from './mostme/MostMePhone';
import { SketchPhone } from './sketch/SketchPhone';
import { GrabPhone } from './GrabPhone';
import { LiarPhone } from './LiarPhone';
import { CheatPhone } from './cards/CheatPhone';
import { PresidentPhone } from './cards/PresidentPhone';
import { QueenPhone } from './cards/QueenPhone';
import { YanivPhone } from './cards/YanivPhone';
import type {
  PrivateClueState,
  PrivateMostMeState,
  PrivateSketchState,
  PublicMostMeState,
  PublicSketchState,
  PublicDoubleState,
  PrivateTownState,
  PublicTownState,
  PrivateGrabState,
  PrivateLiarState,
  PrivateYanivState,
  PrivateQueenState,
  PrivateCheatState,
  PrivatePresidentState,
  PrivateTriplesState,
  PrivateImpostorState,
  PrivateQuestionsState,
  PrivateAimState,
  PublicAimState,
  PublicImpostorState,
  PrivateStopState,
  PublicMemoryState,
  PrivateCupsState,
  PublicCupsState,
  PublicStopState,
  PublicQuestionsState,
  PublicClueState,
  PublicGrabState,
  PublicLiarState,
  PublicYanivState,
  PublicQueenState,
  PublicCheatState,
  PublicPresidentState,
  PublicTriplesState,
} from '@/lib/protocol';
import { CrashPhone } from './house/CrashPhone';
import { HiloPhone } from './house/HiloPhone';
import { ScratchPhone } from './scratch/ScratchPhone';
import type { SendAction } from './house/HouseBet';
import { RoulettePhone } from './house/RoulettePhone';
import { BlackjackPhone } from './house/BlackjackPhone';
import { FinalPlace } from './PhonePlate';
import styles from './EveningPanel.module.css';
import { ResultCard } from './ResultCard';
import { Standings } from './Standings';
import { nightMoves } from '@/lib/evening/night';
import { PlayerTag } from '@/components/avatar';
import type { FullAction } from '@/lib/evening/full';
import {
  AgainButton,
  AsleepBar,
  BeforeGame,
  DuelPhone,
  FullChoosing,
  MySummary,
  TableStrip,
} from './FullPhone';
import { RulesPhone } from '@/components/rules/GameRules';
import { GameIcon } from '@/components/games/GameIcon';

import type { SendDescription } from '@/lib/minigames/net/rtc';

export interface PhoneRtc {
  onRtcOffer: SendDescription;
}

interface EveningPanelProps {
  evening: PublicEveningState;
  /** Local-clock deadline of the current phase (null = untimed). */
  deadline: number | null;
  wallet: WalletStateMessage | null;
  lastAck: BetAckMessage | null;
  me: PublicPlayer;
  players: PublicPlayer[];
  /** My secret view of the running game (poker cards), if any. */
  gamePrivate: GamePrivateMessage | null;
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
  onBuyIn: (tableId: string, amount: number, confirm: boolean) => void;
  onGameAction: SendAction;
  /** The direct link to the TV (the drawing). */
  rtc: PhoneRtc;
  onChoose: (gameId: string) => void;
  onSpin: (power: number) => void;
  onAudienceBet: (targetId: string, amount: number) => void;
  /** "Continue" on the results screen (no timer between games). */
  onReady: () => void;
  /** Stage 20: everything else of a full evening. */
  onFull: (action: FullAction) => void;
}

const chips = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? ltr(`+${chips(n)}`) : n < 0 ? ltr(`−${chips(-n)}`) : '0');

const ACK_REASONS: Record<string, string> = {
  BELOW_MIN_BET: 'מתחת להימור המינימלי',
  ABOVE_CAP: 'מעל התקרה',
  INSUFFICIENT_FUNDS: 'אין מספיק צ׳יפים',
  ALREADY_CONFIRMED: 'ההימור כבר ננעל',
  ROUND_LOCKED: 'ההימורים נסגרו',
  WRONG_PHASE: 'ההימורים נסגרו',
  STALE_ROUND: 'ההימורים נסגרו',
};

function useSecondsLeft(deadline: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function EveningPanel({
  evening,
  deadline,
  wallet,
  lastAck,
  me,
  gamePrivate,
  onBet,
  onBuyIn,
  rtc,
  onGameAction,
  onChoose,
  onSpin,
  onAudienceBet,
  onReady,
  onFull,
  players: roomPlayers,
}: EveningPanelProps) {
  const secondsLeft = useSecondsLeft(deadline);
  // Only players with a wallet this evening (late joiners wait for the next game).
  const players = roomPlayers.filter((p) => p.id in evening.wallets);
  const waiting = (evening.pendingIds ?? []).includes(me.id);
  // Stage 9: asleep when the game started: this game only watches (poker seats on its own).
  const watchOnly =
    evening.phase === 'playing' &&
    !!evening.gamePlayers &&
    !evening.gamePlayers.includes(me.id) &&
    evening.game?.kind !== 'poker' &&
    !evening.table;
  const full = evening.full ?? null;
  const inFull = full && { evening, full, meId: me.id, players, onFull };
  const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name ?? '';
  const rawBalance = wallet?.balance ?? evening.wallets[me.id] ?? 0;
  // Keep the prize a secret until my wheel stops turning.
  const balance =
    evening.wheel?.current?.playerId === me.id &&
    isPhonePrizeHidden(evening.wheel, deadline, evening.phaseDurationMs, Date.now())
      ? rawBalance - (evening.wheel.current.chips ?? 0)
      : rawBalance;

  const shownBalance = useBallSecret(balance, evening);

  if (waiting && evening.phase !== 'finished') {
    return (
      <div className={styles.panel}>
        <div className={styles.walletBar} style={{ borderColor: me.color }}>
          <span>
            <PlayerTag player={me} />
          </span>
          <span className={styles.balance}>{gameLabel(evening)}</span>
        </div>
        <div className={styles.center} data-testid="late-join">
          <p className={styles.big}>הצטרפת באמצע ערב 🎉</p>
          <p className={styles.sub}>
            תיכנס/י בהימורים של המשחק הבא עם {chips(evening.lateJoinChips)} 🪙.
            <br />
            בינתיים הביטו בטלוויזיה!
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <div className={styles.walletBar} style={{ borderColor: me.color }}>
          <span className={styles.who}>
            <PlayerTag player={me} />
          </span>
          <WalletCounter balance={shownBalance} />
        </div>
        {evening.exitPending && (
          <div className={styles.lastRound}>🏁 סיבוב אחרון, אחריו חוזרים לבחירת משחק</div>
        )}
        {evening.paused && (
          <div className={styles.pausedCover} role="status">
            <span>⏸</span>
            <b>{full ? 'הפסקה' : 'המשחק עצור'}</b>
            <small>
              {full
                ? 'הערב בהפסקה, וגם השעון עצר. ממשיכים מאותה נקודה.'
                : 'המארח עצר את המשחק. הזמנים קפואים עד שממשיכים.'}
            </small>
          </div>
        )}

        <div className={styles.meta}>
          <span>{evening.phase === 'finished' ? 'הערב הסתיים' : gameLabel(evening)}</span>
          {secondsLeft !== null && evening.phase !== 'betting' && (
            <span className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
              ⏱ {secondsLeft}
            </span>
          )}
        </div>
      </div>

      <div className={styles.body}>
        {full?.asleep.includes(me.id) && evening.phase !== 'finished' && (
          <AsleepBar onFull={onFull} />
        )}
        <TableStrip evening={evening} meId={me.id} />
        {evening.phase === 'choosing' &&
          evening.choice &&
          (inFull && !(evening.choice.picked && evening.choice.rules) ? (
            <FullChoosing {...inFull} onChoose={onChoose} />
          ) : (
            <>
              {inFull && <BeforeGame {...inFull} />}
              <ChoosingView evening={evening} meId={me.id} players={players} onChoose={onChoose} />
            </>
          ))}
        {inFull && evening.phase === 'duel' && (
          <DuelPhone {...inFull} balance={rawBalance} onAudienceBet={onAudienceBet} />
        )}
        {full?.summary && evening.phase === 'halftime' && (
          <MySummary summary={full.summary} meId={me.id} chips={balance} />
        )}

        {evening.phase === 'buyin' && evening.table && (
          <BuyInView
            evening={evening}
            meId={me.id}
            wallet={wallet}
            deadline={deadline}
            onBuyIn={onBuyIn}
          />
        )}

        {watchOnly && inFull && full.duel && (
          <DuelPhone {...inFull} balance={rawBalance} onAudienceBet={onAudienceBet} />
        )}
        {watchOnly && !full?.duel && <WatchOnly evening={evening} />}

        {!watchOnly && evening.phase === 'playing' && evening.game && (
          <PureGamePanel
            evening={evening}
            meId={me.id}
            gamePrivate={gamePrivate}
            players={players}
            onAction={onGameAction}
            rtc={rtc}
          />
        )}

        {evening.phase === 'betting' && evening.betting && (
          <BettingView
            key={evening.betting.roundId}
            roundId={evening.betting.roundId}
            wallet={wallet?.roundId === evening.betting.roundId ? wallet : null}
            deadline={deadline}
            totalSeconds={Math.round((evening.phaseDurationMs ?? 18000) / 1000)}
            lastAck={lastAck}
            isFinalGame={evening.isFinalGame}
            onBet={onBet}
          />
        )}

        {(evening.phase === 'reveal' || (evening.phase === 'playing' && !evening.game)) &&
          evening.betting?.amounts && (
            <div className={styles.center}>
              <p className={styles.big}>
                {evening.betting.amounts[me.id] > 0
                  ? `הימרת ${chips(evening.betting.amounts[me.id])} 🪙`
                  : 'לא הימרת הפעם'}
              </p>
              <p className={styles.sub}>
                קופה: {chips(evening.betting.pot ?? 0)} 🪙 · הביטו בטלוויזיה!
              </p>
            </div>
          )}

        {evening.phase === 'results' && evening.result && (
          <ResultCard
            result={evening.result}
            me={me}
            players={players}
            wallet={balance}
            move={nightMoves(evening.wallets, evening.result.net)[me.id]}
            wallets={evening.wallets}
          />
        )}

        {(evening.phase === 'reveal' || evening.phase === 'playing') &&
          !full?.duel &&
          evening.extras && (
            <AudienceBox
              evening={evening}
              meId={me.id}
              players={players}
              balance={rawBalance}
              onBet={onAudienceBet}
            />
          )}

        {evening.phase === 'results' && evening.extras && (
          <ExtrasResultLines evening={evening} meId={me.id} players={players} />
        )}

        {['results', 'halftime'].includes(evening.phase) && evening.waitForPlayers && (
          <div className={styles.readyBox}>
            {inFull && evening.phase === 'results' && <AgainButton {...inFull} />}
            {evening.readyIds.includes(me.id) ? (
              <p className={styles.readyWait}>
                ✓ מוכן/ה! מחכים לעוד{' '}
                {Math.max(
                  0,
                  players.filter((p) => p.connected && p.id in evening.wallets).length -
                    evening.readyIds.length,
                )}
                ...
              </p>
            ) : (
              <Button variant="primary" size="lg" fullWidth onClick={onReady}>
                {evening.isFinalGame ? 'לפודיום 🏆' : full ? 'ממשיכים ▶' : 'המשך למשחק הבא ▶'}
              </Button>
            )}
          </div>
        )}

        {evening.phase === 'wheel' && evening.wheel?.current && (
          <WheelPull
            wheel={evening.wheel}
            gameNumber={evening.gameNumber}
            meId={me.id}
            spinnerName={nameOf(evening.wheel.current.playerId)}
            deadline={deadline}
            phaseDurationMs={evening.phaseDurationMs}
            onSpin={onSpin}
          />
        )}

        {evening.phase === 'finished' && full?.summary && (
          <MySummary summary={full.summary} meId={me.id} chips={balance} final />
        )}
        {evening.phase === 'finished' && !full?.summary && (
          <div className={styles.center}>
            <FinalPlace
              place={
                Object.values(evening.wallets).filter((w) => w > (evening.wallets[me.id] ?? 0))
                  .length + 1
              }
              of={Object.keys(evening.wallets).length}
              chips={evening.wallets[me.id] ?? 0}
              me={me}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function ChoosingView({
  evening,
  meId,
  players,
  onChoose,
}: {
  evening: PublicEveningState;
  meId: string;
  players: PublicPlayer[];
  onChoose: (gameId: string) => void;
}) {
  const choice = evening.choice!;
  const myVote = choice.votes[meId] ?? null;
  if (choice.picked && choice.rules) return <RulesPhone gameId={choice.picked} />;
  if (choice.picked) {
    const game = choice.options.find((g) => g.id === choice.picked);
    return (
      <div className={styles.center}>
        <p className={styles.big}>
          <GameIcon id={game?.id} /> {game?.name}
        </p>
        <p className={styles.sub}>
          {choice.pickedBy === 'host'
            ? 'המארח בחר! מתחילים עוד רגע'
            : choice.pickedBy === 'wheel'
              ? choice.wheelFrom
                ? '🎡 תיקו בהצבעה, הגלגל הכריע'
                : '🎡 אף אחד לא הצביע, הגלגל בחר'
              : 'נבחר בהצבעה!'}
        </p>
      </div>
    );
  }
  if (choice.chooser === 'host') {
    return (
      <div className={styles.center} data-testid="host-picking">
        <p className={styles.big}>🎮 בוחרים משחק בטלוויזיה...</p>
        <Standings wallets={evening.wallets} players={players} meId={meId} top={5} />
      </div>
    );
  }
  return (
    <div className={styles.voteRoot}>
      <p className={styles.big}>🗳️ מה משחקים עכשיו?</p>
      <p className={styles.sub}>
        {myVote ? 'הצבעת! אפשר לשנות עד סוף הזמן' : 'הצביעו, הרוב קובע. בתיקו, הגלגל'}
      </p>
      <div className={styles.voteGrid}>
        {choice.options.map((g) => (
          <button
            key={g.id}
            type="button"
            className={styles.voteCard}
            data-mine={myVote === g.id ? '' : undefined}
            disabled={!!g.disabled}
            onClick={() => {
              triggerSuccessHaptic();
              onChoose(g.id);
            }}
          >
            <span className={styles.voteEmoji}>
              <GameIcon id={g.id} />
            </span>
            <span className={styles.voteName}>{g.name}</span>
            <span className={styles.voteTag} data-kind={g.kind}>
              {g.kind === 'pure' ? 'הימור חובה' : 'הימור אופציונלי'}
            </span>
            <span className={styles.voteMeta}>{g.disabled ?? `${g.minPlayers}+ שחקנים`}</span>
            {g.votes > 0 && <span className={styles.voteCount}>{g.votes}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Buy-in of a pure gambling game: the chip tower picks how much to bring to the table. */
function BuyInView({
  evening,
  meId,
  wallet,
  deadline,
  onBuyIn,
}: {
  evening: PublicEveningState;
  meId: string;
  wallet: WalletStateMessage | null;
  deadline: number | null;
  onBuyIn: (tableId: string, amount: number, confirm: boolean) => void;
}) {
  const table = evening.table!;
  const game = evening.currentGame;
  if (!table.seated.includes(meId)) {
    return (
      <div className={styles.center}>
        <p className={styles.big}>👀 צופים מהצד</p>
        <p className={styles.sub}>
          {(evening.wallets[meId] ?? 0) === 0
            ? `אין צ׳יפים בארנק, אז הפעם צופים ב${game?.name ?? 'משחק'}.`
            : 'השולחן מלא הפעם. אפשר להמר מהצד על מי ירוויח הכי הרבה!'}
        </p>
      </div>
    );
  }
  const buy = wallet?.buyIn?.tableId === table.tableId ? wallet.buyIn : null;
  if (!buy) return <p className={styles.sub}>טוען...</p>;
  if (buy.locked !== null) {
    return (
      <div className={styles.center}>
        <p className={styles.big}>🔒 נכנסת עם {chips(buy.locked)} 🪙</p>
        <p className={styles.sub}>ממתינים לשאר השחקנים...</p>
      </div>
    );
  }
  return (
    <>
      <p className={styles.buyInTitle}>
        <GameIcon id={game?.id} /> כמה צ׳יפים מביאים לשולחן?
      </p>
      <BetTower
        roundId={table.tableId}
        wallet={{
          ...wallet!,
          betBase: wallet!.balance,
          minBet: buy.min,
          maxBet: buy.max,
          draft: buy.draft,
          lockedBet: null,
        }}
        deadline={deadline}
        totalSeconds={Math.round((evening.phaseDurationMs ?? 20000) / 1000)}
        lastAck={null}
        isFinalGame={false}
        onBet={onBuyIn}
        labels={{ cap: `מקס׳ ${chips(buy.max)}`, lock: '🔒 החזק לקנייה' }}
        skip={null}
        quick={[
          { label: chips(buy.min), value: buy.min },
          { label: chips(Math.round((buy.min + buy.max) / 2)), value: (buy.min + buy.max) / 2 },
          { label: chips(buy.max), value: buy.max },
        ]}
      />
    </>
  );
}

/**
 * Stage 9: the phone was asleep when the game started, so this game it only watches
 * (poker keeps its own spectator screen with side bets).
 */
function WatchOnly({ evening }: { evening: PublicEveningState }) {
  return (
    <div className={styles.center} data-testid="watch-only">
      <p className={styles.big}>
        👀 <GameIcon id={evening.currentGame?.id} /> {evening.currentGame?.name}
      </p>
      <p className={styles.sub}>הפעם צופים מהצד. הביטו בטלוויזיה!</p>
      <p className={styles.sub}>נכנסים שוב במשחק הבא 🙌</p>
    </div>
  );
}

/** A pure game on the common interface: poker has its own screen. */
function PureGamePanel({
  evening,
  meId,
  gamePrivate,
  players,
  onAction,
  rtc,
}: {
  evening: PublicEveningState;
  meId: string;
  gamePrivate: GamePrivateMessage | null;
  players: PublicPlayer[];
  onAction: SendAction;
  rtc: PhoneRtc;
}) {
  if (evening.game && isRealtimeGame(evening.game.kind)) {
    // Stage 11: the gamepad is a full-screen layer of its own (MiniController); past
    // 8 players the rest watch the arena on the TV.
    const seated = (evening.game.view as PublicMiniState).playerIds.includes(meId);
    return (
      <div className={styles.miniNote} data-mini="">
        <span>{seated ? '🕹️' : '👀'}</span>
        <b>
          {seated
            ? 'המשחק בטלפון, במסך מלא'
            : `הזירה מלאה (${(evening.game.view as PublicMiniState).playerIds.length}). צופים בטלוויזיה`}
        </b>
      </div>
    );
  }
  if (evening.game?.kind === 'blackjack') {
    return (
      <BlackjackPhone
        meId={meId}
        balance={evening.tables?.[meId]?.stake ?? evening.wallets[meId] ?? 0}
        view={evening.game.view as PublicBlackjackState}
        me={gamePrivate?.kind === 'blackjack' ? (gamePrivate.view as PrivateBlackjackState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'roulette') {
    return (
      <RoulettePhone
        meId={meId}
        balance={evening.tables?.[meId]?.stake ?? evening.wallets[meId] ?? 0}
        view={evening.game.view as PublicRouletteState}
        me={gamePrivate?.kind === 'roulette' ? (gamePrivate.view as PrivateRouletteState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'crash') {
    return (
      <CrashPhone
        meId={meId}
        balance={evening.tables?.[meId]?.stake ?? evening.wallets[meId] ?? 0}
        view={evening.game.view as PublicCrashState}
        me={gamePrivate?.kind === 'crash' ? (gamePrivate.view as PrivateCrashState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'hilo') {
    return (
      <HiloPhone
        meId={meId}
        balance={evening.tables?.[meId]?.stake ?? evening.wallets[meId] ?? 0}
        view={evening.game.view as PublicHiloState}
        me={gamePrivate?.kind === 'hilo' ? (gamePrivate.view as PrivateHiloState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'scratch') {
    return (
      <ScratchPhone
        meId={meId}
        balance={evening.tables?.[meId]?.stake ?? evening.wallets[meId] ?? 0}
        view={evening.game.view as PublicScratchState}
        me={gamePrivate?.kind === 'scratch' ? (gamePrivate.view as PrivateScratchState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'trivia') {
    return (
      <TriviaPhone
        meId={meId}
        view={evening.game.view as PublicTriviaState}
        me={gamePrivate?.kind === 'trivia' ? (gamePrivate.view as PrivateTriviaState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'clue') {
    return (
      <CluePhone
        meId={meId}
        view={evening.game.view as PublicClueState}
        me={gamePrivate?.kind === 'clue' ? (gamePrivate.view as PrivateClueState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'sketch') {
    return (
      <SketchPhone
        meId={meId}
        view={evening.game.view as PublicSketchState}
        me={gamePrivate?.kind === 'sketch' ? (gamePrivate.view as PrivateSketchState) : null}
        players={players}
        onAction={onAction}
        rtc={rtc}
      />
    );
  }
  if (evening.game?.kind === 'most_me') {
    return (
      <MostMePhone
        meId={meId}
        view={evening.game.view as PublicMostMeState}
        me={gamePrivate?.kind === 'most_me' ? (gamePrivate.view as PrivateMostMeState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'perfect_stop') {
    return (
      <StopPhone
        meId={meId}
        view={evening.game.view as PublicStopState}
        me={gamePrivate?.kind === 'perfect_stop' ? (gamePrivate.view as PrivateStopState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'cups') {
    return (
      <CupsPhone
        meId={meId}
        view={evening.game.view as PublicCupsState}
        me={gamePrivate?.kind === 'cups' ? (gamePrivate.view as PrivateCupsState) : null}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'double') {
    return (
      <DoublePhone
        meId={meId}
        view={evening.game.view as PublicDoubleState}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'town') {
    return (
      <TownPhone
        meId={meId}
        view={evening.game.view as PublicTownState}
        me={gamePrivate?.kind === 'town' ? (gamePrivate.view as PrivateTownState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'memory') {
    return (
      <MemoryPhone
        meId={meId}
        view={evening.game.view as PublicMemoryState}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'impostor') {
    return (
      <ImpostorPhone
        meId={meId}
        view={evening.game.view as PublicImpostorState}
        me={gamePrivate?.kind === 'impostor' ? (gamePrivate.view as PrivateImpostorState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'impostor_questions') {
    return (
      <QuestionsPhone
        meId={meId}
        view={evening.game.view as PublicQuestionsState}
        me={
          gamePrivate?.kind === 'impostor_questions'
            ? (gamePrivate.view as PrivateQuestionsState)
            : null
        }
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'wavelength' || evening.game?.kind === 'colour_cue') {
    const { kind } = evening.game;
    return (
      <AimPhone
        kind={kind}
        meId={meId}
        view={evening.game.view as PublicAimState}
        me={gamePrivate?.kind === kind ? (gamePrivate.view as PrivateAimState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'triples') {
    return (
      <TriplesPhone
        meId={meId}
        view={evening.game.view as PublicTriplesState}
        me={gamePrivate?.kind === 'triples' ? (gamePrivate.view as PrivateTriplesState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'grab') {
    return (
      <GrabPhone
        meId={meId}
        view={evening.game.view as PublicGrabState}
        me={gamePrivate?.kind === 'grab' ? (gamePrivate.view as PrivateGrabState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'yaniv') {
    return (
      <YanivPhone
        meId={meId}
        view={evening.game.view as PublicYanivState}
        me={gamePrivate?.kind === 'yaniv' ? (gamePrivate.view as PrivateYanivState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'queen') {
    return (
      <QueenPhone
        meId={meId}
        view={evening.game.view as PublicQueenState}
        me={gamePrivate?.kind === 'queen' ? (gamePrivate.view as PrivateQueenState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'president') {
    return (
      <PresidentPhone
        meId={meId}
        view={evening.game.view as PublicPresidentState}
        me={gamePrivate?.kind === 'president' ? (gamePrivate.view as PrivatePresidentState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'cheat') {
    return (
      <CheatPhone
        meId={meId}
        view={evening.game.view as PublicCheatState}
        me={gamePrivate?.kind === 'cheat' ? (gamePrivate.view as PrivateCheatState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'liar') {
    return (
      <LiarPhone
        meId={meId}
        view={evening.game.view as PublicLiarState}
        me={gamePrivate?.kind === 'liar' ? (gamePrivate.view as PrivateLiarState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  if (evening.game?.kind === 'poker') {
    return (
      <PokerPhone
        meId={meId}
        wallet={evening.wallets[meId] ?? 0}
        table={evening.game.view as PublicPokerState}
        me={gamePrivate?.kind === 'poker' ? (gamePrivate.view as PrivatePokerState) : null}
        players={players}
        onAction={onAction}
      />
    );
  }
  return (
    <div className={styles.center}>
      <p className={styles.big}>
        <GameIcon id={evening.currentGame?.id} /> {evening.currentGame?.name}
      </p>
      <p className={styles.sub}>המשחק רץ. הביטו בטלוויזיה!</p>
    </div>
  );
}

function BettingView({
  roundId,
  wallet,
  deadline,
  totalSeconds,
  lastAck,
  isFinalGame,
  onBet,
}: {
  roundId: string;
  wallet: WalletStateMessage | null;
  deadline: number | null;
  totalSeconds: number;
  lastAck: BetAckMessage | null;
  isFinalGame: boolean;
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
}) {
  if (!wallet) return <p className={styles.sub}>טוען ארנק...</p>;
  if (wallet.lockedBet !== null) {
    return <LockedTower amount={wallet.lockedBet} betBase={wallet.betBase} />;
  }
  if (wallet.maxBet === 0) {
    return (
      <div className={styles.center}>
        <p className={styles.big}>אין צ׳יפים להימור</p>
        <p className={styles.sub}>משחקים בחינם — בהצלחה!</p>
      </div>
    );
  }
  return (
    <BetTower
      roundId={roundId}
      wallet={wallet}
      deadline={deadline}
      totalSeconds={totalSeconds}
      lastAck={lastAck}
      isFinalGame={isFinalGame}
      onBet={onBet}
    />
  );
}

/** "משחק 3", or "משחק 3/5" once the last game is known. */
function gameLabel(evening: PublicEveningState): string {
  const last = evening.finalAt ?? (evening.totalGames > 0 ? evening.totalGames : null);
  return last ? `משחק ${evening.gameNumber}/${last}` : `משחק ${evening.gameNumber}`;
}

/**
 * Roulette pays the moment the ball starts to land: while it is still moving, the wallet on
 * the phone may only go down, or it would tell the number first.
 */
function useBallSecret(balance: number, evening: PublicEveningState): number {
  const v =
    evening.game?.kind === 'roulette' ? (evening.game.view as PublicRouletteState | null) : null;
  const key = v ? `${v.round}:${v.stage}` : '';
  const landsIn =
    v?.stage === 'result' ? v.settleMs - ((v.stageDurationMs ?? 0) - (v.remainingMs ?? 0)) : 0;
  const [landed, setLanded] = useState('');
  useEffect(() => {
    if (!landsIn) return;
    const t = setTimeout(() => setLanded(key), Math.max(0, landsIn));
    return () => clearTimeout(t);
    // Once per stage: the anchor is the first view of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const low = useRef(balance);
  const moving = v?.stage === 'spinning' || (v?.stage === 'result' && landed !== key);
  low.current = moving ? Math.min(low.current, balance) : balance;
  return low.current;
}
