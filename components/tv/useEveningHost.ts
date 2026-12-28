'use client';

import { loadLengths, saveLengths } from '@/lib/storage/lengths';
import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelGame,
  hostExitGame,
  hostAdvance,
  benchPlayer,
  cardOf,
  fullAction,
  type FullSettings,
  repairEvening,
  startFullEvening,
  readyNext,
  finishEvening,
  hostPickGame,
  hostStartGame,
  hostUnpickGame,
  hostPause,
  hostResume,
  hostEndGameNow,
  gameAction,
  setBuyIn,
  toGamePrivate,
  voteGame,
  placeAudienceBet,
  continueEvening,
  createEvening,
  EveningState,
  GameId,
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
  isRealtimeGame,
  nextDeadline,
} from '@/lib/evening';
import { isInputAction, STEP_MS, type InputAction, type RtInput } from '@/lib/minigames/core';
import { HostLinks } from '@/lib/minigames/net/rtc';
import { flagBits } from '@/lib/games/flag/bits';
import { flagHint, type FlagState } from '@/lib/games/flag/module';
import { getGameModule } from '@/lib/games/registry';
import { setMemoryCursor } from '@/components/memory/feed';
import { liteMiniView, type MiniHit } from '@/lib/protocol/minigames';
import { pushFrame, resetFeed, setLinkInfo, setLiveInputs } from '@/components/minigames/feed';
import { FAR_STATE_GAP_LIVE_MS, FAR_STATE_GAP_MS, REACTION_SHOW_MS } from '@/lib/economy/config';
import { HostRoomState } from '@/lib/host';
import {
  ActionChannelMessage,
  EveningStateMessage,
  GamePrivateMessage,
  HostStateMessage,
  PingMessage,
  PlayerListMessage,
  PrivateChannelMessage,
  PROTOCOL_VERSION,
  PublicEveningState,
  WalletStateMessage,
} from '@/lib/protocol';
import { cryptoRandom } from '@/lib/random';
import { Inbox, Stamper, type OutboxResult } from '@/lib/net/outbox';
import { RealtimeChannelHandle, send } from '@/lib/realtime';
import { farRoad, PrivateRooms } from '@/lib/net/roads';
import { toPublicRoomState } from '@/lib/host/room';
import { soundManager } from '@/lib/sound';
import { setTriviaHistory } from '@/lib/games/trivia/module';
import { HOST_ID, setClueHistory } from '@/lib/games/clue/module';

import { setSketchBoard } from '@/components/sketch/feed';
import type { SketchState } from '@/lib/games/sketch/module';
import { cleanOps } from '@/lib/remote/ops';
import type { RemoteOp } from '@/lib/protocol/remote';
import { setImpostorUsed } from '@/lib/games/impostor/bank';

