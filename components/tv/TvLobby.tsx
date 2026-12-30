'use client';

import { inkOf } from '@/lib/avatar';
import { readyRelay } from '@/lib/net/relay';
import { debugLog } from '@/lib/debug/log';
import { Logo3D, LogoMark } from '@/components/brand/Logo';
import { DebugLog } from '@/components/ui/DebugLog';
import { Extra } from '@/components/ui/ErrorBoundary';
import { wantedResume } from '@/lib/recovery';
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
  markLeft,
  removePlayer,
  colorOwner,
  type Seat,
  takeSeat,
  withoutSeats,
  withSeats,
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
  JoinRequestMessage,
  LeaveRoomMessage,
  ProfileUpdateMessage,
  PlayerKickedMessage,
  PlayerListMessage,
  PingMessage,
  PROTOCOL_VERSION,
  SessionReplacedMessage,
  ProfileRejectedMessage,
} from '@/lib/protocol';
import {
  checkRoomHasActiveHost,
  isSupabaseConfigured,
  getPresenceEntries,
  joinChannel,
  traffic,
  onMessage,
  type PresenceStateMap,
  RealtimeChannelHandle,
  send,
  trackPresence,
} from '@/lib/realtime';
import { soundManager } from '@/lib/sound';
import {
  LINE_LOST_SECONDS,
  LINE_SEAT_SECONDS,
  SLEEP_AWAY_SECONDS,
  TV_MIN_SCALE,
} from '@/lib/economy/config';
import { EveningState, isRealtimeGame } from '@/lib/evening';
import { clearHostRoomBackup, loadHostRoomBackup, saveHostRoomBackup } from '@/lib/storage';
import { useWakeLock } from '@/lib/wakeLock';
import { keepTimersSteady } from '@/lib/steadyTimers';
import { preloadTriviaMedia } from '@/components/trivia/mediaData';
import { PixiBackdrop } from './PixiBackdrop';
import { EveningStage } from './EveningStage';
import { BarButton, TvBarContext } from './TvBar';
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
import { RoomNotes, TvClock, TvSettings, useIdleCursor, useTvKeys } from './TvShell';
import { TvRemote } from './TvRemote';
import { cryptoRandom } from '@/lib/random';
import { Avatar } from '@/components/avatar';

/** The whole opening: the two words land, then it fades (TvLobby.module.css). */
const SPLASH_MS = 2000;

