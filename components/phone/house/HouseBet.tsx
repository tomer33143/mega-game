'use client';

import React from 'react';
import { BetTower } from '../BetTower';

/**
 * The bet of a house game round (stage 4): the same chip-tower slider as every
 * other bet, limited by the round's cap. A tap locks below the cap; the cap
 * itself needs the hold. "מדלג/ת" sits the round out.
 */
export function HouseBet({
  roundKey,
  meId,
  balance,
  min,
  max,
  deadline,
  totalSeconds,
  lockLabel = '✅ נעילת הימור',
  onBet,
  onSkip,
}: {
  roundKey: string;
  meId: string;
  balance: number;
  min: number;
  max: number;
  deadline: number | null;
  totalSeconds: number;
  lockLabel?: string;
  onBet: (amount: number) => void;
  onSkip?: () => void;
}) {
  return (
    <BetTower
      roundId={roundKey}
      wallet={{
        v: 1,
        type: 'WALLET_STATE',
        playerId: meId,
        balance,
        roundId: null,
        betBase: balance,
        minBet: min,
        maxBet: max,
        lockedBet: null,
        draft: null,
        buyIn: null,
      }}
      deadline={deadline}
      totalSeconds={totalSeconds}
      lastAck={null}
      isFinalGame={false}
      sendDrafts={false}
      tapBelowMax
      skip={onSkip ? { label: 'מדלג/ת הסיבוב' } : null}
      labels={{ cap: 'תקרה', lock: lockLabel, unit: 'הימור' }}
      onBet={(_, amount, confirm) => {
        if (!confirm) return;
        if (amount <= 0) onSkip?.();
        else onBet(amount);
      }}
    />
  );
}

/** Deadline on the phone clock from a view's remainingMs, re-anchored when `key` changes. */
export function useDeadline(remainingMs: number | null, key: string): number | null {
  const [deadline, setDeadline] = React.useState<number | null>(null);
  React.useEffect(() => {
    setDeadline(remainingMs === null ? null : Date.now() + remainingMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return deadline;
}

export const fmt = (n: number) => n.toLocaleString('he-IL');
