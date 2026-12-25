/**
 * Test driver: plays a game with bots only, exactly the way the TV runs them
 * (views, think times, the moment check, a dry run before every move), and
 * checks the economy after every single step. Not imported by the app.
 */
import { checkBalance } from '@/lib/economy';
import {
  createEvening,
  hostPickGame,
  hostStartGame,
  nextDeadline,
  startEvening,
  startFullEvening,
  tick,
  type EveningState,
  type GameId,
} from '@/lib/evening';
import { seeded } from '@/lib/evening/simulate';
import type { PublicPlayer } from '@/lib/protocol';
import type { BotLevel, BotProfile } from './brain';
import { makeProfile } from './personality';
import { applyBotMessage } from './apply';
import { botKey, botView, planBot, type BotMessage } from './runner';

export interface DriveResult {
  final: EveningState;
  steps: number;
  simMs: number;
  moves: number;
  /** Moves that failed the dry run although their moment had not moved on. */
  illegal: Array<{ msg: BotMessage; code: string }>;
  stuck: boolean;
}

const T0 = 1_700_000_000_000;

export function botPlayers(n: number, levels: BotLevel[] | BotLevel = 'normal', seed = 1) {
  const rng = seeded(seed * 31 + 7);
  const players: PublicPlayer[] = [];
  const profiles: Record<string, BotProfile> = {};
  for (let i = 0; i < n; i++) {
    const id = `bot_${i + 1}`;
    const level = Array.isArray(levels) ? levels[i % levels.length] : levels;
    profiles[id] = makeProfile(level, rng);
    players.push({
      id,
      name: id,
      color: '#fff',
      avatar: 'b:🤖',
      connected: true,
      joinedAt: T0,
      isBot: true,
    });
  }
  return { players, profiles };
}

/** Bots only, from "the host picks the game" to the game's results. */
export function driveBotsOnly(
  gameId: GameId,
  n: number,
  seed: number,
  opts: {
    levels?: BotLevel[] | BotLevel;
    maxSimMs?: number;
    onStep?: (s: EveningState) => void;
  } = {},
): DriveResult {
  const rng = seeded(seed);
  const botRng = seeded(seed * 13 + 5);
  const { players, profiles } = botPlayers(n, opts.levels ?? 'normal', seed);
  const ids = players.map((p) => p.id);
  const isConnected = () => true;
  let now = T0;
  let s = startEvening(createEvening(), ids, now, rng, {
    gamePool: [gameId],
    chooser: 'host',
    rulesGate: true,
    waitForPlayers: true,
    totalGames: 0,
  });
  s = hostPickGame(s, gameId, now);
  s = hostStartGame(s, now, rng, isConnected);
  const startGame = s.gameNumber;
  const pending = new Map<string, { at: number; key: string; msg: BotMessage }>();
  const illegal: DriveResult['illegal'] = [];
  let moves = 0;
  let steps = 0;
  const check = () => {
    const b = checkBalance(s.economy);
    if (!b.ok) throw new Error(`unbalanced at step ${steps}: ${b.expected} vs ${b.actual}`);
    opts.onStep?.(s);
  };
  const maxSim = opts.maxSimMs ?? 3 * 60 * 60 * 1000;
  const done = () => s.gameNumber !== startGame || s.phase === 'results' || s.phase === 'finished';

  for (; steps < 60000 && !done() && now - T0 < maxSim; steps++) {
    // Plan (or re-plan when the moment moved on) for every bot.
    for (const id of ids) {
      const view = botView(s, players, id, now);
      const key = botKey(view, id);
      const p = pending.get(id);
      if (p && p.key === key) continue;
      pending.delete(id);
      const plan = planBot(profiles[id], view, id, now, botRng);
      if (plan) pending.set(id, { at: now + plan.delayMs, key, msg: plan.msg });
    }
    // The next thing that happens: a bot's move or the game's own timer.
    let nextBot: string | null = null;
    for (const [id, p] of pending) if (!nextBot || p.at < pending.get(nextBot)!.at) nextBot = id;
    const deadline = nextDeadline(s);
    const botAt = nextBot ? pending.get(nextBot)!.at : Infinity;
    if (deadline === null && botAt === Infinity)
      return { final: s, steps, simMs: now - T0, moves, illegal, stuck: true };
    if (botAt <= (deadline ?? Infinity)) {
      now = Math.max(now, botAt);
      const p = pending.get(nextBot!)!;
      pending.delete(nextBot!);
      const key = botKey(botView(s, players, nextBot!, now), nextBot!);
      if (key !== p.key) continue; // the moment moved on: plan again
      try {
        s = applyBotMessage(s, p.msg, now, rng, isConnected);
        moves++;
      } catch (e) {
        illegal.push({
          msg: p.msg,
          code: String((e as { code?: string }).code ?? (e as Error).message),
        });
      }
      check();
    } else {
      now = Math.max(now, deadline!);
      s = tick(s, now, { rng, isConnected });
      check();
    }
  }
  return { final: s, steps, simMs: now - T0, moves, illegal, stuck: !done() };
}

