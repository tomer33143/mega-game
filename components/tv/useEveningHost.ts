'use client';

import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelGame,
  hostExitGame,
  coinGuess,
  hostAdvance,
  readyNext,
  finishEvening,
  hostPickGame,
  hostStartGame,
  hostUnpickGame,
  hostPause,
  hostResume,
  hostEndGameNow,
  gameAction,
  isCoinFlip,
  setBuyIn,
  toGamePrivate,
  voteGame,
  placeAudienceBet,
  createEvening,
  EveningState,
  finishGame,
  GameId,
  generateDummyRanking,
  placeBet,
  resetToLobby,
  queueLateJoin,
  dropLateJoin,
  removeBotFromEvening,
  canRemoveBot,
  spinWheel,
  startEvening,
  tick,
  toPublicEvening,
  toWalletState,
  allowReaction,
  isReactionEmoji,
} from '@/lib/evening';
import { REACTION_SHOW_MS } from '@/lib/economy/config';
import { HostRoomState } from '@/lib/host';
import {
  ActionChannelMessage,
  BetAckMessage,
  EveningStateMessage,
  GamePrivateMessage,
  getPlayerPrivateChannel,
  PROTOCOL_VERSION,
  WalletStateMessage,
} from '@/lib/protocol';
import { cryptoRandom } from '@/lib/random';
import { joinChannel, RealtimeChannelHandle, send } from '@/lib/realtime';
import { soundManager } from '@/lib/sound';
import { setTriviaHistory } from '@/lib/games/trivia/module';
import { HOST_ID, setClueHistory } from '@/lib/games/clue/module';

const CLUE_WORDS_KEY = 'mega_game_clue_words_v1';
import {
  addTriviaFeedback,
  loadTriviaAsked,
  loadTriviaReports,
  saveTriviaAsked,
  TriviaFeedbackKind,
} from '@/lib/storage';

const TICK_MS = 250;
/** After a TV refresh, phones count as connected for this long (presence re-syncs). */
const HOST_START_GRACE_MS = 10_000;

/** Timers tick every frame; leave them out of the "did it change" digest. */
function stripTimers(view: unknown): unknown {
  if (!view || typeof view !== 'object') return view;
  const { turnRemainingMs: _a, remainingMs: _b, ...rest } = view as Record<string, unknown>;
  void _a;
  void _b;
  return rest;
}
/** How long the dummy game "plays" before reporting a random ranking. */
const DUMMY_GAME_MS = 3500;

/** An emoji floating over a player on the TV (stage 4.5 M6). Not part of the evening state. */
export interface TvReaction {
  id: number;
  playerId: string;
  emoji: string;
  at: number;
}

interface PrivateChannelEntry {
  handle: RealtimeChannelHandle;
  readyAt: number;
}

interface Options {
  roomRef: MutableRefObject<HostRoomState | null>;
  publicChannelRef: MutableRefObject<RealtimeChannelHandle | null>;
  channelReady: boolean;
  roomCode: string;
}

function errorCode(e: unknown): string {
  return (e as { code?: string })?.code ?? 'ERROR';
}

/**
 * Host side of the evening: owns the authoritative EveningState, advances it on a
 * timer, applies phone actions, and pushes public + private state to phones.
 */
