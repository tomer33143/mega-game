'use client';

import { debugLog } from '@/lib/debug/log';
import { Logo3D, LogoMark } from '@/components/brand/Logo';
import { DebugLog } from '@/components/ui/DebugLog';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Card, FitBox } from '@/components/ui';
import {
  addOrReconnectPlayer,
  approveTakeoverRequest,
  canStartGame,
  createRoomState,
  generateRoomCode,
  HostRoomState,
  rejectTakeoverRequest,
  removePlayer,
  colorOwner,
  setPlayerConnection,
  setManager,
  setRoomPhase,
  toPublicRoomState,
  updatePlayerProfile,
} from '@/lib/host';
import {
  ActionChannelMessage,
  getHandshakeChannel,
  getPlayerPrivateChannel,
  getRoomActionsChannel,
  getRoomPublicChannel,
  HostStateMessage,
  isValidProtocolMessage,
  JoinAcceptedMessage,
  JoinPendingApprovalMessage,
  JoinRejectedMessage,
  PlayerKickedMessage,
  PlayerListMessage,
  PingMessage,
  PongMessage,
  PROTOCOL_VERSION,
  SessionReplacedMessage,
  ProfileRejectedMessage,
} from '@/lib/protocol';
import {
  checkRoomHasActiveHost,
  getPresenceEntries,
  isSupabaseConfigured,
  joinChannel,
  onMessage,
  RealtimeChannelHandle,
  send,
  trackPresence,
} from '@/lib/realtime';
import { soundManager } from '@/lib/sound';
import { SLEEP_AWAY_SECONDS, SLEEP_SILENT_SECONDS, TV_MIN_SCALE } from '@/lib/economy/config';
import { EveningState, isRealtimeGame } from '@/lib/evening';
import { clearHostRoomBackup, loadHostRoomBackup, saveHostRoomBackup } from '@/lib/storage';
import { useWakeLock } from '@/lib/wakeLock';
import { preloadTriviaMedia } from '@/components/trivia/mediaData';
import { PixiBackdrop } from './PixiBackdrop';
import { EveningStage } from './EveningStage';
import { EmptyPlayerSlot, PlayerTile } from './PlayerTile';
import { QrDisplay } from './QrDisplay';
import {
  GamesStrip,
  nicknameFor,
  QrFrame,
  RoomCodeTiles,
  TipsTicker,
  WelcomeToast,
} from './LobbyFx';
import styles from './TvLobby.module.css';

const SAFE_FRAME_KEY = 'mega_game_tv_safe_v1';
import { WorldBackdrop } from '@/components/world/WorldBackdrop';
import { worldOfEvening } from '@/components/world/worlds';
import type { FullSettings } from '@/lib/evening/full';
import { FullSetup } from './full/FullSetup';
import { useEveningHost } from './useEveningHost';
import { useShowSound } from './useShowSound';
import { useBotRunner } from './useBotRunner';
import { addBot, removeBot as removeBotFromRoom } from '@/lib/bots/roster';
import type { BotLevel } from '@/lib/bots/brain';
import { TvBotAdd } from './TvBotAdd';
import { TvDialog } from './TvDialog';
import { TvRemote } from './TvRemote';
import { cryptoRandom } from '@/lib/random';
import { Avatar } from '@/components/avatar';

/** The whole opening: the two words land, then it fades (TvLobby.module.css). */
const SPLASH_MS = 2000;