const CLUE_WORDS_KEY = 'mega_game_clue_words_v1';
/** Stage 13: words and questions of the detective games used this evening. */
const IMPOSTOR_USED_KEY = 'mega_game_impostor_used_v1';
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
/** A deadline waits this long for a tap that left the phone just before it. */
const LAST_TAP_MS = 60;
/** For ids and the like: an error without a `throw`. */
const refuse = (code: string) => ({ code });
/** A state that Supabase refused is tried again after this. */
const FAR_RETRY_MS = 1500;
/** A state is "missing" on a phone only when it had this long to arrive. */
const SEEN_SLACK_MS = 1500;
/** An emoji floating over a player on the TV (stage 4.5 M6). Not part of the evening state. */
export interface TvReaction {
  id: number;
  playerId: string;
  emoji: string;
  at: number;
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
  /** What a phone said on its private channel; `TvLobby` hears it (as on the direct line). */
  const onPrivateRef = useRef<((msg: ActionChannelMessage) => void) | null>(null);
  const privateRooms = useRef<PrivateRooms | null>(null);
  if (!privateRooms.current)
    privateRooms.current = new PrivateRooms((msg) => onPrivateRef.current?.(msg));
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
    setImpostorUsed({
      load: () => {
        try {
          const v = JSON.parse(localStorage.getItem(IMPOSTOR_USED_KEY) ?? '[]');
          return Array.isArray(v) ? v : [];
        } catch {
          return [];
        }
      },
      save: (used) => {
        try {
          localStorage.setItem(IMPOSTOR_USED_KEY, JSON.stringify(used));
        } catch {
          // Storage full or blocked: repeats are fine.
        }
      },
    });
    return () => {
      setImpostorUsed(null);
      setTriviaHistory(null);
      setClueHistory(null);
    };
  }, []);

  // Only within an evening: the next one starts from the whole bank again.
  const eveningOver = evening.phase === 'finished';
  useEffect(() => {
    if (!eveningOver) return;
    try {
      localStorage.removeItem(IMPOSTOR_USED_KEY);
    } catch {
      // Blocked storage: nothing was kept anyway.
    }
  }, [eveningOver]);

  const flushRef = useRef<() => void>(() => undefined);
  const commit = useCallback((update: (s: EveningState) => EveningState): unknown => {
    try {
      const current = eveningRef.current;
      const next = update(current);
      if (next !== current) {
        eveningRef.current = next;
        setEvening(next);
        // The phones hear of it now (after this event), not after the TV has drawn it.
        queueMicrotask(() => flushRef.current());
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
    const rooms = privateRooms.current;
    const digests = lastWalletDigestRef.current;
    return () => {
      rooms?.closeAll();
      digests.clear();
    };
  }, [roomCode]);

  /** Every phone's line for the whole evening (made below). */
  const talkRef = useRef<HostLinks | null>(null);
  const phoneSecrets = useCallback(
    () => (roomRef.current?.players ?? []).filter((p) => !p.isBot).map((p) => p.secret),
    [roomRef],
  );
  /** Somebody came or left: the TV listens to exactly the phones in the room. */
  const syncPhones = useCallback(() => {
    if (roomRef.current) privateRooms.current?.sync(roomRef.current.code, phoneSecrets());
  }, [roomRef, phoneSecrets]);

  /** To one phone through Supabase. */
  const sendPrivate = useCallback(
    async (playerId: string, event: string, payload: PrivateChannelMessage) => {
      const room = roomRef.current;
      const player = room?.players.find((p) => p.id === playerId);
      // A bot has no phone: nobody would hear it, and it would still count.
      if (!room || !player || player.isBot) return !!player?.isBot;
      return privateRooms.current!.send(room.code, player.secret, event, payload);
    },
    [roomRef],
  );
  /** By its key: also a phone whose player just left the room. */
  const sendToSecret = useCallback(
    (secret: string, msg: PrivateChannelMessage) =>
      roomRef.current
        ? privateRooms.current!.send(roomRef.current.code, secret, msg.type, msg)
        : Promise.resolve(false),
    [roomRef],
  );
  /** To one phone: on its direct line, or through Supabase when it has none. */
  const tellOne = useCallback(
    (playerId: string, msg: PrivateChannelMessage) => {
      const talk = talkRef.current;
      if (talk?.alive(playerId) && talk.sendBoth(playerId, ['s', msg])) return;
      void sendPrivate(playerId, msg.type, msg);
    },
    [sendPrivate],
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

  // Stage 19, סמל כפול: the 200 ms in which an earlier touch may still arrive end on time, not
  // with the next tick.
  const windowEndsAt =
    evening.phase === 'playing' && !evening.paused && evening.currentGame === 'double'
      ? ((evening.game as { windowEndsAt?: number | null } | null)?.windowEndsAt ?? null)
      : null;
  useEffect(() => {
    if (windowEndsAt === null) return;
    const t = setTimeout(
      () => commit((s) => tick(s, Date.now(), { rng: cryptoRandom, isConnected })),
      Math.max(0, windowEndsAt - Date.now()) + 2,
    );
    return () => clearTimeout(t);
  }, [windowEndsAt, commit, isConnected]);

  // Every other deadline (a turn, a reveal, the next question) is kept on time as well: the
  // timer above alone would be up to a quarter of a second late.
  useEffect(() => {
    if (evening.phase === 'playing' && isRealtimeGame(evening.currentGame)) return;
    const at = nextDeadline(evening);
    // Long past: whatever holds it back is not the clock.
    if (at === null || at < Date.now() - 5) return;
    const t = setTimeout(
      () => {
        if (Date.now() - hostStartedAt.current < HOST_START_GRACE_MS) return;
        commit((s) => tick(s, Date.now(), { rng: cryptoRandom, isConnected }));
      },
      // A tap of the last moment is still on its way.
      Math.min(at - Date.now() + LAST_TAP_MS, 2 ** 30),
    );
    return () => clearTimeout(t);
  }, [evening, commit, isConnected]);

  // --- Stage 11: realtime mini games -------------------------------------------
  // The world advances 30 times a second here, on its own timer, straight into the
  // ref (no React render, broadcast or backup per tick). The arena's canvas reads
  // each new world from the feed; React gets the state 4 times a second (scores,
  // the clock), and the broadcast to the phones never carries the world.
  const applyInput = useCallback(
    (playerId: string, action: InputAction) => {
      const s = eveningRef.current;
      if (s.phase !== 'playing' || s.paused || !isRealtimeGame(s.currentGame)) return;
      try {
        const next = gameAction(s, playerId, action, Date.now(), cryptoRandom, isConnected);
        eveningRef.current = next;
        setLiveInputs((next.game as unknown as { inputs?: Record<string, RtInput> }).inputs ?? {});
      } catch {
        // Not in this game (a spectator's joystick): ignored.
      }
    },
    [isConnected],
  );
  // Stage 18, רמז הציור: strokes come 20 times a second. They go straight into the ref and
  // to the board on the screen; React (and the backup) gets them once a second.
  const drawFlush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyDraw = useCallback(
    (playerId: string, action: Record<string, unknown>) => {
      try {
        const next = gameAction(
          eveningRef.current,
          playerId,
          action,
          Date.now(),
          cryptoRandom,
          isConnected,
        );
        eveningRef.current = next;
        const game = next.game as unknown as SketchState;
        setSketchBoard(game.board);
        hintRef.current(playerId, ['d', game.pen?.key, game.pen?.n]);
      } catch {
        // After the bell, or an old screen: not on the board.
        return;
      }
      if (!drawFlush.current)
        drawFlush.current = setTimeout(() => {
          drawFlush.current = null;
          setEvening(eveningRef.current);
        }, 1000);
    },
    [isConnected],
  );
  // Memory: an arrow moves the cursor on the board and nothing else (components/memory/feed).
  const applyCursor = useCallback(
    (playerId: string, action: unknown): unknown => {
      try {
        const next = gameAction(
          eveningRef.current,
          playerId,
          action,
          Date.now(),
          cryptoRandom,
          isConnected,
        );
        eveningRef.current = next;
        const game = next.game as unknown as { cursors: Record<string, number> };
        setMemoryCursor({ by: playerId, cell: game.cursors[playerId] ?? 0 });
        return null;
      } catch (e) {
        return e;
      }
    },
    [isConnected],
  );
  const hintRef = useRef<(id: string, data: unknown[]) => void>(() => undefined);
  const applyDrawRef = useRef(applyDraw);
  applyDrawRef.current = applyDraw;
  useEffect(
    () => () => {
      if (drawFlush.current) clearTimeout(drawFlush.current);
    },
    [],
  );
  const linksRef = useRef<HostLinks | null>(null);
  if (!linksRef.current && typeof window !== 'undefined')
    linksRef.current = new HostLinks(
      (id, a) => applyInputRef.current(id, a),
      (id, [kind, turn, key, n, ops]) => {
        if (kind === 'd') applyDrawRef.current(id, { type: 'draw', turn, key, n, ops });
      },
    );
  // The manager's remote: a link of its own, so it never closes the game's.
  const remoteRunRef = useRef<((ops: RemoteOp[]) => void) | null>(null);
  const remoteLinksRef = useRef<HostLinks | null>(null);
  const isManager = useCallback(
    (id: string) => roomRef.current?.players.some((p) => p.id === id && p.isManager) ?? false,
    [roomRef],
  );
  const isManagerRef = useRef(isManager);
  isManagerRef.current = isManager;
  if (!remoteLinksRef.current && typeof window !== 'undefined')
    remoteLinksRef.current = new HostLinks(
      () => undefined,
      (id, [kind, ...ops]) => {
        if (kind === 'r' && isManagerRef.current(id)) remoteRunRef.current?.(cleanOps(ops));
      },
    );
  // The line every phone keeps open all evening: its taps come here, the states go out. A
  // phone with no line, or one that just died, has its private channel instead (lib/net/roads.ts).
  const onTapRef = useRef<((msg: ActionChannelMessage) => void) | null>(null);
  if (!talkRef.current && typeof window !== 'undefined')
    talkRef.current = new HostLinks(
      () => undefined,
      (id, [kind, msg]) => {
        const m = msg as (ActionChannelMessage & { playerId?: string }) | null;
        if (kind === 'a' && m && m.playerId === id) onTapRef.current?.(m);
      },
    );
  useEffect(() => () => talkRef.current?.closeAll(), []);
  const stamper = useRef(new Stamper());
  const inbox = useRef(new Inbox());
  /** A small hint for one phone's hands: on the game's link, or on the evening's line. */
  const hint = useCallback((id: string, data: unknown[]) => {
    if (linksRef.current?.alive(id)) linksRef.current.sendTo(id, data);
    else talkRef.current?.sendTo(id, data);
  }, []);
  hintRef.current = hint;
  const lineAlive = useCallback((id: string) => talkRef.current?.alive(id) ?? false, []);
  /** The newest stamp sent: the evening to all, the private ones per player. */
  const sentStamps = useRef({ evening: 0, room: 0, private: new Map<string, number>() });

  /** The button the ring is on, for the manager's phone. */
  const tellRemote = useCallback(
    (label: string) => {
      const manager = roomRef.current?.players.find((p) => p.isManager);
      if (manager) remoteLinksRef.current?.sendTo(manager.id, ['t', label]);
    },
    [roomRef],
  );
  useEffect(() => () => remoteLinksRef.current?.closeAll(), []);
  const applyInputRef = useRef(applyInput);
  applyInputRef.current = applyInput;
  useEffect(() => {
    const links = linksRef.current;
    if (links) setLinkInfo(links.info);
    return () => links?.closeAll();
  }, []);

  const realtimeOn =
    evening.phase === 'playing' && !evening.paused && isRealtimeGame(evening.currentGame);
  useEffect(() => {
    if (!realtimeOn) return;
    resetFeed();
    let lastFlush = 0;
    // Soccer: who has the ball goes to the phones at once on the link (their big button
    // turns from "steal" into "kick"); everyone again once a second, in case one was lost.
    let holder: string | null = null;
    let hintAll = 0;
    // Brawl and the roof: the phones feel each hit the moment it lands.
    let hitAt = Date.now();
    // Race: how many boosts each phone may show; told at once, and to all once a second.
    const stored = new Map<string, number>();
    const connectedOrGrace = (playerId: string) =>
      Date.now() - hostStartedAt.current < HOST_START_GRACE_MS || isConnected(playerId);
    const timer = setInterval(() => {
      const now = Date.now();
      const s = eveningRef.current;
      if (s.paused) return;
      let next = s;
      try {
        next = tick(s, now, { rng: cryptoRandom, isConnected: connectedOrGrace });
      } catch {
        return;
      }
      eveningRef.current = next;
      const game = next.game as { kind?: string; lastStepAt?: number } | null;
      const live = next.phase === 'playing' && game && isRealtimeGame(game.kind);
      if (live) {
        const mod = getGameModule(game.kind!);
        if (mod) pushFrame(game, mod.publicView(game, now), game.lastStepAt ?? now);
        const links = linksRef.current;
        const hits = (game as { world?: { hits?: MiniHit[] } }).world?.hits;
        if (links && hits?.length) {
          const top = hits[hits.length - 1].at;
          if (top > hitAt)
            for (const hit of hits)
              if (hit.at > hitAt) {
                hint(hit.by, ['h', 1, hit.power]);
                hint(hit.to, ['h', 2]);
              }
          hitAt = Math.max(hitAt, top);
        }
        if (game.kind === 'race' && links) {
          const cars = (game as { world?: { cars?: Record<string, { charges: number }> } }).world
            ?.cars;
          const all = now - hintAll > 1000;
          if (all) hintAll = now;
          for (const [id, c] of Object.entries(cars ?? {})) {
            if (!all && stored.get(id) === c.charges) continue;
            stored.set(id, c.charges);
            hint(id, ['c', c.charges]);
          }
        }
        if (game.kind === 'capture_flag' && links) {
          // What the big button does, told the moment it changes (and once a second).
          const fw = (game as unknown as FlagState).world;
          const all = now - hintAll > 1000;
          if (all) hintAll = now;
          for (const id of Object.keys(fw.players)) {
            const n = flagBits(flagHint(fw, id, now));
            if (!all && stored.get(id) === n) continue;
            stored.set(id, n);
            hint(id, ['z', n]);
          }
        }
        if (game.kind === 'soccer' && links) {
          const g = game as { world?: { ball?: { holder?: string | null } }; playerIds?: string[] };
          const h = g.world?.ball?.holder ?? null;
          if (h !== holder) {
            if (holder) hint(holder, ['b', 0]);
            if (h) hint(h, ['b', 1]);
            holder = h;
          }
          if (now - hintAll > 1000) {
            hintAll = now;
            for (const id of g.playerIds ?? []) hint(id, ['b', id === h ? 1 : 0]);
          }
        }
      }
      if (!live || now - lastFlush >= TICK_MS) {
        lastFlush = now;
        setEvening(next);
      }
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [realtimeOn, isConnected, hint]);

  // --- Phase sounds ------------------------------------------------------------
  // A new game (or a new step of the evening) gets the game-show swoosh; a new
  // round inside a game only a short, gentle tick (stage 5.5).
  const phaseKey = `${evening.phase}:${evening.gameNumber}`;
  useEffect(() => setMemoryCursor(null), [phaseKey]);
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
  /** The phones that are here. (One that comes back is sent everything, see `resyncPlayer`.) */
  const phonesHere = useCallback(
    () =>
      (roomRef.current?.players ?? [])
        .filter((p) => !p.isBot && (p.connected || lineAlive(p.id)))
        .map((p) => p.id),
    [roomRef, lineAlive],
  );
  /** To the phones without a direct line, the cheapest way there is. */
  const tellFar = useCallback(
    async (msg: PlayerListMessage | HostStateMessage | EveningStateMessage) => {
      const here = phonesHere();
      const far = here.filter((id) => !lineAlive(id));
      const road = farRoad(far.length, here.length);
      const ch = publicChannelRef.current;
      if (road === 'none' || !ch) return true;
      if (road === 'room') return send(ch, msg.type, msg);
      return (await Promise.all(far.map((id) => sendPrivate(id, msg.type, msg)))).every(Boolean);
    },
    [phonesHere, lineAlive, publicChannelRef, sendPrivate],
  );
  const eveningMsg = useCallback(
    (at: number): EveningStateMessage => ({
      v: PROTOCOL_VERSION,
      type: 'EVENING_STATE',
      at,
      state: lite(toPublicEvening(eveningRef.current, Date.now())),
    }),
    [],
  );
  const farTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const farAt = useRef(0);
  /** The first change leaves at once, and those right behind it leave together. */
  const farSoon = useCallback(() => {
    if (farTimer.current) return;
    const s = eveningRef.current;
    const live = s.phase === 'playing' && isRealtimeGame(s.currentGame);
    const go = () => {
      farTimer.current = null;
      farAt.current = Date.now();
      const at = sentStamps.current.evening;
      void tellFar(eveningMsg(at)).then((ok) => {
        // Refused (the socket is just coming back): once more, unless a newer one left.
        if (!ok)
          setTimeout(() => {
            if (sentStamps.current.evening === at) broadcastRef.current();
          }, FAR_RETRY_MS);
      });
    };
    const wait = farAt.current + (live ? FAR_STATE_GAP_LIVE_MS : FAR_STATE_GAP_MS) - Date.now();
    if (wait <= 0) go();
    else farTimer.current = setTimeout(go, wait);
  }, [tellFar, eveningMsg]);
  useEffect(
    () => () => {
      if (farTimer.current) clearTimeout(farTimer.current);
    },
    [],
  );
  const broadcastEvening = useCallback(
    (onlyIfChanged = false) => {
      if (!publicChannelRef.current) return;
      const digest = digestOf(eveningRef.current);
      if (onlyIfChanged && digest === lastSentDigest.current) return;
      lastSentDigest.current = digest;
      const at = stamper.current.next();
      sentStamps.current.evening = at;
      const text = JSON.stringify(['s', eveningMsg(at)]);
      for (const id of phonesHere()) talkRef.current?.sendBoth(id, text);
      farSoon();
    },
    [publicChannelRef, phonesHere, eveningMsg, farSoon],
  );

  /** Who is in the room. `only`: to one phone that missed it. */
  const lastPhase = useRef('');
  const tellRoom = useCallback(
    (only?: string) => {
      const room = roomRef.current;
      if (!room || !publicChannelRef.current) return;
      const { players, ...rest } = toPublicRoomState(room);
      const { minPlayers, maxPlayers } = rest;
      const at = stamper.current.next();
      if (!only) sentStamps.current.room = at;
      const head = { v: PROTOCOL_VERSION, at } as const;
      const list: PlayerListMessage = {
        ...head,
        type: 'PLAYER_LIST',
        players,
        minPlayers,
        maxPlayers,
      };
      const host: HostStateMessage = { ...head, type: 'HOST_STATE', ...rest };
      const phase = JSON.stringify(rest);
      const news = only || phase !== lastPhase.current ? [list, host] : [list];
      if (!only) lastPhase.current = phase;
      for (const msg of news) {
        if (only) {
          tellOne(only, msg);
          continue;
        }
        const text = JSON.stringify(['s', msg]);
        for (const id of phonesHere()) talkRef.current?.sendBoth(id, text);
        void tellFar(msg);
      }
    },
    [roomRef, publicChannelRef, phonesHere, tellFar, tellOne],
  );
  const broadcastRef = useRef(broadcastEvening);
  broadcastRef.current = broadcastEvening;

  const publicDigest = useMemo(() => digestOf(evening), [evening]);

  useEffect(() => {
    if (channelReady) broadcastEvening(true);
  }, [publicDigest, channelReady, broadcastEvening]);

  // --- Private wallet state, only to players whose view changed ---------------
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The state whose private views already left. */
  const pushedRef = useRef<EveningState | null>(null);
  const pushWallets = useCallback(() => {
    const s = eveningRef.current;
    pushedRef.current = s;
    if (s.phase === 'lobby') return;
    const now = Date.now();
    const digests = lastWalletDigestRef.current;
    const live = s.phase === 'playing' && isRealtimeGame(s.currentGame);
    const bots = new Set(roomRef.current?.players.filter((p) => p.isBot).map((p) => p.id));
    /** Send only if changed; a failed send (rate limit, timeout) clears the digest and retries. */
    const deliver = (
      key: string,
      digest: string,
      playerId: string,
      event: string,
      msg: WalletStateMessage | GamePrivateMessage,
    ) => {
      if (digests.get(key) === digest) return;
      const stampKey = `${event}:${playerId}`;
      const talk = talkRef.current;
      // In a mini game it changes all the time: through Supabase the next push is soon enough.
      const lastAt = sentStamps.current.private.get(stampKey) ?? 0;
      if (live && !talk?.alive(playerId) && now - lastAt < FAR_STATE_GAP_LIVE_MS - 50) return;
      digests.set(key, digest);
      const at = stamper.current.next();
      sentStamps.current.private.set(stampKey, at);
      const stamped = { ...msg, at };
      // On a living line it surely arrives (in order, repeated below us).
      if (talk?.alive(playerId) && talk.sendBoth(playerId, ['s', stamped])) return;
      void sendPrivate(playerId, event, stamped).then((ok) => {
        if (ok || digests.get(key) !== digest) return;
        digests.delete(key);
        if (!retryTimer.current)
          retryTimer.current = setTimeout(() => {
            retryTimer.current = null;
            pushWalletsRef.current();
          }, FAR_RETRY_MS);
      });
    };
    for (const playerId of s.playerIds) {
      if (bots.has(playerId)) continue;
      const msg = toWalletState(s, playerId);
      deliver(playerId, JSON.stringify(msg), playerId, 'WALLET_STATE', msg);
      // Secret game view (poker hole cards): only on this player's private channel.
      const game = toGamePrivate(s, playerId, now);
      if (game) {
        const digest = JSON.stringify({ ...game, view: stripTimers(game.view) });
        deliver(`game:${playerId}`, digest, playerId, 'GAME_PRIVATE', game);
      }
    }
  }, [sendPrivate, roomRef]);
  const pushWalletsRef = useRef(pushWallets);
  pushWalletsRef.current = pushWallets;

  // Stage 11: during a mini game the private views (length, ammo...) change all the
  // time: at most twice a second per phone, over the room channel's budget.
  const lastPushRef = useRef(0);
  const pushLaterRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!channelReady) return;
    if (!realtimeOn) {
      if (pushedRef.current !== eveningRef.current) pushWallets();
      return;
    }
    const wait = 500 - (Date.now() - lastPushRef.current);
    if (wait <= 0) {
      lastPushRef.current = Date.now();
      pushWallets();
    } else if (!pushLaterRef.current)
      pushLaterRef.current = setTimeout(() => {
        pushLaterRef.current = null;
        lastPushRef.current = Date.now();
        pushWalletsRef.current();
      }, wait);
  }, [evening, channelReady, pushWallets, realtimeOn]);

  flushRef.current = () => {
    if (!channelReady) return;
    broadcastEvening(true);
    if (!realtimeOn && pushedRef.current !== eveningRef.current) pushWallets();
  };
  useEffect(() => {
    if (!channelReady) pushedRef.current = null;
  }, [channelReady]);

  /** A phone (re)joined: send it everything again (to it alone). */
  const resyncs = useRef(new Set<string>());
  const resyncPlayer = useCallback(
    (playerId: string) => {
      if (resyncs.current.has(playerId)) return;
      resyncs.current.add(playerId);
      setTimeout(() => {
        resyncs.current.delete(playerId);
        lastWalletDigestRef.current.delete(playerId);
        lastWalletDigestRef.current.delete(`game:${playerId}`);
        for (const kind of ['WALLET_STATE', 'GAME_PRIVATE'])
          sentStamps.current.private.delete(`${kind}:${playerId}`);
        tellRoom(playerId);
        tellOne(playerId, eveningMsg(stamper.current.next()));
        pushWalletsRef.current();
      }, 600);
    },
    [tellRoom, tellOne, eveningMsg],
  );

  /** A phone said what it has: if something newer never reached it, send it all again. */
  const checkSeen = useCallback(
    (playerId: string, seen: NonNullable<PingMessage['seen']>) => {
      const late = (sent: number | undefined, has: number) =>
        !!sent && has < sent && Date.now() - sent > SEEN_SLACK_MS;
      const mine = sentStamps.current.private;
      if (
        late(sentStamps.current.evening, seen.evening) ||
        (seen.room !== undefined && late(sentStamps.current.room, seen.room)) ||
        late(mine.get(`WALLET_STATE:${playerId}`), seen.wallet) ||
        late(mine.get(`GAME_PRIVATE:${playerId}`), seen.game)
      )
        resyncPlayer(playerId);
    },
    [resyncPlayer],
  );

  // --- Phone actions -----------------------------------------------------------
  const authorized = useCallback(
    (playerId: string, token: string) =>
      roomRef.current?.players.some((p) => p.id === playerId && p.secret === token) ?? false,
    [roomRef],
  );

  /** Does what a phone asked; returns why not, when it did not count. */
  const applyAction = useCallback(
    (msg: ActionChannelMessage): unknown => {
      const now = Date.now();
      if (msg.type === 'CLOCK_PING') {
        if (!authorized(msg.playerId, msg.token) || typeof msg.t !== 'number') return;
        tellOne(msg.playerId, {
          v: PROTOCOL_VERSION,
          type: 'CLOCK_PONG',
          list: [{ id: msg.playerId, t: msg.t, heard: now }],
          at: Date.now(),
        });
        return;
      }
      if (msg.type === 'REMOTE_CONTROL') {
        if (authorized(msg.playerId, msg.token) && isManager(msg.playerId))
          remoteRunRef.current?.(cleanOps(msg.ops));
        return;
      }
      if (msg.type === 'BET_REQUEST') {
        if (!authorized(msg.playerId, msg.token)) return;
        const err =
          eveningRef.current.round?.id !== msg.roundId
            ? { code: 'STALE_ROUND' }
            : commit((s) => placeBet(s, msg.playerId, msg.amount, msg.confirm, now, isConnected));
        tellOne(msg.playerId, {
          v: PROTOCOL_VERSION,
          type: 'BET_ACK',
          roundId: msg.roundId,
          ok: !err,
          reason: err ? errorCode(err) : undefined,
          amount: msg.amount,
          confirm: msg.confirm,
        });
        if (msg.confirm && !err) soundManager.play('click');
        return err;
      } else if (msg.type === 'READY_NEXT') {
        if (!authorized(msg.playerId, msg.token)) return;
        if (eveningRef.current.gameNumber !== msg.gameNumber) return;
        return commit((s) => readyNext(s, msg.playerId, now, cryptoRandom, isConnected));
      } else if (msg.type === 'GAME_CHOICE' || msg.type === 'GAME_VOTE') {
        if (!authorized(msg.playerId, msg.token)) return;
        return commit((s) =>
          voteGame(s, msg.playerId, cardOf(s, String(msg.gameId)), now, cryptoRandom, isConnected),
        );
      } else if (msg.type === 'EVENING_ACTION') {
        // Stage 20: a veto, a pick, a joker, a duel, "אני כאן"…
        if (!authorized(msg.playerId, msg.token) || !msg.action) return;
        if (eveningRef.current.gameNumber !== msg.gameNumber && msg.action.type !== 'here') return;
        const err = commit((s) =>
          fullAction(s, msg.playerId, msg.action, now, cryptoRandom, isConnected),
        );
        if (!err) soundManager.play('click');
        return err;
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
        return err;
      } else if (msg.type === 'RTC_OFFER') {
        // Stage 11: a phone opens its joystick link; the answer goes back privately.
        if (!authorized(msg.playerId, msg.token)) return;
        if (msg.use === 'remote' && !isManager(msg.playerId)) return;
        const links =
          msg.use === 'remote'
            ? remoteLinksRef.current
            : msg.use === 'talk'
              ? talkRef.current
              : linksRef.current;
        if (!links || typeof msg.sdp !== 'string' || msg.sdp.length > 20000) return;
        void links.accept(msg.playerId, String(msg.linkId), msg.sdp).then((sdp) => {
          if (!sdp) return;
          tellOne(msg.playerId, {
            v: PROTOCOL_VERSION,
            type: 'RTC_ANSWER',
            linkId: String(msg.linkId),
            sdp,
          });
        });
      } else if (msg.type === 'GAME_ACTION') {
        if (!authorized(msg.playerId, msg.token)) return;
        if (eveningRef.current.gameNumber !== msg.gameNumber) return refuse('STALE');
        // Stage 11: a joystick over the room channel (no link): straight into the world,
        // no commit, no broadcast. The TV marks the phone "slow connection".
        if (isInputAction(msg.action) && isRealtimeGame(eveningRef.current.currentGame)) {
          const slow = !msg.playerId.startsWith('bot_') && !talkRef.current?.alive(msg.playerId);
          if (slow) linksRef.current?.noteRoomInput(msg.playerId);
          applyInput(msg.playerId, { ...msg.action, slow });
          return;
        }
        if (
          eveningRef.current.currentGame === 'sketch' &&
          (msg.action as { type?: string } | null)?.type === 'draw'
        ) {
          applyDraw(msg.playerId, msg.action as Record<string, unknown>);
          return;
        }
        if (
          eveningRef.current.currentGame === 'memory' &&
          (msg.action as { type?: string } | null)?.type === 'move' &&
          // A bot takes its next step from the state it sees.
          !msg.playerId.startsWith('bot_')
        )
          return applyCursor(msg.playerId, msg.action);
        // Any other move knows its own place.
        if (eveningRef.current.currentGame === 'memory') setMemoryCursor(null);
        // Stage 5.5: a player's rating of a trivia question is a note for the bank, not a move.
        if (saveTriviaFeedback(eveningRef.current.game, msg.playerId, msg.action, now)) return;
        const err = commit((s) =>
          gameAction(s, msg.playerId, msg.action, now, cryptoRandom, isConnected),
        );
        // (`commit` tells the phones; in a mini game their private views wait their turn.)
        if (!err && isRealtimeGame(eveningRef.current.currentGame)) pushWalletsRef.current();
        if (err) {
          // The phone acted on a stale view (e.g. a lost update): send it the current one.
          lastWalletDigestRef.current.delete(`game:${msg.playerId}`);
          pushWalletsRef.current();
        }
        return err;
      } else if (msg.type === 'AUDIENCE_BET') {
        if (!authorized(msg.playerId, msg.token)) return;
        return commit((s) =>
          placeAudienceBet(s, msg.playerId, msg.targetId, Number(msg.amount), now),
        );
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
        return commit((s) =>
          spinWheel(s, msg.playerId, now, cryptoRandom, Number(msg.power ?? 0.5)),
        );
      }
    },
    [isManager, applyDraw, applyCursor, applyInput, authorized, commit, isConnected, tellOne],
  );
  /** A message from a phone (or a bot). With an id: counted once, and answered. */
  const handleAction = useCallback(
    (msg: ActionChannelMessage & { n?: unknown }) => {
      const { n } = msg;
      if (typeof n !== 'string' || !('playerId' in msg) || !('token' in msg)) {
        applyAction(msg);
        return;
      }
      const id = msg.playerId as string;
      if (!authorized(id, msg.token as string)) return;
      let r: OutboxResult | null = inbox.current.answered(id, n);
      if (!r) {
        const err = applyAction(msg);
        r = err ? { ok: false, code: errorCode(err) } : { ok: true };
        inbox.current.note(id, n, r);
      }
      const talk = talkRef.current;
      if (talk?.alive(id) && talk.sendBoth(id, ['k', n, r.ok ? 1 : 0, r.code])) return;
      void sendPrivate(id, 'ACTION_ACK', { v: PROTOCOL_VERSION, type: 'ACTION_ACK', n, ...r });
    },
    [applyAction, authorized, sendPrivate],
  );

  // --- Host controls -----------------------------------------------------------
  const start = useCallback(
    (playerIds: string[], totalGames: number) =>
      commit((s) =>
        startEvening(
          { ...resetToLobby(s), lengths: loadLengths() },
          playerIds,
          Date.now(),
          cryptoRandom,
          {
            totalGames,
            waitForPlayers: true,
            // Stage 4: the host picks every game on the TV.
            chooser: 'host',
            // Stage 7.5: the rules stay on the TV until the host starts the game.
            rulesGate: true,
          },
        ),
      ),
    [commit],
  );
  /** Stage 20: "ערב שלם", the TV runs the whole night. */
  const startFull = useCallback(
    (playerIds: string[], settings: FullSettings) =>
      commit((s) =>
        startFullEvening(
          { ...s, lengths: loadLengths() },
          playerIds,
          Date.now(),
          cryptoRandom,
          settings,
          { waitForPlayers: true, chooser: 'host', rulesGate: true },
          isConnected,
        ),
      ),
    [commit, isConnected],
  );
  const lengths = evening.lengths;
  useEffect(() => {
    if (lengths && Object.keys(lengths).length) saveLengths(lengths);
  }, [lengths]);
  /** Stage 20: "להוציא מהמשחק הזה". */
  const bench = useCallback(
    (playerId: string) =>
      commit((s) => benchPlayer(s, playerId, Date.now(), cryptoRandom, isConnected)),
    [commit, isConnected],
  );
  const cancelCurrentGame = useCallback(() => commit((s) => cancelGame(s, Date.now())), [commit]);
  /** Close the vote now / leave the results without waiting for everyone. */
  const advance = useCallback(
    () => commit((s) => hostAdvance(s, Date.now(), cryptoRandom, isConnected)),
    [commit, isConnected],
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
  /** After the podium: free games again, with the same chips. */
  const carryOn = useCallback(() => commit((s) => continueEvening(s, Date.now())), [commit]);
  const backToLobby = useCallback(() => commit((s) => resetToLobby(s)), [commit]);
  const restore = useCallback(
    (saved: EveningState) => {
      lastWalletDigestRef.current.clear();
      commit(() => repairEvening(saved, Date.now()));
    },
    [commit],
  );

  return {
    remoteRunRef,
    tellRemote,
    evening,
    /** The live state (a mini game's world runs ahead of `evening` between renders). */
    eveningRef,
    reactions,
    handleAction,
    onTapRef,
    onPrivateRef,
    syncPhones,
    tellRoom,
    tellOne,
    sendToSecret,
    checkSeen,
    lineAlive,
    resyncPlayer,
    start,
    startFull,
    bench,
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
    carryOn,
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

/** Stage 11: the public evening without a mini game's world (the phones never draw it). */
function lite(pub: PublicEveningState): PublicEveningState {
  if (!pub.game) return pub;
  const view = liteMiniView(pub.game.view);
  return view === pub.game.view ? pub : { ...pub, game: { ...pub.game, view } };
}

/** The public view without times, to tell a real change from the clock moving. */
const digests = new WeakMap<EveningState, string>();
function digestOf(state: EveningState): string {
  const known = digests.get(state);
  if (known !== undefined) return known;
  const pub = lite(toPublicEvening(state, 0));
  // Memory: the phone in turn moves its cursor by itself, and the others look at the TV. A
  // message to every phone for every step was what made the arrows late.
  if (pub.game?.kind === 'memory')
    pub.game = { ...pub.game, view: { ...(pub.game.view as object), cursor: 0 } };
  const digest = JSON.stringify({ ...pub, remainingMs: null });
  digests.set(state, digest);
  return digest;
}