export function useEveningHost({ roomRef, publicChannelRef, channelReady, roomCode }: Options) {
  const [evening, setEvening] = useState<EveningState>(() => createEvening());
  // The ref is the source of truth so several updates in one event loop turn never race.
  const eveningRef = useRef<EveningState>(evening);
  const privateChannelsRef = useRef<Map<string, PrivateChannelEntry>>(new Map());
  const lastWalletDigestRef = useRef<Map<string, string>>(new Map());
  const [reactions, setReactions] = useState<TvReaction[]>([]);
  const reactionLastRef = useRef<Record<string, number>>({});
  const reactionIdRef = useRef(0);

  // Trivia remembers which questions this TV already asked (no repeats between evenings).
  useEffect(() => {
    setTriviaHistory({
      load: () => loadTriviaAsked(),
      save: (ids) => saveTriviaAsked(ids),
      reported: () => loadTriviaReports().map((r) => r.id),
    });
    // Stage 5: words of recent "מבצע רמז" boards stay off the next ones.
    setClueHistory({
      load: () => {
        try {
          const v = JSON.parse(localStorage.getItem(CLUE_WORDS_KEY) ?? '[]');
          return Array.isArray(v) ? v.filter((w) => typeof w === 'string') : [];
        } catch {
          return [];
        }
      },
      save: (words) => {
        try {
          localStorage.setItem(CLUE_WORDS_KEY, JSON.stringify(words));
        } catch {
          // Storage full or blocked: repeats are fine.
        }
      },
    });
    return () => {
      setTriviaHistory(null);
      setClueHistory(null);
    };
  }, []);

  const commit = useCallback((update: (s: EveningState) => EveningState): unknown => {
    try {
      const current = eveningRef.current;
      const next = update(current);
      if (next !== current) {
        eveningRef.current = next;
        setEvening(next);
      }
      return null;
    } catch (e) {
      return e;
    }
  }, []);

  const isConnected = useCallback(
    (playerId: string) =>
      roomRef.current?.players.find((p) => p.id === playerId)?.connected ?? false,
    [roomRef],
  );

  // --- Private channel cache (one subscription per player secret) ---------------
  useEffect(() => {
    const channels = privateChannelsRef.current;
    const digests = lastWalletDigestRef.current;
    return () => {
      channels.forEach((c) => void c.handle.unsubscribe());
      channels.clear();
      digests.clear();
    };
  }, [roomCode]);

  const sendPrivate = useCallback(
    async (
      playerId: string,
      event: string,
      payload: WalletStateMessage | BetAckMessage | GamePrivateMessage,
    ) => {
      const room = roomRef.current;
      const player = room?.players.find((p) => p.id === playerId);
      if (!room || !player) return false;
      let entry = privateChannelsRef.current.get(player.secret);
      if (!entry) {
        entry = {
          handle: joinChannel(getPlayerPrivateChannel(room.code, player.secret)),
          readyAt: Date.now() + 150,
        };
        privateChannelsRef.current.set(player.secret, entry);
      }
      const wait = entry.readyAt - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      return send(entry.handle, event, payload);
    },
    [roomRef],
  );

  // --- Timer: advance on deadlines --------------------------------------------
  // Right after the TV (re)starts every phone looks disconnected until presence
  // syncs: give them a grace period so nobody is auto-folded / benched for it.
  const hostStartedAt = useRef(Date.now());
  useEffect(() => {
    const connectedOrGrace = (playerId: string) =>
      Date.now() - hostStartedAt.current < HOST_START_GRACE_MS || isConnected(playerId);
    const timer = setInterval(() => {
      commit((s) => tick(s, Date.now(), { rng: cryptoRandom, isConnected: connectedOrGrace }));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [commit, isConnected]);

  // --- Dummy game: random ranking after a short "play" -----------------------
  const playingKey =
    evening.phase === 'playing' && evening.currentGame === 'dummy' ? evening.gameNumber : 0;
  useEffect(() => {
    if (!playingKey) return;
    const timer = setTimeout(() => {
      commit((s) =>
        s.phase === 'playing' && s.gameNumber === playingKey
          ? finishGame(s, generateDummyRanking(s.playerIds, cryptoRandom), Date.now())
          : s,
      );
    }, DUMMY_GAME_MS);
    return () => clearTimeout(timer);
  }, [playingKey, commit]);

  // --- Phase sounds ------------------------------------------------------------
  // A new game (or a new step of the evening) gets the game-show swoosh; a new
  // round inside a game only a short, gentle tick (stage 5.5).
  const phaseKey = `${evening.phase}:${evening.gameNumber}`;
  const firstPhaseRef = useRef(true);
  useEffect(() => {
    if (firstPhaseRef.current) {
      firstPhaseRef.current = false;
      return;
    }
    soundManager.play('transition');
  }, [phaseKey]);
  const roundKey = evening.phase === 'playing' ? roundOf(evening.game) : null;
  const lastRoundRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastRoundRef.current;
    lastRoundRef.current = roundKey;
    if (prev !== null && roundKey !== null && prev !== roundKey) soundManager.play('round');
  }, [roundKey]);

  // --- Public broadcast (only when the public view really changes) ------------
  // Stage 6.5: one message per real change. A phone action sends right away (before
  // React renders the TV's animation), and the render after it sends nothing new.
  const lastSentDigest = useRef('');
  const broadcastEvening = useCallback(
    async (onlyIfChanged = false) => {
      const ch = publicChannelRef.current;
      if (!ch) return;
      const digest = digestOf(eveningRef.current);
      if (onlyIfChanged && digest === lastSentDigest.current) return;
      lastSentDigest.current = digest;
      const msg: EveningStateMessage = {
        v: PROTOCOL_VERSION,
        type: 'EVENING_STATE',
        state: toPublicEvening(eveningRef.current, Date.now()),
      };
      await send(ch, 'EVENING_STATE', msg);
    },
    [publicChannelRef],
  );

  const publicDigest = useMemo(() => digestOf(evening), [evening]);

  useEffect(() => {
    if (channelReady) void broadcastEvening(true);
  }, [publicDigest, channelReady, broadcastEvening]);

  // --- Private wallet state, only to players whose view changed ---------------
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushWallets = useCallback(() => {
    const s = eveningRef.current;
    if (s.phase === 'lobby') return;
    const now = Date.now();
    const digests = lastWalletDigestRef.current;
    /** Send only if changed; a failed send (rate limit, timeout) clears the digest and retries. */
    const deliver = (
      key: string,
      digest: string,
      playerId: string,
      event: string,
      msg: WalletStateMessage | GamePrivateMessage,
    ) => {
      if (digests.get(key) === digest) return;
      digests.set(key, digest);
      void sendPrivate(playerId, event, msg).then((ok) => {
        if (ok || digests.get(key) !== digest) return;
        digests.delete(key);
        if (!retryTimer.current)
          retryTimer.current = setTimeout(() => {
            retryTimer.current = null;
            pushWalletsRef.current();
          }, 500);
      });
    };
    for (const playerId of s.playerIds) {
      const msg = toWalletState(s, playerId);
      deliver(playerId, JSON.stringify(msg), playerId, 'WALLET_STATE', msg);
      // Secret game view (poker hole cards): only on this player's private channel.
      const game = toGamePrivate(s, playerId, now);
      if (game) {
        const digest = JSON.stringify({ ...game, view: stripTimers(game.view) });
        deliver(`game:${playerId}`, digest, playerId, 'GAME_PRIVATE', game);
      }
    }
  }, [sendPrivate]);
  const pushWalletsRef = useRef(pushWallets);
  pushWalletsRef.current = pushWallets;

  useEffect(() => {
    if (channelReady) pushWallets();
  }, [evening, channelReady, pushWallets]);

  /** A phone (re)joined: send it everything again. */
  const resyncPlayer = useCallback(
    (playerId: string) => {
      lastWalletDigestRef.current.delete(playerId);
      lastWalletDigestRef.current.delete(`game:${playerId}`);
      setTimeout(() => {
        void broadcastEvening();
        pushWallets();
      }, 600);
    },
    [broadcastEvening, pushWallets],
  );

  // --- Phone actions -----------------------------------------------------------
  const authorized = useCallback(
    (playerId: string, token: string) =>
      roomRef.current?.players.some((p) => p.id === playerId && p.secret === token) ?? false,
    [roomRef],
  );

  const handleAction = useCallback(
    (msg: ActionChannelMessage) => {
      const now = Date.now();
      if (msg.type === 'BET_REQUEST') {
        if (!authorized(msg.playerId, msg.token)) return;
        const err =
          eveningRef.current.round?.id !== msg.roundId
            ? { code: 'STALE_ROUND' }
            : commit((s) => placeBet(s, msg.playerId, msg.amount, msg.confirm, now, isConnected));
        void sendPrivate(msg.playerId, 'BET_ACK', {
          v: PROTOCOL_VERSION,
          type: 'BET_ACK',
          roundId: msg.roundId,
          ok: !err,
          reason: err ? errorCode(err) : undefined,
          amount: msg.amount,
          confirm: msg.confirm,
        });
        if (msg.confirm && !err) soundManager.play('click');
      } else if (msg.type === 'READY_NEXT') {
        if (!authorized(msg.playerId, msg.token)) return;
        if (eveningRef.current.gameNumber !== msg.gameNumber) return;
        commit((s) => readyNext(s, msg.playerId, now, cryptoRandom, isConnected));
      } else if (msg.type === 'GAME_CHOICE' || msg.type === 'GAME_VOTE') {
        if (!authorized(msg.playerId, msg.token)) return;
        commit((s) =>
          voteGame(s, msg.playerId, msg.gameId as GameId, now, cryptoRandom, isConnected),
        );
      } else if (msg.type === 'BUY_IN_REQUEST') {
        if (!authorized(msg.playerId, msg.token)) return;
        if (eveningRef.current.table?.id !== msg.tableId) return;
        const err = commit((s) =>
          setBuyIn(
            s,
            msg.playerId,
            Number(msg.amount),
            !!msg.confirm,
            now,
            cryptoRandom,
            isConnected,
          ),
        );
        if (msg.confirm && !err) soundManager.play('click');
      } else if (msg.type === 'GAME_ACTION') {
        if (!authorized(msg.playerId, msg.token)) return;
        if (eveningRef.current.gameNumber !== msg.gameNumber) return;
        // Stage 5.5: a player's rating of a trivia question is a note for the bank, not a move.
        if (saveTriviaFeedback(eveningRef.current.game, msg.playerId, msg.action, now)) return;
        const err = commit((s) =>
          gameAction(s, msg.playerId, msg.action, now, cryptoRandom, isConnected),
        );
        // The phones get the new table now, not after the TV's next render.
        if (!err) {
          void broadcastEvening(true);
          pushWalletsRef.current();
        }
        if (err) {
          // The phone acted on a stale view (e.g. a lost update): send it the current one.
          lastWalletDigestRef.current.delete(`game:${msg.playerId}`);
          pushWalletsRef.current();
        }
      } else if (msg.type === 'COIN_GUESS') {
        if (!authorized(msg.playerId, msg.token)) return;
        const game = eveningRef.current.game;
        if (!isCoinFlip(game) || game.flip !== msg.flip) return;
        commit((s) => coinGuess(s, msg.playerId, msg.side, now, cryptoRandom, isConnected));
      } else if (msg.type === 'AUDIENCE_BET') {
        if (!authorized(msg.playerId, msg.token)) return;
        commit((s) => placeAudienceBet(s, msg.playerId, msg.targetId, Number(msg.amount), now));
      } else if (msg.type === 'REACTION') {
        if (!authorized(msg.playerId, msg.token) || !isReactionEmoji(msg.emoji)) return;
        const next = allowReaction(reactionLastRef.current, msg.playerId, now);
        if (!next) return;
        reactionLastRef.current = next;
        const r: TvReaction = {
          id: ++reactionIdRef.current,
          playerId: msg.playerId,
          emoji: msg.emoji,
          at: now,
        };
        setReactions((list) => [...list.filter((x) => now - x.at < REACTION_SHOW_MS), r]);
        setTimeout(
          () => setReactions((list) => list.filter((x) => x.id !== r.id)),
          REACTION_SHOW_MS,
        );
      } else if (msg.type === 'WHEEL_SPIN_REQUEST') {
        if (!authorized(msg.playerId, msg.token)) return;
        commit((s) => spinWheel(s, msg.playerId, now, cryptoRandom, Number(msg.power ?? 0.5)));
      }
    },
    [authorized, broadcastEvening, commit, isConnected, sendPrivate],
  );

  // --- Host controls -----------------------------------------------------------
  const start = useCallback(
    (playerIds: string[], totalGames: number) =>
      commit((s) =>
        startEvening(resetToLobby(s), playerIds, Date.now(), cryptoRandom, {
          totalGames,
          waitForPlayers: true,
          // Stage 4: the host picks every game on the TV.
          chooser: 'host',
          // Stage 7.5: the rules stay on the TV until the host starts the game.
          rulesGate: true,
        }),
      ),
    [commit],
  );
  const cancelCurrentGame = useCallback(() => commit((s) => cancelGame(s, Date.now())), [commit]);
  /** Close the vote now / leave the results without waiting for everyone. */
  const advance = useCallback(
    () => commit((s) => hostAdvance(s, Date.now(), cryptoRandom)),
    [commit],
  );
  /** Stage 4: the host picks the next game on the TV. */
  const pickGame = useCallback(
    (gameId: string) => {
      const err = commit((s) => hostPickGame(s, gameId as GameId, Date.now()));
      if (!err) soundManager.effect('shimmer');
    },
    [commit],
  );
  /** "סיום ערב": cancel a running game (bets go back) and show the podium. */
  const exitGame = useCallback(() => commit((s) => hostExitGame(s, Date.now())), [commit]);
  /** A game action from the TV itself (stage 5: "start" once the teams are ready). */
  const hostGameAction = useCallback(
    (action: unknown) =>
      commit((s) => gameAction(s, HOST_ID, action, Date.now(), cryptoRandom, isConnected)),
    [commit, isConnected],
  );
  const endEvening = useCallback(() => commit((s) => finishEvening(s, Date.now())), [commit]);
  /** Stage 7.5: "▶ התחל משחק" on the rules screen, and "משחק אחר" back to the picker. */
  const startGame = useCallback(() => {
    const err = commit((s) => hostStartGame(s, Date.now(), cryptoRandom, isConnected));
    if (!err) soundManager.play('transition');
  }, [commit, isConnected]);
  const unpickGame = useCallback(() => commit((s) => hostUnpickGame(s)), [commit]);
  /** Stage 7.5: "⏸ עצור", "▶ המשך" and "⏹ סיום המשחק עכשיו". */
  const pause = useCallback(() => commit((s) => hostPause(s, Date.now())), [commit]);
  const resume = useCallback(() => commit((s) => hostResume(s, Date.now())), [commit]);
  const endGameNow = useCallback(() => commit((s) => hostEndGameNow(s, Date.now())), [commit]);
  const queueJoin = useCallback(
    (playerId: string) => commit((s) => queueLateJoin(s, playerId)),
    [commit],
  );
  const dropJoin = useCallback(
    (playerId: string) => commit((s) => dropLateJoin(s, playerId)),
    [commit],
  );
  /** Stage 10: a bot leaves (lobby or between games); its chips leave through `bot_exit`. */
  const removeBot = useCallback(
    (botId: string) => commit((s) => removeBotFromEvening(s, botId, Date.now())),
    [commit],
  );
  const backToLobby = useCallback(() => commit((s) => resetToLobby(s)), [commit]);
  const restore = useCallback(
    (saved: EveningState) => {
      lastWalletDigestRef.current.clear();
      commit(() => saved);
    },
    [commit],
  );

  return {
    evening,
    reactions,
    handleAction,
    resyncPlayer,
    start,
    cancelCurrentGame,
    exitGame,
    advance,
    pickGame,
    hostGameAction,
    endEvening,
    startGame,
    unpickGame,
    pause,
    resume,
    endGameNow,
    backToLobby,
    removeBot,
    canRemoveBot: () => canRemoveBot(eveningRef.current),
    restore,
    queueJoin,
    dropJoin,
  };
}

/** The round counter of a running game, whatever it is called (null when none). */
function roundOf(game: unknown): string | null {
  if (!game || typeof game !== 'object') return null;
  const g = game as Record<string, unknown>;
  for (const k of ['round', 'hand', 'handNo', 'index']) {
    if (typeof g[k] === 'number') return `${String(g.kind)}:${k}:${g[k] as number}`;
  }
  if (Array.isArray(g.history)) return `${String(g.kind)}:h:${g.history.length}`;
  return null;
}

/**
 * A "too easy / too hard / mistake" tap on a revealed trivia question: saved on
 * this TV. True when the action was one (handled), false otherwise.
 */
function saveTriviaFeedback(
  game: unknown,
  playerId: string,
  action: unknown,
  now: number,
): boolean {
  const a = action as { type?: string; index?: number; kind?: string } | null;
  if (!a || a.type !== 'feedback') return false;
  const g = game as {
    kind?: string;
    index?: number;
    stage?: string;
    playerIds?: string[];
    questions?: Array<{ id: string; text: string; category: string; level: number }>;
  } | null;
  if (!g || !String(g.kind).startsWith('trivia') || !g.questions) return true;
  const kinds: TriviaFeedbackKind[] = ['easy', 'hard', 'wrong'];
  if (!kinds.includes(a.kind as TriviaFeedbackKind)) return true;
  const i = Number(a.index);
  // Only a question that was already revealed, and only by a player of this game.
  if (!Number.isInteger(i) || i < 0 || g.index === undefined) return true;
  if (i > g.index || (i === g.index && g.stage === 'question')) return true;
  if (!g.playerIds?.includes(playerId)) return true;
  const q = g.questions[i];
  if (!q) return true;
  addTriviaFeedback({
    id: q.id,
    text: q.text,
    category: q.category,
    level: q.level,
    kind: a.kind as TriviaFeedbackKind,
    by: playerId,
    at: now,
  });
  return true;
}

/** The public view without times, to tell a real change from the clock moving. */
function digestOf(state: EveningState): string {
  return JSON.stringify({ ...toPublicEvening(state, 0), remainingMs: null });
}