export function TvLobby() {
  const [room, setRoom] = useState<HostRoomState | null>(null);
  const [backupPrompt, setBackupPrompt] = useState<{
    room: HostRoomState;
    evening?: EveningState;
  } | null>(null);
  const [channelReady, setChannelReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lowQuality, setLowQuality] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [origin, setOrigin] = useState('');

  const roomRef = useRef<HostRoomState | null>(null);
  const publicChannelRef = useRef<RealtimeChannelHandle | null>(null);
  const actionsChannelRef = useRef<RealtimeChannelHandle | null>(null);
  const seenPlayersOnceRef = useRef<Set<string>>(new Set());
  /** Players in the latest Presence sync (or heard by PING since), stage 4.5. */
  const presentRef = useRef<Set<string>>(new Set());
  /**
   * Stage 6.5: players marked asleep (the phone said so, or went silent). A stale
   * Presence entry of a phone in the background must not wake them; only a heartbeat
   * or a rejoin does.
   */
  const asleepRef = useRef<Set<string>>(new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);

  const supabaseConfigured = isSupabaseConfigured();
  useWakeLock(Boolean(room));

  // Keep the ref in sync during render so host handlers always see the latest room.
  roomRef.current = room;

  const eveningHost = useEveningHost({
    roomRef,
    publicChannelRef,
    channelReady,
    roomCode: room?.code ?? '',
  });
  const { evening } = eveningHost;
  useShowSound(evening);
  // Stage 10: the bots play from here (the TV), through the same door as phones.
  const botWhys = useBotRunner(
    evening,
    roomRef,
    room,
    eveningHost.handleAction,
    eveningHost.eveningRef,
  );
  /** Stage 10: someone could not join a full room while bots sit in it. */
  const [fullNotice, setFullNotice] = useState<{ name: string; at: number } | null>(null);
  useEffect(() => {
    if (!fullNotice) return;
    const t = setTimeout(() => setFullNotice(null), 20000);
    return () => clearTimeout(t);
  }, [fullNotice]);
  const eveningActive = evening.phase !== 'lobby';
  /** Whose profile is open on the TV, "end the evening?", and a line for the host. */
  const [profileId, setProfileId] = useState<string | null>(null);
  const [askFull, setAskFull] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const nameManager = (playerId: string | null) => {
    soundManager.play('click');
    setRoom((prev) => (prev ? setManager(prev, playerId) : prev));
    setProfileId(null);
  };
  // Handlers registered once per channel call through these refs.
  const eveningHostRef = useRef(eveningHost);
  eveningHostRef.current = eveningHost;

  /** Stage 10: a bot leaves the room (refused while a game runs: its chips are in play). */
  const removeBotNow = useCallback((botId: string) => {
    const current = roomRef.current;
    const target = current?.players.find((p) => p.id === botId && p.isBot);
    if (!current || !target) return;
    if (eveningHostRef.current.removeBot(botId)) return;
    const next = removeBotFromRoom(current, botId);
    roomRef.current = next;
    setRoom(next);
    soundManager.play('click');
    debugLog(`🤖 bot removed: ${target.name}`);
  }, []);

  /** Stage 10: a new bot, from the TV's own button only. Lobby or between games. */
  const addBotNow = useCallback((level: BotLevel, by: string) => {
    const current = roomRef.current;
    if (!current) return;
    const host = eveningHostRef.current;
    const between = host.evening.phase === 'lobby' || host.canRemoveBot();
    if (!between) return;
    const result = addBot(current, level, Date.now(), cryptoRandom);
    if (!result.ok) return;
    roomRef.current = result.room;
    setRoom(result.room);
    // Mid-evening it enters (with a wallet) at the next game, like a late phone.
    if (host.evening.phase !== 'lobby') host.queueJoin(result.bot.id);
    soundManager.play('join');
    debugLog(`🤖 bot added by ${by}: ${result.bot.name} (${level})`);
  }, []);

  // Room phase mirrors the evening: new players can join only in the lobby.
  // M7: TV text scales with the screen so it reads from the couch (see globals.css).
  // Stage 4.5 M6: a TV that crops its edges (overscan) gets a 5% frame on every side.
  const [safeFrame, setSafeFrame] = useState(false);
  useEffect(() => {
    try {
      setSafeFrame(localStorage.getItem(SAFE_FRAME_KEY) === '1');
    } catch {
      // No storage: keep the normal frame.
    }
  }, []);
  const toggleSafeFrame = useCallback(() => {
    setSafeFrame((on) => {
      try {
        localStorage.setItem(SAFE_FRAME_KEY, on ? '0' : '1');
      } catch {
        // No storage: the choice lasts until the page reloads.
      }
      return !on;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('tv-screen');
    // Stage 4.5: the trivia maps load while everyone is still joining.
    preloadTriviaMedia();
    return () => document.documentElement.classList.remove('tv-screen');
  }, []);

  // Also when the room itself says otherwise: a phone that joins in the very moment the
  // evening starts writes the room back as it was, still in the lobby.
  useEffect(() => {
    setRoom((prev) => (prev ? setRoomPhase(prev, eveningActive ? 'playing' : 'lobby') : prev));
  }, [eveningActive, room]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  // The opening is drawn in CSS (`splashOverlay`); a plain timer ends it, so it also ends in
  // a tab nobody is looking at.
  useEffect(() => {
    if (!showSplash) return;
    const t = setTimeout(() => setShowSplash(false), SPLASH_MS);
    return () => clearTimeout(t);
  }, [showSplash]);

  const allocateUniqueRoom = useCallback(async () => {
    for (let i = 0; i < 6; i++) {
      const candidate = generateRoomCode();
      const occupied = await checkRoomHasActiveHost(candidate);
      if (!occupied) {
        const fresh = createRoomState(candidate);
        seenPlayersOnceRef.current = new Set();
        setRoom(fresh);
        return;
      }
    }
    const fallback = createRoomState(generateRoomCode());
    seenPlayersOnceRef.current = new Set();
    setRoom(fallback);
  }, []);

  // M2.4: Check localStorage backup on mount
  useEffect(() => {
    const backup = loadHostRoomBackup();
    if (backup && backup.room) {
      setBackupPrompt({ room: backup.room, evening: backup.evening });
    } else {
      void allocateUniqueRoom();
    }
  }, [allocateUniqueRoom]);

  // M2.4 + stage 2: save room and evening economy right after every change, so a
  // TV refresh never loses a locked bet, a pot or the ledger.
  // Writing the whole evening takes a moment, so it never stands between a tap and its
  // answer: a quarter of a second later, or right away when the page goes.
  // Stage 11: during a mini game the state changes 4 times a second; once a second is
  // plenty there (a refresh comes back to a world at most a second old).
  const saveLaterRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveNow = useCallback(() => {
    if (saveLaterRef.current) clearTimeout(saveLaterRef.current);
    saveLaterRef.current = null;
    if (roomRef.current)
      saveHostRoomBackup(
        roomRef.current,
        Date.now(),
        undefined,
        eveningHostRef.current.eveningRef.current,
      );
  }, []);
  useEffect(() => {
    if (!room || backupPrompt) return;
    if (saveLaterRef.current) return;
    const realtime = evening.phase === 'playing' && isRealtimeGame(evening.currentGame);
    saveLaterRef.current = setTimeout(saveNow, realtime ? 1000 : 250);
  }, [room, evening, backupPrompt, saveNow]);
  useEffect(() => {
    const flush = () => {
      if (saveLaterRef.current) saveNow();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [saveNow]);

  const broadcastPublicState = useCallback(async (targetRoom: HostRoomState) => {
    const ch = publicChannelRef.current;
    if (!ch) return;
    const pub = toPublicRoomState(targetRoom);

    const listMsg: PlayerListMessage = {
      v: PROTOCOL_VERSION,
      type: 'PLAYER_LIST',
      players: pub.players,
      minPlayers: pub.minPlayers,
      maxPlayers: pub.maxPlayers,
    };
    const hostMsg: HostStateMessage = {
      v: PROTOCOL_VERSION,
      type: 'HOST_STATE',
      code: pub.code,
      phase: pub.phase,
      createdAt: pub.createdAt,
      minPlayers: pub.minPlayers,
      maxPlayers: pub.maxPlayers,
    };

    await Promise.all([send(ch, 'PLAYER_LIST', listMsg), send(ch, 'HOST_STATE', hostMsg)]);
  }, []);

  // Broadcast only when public room properties meaningfully change (page 7 quota optimization)
  const publicDigest = useMemo(() => {
    if (!room) return '';
    return JSON.stringify(toPublicRoomState(room));
  }, [room]);

  useEffect(() => {
    if (!channelReady || !roomRef.current) return;
    void broadcastPublicState(roomRef.current);
  }, [publicDigest, channelReady, broadcastPublicState]);

  const sendToHandshake = useCallback(
    async (
      code: string,
      handshakeId: string,
      event: string,
      payload: JoinAcceptedMessage | JoinRejectedMessage | JoinPendingApprovalMessage,
    ) => {
      const ch = joinChannel(getHandshakeChannel(code, handshakeId));
      await new Promise((resolve) => setTimeout(resolve, 120));
      await send(ch, event, payload);
      setTimeout(() => {
        void ch.unsubscribe();
      }, 450);
    },
    [],
  );

  const sendToPlayerPrivate = useCallback(
    async (
      code: string,
      secret: string,
      event: string,
      payload: SessionReplacedMessage | PlayerKickedMessage | ProfileRejectedMessage,
    ) => {
      const ch = joinChannel(getPlayerPrivateChannel(code, secret));
      await new Promise((resolve) => setTimeout(resolve, 120));
      await send(ch, event, payload);
      setTimeout(() => {
        void ch.unsubscribe();
      }, 450);
    },
    [],
  );

  // Connect Host channels whenever room.code changes
  const activeCode = room?.code ?? '';
  useEffect(() => {
    if (!activeCode) return;

    let disposed = false;
    setChannelReady(false);

    const publicCh = joinChannel(getRoomPublicChannel(activeCode), {
      presenceKey: 'host',
      onStatus: (status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          setChannelReady(true);
          void trackPresence(publicCh, { role: 'host', joinedAt: Date.now() }, 'host');
          if (roomRef.current) {
            void broadcastPublicState(roomRef.current);
          }
        }
      },
      onPresenceSync: (state) => {
        if (disposed || !roomRef.current) return;
        const entries = getPresenceEntries(state);
        const presentPlayerIds = new Set<string>();
        entries.forEach((e) => {
          if (e.role === 'player' && e.playerId) {
            presentPlayerIds.add(e.playerId);
            seenPlayersOnceRef.current.add(e.playerId);
          }
        });

        presentRef.current = presentPlayerIds;
        debugLog(`presence sync: ${[...presentPlayerIds].join(', ') || '(none)'}`);
        setRoom((prev) => {
          if (!prev) return prev;
          let updated = prev;
          for (const p of prev.players) {
            if (presentPlayerIds.has(p.id) && !p.connected && !asleepRef.current.has(p.id)) {
              updated = setPlayerConnection(updated, p.id, true);
            }
          }
          return updated;
        });
        // Stage 4.5: a "leave" counts only if the player is still gone 5 seconds
        // later (a stale leave of an old connection often lands after the new one
        // is already in) and nothing else (a PING, a rejoin) was heard meanwhile.
        const missing = (roomRef.current?.players ?? []).filter(
          // A bot has no phone and never shows up in Presence (it stays connected).
          (p) =>
            !p.isBot &&
            !presentPlayerIds.has(p.id) &&
            seenPlayersOnceRef.current.has(p.id) &&
            p.connected &&
            // The internet blinked, but the phone still talks to the TV directly.
            !eveningHostRef.current.lineAlive(p.id),
        );
        if (missing.length) {
          const checkAt = Date.now();
          setTimeout(() => {
            if (disposed) return;
            setRoom((prev) => {
              if (!prev) return prev;
              let updated = prev;
              for (const m of missing) {
                const p = prev.players.find((x) => x.id === m.id);
                if (!p || !p.connected || presentRef.current.has(p.id)) continue;
                if (p.lastSeenAt > checkAt || eveningHostRef.current.lineAlive(p.id)) continue;
                debugLog(`presence leave → offline: ${p.name}`);
                updated = setPlayerConnection(updated, p.id, false);
              }
              return updated;
            });
          }, 5000);
        }
      },
    });

    const actionsCh = joinChannel(getRoomActionsChannel(activeCode));
    publicChannelRef.current = publicCh;
    actionsChannelRef.current = actionsCh;

    onMessage<ActionChannelMessage>(actionsCh, 'JOIN_REQUEST', (msg) => {
      if (disposed || !isValidProtocolMessage(msg) || msg.type !== 'JOIN_REQUEST') return;
      const current = roomRef.current;
      if (!current) return;

      const outcome = addOrReconnectPlayer(current, {
        name: msg.name,
        sessionId: msg.sessionId,
        handshakeId: msg.handshakeId,
        playerId: msg.playerId,
        token: msg.token,
        preferredColor: msg.color,
        preferredAvatar: msg.avatar,
        allowLateJoin: true,
      });

      debugLog(
        `JOIN ${msg.name} session=${msg.sessionId.slice(0, 6)} token=${msg.token ? 'yes' : 'no'} → ${outcome.status}${
          outcome.status === 'rejected' ? ` (${outcome.reason})` : ''
        }${outcome.status === 'accepted' && outcome.replacedSessionId ? ` replaces ${outcome.replacedSessionId.slice(0, 6)}` : ''}`,
      );
      if (outcome.status === 'accepted') {
        if (!outcome.reconnected) eveningHostRef.current.queueJoin(outcome.player.id);
        asleepRef.current.delete(outcome.player.id);
        seenPlayersOnceRef.current.add(outcome.player.id);
        roomRef.current = outcome.room;
        setRoom(outcome.room);
        eveningHostRef.current.resyncPlayer(outcome.player.id);

        if (!outcome.reconnected) {
          soundManager.play('join');
        }

        const acceptedPayload: JoinAcceptedMessage = {
          v: PROTOCOL_VERSION,
          type: 'JOIN_ACCEPTED',
          playerId: outcome.player.id,
          secret: outcome.player.secret,
          sessionId: msg.sessionId,
          state: toPublicRoomState(outcome.room),
        };
        void sendToHandshake(current.code, msg.handshakeId, 'JOIN_ACCEPTED', acceptedPayload);

        if (outcome.replacedSessionId) {
          void sendToPlayerPrivate(current.code, outcome.player.secret, 'SESSION_REPLACED', {
            v: PROTOCOL_VERSION,
            type: 'SESSION_REPLACED',
            playerId: outcome.player.id,
            newSessionId: msg.sessionId,
            oldSessionId: outcome.replacedSessionId,
          });
        }
      } else if (outcome.status === 'pending_approval') {
        setRoom(outcome.room);
        const pendingPayload: JoinPendingApprovalMessage = {
          v: PROTOCOL_VERSION,
          type: 'JOIN_PENDING_APPROVAL',
          name: outcome.request.playerName,
          sessionId: msg.sessionId,
          message: 'ממתין לאישור המארח על מסך הטלוויזיה...',
        };
        void sendToHandshake(
          current.code,
          msg.handshakeId,
          'JOIN_PENDING_APPROVAL',
          pendingPayload,
        );
      } else {
        const botsHere = current.players.some((p) => p.isBot);
        if (outcome.reason === 'ROOM_FULL' && botsHere)
          setFullNotice({ name: msg.name, at: Date.now() });
        const rejectedPayload: JoinRejectedMessage = {
          v: PROTOCOL_VERSION,
          type: 'JOIN_REJECTED',
          reason: outcome.reason,
          message:
            outcome.reason === 'ROOM_FULL' && botsHere
              ? 'החדר מלא. אפשר לבקש מהמארח להסיר בוט בטלוויזיה כדי לפנות מקום'
              : outcome.message,
          sessionId: msg.sessionId,
        };
        void sendToHandshake(current.code, msg.handshakeId, 'JOIN_REJECTED', rejectedPayload);
      }
    });

    // A player changes avatar/color from the phone (live, any phase).
    onMessage<ActionChannelMessage>(actionsCh, 'PROFILE_UPDATE', (msg) => {
      if (disposed || !isValidProtocolMessage(msg) || msg.type !== 'PROFILE_UPDATE') return;
      const current = roomRef.current;
      const player = current?.players.find((p) => p.id === msg.playerId);
      if (!current || !player || player.secret !== msg.token) return;
      const owner = msg.color ? colorOwner(current, msg.playerId, msg.color) : null;
      if (owner) {
        // Stage 4.5: the first to pick a color keeps it; the other phone is told.
        void sendToPlayerPrivate(current.code, player.secret, 'PROFILE_REJECTED', {
          v: PROTOCOL_VERSION,
          type: 'PROFILE_REJECTED',
          playerId: player.id,
          message: `הצבע הזה של ${owner.name}, בחר/י צבע אחר`,
        });
      }
      const next = updatePlayerProfile(current, msg.playerId, {
        avatar: msg.avatar,
        color: msg.color,
      });
      if (next === current) return;
      roomRef.current = next;
      setRoom(next);
    });

    // Stage 2: bets, game choice and wheel pulls from phones
    const receive = (msg: ActionChannelMessage) => {
      // A phone that acts is awake (stage 6.5): count it as seen right now.
      const pid = (msg as { playerId?: string }).playerId;
      const known = pid ? roomRef.current?.players.find((p) => p.id === pid) : undefined;
      if (pid && known && (!known.connected || Date.now() - known.lastSeenAt > 3000)) {
        asleepRef.current.delete(pid);
        const next = setPlayerConnection(roomRef.current!, pid, true);
        roomRef.current = next;
        setRoom(next);
      }
      eveningHostRef.current.handleAction(msg);
    };
    // The same from a phone's direct line.
    eveningHostRef.current.onTapRef.current = (msg) => {
      if (disposed || !isValidProtocolMessage(msg)) return;
      if (msg.type === 'PING') hearPing(msg);
      else receive(msg);
    };
    for (const event of [
      'BET_REQUEST',
      'GAME_CHOICE',
      'WHEEL_SPIN_REQUEST',
      'AUDIENCE_BET',
      'GAME_VOTE',
      'EVENING_ACTION',
      'BUY_IN_REQUEST',
      'GAME_ACTION',
      'READY_NEXT',
      'REACTION',
      // Stage 11: a phone's WebRTC offer for the mini games' joystick link.
      'RTC_OFFER',
      'CLOCK_PING',
      'REMOTE_CONTROL',
    ] as const) {
      onMessage<ActionChannelMessage>(actionsCh, event, (msg) => {
        if (disposed || !isValidProtocolMessage(msg) || msg.type !== event) return;
        receive(msg);
      });
    }

    const hearPing = (msg: PingMessage) => {
      if (msg.playerId && msg.away) {
        // Stage 6.5: the phone is going to sleep. Asleep in a few seconds unless it is
        // heard from again meanwhile (a quick look at another app does not count).
        const id = msg.playerId;
        const awayAt = Date.now();
        debugLog(`away: ${id}`);
        setTimeout(() => {
          if (disposed) return;
          setRoom((prev) => {
            const p = prev?.players.find((x) => x.id === id);
            if (!prev || !p || !p.connected || p.lastSeenAt > awayAt) return prev;
            debugLog(`away → asleep: ${p.name}`);
            presentRef.current.delete(id);
            asleepRef.current.add(id);
            return setPlayerConnection(prev, id, false);
          });
        }, SLEEP_AWAY_SECONDS * 1000);
        return;
      }
      if (msg.playerId) {
        if (msg.seen) eveningHostRef.current.checkSeen(msg.playerId, msg.seen);
        asleepRef.current.delete(msg.playerId);
        seenPlayersOnceRef.current.add(msg.playerId);
        presentRef.current.add(msg.playerId);
        setRoom((prev) => (prev ? setPlayerConnection(prev, msg.playerId!, true) : prev));
      }
    };
    onMessage<ActionChannelMessage>(actionsCh, 'PING', (msg) => {
      if (disposed || !isValidProtocolMessage(msg) || msg.type !== 'PING') return;
      hearPing(msg);
      const pong: PongMessage = {
        v: PROTOCOL_VERSION,
        type: 'PONG',
        ts: Date.now(),
        from: 'host',
        playerId: msg.playerId,
        sessionId: msg.sessionId,
      };
      void send(publicCh, 'PONG', pong);
    });

    // Stage 6.5: a phone that went silent (locked without saying so, out of range) is
    // asleep after SLEEP_SILENT_SECONDS. Phones send a heartbeat while their screen is on.
    const silenceTimer = setInterval(() => {
      const cutoff = Date.now() - SLEEP_SILENT_SECONDS * 1000;
      const silent = (roomRef.current?.players ?? []).filter(
        // A bot has no phone to fall asleep (stage 10).
        (p) =>
          p.connected &&
          !p.isBot &&
          p.lastSeenAt < cutoff &&
          !eveningHostRef.current.lineAlive(p.id),
      );
      if (!silent.length) return;
      setRoom((prev) => {
        if (!prev) return prev;
        let updated = prev;
        for (const s of silent) {
          const p = prev.players.find((x) => x.id === s.id);
          if (!p || !p.connected || p.lastSeenAt >= cutoff) continue;
          debugLog(`silent ${SLEEP_SILENT_SECONDS}s → asleep: ${p.name}`);
          presentRef.current.delete(p.id);
          asleepRef.current.add(p.id);
          updated = setPlayerConnection(updated, p.id, false);
        }
        return updated;
      });
    }, 5000);

    // Heartbeat sweep every 10s as backup to Presence (M4.1)
    const heartbeatTimer = setInterval(() => {
      const current = roomRef.current;
      if (!current) return;
      void send(publicCh, 'PING', {
        v: PROTOCOL_VERSION,
        type: 'PING',
        ts: Date.now(),
        from: 'host',
      });
    }, 15000);

    return () => {
      disposed = true;
      clearInterval(heartbeatTimer);
      clearInterval(silenceTimer);
      publicChannelRef.current = null;
      actionsChannelRef.current = null;
      void publicCh.unsubscribe();
      void actionsCh.unsubscribe();
    };
  }, [
    activeCode,
    broadcastPublicState,
    sendToHandshake,
    sendToPlayerPrivate,
    removeBotNow,
    addBotNow,
  ]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    soundManager.play('click');
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browsers open it only for a real click or key on this computer.
      setNotice('⛶ מסך מלא נפתח רק בלחיצה על המחשב עצמו (הדפדפן לא מרשה מרחוק)');
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundManager.setMuted(next);
  };

  const handleRemovePlayer = (playerId: string) => {
    if (!room) return;
    if (room.players.find((p) => p.id === playerId)?.isBot) {
      removeBotNow(playerId);
      return;
    }
    soundManager.play('click');
    const target = room.players.find((p) => p.id === playerId);
    setRoom((prev) => (prev ? removePlayer(prev, playerId) : prev));
    eveningHost.dropJoin(playerId);
    if (target) {
      void sendToPlayerPrivate(room.code, target.secret, 'PLAYER_KICKED', {
        v: PROTOCOL_VERSION,
        type: 'PLAYER_KICKED',
        playerId,
        reason: 'הוסרת מהחדר על ידי המארח',
      });
    }
  };

  const handleApproveTakeover = (requestId: string) => {
    if (!room) return;
    soundManager.play('join');
    const result = approveTakeoverRequest(room, requestId);
    setRoom(result.room);
    if (result.player && result.request) {
      seenPlayersOnceRef.current.add(result.player.id);
      roomRef.current = result.room;
      eveningHost.resyncPlayer(result.player.id);
      void sendToHandshake(result.room.code, result.request.handshakeId, 'JOIN_ACCEPTED', {
        v: PROTOCOL_VERSION,
        type: 'JOIN_ACCEPTED',
        playerId: result.player.id,
        secret: result.player.secret,
        sessionId: result.request.sessionId,
        state: toPublicRoomState(result.room),
      });
      if (result.replacedSessionId) {
        void sendToPlayerPrivate(result.room.code, result.player.secret, 'SESSION_REPLACED', {
          v: PROTOCOL_VERSION,
          type: 'SESSION_REPLACED',
          playerId: result.player.id,
          newSessionId: result.request.sessionId,
          oldSessionId: result.replacedSessionId,
        });
      }
    }
  };

  const handleRejectTakeover = (requestId: string) => {
    if (!room) return;
    soundManager.play('click');
    const result = rejectTakeoverRequest(room, requestId);
    setRoom(result.room);
    if (result.request) {
      void sendToHandshake(result.room.code, result.request.handshakeId, 'JOIN_REJECTED', {
        v: PROTOCOL_VERSION,
        type: 'JOIN_REJECTED',
        reason: 'NAME_TAKEN',
        message: 'שם תפוס',
        sessionId: result.request.sessionId,
      });
    }
  };

  const animateStage = () => {
    soundManager.play('transition');
    stageRef.current?.animate?.(
      [
        { opacity: 0.35, transform: 'scale(0.98)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 400, easing: 'ease-out' },
    );
  };

  const handleStartEvening = () => {
    if (!room || !canStartGame(room)) return;
    animateStage();
    // No fixed length: the host ends the evening from the TV when it's time.
    eveningHost.start(
      room.players.map((p) => p.id),
      0,
    );
  };

  /** Stage 20: "ערב שלם". Without bots, the ones in the room leave first. */
  const handleStartFull = (settings: FullSettings) => {
    if (!room) return;
    setAskFull(false);
    animateStage();
    const stay = room.players.filter((p) => settings.bots || !p.isBot);
    if (stay.length !== room.players.length) {
      const next = { ...room, players: stay };
      roomRef.current = next;
      setRoom(next);
    }
    eveningHost.startFull(
      stay.map((p) => p.id),
      settings,
    );
  };

  const handleEndEvening = () => {
    animateStage();
    // "סיום ערב" → the podium; "להתחיל מאפס" on the podium → back to the lobby.
    if (eveningHost.evening.phase === 'finished') eveningHost.backToLobby();
    else eveningHost.endEvening();
  };

  const handleStartFresh = () => {
    soundManager.play('click');
    clearHostRoomBackup();
    setBackupPrompt(null);
    eveningHost.backToLobby();
    void allocateUniqueRoom();
  };

  const handleContinueBackup = () => {
    if (!backupPrompt) return;
    soundManager.play('transition');
    const saved = backupPrompt.room;
    const restored: HostRoomState = {
      ...saved,
      // On TV refresh, players start disconnected until their auto-reconnect / Presence arrives
      players: saved.players.map((p) => ({ ...p, connected: !!p.isBot })),
      pendingTakeovers: [],
    };
    saved.players.forEach((p) => seenPlayersOnceRef.current.add(p.id));
    if (backupPrompt.evening) eveningHost.restore(backupPrompt.evening);
    setBackupPrompt(null);
    roomRef.current = restored;
    setRoom(restored);
  };

  const joinPath = room ? `/j/${room.code}` : '';
  const fullJoinUrl = room && origin ? `${origin}${joinPath}` : joinPath;
  const displayShortUrl = room ? `${origin.replace(/^https?:\/\//, '')}${joinPath}` : '';
  const connectedCount = room ? room.players.filter((p) => p.connected).length : 0;
  const visibleSlotsCount = room
    ? Math.max(6, Math.min(room.maxPlayers, room.players.length + 2))
    : 6;
  const emptySlotsCount = room ? Math.max(0, visibleSlotsCount - room.players.length) : 0;
  const firstPendingTakeover = room?.pendingTakeovers[0] ?? null;
  const profile = room?.players.find((p) => p.id === profileId) ?? null;
  const realtimeReady = channelReady && supabaseConfigured;

  return (
    <>
      <DebugLog who="TV" />
      {Object.keys(botWhys).length > 0 && (
        <div className={styles.botWhys} aria-hidden>
          {room?.players
            .filter((p) => p.isBot && botWhys[p.id])
            .map((p) => (
              <div key={p.id}>
                <b>{p.name}</b> {botWhys[p.id]}
              </div>
            ))}
        </div>
      )}
      {fullNotice && (
        <div className={styles.fullNotice} role="status">
          <span>
            🚪 <b>{fullNotice.name}</b> רוצה להיכנס, אבל החדר מלא
          </span>
          {eveningHost.canRemoveBot() || evening.phase === 'lobby' ? (
            <button
              type="button"
              onClick={() => {
                const last = [...(room?.players ?? [])].reverse().find((p) => p.isBot);
                if (last) removeBotNow(last.id);
                setFullNotice(null);
              }}
            >
              {(() => {
                const last = [...(room?.players ?? [])].reverse().find((p) => p.isBot);
                return last ? (
                  <>
                    <span className={styles.fullNoticeAvatar}>
                      <Avatar value={last.avatar} color={last.color} />
                    </span>{' '}
                    להסיר את {last.name}
                  </>
                ) : (
                  'להסיר בוט'
                );
              })()}
            </button>
          ) : (
            <span>אפשר להסיר בוט בסוף המשחק</span>
          )}
        </div>
      )}
      {/* The place everything happens in: a city at night, and each game's own world. */}
      <WorldBackdrop
        world={worldOfEvening(evening)}
        calm={!eveningActive || evening.phase === 'choosing' || evening.phase === 'results'}
        still={
          evening.phase === 'playing' &&
          // (The perfect stop: nothing that moves in a rhythm while people count.)
          (isRealtimeGame(evening.currentGame) || evening.currentGame === 'perfect_stop')
        }
        low={lowQuality}
      />
      {/* Only the lobby: a game (and its own 3D) needs the whole GPU, so it is destroyed. */}
      {evening.phase === 'lobby' && (
        <PixiBackdrop lowQuality={lowQuality} onQualityDrop={() => setLowQuality(true)} />
      )}

      {showSplash && (
        <div
          className={styles.splashOverlay}
          onClick={() => setShowSplash(false)}
          role="presentation"
        >
          <Logo3D className={styles.splashLogo} />
          <p className={styles.splashSub}>מכין את הבמה...</p>
        </div>
      )}

      <main className={styles.page} data-safe={safeFrame ? 'wide' : undefined}>
        <header className={styles.topBar}>
          <div className={styles.brandGroup}>
            <Link href="/" className={styles.brandTitle}>
              <LogoMark />
              <span className={styles.brandMega}>מגה</span>
              <span className={styles.brandGame}>גיים</span>
            </Link>
            <span className={styles.statusPill}>
              <span
                className={styles.statusDot}
                style={{
                  backgroundColor: realtimeReady ? 'var(--neon-lime)' : 'var(--neon-amber)',
                  boxShadow: realtimeReady ? '0 0 8px var(--neon-lime)' : 'none',
                }}
              />
              {realtimeReady ? 'החדר חי' : !supabaseConfigured ? 'הדגמה מקומית' : 'מתחבר...'}
            </span>
            {lowQuality && <span className={styles.statusPill}>איכות חסכונית</span>}
            {room && eveningActive && (
              <span className={styles.statusPill} data-testid="tv-room-code-small">
                קוד חדר: <strong>{room.code}</strong>
              </span>
            )}
          </div>

          <div className={styles.controls}>
            <Button variant="ghost" size="sm" onClick={toggleMute}>
              {muted ? '🔇 מושתק' : '🔊 צלילים פעילים'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleSafeFrame}
              title="לטלוויזיות שחותכות את שולי המסך"
            >
              {safeFrame ? '📺 שוליים רחבים' : '📺 שוליים רגילים'}
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleFullscreen}>
              {isFullscreen ? 'יציאה ממסך מלא' : '⛶ מסך מלא'}
            </Button>
            {/* Stage 10: "חדר חדש" is gone (it was never used); the end of the evening
                sits in its place, in red. */}
            {eveningActive && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setAskEnd(true);
                }}
              >
                {evening.phase === 'finished' ? '🔄 להתחיל מאפס' : '🏁 סיום ערב'}
              </Button>
            )}
          </div>
        </header>

        {!supabaseConfigured && (
          <div className={styles.demoBanner}>
            מצב הדגמה בלבד — החיבור פועל בין לשוניות באותו דפדפן ואינו מחבר טלפונים. הגדירו ב־Vercel
            את <code>NEXT_PUBLIC_SUPABASE_URL</code> ואת <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{' '}
            עבור Production, ואז פרסו מחדש.
          </div>
        )}

        {room && (
          <FitBox
            className={styles.fit}
            minScale={TV_MIN_SCALE}
            label={eveningActive ? `tv:${evening.phase}` : 'tv:lobby'}
            // Stage 7.5: during the evening the frame is always the full screen and never
            // scales; only the stage's middle part fits itself (sticky, no jitter).
            disabled={eveningActive}
          >
            <div
              ref={stageRef}
              className={styles.mainGrid}
              style={
                eveningActive
                  ? { gridTemplateColumns: '1fr', gridTemplateRows: 'minmax(0, 1fr)', minHeight: 0 }
                  : undefined
              }
            >
              {!eveningActive && (
                <Card glow="cyan" className={styles.joinPanel}>
                  <div className={styles.joinSteps}>
                    <span className={styles.stepNum}>1</span>
                    <span>סרקו עם המצלמה</span>
                  </div>

                  <QrFrame>
                    <QrDisplay joinUrl={fullJoinUrl} />
                  </QrFrame>

                  <div className={styles.joinSteps}>
                    <span className={styles.stepNum}>2</span>
                    <span>או הקלידו את הקוד באתר</span>
                  </div>
                  <RoomCodeTiles code={room.code} />
                  <div className={styles.shortLink}>{displayShortUrl || joinPath}</div>
                </Card>
              )}

              {!eveningActive ? (
                <Card className={styles.lobbyPanel}>
                  <div className={styles.lobbyHeader}>
                    <h1 className={styles.lobbyTitle}>
                      מי בא <span className={styles.titleShine}>לשחק?</span>
                    </h1>
                    <div className={styles.playerCounter}>
                      <strong>{room.players.length}</strong>
                      <span>/ {room.maxPlayers}</span>
                      <em>
                        {connectedCount === room.players.length
                          ? 'כולם מחוברים'
                          : `${connectedCount} מחוברים`}
                      </em>
                    </div>
                  </div>

                  <div className={styles.playersGrid}>
                    {room.players.map((player) => (
                      <PlayerTile
                        key={player.id}
                        player={player}
                        nickname={
                          player.bot
                            ? { easy: '🐣 בוט קל', normal: '🙂 בוט רגיל', shark: '🦈 בוט כריש' }[
                                player.bot.level
                              ]
                            : nicknameFor(player.id)
                        }
                        onOpen={setProfileId}
                      />
                    ))}
                    {Array.from({ length: emptySlotsCount }).map((_, idx) => (
                      <EmptyPlayerSlot key={`empty-${idx}`} index={room.players.length + idx + 1} />
                    ))}
                  </div>

                  <TvBotAdd
                    onAdd={(level) => addBotNow(level, 'TV')}
                    disabled={room.players.length >= room.maxPlayers}
                  />

                  <GamesStrip />

                  <div className={styles.lobbyFooter}>
                    <div className={styles.lengthBox}>
                      <span className={styles.lengthLabel}>♾️ משחקים כמה שבא לכם</span>
                      <span className={styles.lengthHint}>
                        המארח בוחר כל משחק מהטלוויזיה, ו&quot;סיום ערב&quot; מביא לפודיום
                      </span>
                    </div>
                    <div className={styles.startBox}>
                      <span className={styles.minPlayersNote}>
                        {canStartGame(room)
                          ? 'הכול מוכן!'
                          : `צריך עוד ${Math.max(1, room.minPlayers - room.players.length)} כדי להתחיל`}
                      </span>
                      <Button
                        variant="secondary"
                        size="xl"
                        disabled={!canStartGame(room)}
                        onClick={() => setAskFull(true)}
                      >
                        🌙 ערב שלם
                      </Button>
                      <Button
                        variant="success"
                        size="xl"
                        disabled={!canStartGame(room)}
                        onClick={handleStartEvening}
                        data-remote-main=""
                        className={canStartGame(room) ? styles.startReady : undefined}
                      >
                        יאללה, מתחילים! 🚀
                      </Button>
                    </div>
                  </div>

                  <TipsTicker />
                </Card>
              ) : (
                <EveningStage
                  evening={evening}
                  players={room.players}
                  onCancelGame={eveningHost.cancelCurrentGame}
                  onExitGame={eveningHost.exitGame}
                  onAdvance={eveningHost.advance}
                  onPickGame={eveningHost.pickGame}
                  onHostGameAction={eveningHost.hostGameAction}
                  onStartGame={eveningHost.startGame}
                  onUnpickGame={eveningHost.unpickGame}
                  onPause={eveningHost.pause}
                  onResume={eveningHost.resume}
                  onEndGameNow={eveningHost.endGameNow}
                  roomCode={room.code}
                  joinUrl={fullJoinUrl}
                  onRemoveBot={removeBotNow}
                  onProfile={setProfileId}
                  onFullEvening={() => setAskFull(true)}
                  onCarryOn={eveningHost.carryOn}
                  onBench={eveningHost.bench}
                  onAddBot={
                    room.players.length < room.maxPlayers && evening.full?.bots !== false
                      ? (level) => addBotNow(level, 'TV')
                      : undefined
                  }
                  reactions={eveningHost.reactions}
                />
              )}
            </div>
          </FitBox>
        )}
      </main>

      {room && !eveningActive && !backupPrompt && <WelcomeToast players={room.players} />}

      {backupPrompt && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <Card glow="cyan" className={styles.modalCard}>
            <h2 className={styles.modalTitle}>נמצא ערב קודם, להמשיך?</h2>
            <p className={styles.modalText}>
              חדר <strong>{backupPrompt.room.code}</strong> עם {backupPrompt.room.players.length}{' '}
              שחקנים נשמר בדפדפן
              {backupPrompt.evening && backupPrompt.evening.phase !== 'lobby'
                ? ` (באמצע ערב: משחק ${backupPrompt.evening.gameNumber}, כולל ארנקים והימורים נעולים)`
                : ''}
              . המשך יחזיר את כולם אוטומטית בלי סריקה מחדש.
            </p>
            <div className={styles.modalActions}>
              <Button variant="primary" size="lg" onClick={handleContinueBackup}>
                המשך ערב קודם
              </Button>
              <Button variant="ghost" size="lg" onClick={handleStartFresh}>
                התחל חדש
              </Button>
            </div>
          </Card>
        </div>
      )}

      {notice && (
        <div className={styles.fullNotice} role="status">
          <span>{notice}</span>
        </div>
      )}
      {profile && (
        <TvDialog
          title={
            <span className={styles.profileTitle} style={{ color: profile.color }}>
              <Avatar value={profile.avatar} color={profile.color} /> {profile.name}
            </span>
          }
          onClose={() => setProfileId(null)}
        >
          {!profile.isBot && (
            <>
              <p className={styles.modalText}>
                {profile.isManager
                  ? 'מנהל/ת הערב: בטלפון שלו/ה יש שליטה מרחוק בטלוויזיה הזו.'
                  : 'מנהל/ת יכול/ה לשלוט בטלוויזיה מהטלפון, עם חיצים או עכבר. יש מנהל/ת אחד/ת בכל רגע.'}
              </p>
              <Button
                variant={profile.isManager ? 'ghost' : 'success'}
                size="lg"
                data-remote-main=""
                onClick={() => nameManager(profile.isManager ? null : profile.id)}
              >
                {profile.isManager ? 'ביטול הניהול' : '🎛️ למנות למנהל/ת'}
              </Button>
            </>
          )}
          {!eveningActive && (
            <Button
              variant="danger"
              size="lg"
              onClick={() => {
                setProfileId(null);
                handleRemovePlayer(profile.id);
              }}
            >
              להסיר מהחדר
            </Button>
          )}
        </TvDialog>
      )}
      {askFull && room && (
        <FullSetup
          players={room.players}
          running={eveningActive}
          onStart={handleStartFull}
          onClose={() => setAskFull(false)}
        />
      )}
      {askEnd && eveningActive && (
        <TvDialog
          title={evening.phase === 'finished' ? 'להתחיל מאפס?' : 'לסיים את הערב?'}
          onClose={() => setAskEnd(false)}
        >
          <p className={styles.modalText}>
            {evening.phase === 'finished'
              ? 'חוזרים ללובי, וכולם מתחילים שוב עם 1,000 צ׳יפים.'
              : 'משחק שרץ מתבטל וההימורים חוזרים, ואז הפודיום. אחריו אפשר להמשיך עם אותם צ׳יפים.'}
          </p>
          <Button
            variant="danger"
            size="lg"
            onClick={() => {
              setAskEnd(false);
              handleEndEvening();
            }}
          >
            {evening.phase === 'finished' ? '🔄 כן, מאפס' : '🏁 כן, לסיים'}
          </Button>
        </TvDialog>
      )}
      <TvRemote
        runRef={eveningHost.remoteRunRef}
        color={room?.players.find((p) => p.isManager)?.color}
        onTarget={eveningHost.tellRemote}
      />

      {firstPendingTakeover && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <Card glow="pink" className={styles.modalCard}>
            <h2 className={styles.modalTitle}>
              {firstPendingTakeover.playerName} מנסה לחזור, זה הוא?
            </h2>
            <p className={styles.modalText}>
              התקבלה בקשת הצטרפות ממכשיר חדש עם שם קיים בחדר. אישור יעביר את השחקן למכשיר החדש.
            </p>
            <div className={styles.modalActions}>
              <Button
                variant="success"
                size="lg"
                onClick={() => handleApproveTakeover(firstPendingTakeover.id)}
              >
                כן, זה הוא
              </Button>
              <Button
                variant="danger"
                size="lg"
                onClick={() => handleRejectTakeover(firstPendingTakeover.id)}
              >
                לא, דחה
              </Button>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
