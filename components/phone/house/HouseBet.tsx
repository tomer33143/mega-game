'use client';

import React, { useState } from 'react';
import type { OutboxResult } from '@/lib/net/outbox';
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
  skipLabel = 'מדלג/ת הסיבוב',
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
  skipLabel?: string;
  /** Tells back what the TV said, so the button never lies. */
  onBet: (amount: number, onResult: (r: OutboxResult) => void) => void;
  onSkip?: () => void;
}) {
  const [state, setState] = useState<{ key: string; sending: boolean; refused: string | null }>({
    key: roundKey,
    sending: false,
    refused: null,
  });
  const mine = state.key === roundKey ? state : null;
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
      sending={mine?.sending}
      refused={mine?.refused}
      tapBelowMax
      skip={onSkip ? { label: skipLabel } : null}
      labels={{ cap: 'תקרה', lock: lockLabel, unit: 'הימור' }}
      onBet={(_, amount, confirm) => {
        if (!confirm) return;
        if (amount <= 0) onSkip?.();
        else {
          setState({ key: roundKey, sending: true, refused: null });
          onBet(amount, (r) =>
            // Taken: the screen changes with the TV's next word. A little longer in case it is late.
            r.ok
              ? setTimeout(
                  () => setState((s) => (s.key === roundKey ? { ...s, sending: false } : s)),
                  2500,
                )
              : setState({ key: roundKey, sending: false, refused: r.code ?? '' }),
          );
        }
      }}
    />
  );
}

/** Sends a game action; `onResult` gets the TV's answer. */
export type SendAction = (action: unknown, onResult?: (r: OutboxResult) => void) => void;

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
