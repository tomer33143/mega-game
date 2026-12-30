import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EveningPanel } from '@/components/phone/EveningPanel';
import { EveningStage } from '@/components/tv/EveningStage';
import { PLAYER_PALETTE } from '@/lib/avatar';
import {
  benchPlayer,
  canRemovePlayer,
  type EveningState,
  hostEndGameNow,
  hostPause,
  removeFromEvening,
  toPublicEvening,
} from '@/lib/evening';
import type { GameId } from '@/lib/evening/games';
import { simulateFull } from '@/lib/evening/fullSim';
import { playEvening, seeded } from '@/lib/evening/simulate';
import type { PublicPlayer } from '@/lib/protocol';

/**
 * Someone who leaves the room takes the wallet along, but the last results, the records and
 * the podium still know them. Every screen must draw without them (this once blanked the TV).
 */
const IDS = ['a', 'b', 'c', 'd'];
const player = (id: string, i: number): PublicPlayer => ({
  id,
  name: `שחקן ${id}`,
  avatar: '🦊',
  color: PLAYER_PALETTE[i].color,
  connected: true,
  joinedAt: 1,
});

const nothing = () => undefined;
function draw(state: EveningState, here: string[], now: number) {
  const players = here.map(player);
  vi.setSystemTime(now);
  const tv = renderToString(
    createElement(EveningStage, { evening: state, players, onCancelGame: nothing }),
  );
  const evening = toPublicEvening(state, now);
  for (const me of players)
    renderToString(
      createElement(EveningPanel, {
        evening,
        deadline: null,
        wallet: null,
        lastAck: null,
        me,
        players,
        gamePrivate: null,
        onBet: nothing,
        onBuyIn: nothing,
        onGameAction: nothing,
        rtc: {} as never,
        onChoose: nothing,
        onSpin: nothing,
        onAudienceBet: nothing,
        onReady: nothing,
        onFull: nothing,
      }),
    );
  return tv;
}

/** Every different screen on which somebody can leave, with each of them gone. */
function leaveEverywhere(history: EveningState[], ids: string[]) {
  const seen = new Set<string>();
  for (const s of history) {
    const key = `${s.phase}:${s.gameNumber}`;
    if (s.phase === 'lobby' || seen.has(key) || !canRemovePlayer(s)) continue;
    seen.add(key);
    const now = (s.phaseEndsAt ?? 1_800_000_000_000) - 1000;
    for (const id of ids) {
      if (!s.playerIds.includes(id)) continue;
      const here = ids.filter((x) => x !== id);
      expect(draw(removeFromEvening(s, id, now), here, now).length).toBeGreaterThan(100);
    }
  }
  return seen;
}

describe('a player left the room', () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(nothing);

  it('in the middle of poker, and then the TV ended the game', () => {
    const { history } = playEvening(IDS, 1, 3, { config: { gamePool: ['poker'] } });
    const running = history.filter((s) => s.phase === 'playing');
    const s = running[Math.floor(running.length / 2)];
    const now = 1_800_000_500_000;
    const left = benchPlayer(s, 'a', now, seeded(1), (id) => id !== 'a');
    const over = left.phase === 'playing' ? hostEndGameNow(hostPause(left, now), now) : left;
    expect(over.phase).toBe('results');
    expect(draw(removeFromEvening(over, 'a', now), ['b', 'c', 'd'], now)).toContain('יצא/ה');
  });

  it('between games of every kind, and at the podium', () => {
    for (const id of ['dummy', 'poker', 'crash', 'trivia'] as GameId[]) {
      const { history } = playEvening(IDS, 2, 5, { config: { gamePool: [id] } });
      const seen = [...leaveEverywhere(history, IDS)].join();
      expect(seen).toContain('results');
      expect(seen).toContain('finished');
    }
  });

  it('anywhere in a full evening', () => {
    const history: EveningState[] = [];
    simulateFull({ players: 5, minutes: 60, seed: 4, onStep: (s) => void history.push(s) });
    const seen = [...leaveEverywhere(history, ['p1', 'p2', 'p3', 'p4', 'p5'])].join();
    for (const phase of ['choosing', 'results', 'finished']) expect(seen).toContain(phase);
  });
});