/** Stage 20: a whole full evening of bots only, the host pressing "go on" when it is up to them. */
export function driveFullEvening(
  n: number,
  seed: number,
  opts: { minutes?: number; gamePool?: GameId[]; onStep?: (s: EveningState) => void } = {},
): DriveResult {
  const rng = seeded(seed);
  const botRng = seeded(seed * 17 + 3);
  const { players, profiles } = botPlayers(n, 'normal', seed);
  const ids = players.map((p) => p.id);
  const isConnected = () => true;
  let now = T0;
  let s = startFullEvening(
    createEvening(),
    ids,
    now,
    rng,
    { minutes: opts.minutes ?? 30, bots: true },
    {
      waitForPlayers: true,
      rulesGate: true,
      ...(opts.gamePool ? { gamePool: opts.gamePool } : {}),
    },
  );
  const pending = new Map<string, { at: number; key: string; msg: BotMessage }>();
  const illegal: DriveResult['illegal'] = [];
  let moves = 0;
  let steps = 0;
  let rulesAt: number | null = null;
  const check = () => {
    const b = checkBalance(s.economy);
    if (!b.ok) throw new Error(`unbalanced at step ${steps}: ${b.expected} vs ${b.actual}`);
    opts.onStep?.(s);
  };
  for (; steps < 200000 && s.phase !== 'finished'; steps++) {
    for (const id of ids) {
      const view = botView(s, players, id, now);
      const key = botKey(view, id);
      const p = pending.get(id);
      if (p && p.key === key) continue;
      pending.delete(id);
      const plan = planBot(profiles[id], view, id, now, botRng);
      if (plan) pending.set(id, { at: now + plan.delayMs, key, msg: plan.msg });
    }
    let nextBot: string | null = null;
    for (const [id, p] of pending) if (!nextBot || p.at < pending.get(nextBot)!.at) nextBot = id;
    // The rules stay up for a while, then the host starts the game.
    rulesAt = s.phase === 'choosing' && s.choice?.rules ? (rulesAt ?? now + 12_000) : null;
    const deadline = rulesAt ?? nextDeadline(s);
    const botAt = nextBot ? pending.get(nextBot)!.at : Infinity;
    if (deadline === null && botAt === Infinity)
      return { final: s, steps, simMs: now - T0, moves, illegal, stuck: true };
    if (botAt <= (deadline ?? Infinity)) {
      now = Math.max(now, botAt);
      const p = pending.get(nextBot!)!;
      pending.delete(nextBot!);
      if (botKey(botView(s, players, nextBot!, now), nextBot!) !== p.key) continue;
      try {
        s = applyBotMessage(s, p.msg, now, rng, isConnected);
        moves++;
      } catch (e) {
        const code = String((e as { code?: string }).code ?? (e as Error).message);
        illegal.push({ msg: p.msg, code });
      }
    } else {
      now = Math.max(now, deadline!);
      s = rulesAt ? hostStartGame(s, now, rng, isConnected) : tick(s, now, { rng, isConnected });
    }
    check();
  }
  return {
    final: s,
    steps,
    simMs: now - T0,
    moves,
    illegal,
    stuck: s.phase !== 'finished',
  };
}
