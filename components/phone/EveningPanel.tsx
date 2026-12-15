'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import {
  BetAckMessage,
  PublicEveningState,
  PublicPlayer,
  WalletStateMessage,
} from '@/lib/protocol';
import { triggerSuccessHaptic } from '@/lib/sound';
import { BetTower, LockedTower } from './BetTower';
import { CoinGuess } from './CoinGuess';
import { AudienceBox, ChallengeBox, ExtrasResultLines, StreakBadge } from './ExtrasPhone';
import { WheelPull, isPhonePrizeHidden } from './WheelPull';
import styles from './EveningPanel.module.css';

interface EveningPanelProps {
  evening: PublicEveningState;
  /** Local-clock deadline of the current phase (null = untimed). */
  deadline: number | null;
  wallet: WalletStateMessage | null;
  lastAck: BetAckMessage | null;
  me: PublicPlayer;
  players: PublicPlayer[];
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
  onChoose: (gameId: string) => void;
  onGuess: (flip: number, side: 'heads' | 'tails') => void;
  onSpin: (power: number) => void;
  onChallenge: (toId: string, amount: number) => void;
  onChallengeRespond: (challengeId: string, accept: boolean) => void;
  onAudienceBet: (targetId: string, amount: number) => void;
}

const chips = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? `+${chips(n)}` : n < 0 ? `−${chips(-n)}` : '0');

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
  onBet,
  onChoose,
  onGuess,
  onSpin,
  onChallenge,
  onChallengeRespond,
  onAudienceBet,
  players: roomPlayers,
}: EveningPanelProps) {
  const secondsLeft = useSecondsLeft(deadline);
  // Only players with a wallet this evening (late joiners wait for the next game).
  const players = roomPlayers.filter((p) => p.id in evening.wallets);
  const waiting = (evening.pendingIds ?? []).includes(me.id);
  const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name ?? '';
  const rawBalance = wallet?.balance ?? evening.wallets[me.id] ?? 0;
  // Keep the prize a secret until my wheel stops turning.
  const balance =
    evening.wheel?.current?.playerId === me.id &&
    isPhonePrizeHidden(evening.wheel, deadline, evening.phaseDurationMs, Date.now())
      ? rawBalance - (evening.wheel.current.chips ?? 0)
      : rawBalance;

  if (waiting && evening.phase !== 'finished') {
    return (
      <div className={styles.panel}>
        <div className={styles.walletBar} style={{ borderColor: me.color }}>
          <span>
            {me.avatar} {me.name}
          </span>
          <span className={styles.balance}>
            משחק {evening.gameNumber}/{evening.totalGames}
          </span>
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
      <div className={styles.walletBar} style={{ borderColor: me.color }}>
        <span>
          {me.avatar} {me.name}
          <StreakBadge streak={evening.extras?.streaks[me.id] ?? 0} />
        </span>
        <span className={styles.balance} data-testid="phone-balance">
          🪙 {chips(balance)}
        </span>
      </div>

      <div className={styles.meta}>
        <span>
          {evening.phase === 'finished'
            ? 'הערב הסתיים'
            : `משחק ${evening.gameNumber}/${evening.totalGames}`}
          {evening.isFinalGame && evening.phase !== 'finished' ? ' · 🔥 הכל או כלום' : ''}
        </span>
        {secondsLeft !== null && evening.phase !== 'betting' && (
          <span className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
            ⏱ {secondsLeft}
          </span>
        )}
      </div>

      {evening.phase === 'choosing' && evening.choice && (
        <ChoosingView evening={evening} meId={me.id} nameOf={nameOf} onChoose={onChoose} />
      )}

      {evening.phase === 'betting' && evening.betting && evening.extras && players.length > 1 && (
        <ChallengeBox
          evening={evening}
          meId={me.id}
          players={players}
          balance={rawBalance}
          onSend={onChallenge}
          onRespond={onChallengeRespond}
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

      {evening.phase === 'playing' && evening.coinFlip && (
        <CoinPanel coin={evening.coinFlip} meId={me.id} onGuess={onGuess} />
      )}

      {(evening.phase === 'reveal' || (evening.phase === 'playing' && !evening.coinFlip)) &&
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
        <div className={styles.center}>
          {evening.result.refunded ? (
            <p className={styles.big}>המשחק בוטל, ההימור הוחזר</p>
          ) : me.id in evening.result.bets ? (
            <>
              <p className={styles.big} data-sign={evening.result.net[me.id] >= 0 ? 'up' : 'down'}>
                {signed(evening.result.net[me.id])} 🪙
              </p>
              <p className={styles.sub}>
                הימרת {chips(evening.result.bets[me.id])}, קיבלת{' '}
                {chips(evening.result.payouts[me.id])}
              </p>
            </>
          ) : (
            <p className={styles.big}>לא הימרת על הקופה</p>
          )}
          {evening.result.potWinnerId === me.id && (
            <p className={styles.crown}>👑 זכית בקופה — תבחר/י את המשחק הבא!</p>
          )}
        </div>
      )}

      {(evening.phase === 'reveal' || evening.phase === 'playing') && evening.extras && (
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

      {evening.phase === 'finished' && (
        <div className={styles.center}>
          <p className={styles.big}>
            מקום{' '}
            {Object.values(evening.wallets).filter((w) => w > (evening.wallets[me.id] ?? 0))
              .length + 1}{' '}
            עם {chips(evening.wallets[me.id] ?? 0)} 🪙
          </p>
        </div>
      )}
    </div>
  );
}

function ChoosingView({
  evening,
  meId,
  nameOf,
  onChoose,
}: {
  evening: PublicEveningState;
  meId: string;
  nameOf: (id: string | null) => string;
  onChoose: (gameId: string) => void;
}) {
  const choice = evening.choice!;
  if (choice.picked) {
    const game = choice.options.find((g) => g.id === choice.picked);
    return (
      <div className={styles.center}>
        <p className={styles.big}>
          {game?.emoji} {game?.name}
        </p>
        <p className={styles.sub}>{choice.pickedBy === 'wheel' ? 'הגלגל בחר' : 'נבחר!'}</p>
      </div>
    );
  }
  if (choice.chooserId !== meId) {
    return (
      <div className={styles.center}>
        <p className={styles.sub}>👑 {nameOf(choice.chooserId)} בוחר/ת את המשחק הבא...</p>
      </div>
    );
  }
  return (
    <div className={styles.center}>
      <p className={styles.big}>👑 בחר/י את המשחק הבא</p>
      <div className={styles.options}>
        {choice.options.map((g) => (
          <Button key={g.id} variant="primary" size="lg" fullWidth onClick={() => onChoose(g.id)}>
            {g.emoji} {g.name}
          </Button>
        ))}
      </div>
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

/** Converts the coin stage's "time left" to a local deadline each time a new state arrives. */
function CoinPanel({
  coin,
  meId,
  onGuess,
}: {
  coin: NonNullable<PublicEveningState['coinFlip']>;
  meId: string;
  onGuess: (flip: number, side: 'heads' | 'tails') => void;
}) {
  const deadline = useMemo(
    () => (coin.remainingMs === null ? null : Date.now() + coin.remainingMs),
    [coin],
  );
  return <CoinGuess coin={coin} deadline={deadline} meId={meId} onGuess={onGuess} />;
}
