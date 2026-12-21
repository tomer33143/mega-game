'use client';

import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { isRealtimeGame, type EveningState } from '@/lib/evening';
import { HostRoomState, toPublicRoomState } from '@/lib/host';
import { ActionChannelMessage, PROTOCOL_VERSION } from '@/lib/protocol';
import { cryptoRandom } from '@/lib/random';
import { applyBotMessage } from '@/lib/bots/apply';
import { botKey, botView, planBot, type BotMessage } from '@/lib/bots/runner';
import { debugEnabled, debugLog } from '@/lib/debug/log';

/** How often the runner looks again even when nothing changed (speed games, timers). */
const BOT_SCAN_MS = 400;

interface Pending {
  key: string;
  msg: BotMessage;
  why?: string;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Stage 10: the TV half of the bot runner. For every bot it plans the next move
 * from what the bot's phone would see (lib/bots/runner.ts), waits its think time,
 * and sends it through the same `handleAction` a phone's message goes through,
 * signed with the bot's secret. Three guards:
 *
 * 1. The moment: a decision is made for one moment of the game (`botKey`); if the
 *    game moved on before the timer fires, the move is dropped and made again.
 * 2. One pending decision per bot (the map below).
 * 3. A dry run: the move is applied to a copy first; an illegal move is logged
 *    (and thrown in development) and never sent.
 */
export function useBotRunner(
  evening: EveningState,
  roomRef: MutableRefObject<HostRoomState | null>,
  room: HostRoomState | null,
  handleAction: (msg: ActionChannelMessage) => void,
  /** Stage 11: the host's live state (a mini game's world runs ahead of `evening`). */
  liveRef?: MutableRefObject<EveningState>,
): Record<string, string> {
  const pending = useRef(new Map<string, Pending>());
  const propRef = useRef(evening);
  propRef.current = evening;
  // A ref object that never changes for the hook's life (the live one, or our own).
  const eveningRef = useRef(liveRef ?? propRef).current;
  const handleRef = useRef(handleAction);
  handleRef.current = handleAction;
  const [whys, setWhys] = useState<Record<string, string>>({});
  const evaluateRef = useRef<() => void>(() => undefined);

  const isConnected = useCallback(
    (id: string) => roomRef.current?.players.find((p) => p.id === id)?.connected ?? false,
    [roomRef],
  );

  const fire = useCallback(
    (id: string) => {
      const p = pending.current.get(id);
      pending.current.delete(id);
      const r = roomRef.current;
      const bot = r?.players.find((x) => x.id === id && x.isBot && x.bot);
      if (!p || !r || !bot) return;
      const s = eveningRef.current;
      const now = Date.now();
      const players = toPublicRoomState(r).players;
      if (botKey(botView(s, players, id, now), id) !== p.key) {
        evaluateRef.current();
        return;
      }
      try {
        applyBotMessage(s, p.msg, now, cryptoRandom, isConnected);
      } catch (e) {
        const code = (e as { code?: string }).code ?? String(e);
        debugLog(`🤖 ${bot.name}: illegal ${p.msg.type} (${code})`);
        if (process.env.NODE_ENV === 'development')
          // eslint-disable-next-line no-console
          console.warn('bot move refused', bot.name, p.msg, code);
        setTimeout(() => evaluateRef.current(), 600);
        return;
      }
      if (p.why) {
        debugLog(`🤖 ${bot.name}: ${p.why}`);
        if (debugEnabled()) setWhys((w) => ({ ...w, [id]: p.why! }));
      }
      handleRef.current({
        ...p.msg,
        v: PROTOCOL_VERSION,
        token: bot.secret,
      } as ActionChannelMessage);
    },
    [eveningRef, isConnected, roomRef],
  );

  const evaluate = useCallback(() => {
    const r = roomRef.current;
    const s = eveningRef.current;
    const bots = (r?.players ?? []).filter((p) => p.isBot && p.bot);
    // A removed bot takes its pending move with it.
    for (const [id, p] of pending.current)
      if (!bots.some((b) => b.id === id)) {
        clearTimeout(p.timer);
        pending.current.delete(id);
      }
    if (!r || !bots.length || s.phase === 'lobby') return;
    const players = toPublicRoomState(r).players;
    const now = Date.now();
    for (const bot of bots) {
      const view = botView(s, players, bot.id, now);
      const key = botKey(view, bot.id);
      const cur = pending.current.get(bot.id);
      if (cur && cur.key === key) continue;
      if (cur) clearTimeout(cur.timer);
      pending.current.delete(bot.id);
      let plan;
      try {
        plan = planBot(bot.bot!, view, bot.id, now, cryptoRandom);
      } catch (e) {
        debugLog(`🤖 ${bot.name}: brain error ${String(e)}`);
        continue;
      }
      if (!plan) continue;
      const timer = setTimeout(() => fire(bot.id), plan.delayMs);
      pending.current.set(bot.id, { key, msg: plan.msg, why: plan.why, timer });
    }
  }, [eveningRef, fire, roomRef]);
  evaluateRef.current = evaluate;

  useEffect(() => {
    evaluate();
  }, [evening, room, evaluate]);

  // Stage 11: in a mini game a bot looks again every 100 ms (it decides once per beat).
  const realtime = evening.phase === 'playing' && isRealtimeGame(evening.currentGame);
  useEffect(() => {
    if (!realtime) return;
    const t = setInterval(() => evaluateRef.current(), 100);
    return () => clearInterval(t);
  }, [realtime]);

  useEffect(() => {
    const t = setInterval(() => evaluateRef.current(), BOT_SCAN_MS);
    const map = pending.current;
    return () => {
      clearInterval(t);
      for (const p of map.values()) clearTimeout(p.timer);
      map.clear();
    };
  }, []);

  return whys;
}