export function TvLobby() {
  const [room, setRoom] = useState<HostRoomState | null>(null);
  // Phones are answered in time also when another window covers this one.
  useEffect(keepTimersSteady, []);
  const [backupPrompt, setBackupPrompt] = useState<{
    room: HostRoomState;
    evening?: EveningState;
  } | null>(null);
  const [channelReady, setChannelReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [settings, setSettings] = useState(false);
  // The one bar on top: the evening and its game fill these places (`TvBar`).
  const [gamePlace, setGamePlace] = useState<HTMLElement | null>(null);
  const [signPlace, setSignPlace] = useState<HTMLElement | null>(null);
  const [buttonsPlace, setButtonsPlace] = useState<HTMLElement | null>(null);
  const bar = useMemo(
    () => ({ game: gamePlace, sign: signPlace, buttons: buttonsPlace }),
    [gamePlace, signPlace, buttonsPlace],
  );
  useIdleCursor();
  useEffect(() => setMuted(soundManager.restoreMuted()), []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lowQuality, setLowQuality] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [origin, setOrigin] = useState('');

  const roomRef = useRef<HostRoomState | null>(null);
  /** Newcomers whose direct line is still opening: not in the room yet. */
  const seatsRef = useRef<Map<string, Seat>>(new Map());
  /**
   * Stage 6.5: phones that said they are going to sleep. The line of a page in the background
   * may stay up for a while and must not wake them; only a heartbeat or a new line does.
   */
  const asleepRef = useRef<Set<string>>(new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);

  const online = isSupabaseConfigured();
  useWakeLock(Boolean(room));

  // Keep the ref in sync during render so host handlers always see the latest room.
  roomRef.current = room;

  const eveningHost = useEveningHost({
    roomRef,
    seatsRef,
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
  /** "Are you sure" about removing them: their chips go with them. */
  const [askRemove, setAskRemove] = useState(false);
  useEffect(() => setAskRemove(false), [profileId]);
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
    if (eveningHostRef.current.removeFromEvening(botId)) return;
    const next = removeBotFromRoom(current, botId);
    roomRef.current = next;
    setRoom(next);
    soundManager.play('click');
    debugLog(`🤖 bot removed: ${target.name}`);
  }, []);

  /** Out of the evening and out of the room. False: not now, a game runs with them in it. */
  const takeOut = useCallback((playerId: string): boolean => {
    const host = eveningHostRef.current;
    const { phase, playerIds } = host.eveningRef.current;
    // Between games their wallet leaves the evening with them. (Refused once a game is picked.)
    if (phase === 'lobby' || !playerIds.includes(playerId)) host.dropJoin(playerId);
    else if (host.removeFromEvening(playerId)) return false;
    if (roomRef.current) roomRef.current = removePlayer(roomRef.current, playerId);
    setRoom((prev) => (prev ? removePlayer(prev, playerId) : prev));
    return true;
  }, []);

  // "יציאה מהחדר" in the middle of a game: the game goes on without them, and they leave the
  // room the moment it is over.
  const leaving = room?.players
    .filter((p) => p.left)
    .map((p) => p.id)
    .join();
  useEffect(() => {
    if (leaving) for (const id of leaving.split(',')) takeOut(id);
  }, [leaving, evening, takeOut]);

  /** Stage 10: a new bot, from the TV's own button only. Lobby or between games. */
  const addBotNow = useCallback((level: BotLevel, by: string) => {
    const current = roomRef.current;
    if (!current) return;
    const host = eveningHostRef.current;
    const between = host.evening.phase === 'lobby' || host.canRemovePlayer();
    if (!between) return;
    const result = addBot(withSeats(current, seatsRef.current), level, Date.now(), cryptoRandom);
    if (!result.ok) return;
    const next = withoutSeats(result.room, seatsRef.current);
    roomRef.current = next;
    setRoom(next);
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
    // The pass to the relay is here before the first phone knocks.
    void readyRelay();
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
        setRoom(fresh);
        return;
      }
    }
    const fallback = createRoomState(generateRoomCode());
    setRoom(fallback);
  }, []);

  const goOnFrom = useCallback(
    (backup: { room: HostRoomState; evening?: EveningState }, skip = false) => {
      const restored: HostRoomState = {
        ...backup.room,
        // On TV refresh, players start disconnected until their line is open again
        players: backup.room.players.map((p) => ({ ...p, connected: !!p.isBot })),
        pendingTakeovers: [],
      };
      if (backup.evening) eveningHostRef.current.restore(backup.evening, skip);
      setBackupPrompt(null);
      roomRef.current = restored;
      setRoom(restored);
    },
    [],
  );

  // M2.4: Check localStorage backup on mount
  useEffect(() => {
    const backup = loadHostRoomBackup();
    // The page broke a moment ago and started over: no question, straight on.
    const how = wantedResume();
    if (backup?.room && how) {
      setShowSplash(false);
      goOnFrom(backup, how === 'skip');
      setNotice(
        how === 'skip'
          ? '🛠️ התקלה חזרה, אז ממשיכים בלי המשחק הזה. ההימורים הפתוחים חזרו.'
          : '🛠️ הייתה תקלה קטנה, וחזרנו לאותו מקום. ממשיכים!',
      );
    } else if (backup && backup.room) {
      setBackupPrompt({ room: backup.room, evening: backup.evening });
    } else {
      void allocateUniqueRoom();
    }
  }, [allocateUniqueRoom, goOnFrom]);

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

  // Broadcast only when public room properties meaningfully change (page 7 quota optimization)
  const publicDigest = useMemo(() => {
    if (!room) return '';
    return JSON.stringify(toPublicRoomState(room));
  }, [room]);

  useEffect(() => {
    if (channelReady) eveningHostRef.current.tellRoom();
  }, [publicDigest, channelReady]);
  // Every phone in the room has a private channel, and the TV hears it (lib/net/roads.ts).
  const phoneKeys = room?.players
    .filter((p) => !p.isBot)
    .map((p) => p.secret)
    .join();
  useEffect(() => {
    if (channelReady) eveningHostRef.current.syncPhones();
  }, [phoneKeys, channelReady]);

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

  /** Also to a player who was just taken out of the room, or whose line is down. */
  const sendToPlayerPrivate = useCallback(
    (secret: string, msg: SessionReplacedMessage | PlayerKickedMessage) => {
      eveningHostRef.current.tellOne(msg.playerId, msg);
      return eveningHostRef.current.sendToSecret(secret, msg);
    },
    [],
  );

  // Connect Host channels whenever room.code changes
  const activeCode = room?.code ?? '';
  useEffect(() => {
    if (!activeCode) return;

    let disposed = false;
    setChannelReady(false);
    const seats = seatsRef.current;
    seats.clear();

    let saidAt = 0;
    let seen: PresenceStateMap = {};
    const sayHere = () => {
      saidAt = Date.now();
      void trackPresence(publicCh, { role: 'host', joinedAt: Date.now() }, 'host');
    };
    const publicCh = joinChannel(getRoomPublicChannel(activeCode), {
      presenceKey: 'host',
      // The word that this TV is here can get lost (after a drop in a long evening): phones
      // that come back would take it for a closed room.
      onPresenceSync: (state) => {
        seen = state;
        if (disposed || getPresenceEntries(state).some((e) => e.role === 'host')) return;
        setTimeout(
          () => {
            if (disposed || getPresenceEntries(seen).some((e) => e.role === 'host')) return;
            debugLog('presence of this TV was missing: said again');
            sayHere();
          },
          Math.max(500, 5000 - (Date.now() - saidAt)),
        );
      },
      onStatus: (status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          setChannelReady(true);
          sayHere();
          eveningHostRef.current.tellRoom();
        }
      },
    });

    const actionsCh = joinChannel(getRoomActionsChannel(activeCode));

    const hearJoin = (msg: JoinRequestMessage) => {
      const current = roomRef.current;
      if (!current) return;

      const ask = () =>
        addOrReconnectPlayer(withSeats(current, seats), {
          name: msg.name,
          sessionId: msg.sessionId,
          handshakeId: msg.handshakeId,
          playerId: msg.playerId,
          token: msg.token,
          preferredColor: msg.color,
          preferredAvatar: msg.avatar,
          allowLateJoin: true,
        });
      let outcome = ask();
      // The name belongs to somebody who never got in (the same phone, most likely, opened anew).
      if (outcome.status === 'pending_approval' && seats.delete(outcome.request.playerId))
        outcome = ask();

      // Left with "יציאה מהחדר" in the middle of a game, and came back: nobody has to approve.
      if (outcome.status === 'pending_approval') {
        const { request, room: asked } = outcome;
        if (asked.players.find((p) => p.id === request.playerId)?.left) {
          const back = approveTakeoverRequest(asked, request.id);
          if (back.player)
            outcome = {
              status: 'accepted',
              room: back.room,
              player: back.player,
              reconnected: true,
            };
        }
      }

      debugLog(
        `JOIN ${msg.name} session=${msg.sessionId.slice(0, 6)} token=${msg.token ? 'yes' : 'no'} → ${outcome.status}${
          outcome.status === 'rejected' ? ` (${outcome.reason})` : ''
        }${outcome.status === 'accepted' && outcome.replacedSessionId ? ` replaces ${outcome.replacedSessionId.slice(0, 6)}` : ''}`,
      );
      if (outcome.status === 'accepted') {
        const { player } = outcome;
        const before = current.players.find((p) => p.id === player.id);
        if (!before)
          // Kept outside until the line is open (`letIn`).
          seats.set(player.id, { player, until: Date.now() + LINE_SEAT_SECONDS * 1000 });
        else {
          // Known, and back only when its line is (it may be the old one, still good).
          const next = withoutSeats(outcome.room, seats);
          next.players = next.players.map((p) =>
            p.id === player.id ? { ...p, connected: before.connected, left: undefined } : p,
          );
          roomRef.current = next;
          setRoom(next);
          if (eveningHostRef.current.lineAlive(player.id))
            eveningHostRef.current.resyncPlayer(player.id);
        }
        eveningHostRef.current.syncPhones();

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
          void sendToPlayerPrivate(outcome.player.secret, {
            v: PROTOCOL_VERSION,
            type: 'SESSION_REPLACED',
            playerId: outcome.player.id,
            newSessionId: msg.sessionId,
            oldSessionId: outcome.replacedSessionId,
          });
        }
      } else if (outcome.status === 'pending_approval') {
        setRoom(withoutSeats(outcome.room, seats));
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
    };

    // A player changes avatar/color from the phone (live, any phase).
    const hearProfile = (msg: ProfileUpdateMessage) => {
      const current = roomRef.current;
      const player = current?.players.find((p) => p.id === msg.playerId);
      if (!current || !player || player.secret !== msg.token) return;
      const full = withSeats(current, seats);
      const owner = msg.color ? colorOwner(full, msg.playerId, msg.color) : null;
      if (owner) {
        // Stage 4.5: the first to pick a color keeps it; the other phone is told.
        eveningHostRef.current.tellOne(player.id, {
          v: PROTOCOL_VERSION,
          type: 'PROFILE_REJECTED',
          playerId: player.id,
          message: `הצבע הזה של ${owner.name}, בחר/י צבע אחר`,
        });
      }
      const changed = updatePlayerProfile(full, msg.playerId, {
        avatar: msg.avatar,
        color: msg.color,
      });
      if (changed === full) return;
      const next = withoutSeats(changed, seats);
      roomRef.current = next;
      setRoom(next);
    };

    // Stage 2: bets, game choice and wheel pulls from phones
    const receive = (msg: ActionChannelMessage) => {
      // A phone that acts is awake (stage 6.5): count it as seen right now.
      const pid = (msg as { playerId?: string }).playerId;
      const known = pid ? roomRef.current?.players.find((p) => p.id === pid) : undefined;
      if (pid && known && (!known.connected || Date.now() - known.lastSeenAt > 3000)) {
        asleepRef.current.delete(pid);
        const next = setPlayerConnection(roomRef.current!, pid, true);
        const away = !known.connected;
        roomRef.current = next;
        setRoom(next);
        // Nothing was sent to it while it slept.
        if (away) eveningHostRef.current.resyncPlayer(pid);
      }
      eveningHostRef.current.handleAction(msg);
    };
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
            asleepRef.current.add(id);
            return setPlayerConnection(prev, id, false);
          });
        }, SLEEP_AWAY_SECONDS * 1000);
        return;
      }
      if (msg.playerId) {
        if (msg.seen) eveningHostRef.current.checkSeen(msg.playerId, msg.seen);
        const was = roomRef.current?.players.find((p) => p.id === msg.playerId);
        if (was && !was.connected) eveningHostRef.current.resyncPlayer(was.id);
        asleepRef.current.delete(msg.playerId);
        setRoom((prev) => (prev ? setPlayerConnection(prev, msg.playerId!, true) : prev));
      }
    };
    /** "יציאה מהחדר" on the phone. */
    const hearLeave = (msg: LeaveRoomMessage) => {
      const current = roomRef.current;
      const seat = seats.get(msg.playerId);
      if (seat?.player.secret === msg.token) seats.delete(msg.playerId);
      const player = current?.players.find((p) => p.id === msg.playerId);
      if (!current || !player || player.secret !== msg.token || player.left) return;
      debugLog(`left the room: ${player.name}`);
      setNotice(`🚪 ${player.name} יצא/ה מהחדר`);
      if (takeOut(player.id)) return;
      // Its line lives for another moment: not back because of that.
      asleepRef.current.add(player.id);
      eveningHostRef.current.bench(player.id);
      const next = markLeft(roomRef.current ?? current, player.id, true);
      roomRef.current = next;
      setRoom(next);
    };
    /** What was still on its way from a phone that left does not bring it back. */
    const hasLeft = (msg: ActionChannelMessage) =>
      'playerId' in msg && !!roomRef.current?.players.find((p) => p.id === msg.playerId)?.left;
    /** Whatever a phone says. All but asking to come in and opening the line is on the line. */
    const hear = (msg: ActionChannelMessage, road: 'line' | 'private' | 'room') => {
      if (disposed || !isValidProtocolMessage(msg)) return;
      if (msg.type === 'JOIN_REQUEST') hearJoin(msg);
      else if (msg.type === 'LEAVE_ROOM') hearLeave(msg);
      else if (road !== 'line') {
        if (msg.type === 'RTC_OFFER') eveningHostRef.current.handleAction(msg, 'server');
      } else if (hasLeft(msg)) return;
      else if (msg.type === 'PROFILE_UPDATE') hearProfile(msg);
      else if (msg.type === 'PING') hearPing(msg);
      else receive(msg);
    };
    eveningHostRef.current.onTapRef.current = (msg) => hear(msg, 'line');
    eveningHostRef.current.onPrivateRef.current = (msg) => hear(msg, 'private');
    onMessage<ActionChannelMessage>(actionsCh, 'JOIN_REQUEST', (msg) => {
      if (msg?.type === 'JOIN_REQUEST') hear(msg, 'room');
    });

    /** A phone's line is open: a newcomer comes in, and one that was gone is back. */
    const letIn = (id: string) => {
      const current = roomRef.current;
      if (disposed || !current) return;
      const seat = seats.get(id);
      const known = current.players.find((p) => p.id === id);
      asleepRef.current.delete(id);
      lineAt.set(id, Date.now());
      let next = current;
      if (seat && !known) {
        seats.delete(id);
        next = takeSeat(current, seat, Date.now());
        eveningHostRef.current.queueJoin(id);
        soundManager.play('join');
      } else if (known) next = markLeft(setPlayerConnection(current, id, true), id, false);
      else return;
      debugLog(`line open: ${(known ?? seat!.player).name}`);
      roomRef.current = next;
      setRoom(next);
      eveningHostRef.current.resyncPlayer(id);
    };
    eveningHostRef.current.onLineRef.current = letIn;

    // Here is whoever has a living line. (The phone's own word that it goes to sleep is quicker.)
    const lineAt = new Map<string, number>();
    const startedAt = Date.now();
    const lineTimer = setInterval(() => {
      const now = Date.now();
      const current = roomRef.current;
      if (!current) return;
      let next = current;
      for (const p of current.players) {
        if (p.isBot) continue;
        const up = eveningHostRef.current.lineAlive(p.id);
        if (up) lineAt.set(p.id, now);
        if (up && !p.connected && !asleepRef.current.has(p.id)) {
          next = setPlayerConnection(next, p.id, true);
          eveningHostRef.current.resyncPlayer(p.id);
        } else if (
          !up &&
          p.connected &&
          now - (lineAt.get(p.id) ?? startedAt) > LINE_LOST_SECONDS * 1000
        ) {
          debugLog(`no line for ${LINE_LOST_SECONDS}s → gone: ${p.name}`);
          next = setPlayerConnection(next, p.id, false);
        }
      }
      if (next !== current) {
        roomRef.current = next;
        setRoom(next);
      }
      for (const [id, seat] of seats) {
        if (seat.until > now) continue;
        seats.delete(id);
        debugLog(`no line, not let in: ${seat.player.name}`);
        eveningHostRef.current.syncPhones();
        setNotice(
          `📶 ${seat.player.name} לא הצליח/ה להתחבר. הטלפון צריך להיות על אותו ווייפיי כמו המסך הזה`,
        );
      }
    }, 500);

    // `?debug=1`: what this TV costs on the server.
    let last = 0;
    const billTimer = setInterval(() => {
      const all = traffic.sent + traffic.heard;
      debugLog(`server: ${all - last} messages in the last minute, ${all} in all`);
      last = all;
    }, 60_000);

    return () => {
      disposed = true;
      clearInterval(billTimer);
      clearInterval(lineTimer);
      void publicCh.unsubscribe();
      void actionsCh.unsubscribe();
    };
  }, [activeCode, sendToHandshake, sendToPlayerPrivate, removeBotNow, addBotNow, takeOut]);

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
    if (!next) soundManager.play('click');
  };
  useTvKeys({
    mute: toggleMute,
    full: () => void toggleFullscreen(),
    help: () => setSettings(true),
  });

  const handleRemovePlayer = (playerId: string) => {
    if (!room) return;
    if (room.players.find((p) => p.id === playerId)?.isBot) {
      removeBotNow(playerId);
      return;
    }
    soundManager.play('click');
    const target = room.players.find((p) => p.id === playerId);
    if (!takeOut(playerId)) return;
    if (target) {
      void sendToPlayerPrivate(target.secret, {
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
      roomRef.current = result.room;
      void sendToHandshake(result.room.code, result.request.handshakeId, 'JOIN_ACCEPTED', {
        v: PROTOCOL_VERSION,
        type: 'JOIN_ACCEPTED',
        playerId: result.player.id,
        secret: result.player.secret,
        sessionId: result.request.sessionId,
        state: toPublicRoomState(result.room),
      });
      if (result.replacedSessionId) {
        void sendToPlayerPrivate(result.player.secret, {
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
    goOnFrom(backupPrompt);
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
  const realtimeReady = channelReady && online;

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
          {eveningHost.canRemovePlayer() || evening.phase === 'lobby' ? (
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
      <Extra name="world">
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
      </Extra>
      {/* Only the lobby: a game (and its own 3D) needs the whole GPU, so it is destroyed. */}
      {evening.phase === 'lobby' && (
        <Extra name="pixi">
          <PixiBackdrop lowQuality={lowQuality} onQualityDrop={() => setLowQuality(true)} />
        </Extra>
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

      <main
        className={styles.page}
        data-safe={safeFrame ? 'wide' : undefined}
        data-evening={eveningActive ? '' : undefined}
        data-playing={
          ['betting', 'buyin', 'reveal', 'playing'].includes(evening.phase) ? '' : undefined
        }
      >
        <header className={styles.topBar} data-full={evening.full ? '' : undefined}>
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
              {!realtimeReady
                ? online
                  ? 'מתחבר...'
                  : 'במחשב הזה בלבד'
                : room && eveningActive
                  ? null
                  : 'החדר חי'}
              {room && eveningActive && (
                <span data-testid="tv-room-code-small">
                  חדר <strong>{room.code}</strong>
                </span>
              )}
            </span>
            <TvClock />
            <span className={styles.place} ref={setGamePlace} />
            {lowQuality && <span className={styles.statusPill}>איכות חסכונית</span>}
          </div>
          {eveningActive && <div className={styles.signPlace} ref={setSignPlace} />}

          <div className={styles.controls}>
            <span className={styles.place} ref={setButtonsPlace} />
            <BarButton
              icon={muted ? '🔇' : '🔊'}
              label={muted ? 'מושתק' : 'צליל'}
              onClick={toggleMute}
            />
            <BarButton icon="⚙️" label="הגדרות" onClick={() => setSettings(true)} />
            <BarButton
              icon="⛶"
              label={isFullscreen ? 'חלון' : 'מסך מלא'}
              full={isFullscreen ? 'יציאה ממסך מלא' : 'מסך מלא'}
              onClick={toggleFullscreen}
              className={!isFullscreen && !eveningActive ? styles.askFullscreen : undefined}
            />
            {/* Stage 10: "חדר חדש" is gone (it was never used); the end of the evening
                sits in its place, in red. */}
            {eveningActive && (
              <BarButton
                variant="danger"
                icon={evening.phase === 'finished' ? '🔄' : '🏁'}
                label={evening.phase === 'finished' ? 'מאפס' : 'סיום ערב'}
                full={evening.phase === 'finished' ? 'להתחיל מאפס' : 'סיום ערב'}
                onClick={() => {
                  setAskEnd(true);
                }}
              />
            )}
          </div>
        </header>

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

                  <div
                    className={styles.playersGrid}
                    data-many={room.players.length > 6 ? '' : undefined}
                  >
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

                  <Extra name="games strip">
                    <GamesStrip players={room.players} />
                  </Extra>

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

                  <Extra name="tips">
                    <TipsTicker count={room.players.length} />
                  </Extra>
                </Card>
              ) : (
                <TvBarContext.Provider value={bar}>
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
                </TvBarContext.Provider>
              )}
            </div>
          </FitBox>
        )}
      </main>

      <Extra name="toasts">
        {room && !eveningActive && !backupPrompt && <WelcomeToast players={room.players} />}
        {room && !backupPrompt && (
          <RoomNotes key={room.code} players={room.players} arrivals={eveningActive} />
        )}
      </Extra>

      {backupPrompt && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <Card glow="cyan" className={styles.modalCard}>
            <h2 className={styles.modalTitle}>נמצא ערב קודם, להמשיך?</h2>
            <div className={styles.backupFaces}>
              {backupPrompt.room.players.map((p) => (
                <span key={p.id} title={p.name}>
                  <Avatar value={p.avatar} color={p.color} />
                </span>
              ))}
            </div>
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
            <span className={styles.profileTitle} style={{ color: inkOf(profile.color) }}>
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
          {(!eveningActive || eveningHost.canRemovePlayer()) && (
            <>
              {eveningActive && askRemove && (
                <p className={styles.modalText}>
                  להסיר את {profile.name}? הצ׳יפים שלו/ה יימחקו. אפשר לחזור לחדר, ואז מתחילים מחדש.
                </p>
              )}
              <Button
                variant="danger"
                size="lg"
                onClick={() => {
                  if (eveningActive && !askRemove) return setAskRemove(true);
                  setProfileId(null);
                  handleRemovePlayer(profile.id);
                }}
              >
                {eveningActive && askRemove ? 'כן, להסיר' : '🚪 להסיר מהחדר'}
              </Button>
            </>
          )}
        </TvDialog>
      )}
      {settings && (
        <TvSettings
          muted={muted}
          wide={safeFrame}
          onMute={toggleMute}
          onWide={toggleSafeFrame}
          onClose={() => setSettings(false)}
        />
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
              {(() => {
                const p = room?.players.find((x) => x.name === firstPendingTakeover.playerName);
                return p ? <Avatar value={p.avatar} color={p.color} /> : null;
              })()}{' '}
              מישהו נכנס בשם {firstPendingTakeover.playerName}. מכירים?
            </h2>
            <p className={styles.modalText}>
              השם הזה כבר בחדר, והבקשה הגיעה מטלפון חדש. אישור מעביר לשם את המקום והצ׳יפים.
            </p>
            <div className={styles.modalActions}>
              <Button
                variant="success"
                size="lg"
                onClick={() => handleApproveTakeover(firstPendingTakeover.id)}
              >
                כן, אותו שחקן/ית
              </Button>
              <Button
                variant="danger"
                size="lg"
                onClick={() => handleRejectTakeover(firstPendingTakeover.id)}
              >
                לא, לבחור שם אחר
              </Button>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
