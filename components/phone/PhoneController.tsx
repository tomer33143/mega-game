'use client';

import { debugLog } from '@/lib/debug/log';
import { PHONE_HEARTBEAT_SECONDS } from '@/lib/economy/config';
import { DebugLog } from '@/components/ui/DebugLog';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Avatar } from '@/components/avatar';
import { useWorldPicture } from '@/components/world/WorldBackdrop';
import { worldOfEvening } from '@/components/world/worlds';
import { Logo3D, LogoMark } from '@/components/brand/Logo';
import { Button, Card, FitBox, Input } from '@/components/ui';
import {
  characterToAvatar,
  PLAYER_PALETTE,
  isValidAvatar,
  isValidPlayerColor,
  randomCharacter,
} from '@/lib/avatar';
import {
  createRandomToken,
  MAX_NAME_LENGTH,
  normalizeRoomCodeInput,
  PLAYER_AVATARS,
  PLAYER_COLORS,
  ROOM_CODE_LENGTH,
  validatePlayerName,
} from '@/lib/host';
import {
  ActionChannelMessage,
  BetAckMessage,
  GamePrivateMessage,
  getHandshakeChannel,
  getPlayerPrivateChannel,
  getRoomActionsChannel,
  getRoomPublicChannel,
  isValidProtocolMessage,
  JoinRequestMessage,
  PrivateChannelMessage,
  PROTOCOL_VERSION,
  PingMessage,
  PublicChannelMessage,
  PublicEveningState,
  PublicPlayer,
  PrivateMiniState,
  PublicMiniState,
  PublicSketchState,
  RoomPhase,
  RtcAnswerMessage,
  WalletStateMessage,
  EveningStateMessage,
} from '@/lib/protocol';
import { GAME_CATALOG, isRealtimeGame } from '@/lib/evening/games';
import { MiniController } from '@/components/minigames/MiniController';
import { hostClock } from '@/lib/net/hostClock';
import { line } from '@/lib/net/line';
import {
  NewestOnly,
  Outbox,
  ROOM_FROM_TRY,
  type OutboxResult,
  type PushOptions,
} from '@/lib/net/outbox';
import type { PhoneLink } from '@/lib/minigames/net/rtc';
import { usePhoneLink } from '@/components/minigames/usePhoneLink';
import {
  getPresenceEntries,
  isSupabaseConfigured,
  joinChannel,
  onMessage,
  RealtimeChannelHandle,
  resetSocket,
  send,
  trackPresence,
} from '@/lib/realtime';
import { soundManager, triggerSuccessHaptic } from '@/lib/sound';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from '@/lib/storage';
import { useWakeLock } from '@/lib/wakeLock';
import { initPhoneFx } from '@/lib/device/phoneFx';
import { AvatarStudio } from './AvatarStudio';
import { CodeInputBoxes } from './CodeInputBoxes';
import { PhoneSheet } from './PhoneSheet';
import type { FullAction } from '@/lib/evening/full';
import { EveningPanel } from './EveningPanel';
import { ReactionButton } from './ReactionButton';
import { WeakNet } from './WeakNet';
import { RemoteControl } from './RemoteControl';
import styles from './PhoneController.module.css';

type PhoneStep =
  | 'code'
  | 'name'
  | 'connecting'
  // This phone was in the room before: back in by itself, however long it takes.
  | 'returning'
  | 'pending_approval'
  | 'joined'
  | 'replaced';

/** The look and name the player picked last time, so the next evening starts with it. */
const LOOK_KEY = 'mega_game_player_look_v1';
interface SavedLook {
  name: string;
  avatar: string;
  color: string;
}
function loadLook(): SavedLook | null {
  try {
    const raw = window.localStorage.getItem(LOOK_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedLook>;
    if (!isValidAvatar(v.avatar) || !isValidPlayerColor(v.color)) return null;
    return { name: typeof v.name === 'string' ? v.name : '', avatar: v.avatar, color: v.color };
  } catch {
    return null;
  }
}
function saveLook(look: SavedLook) {
  try {
    window.localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {
    // Ignore (private mode)
  }
}

type TvMessage = PublicChannelMessage | PrivateChannelMessage;
/** What the TV says to the whole room, and what it says to one phone. */
const ROOM_EVENTS = [
  'PLAYER_LIST',
  'HOST_STATE',
  'EVENING_STATE',
  'CLOCK_PONG',
  'PING',
  'PONG',
] as const;
const TV_EVENTS = [
  ...ROOM_EVENTS,
  'WALLET_STATE',
  'GAME_PRIVATE',
  'ACTION_ACK',
  'BET_ACK',
  'RTC_ANSWER',
  'PROFILE_REJECTED',
  'SESSION_REPLACED',
  'PLAYER_KICKED',
] as const;

/** A tap that never reached the TV, or came when it no longer counted: said out loud. */
const TAP_LOST = 'הלחיצה לא הגיעה לטלוויזיה, נסו שוב';

/** Asking to come in: again and again until the TV answers, slower after the first few. */
const JOIN_AGAIN_MS = 1500;
const JOIN_AGAIN_SLOW_MS = 4000;
/** After this many a phone forgotten in a closed room asks only once in a while. */
const JOIN_REST_AFTER = 40;
const JOIN_AGAIN_REST_MS = 15_000;
/**
 * With channels that did not even open by then, they are opened anew; each try waits a little
 * longer than the last, so a very slow network gets its chance too.
 */
const REOPEN_AFTER_MS = 4000;
const REOPEN_STEP_MS = 1000;
const REOPEN_MAX_MS = 7000;
/** The direct line died or a tap got no answer: the TV has this long to say anything at all. */
const PROBE_MS = 3500;
/** Joined, on screen, and not a word from the TV for this long: the channels are dead. */
const SILENT_TV_MS = 22_000;
/** A leave that is not answered by then went into a dead socket. */
const LEAVE_WAIT_MS = 700;
/** The TV is heard of only as "not answering" after this. */
const TV_QUIET_MS = 6000;

/** The line to the TV that stays open all evening (no picture of its own). */
function TalkLine({
  onRtcOffer,
  rtcAnswer,
  onMessage: hear,
  onLost,
  lineRef,
}: {
  onRtcOffer: (linkId: string, sdp: string) => void;
  rtcAnswer: RtcAnswerMessage | null;
  onMessage: (m: unknown[]) => void;
  onLost: () => void;
  lineRef: React.MutableRefObject<React.MutableRefObject<PhoneLink | null> | null>;
}) {
  const { linkRef, open } = usePhoneLink({
    onRtcOffer,
    rtcAnswer,
    onHint: hear,
    reliable: true,
    keep: true,
  });
  useEffect(() => {
    lineRef.current = linkRef;
    return () => {
      lineRef.current = null;
    };
  }, [lineRef, linkRef]);
  const was = useRef(false);
  const lostRef = useRef(onLost);
  lostRef.current = onLost;
  useEffect(() => {
    if (was.current && !open) lostRef.current();
    was.current = open;
  }, [open]);
  return null;
}

interface PhoneControllerProps {
  initialCode?: string;
}

export function PhoneController({ initialCode }: PhoneControllerProps) {
  const normalizedInitial = initialCode ? normalizeRoomCodeInput(initialCode) : '';

  const [step, setStep] = useState<PhoneStep>(
    normalizedInitial.length === ROOM_CODE_LENGTH ? 'name' : 'code',
  );
  const [code, setCode] = useState<string>(normalizedInitial);
  const [name, setName] = useState<string>('');
  const [selectedAvatar, setSelectedAvatar] = useState<string>(PLAYER_AVATARS[0]);
  const [selectedColor, setSelectedColor] = useState<string>(PLAYER_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  /** Stage 4.5: the host refused the color (someone else has it). */
  const [lookError, setLookError] = useState<string | null>(null);
  const [hostConnected, setHostConnected] = useState<boolean>(true);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [phase, setPhase] = useState<RoomPhase>('lobby');
  const [me, setMe] = useState<PublicPlayer | null>(null);
  const [rosterCount, setRosterCount] = useState<number>(0);
  const [roster, setRoster] = useState<PublicPlayer[]>([]);
  // Stage 2: evening economy
  const [evening, setEvening] = useState<{
    state: PublicEveningState;
    deadline: number | null;
  } | null>(null);
  const [wallet, setWallet] = useState<WalletStateMessage | null>(null);
  const [lastAck, setLastAck] = useState<BetAckMessage | null>(null);
  const [gamePrivate, setGamePrivate] = useState<GamePrivateMessage | null>(null);
  /** Stage 11: the TV's answer to this phone's joystick link. */
  const [rtcAnswer, setRtcAnswer] = useState<RtcAnswerMessage | null>(null);
  const [editingLook, setEditingLook] = useState(false);
  /** Set when joining from the name screen: the look editor opens once we are in. */
  const openLookOnJoinRef = useRef(false);
  useEffect(() => {
    if (step !== 'joined' || !me || !openLookOnJoinRef.current) return;
    openLookOnJoinRef.current = false;
    // Joined in the middle of an evening: no pop-up over the game.
    if (evening && evening.state.phase !== 'lobby') return;
    setSelectedAvatar(me.avatar);
    setSelectedColor(me.color);
    setEditingLook(true);
  }, [step, me]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (lookError && me) setSelectedColor(me.color);
  }, [lookError, me]);

  /** What is wrong with the way to the TV, for the "coming back" screen and the small sign. */
  const [net, setNet] = useState<'ok' | 'offline' | 'slow' | 'no-tv'>('ok');
  const [oops, setOops] = useState<{ n: number; text: string } | null>(null);
  useEffect(() => {
    if (!oops) return;
    const t = setTimeout(() => setOops(null), 2600);
    return () => clearTimeout(t);
  }, [oops]);

  // --- every tap arrives (lib/net/outbox.ts) ----------------------------------------------
  const lineRef = useRef<React.MutableRefObject<PhoneLink | null> | null>(null);
  const newestRef = useRef(new NewestOnly());
  const outboxRef = useRef<Outbox | null>(null);
  /** Taps that went on the room channel already (its answer takes longer than a repeat). */
  const inRoomRef = useRef(new WeakSet<object>());
  if (!outboxRef.current)
    outboxRef.current = new Outbox((msg, attempt) => {
      const link = lineRef.current?.current;
      if (link?.alive()) {
        // With all that still waits for an answer, oldest first: whichever packet arrives, the
        // TV has every tap in the order it was made. (Offers are long and in no hurry.)
        const waiting = outboxRef.current!.waiting().filter((m) => m.type !== 'RTC_OFFER');
        link.sendQuick(JSON.stringify(['A', waiting]));
        // Once on the sure channel is enough: it repeats by itself.
        const sure = attempt === 0 && link.send(JSON.stringify(['a', msg]));
        if (sure || (attempt > 0 && attempt < ROOM_FROM_TRY)) return;
      } else if (attempt > 0 && attempt <= ROOM_FROM_TRY && inRoomRef.current.has(msg)) return;
      const ch = actionsChRef.current;
      if (!ch) return;
      inRoomRef.current.add(msg);
      void send(ch, String(msg.type), msg);
    });
  useEffect(() => {
    line.alive = () => lineRef.current?.current?.alive() ?? false;
    return () => {
      line.alive = () => false;
      outboxRef.current?.clear();
    };
  }, []);

  const sessionIdRef = useRef<string>(createRandomToken(16));
  const publicChRef = useRef<RealtimeChannelHandle | null>(null);
  const actionsChRef = useRef<RealtimeChannelHandle | null>(null);
  const privateChRef = useRef<RealtimeChannelHandle | null>(null);
  const handshakeChRef = useRef<RealtimeChannelHandle | null>(null);
  const joinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Stage 4.5: one connection per phone. A newer connect makes an older one stale. */
  const connectGenRef = useRef(0);
  const stepRef = useRef<PhoneStep>(step);
  /** When the TV was last heard on the room channels, and whether they are open. */
  const heardAtRef = useRef(0);
  const readyRef = useRef(false);
  const tryingSinceRef = useRef(0);
  const connectAtRef = useRef(0);
  /** Tries in a row whose channels did not open, and since when the TV is suspected gone. */
  const reopensRef = useRef(0);
  const suspectRef = useRef(0);
  const reopenAfter = () =>
    Math.min(REOPEN_AFTER_MS + reopensRef.current * REOPEN_STEP_MS, REOPEN_MAX_MS);
  const activeCredsRef = useRef<{
    code: string;
    name: string;
    playerId: string;
    secret: string;
  } | null>(null);

  useWakeLock(step === 'joined' || step === 'returning' || step === 'pending_approval');

  // M7: light effects on weak phones.
  useEffect(() => initPhoneFx(), []);

  // A fresh phone starts with a random built character and color; a known one with its last look.
  useEffect(() => {
    const look = loadLook();
    if (look) {
      setSelectedAvatar(look.avatar);
      setSelectedColor(look.color);
      setName((n) => n || look.name);
    } else {
      setSelectedAvatar(characterToAvatar(randomCharacter()));
      setSelectedColor(PLAYER_PALETTE[Math.floor(Math.random() * PLAYER_PALETTE.length)].color);
    }
  }, []);

  // The whole page never scrolls on the phone.
  useEffect(() => {
    document.documentElement.classList.add('phone-screen');
    return () => document.documentElement.classList.remove('phone-screen');
  }, []);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const cleanupChannels = useCallback(async () => {
    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    readyRef.current = false;
    // (Once in, the way to ask is the private channel itself.)
    const handles = [
      ...new Set([
        publicChRef.current,
        actionsChRef.current,
        privateChRef.current,
        handshakeChRef.current,
      ]),
    ];
    publicChRef.current = null;
    actionsChRef.current = null;
    privateChRef.current = null;
    handshakeChRef.current = null;
    if (!handles.some(Boolean)) return;
    const left = await Promise.race([
      Promise.all(handles.map((h) => h?.unsubscribe().catch(() => {}))).then(() => true),
      new Promise<boolean>((r) => setTimeout(() => r(false), LEAVE_WAIT_MS)),
    ]);
    if (!left) {
      debugLog('leave not answered: new socket');
      resetSocket();
    }
  }, []);

  useEffect(() => {
    return () => {
      void cleanupChannels();
    };
  }, [cleanupChannels]);

  /** A state from the TV, whichever road it came on; only the newest counts. */
  const takeState = (
    msg: EveningStateMessage | WalletStateMessage | GamePrivateMessage,
    forId: string | null,
  ) => {
    if ('playerId' in msg && msg.playerId !== forId) return;
    heardAtRef.current = Date.now();
    if (!newestRef.current.take(msg.type, msg.at)) return;
    if (msg.type === 'WALLET_STATE') setWallet(msg);
    else if (msg.type === 'GAME_PRIVATE') setGamePrivate(msg);
    else {
      // Convert the host's "time left" to a local deadline (devices' clocks differ).
      const deadline = msg.state.remainingMs === null ? null : Date.now() + msg.state.remainingMs;
      setEvening({ state: msg.state, deadline });
    }
  };
  const hearLine = (m: unknown[]) => {
    if (m[0] === 'k') {
      outboxRef.current?.ack(String(m[1]), { ok: m[2] === 1, code: m[3] as string | undefined });
      return;
    }
    if (m[0] !== 's') {
      line.hint?.(m);
      return;
    }
    if (isValidProtocolMessage(m[1])) hearTv(m[1] as TvMessage);
  };

  /** Whatever the TV says to this phone: on the direct line, or on a channel. */
  const hearTv = (msg: TvMessage) => {
    const id = activeCredsRef.current?.playerId ?? null;
    heardAtRef.current = Date.now();
    switch (msg.type) {
      case 'EVENING_STATE':
      case 'WALLET_STATE':
      case 'GAME_PRIVATE':
        takeState(msg, id);
        break;
      case 'PLAYER_LIST': {
        if (!newestRef.current.take(msg.type, msg.at)) return;
        setRosterCount(msg.players.length);
        setRoster(msg.players);
        const found = msg.players.find((p) => p.id === id);
        if (found) setMe(found);
        break;
      }
      case 'HOST_STATE':
        if (!newestRef.current.take(msg.type, msg.at)) return;
        setPhase(msg.phase);
        setHostConnected(true);
        break;
      case 'CLOCK_PONG':
        // Stage 18: the TV's time, for a game that is decided by hundredths of a second.
        for (const a of msg.list)
          if (a.id === id)
            hostClock.answer({ sent: a.t, got: Date.now(), heard: a.heard, answered: msg.at });
        break;
      case 'ACTION_ACK':
        outboxRef.current?.ack(msg.n, { ok: msg.ok, code: msg.code });
        break;
      case 'RTC_ANSWER':
        setRtcAnswer(msg);
        break;
      case 'BET_ACK':
        setLastAck(msg);
        if (!msg.ok) soundManager.play('error');
        break;
      case 'PROFILE_REJECTED':
        soundManager.play('error');
        setLookError(msg.message);
        break;
      case 'SESSION_REPLACED': {
        debugLog(
          `SESSION_REPLACED old=${msg.oldSessionId?.slice(0, 6) ?? '?'} new=${msg.newSessionId.slice(0, 6)}`,
        );
        // Only the phone whose session was replaced leaves, never the new one.
        const mine = msg.oldSessionId ? msg.oldSessionId === sessionIdRef.current : true;
        if (!mine || msg.newSessionId === sessionIdRef.current) return;
        activeCredsRef.current = null;
        clearPlayerSession();
        setError('התחברת לחדר ממכשיר או לשונית אחרת');
        setStep('replaced');
        void cleanupChannels();
        break;
      }
      case 'PLAYER_KICKED':
        activeCredsRef.current = null;
        clearPlayerSession();
        setMe(null);
        setError(msg.reason ?? 'הוסרת מהחדר על ידי המארח');
        setStep('code');
        void cleanupChannels();
        break;
      default:
        // PING and PONG: "I am here" is all they say.
        break;
    }
  };
  const hearTvRef = useRef(hearTv);
  hearTvRef.current = hearTv;

  const connectAndJoin = useCallback(
    async (params: {
      roomCode: string;
      playerName: string;
      playerId?: string;
      token?: string;
      avatar?: string;
      color?: string;
      isReconnect?: boolean;
    }) => {
      const targetCode = normalizeRoomCodeInput(params.roomCode);
      if (targetCode.length !== ROOM_CODE_LENGTH) {
        setError('יש להזין קוד חדר בן 6 תווים');
        setStep('code');
        return;
      }

      const nameCheck = validatePlayerName(params.playerName);
      if (!nameCheck.valid) {
        setError(nameCheck.error ?? 'שם לא תקין');
        setStep('name');
        return;
      }

      const gen = ++connectGenRef.current;
      connectAtRef.current = Date.now();
      hostClock.reset();
      await cleanupChannels();
      if (gen !== connectGenRef.current) return; // a newer connect started meanwhile
      debugLog(
        `connect #${gen} ${targetCode} session=${sessionIdRef.current.slice(0, 6)} token=${params.token ? 'yes' : 'no'}${params.isReconnect ? ' (reconnect)' : ''}`,
      );
      setError(null);
      if (!params.isReconnect) {
        setEvening(null); // nothing of a room played before
        setStep('connecting');
      }

      const sessionId = sessionIdRef.current;
      const handshakeId = createRandomToken(18);
      let hostSeenInPresence = false;
      let settled = false;
      const startedAt = Date.now();
      // The three channels a join needs: the room, the way to ask, and the way to be answered.
      const opened = new Set<string>();
      const openedNow = (what: string, on: boolean) => {
        if (gen !== connectGenRef.current) return;
        if (on) opened.add(what);
        else opened.delete(what);
        const was = readyRef.current;
        readyRef.current = opened.size === 3;
        if (readyRef.current) reopensRef.current = 0;
        if (!was && readyRef.current) sendJoin();
      };

      const subscribePrivateChannel = (playerId: string, secret: string) => {
        const old = privateChRef.current;
        const privCh = joinChannel(getPlayerPrivateChannel(targetCode, secret), {
          onStatus: (s) => {
            if (privateChRef.current === privCh) openedNow('ask', s === 'SUBSCRIBED');
          },
        });
        privateChRef.current = privCh;
        void old?.unsubscribe();
        // From here on this phone asks on its own channel. On the one everybody comes in by, it
        // would hear every other phone's messages, and each of them counts.
        const wayIn = actionsChRef.current;
        actionsChRef.current = privCh;
        if (wayIn && wayIn !== old) void wayIn.unsubscribe();
        for (const event of TV_EVENTS)
          onMessage<TvMessage>(privCh, event, (msg) => {
            if (gen !== connectGenRef.current) return;
            if (isValidProtocolMessage(msg) && msg.type === event) hearTvRef.current(msg);
          });

        if (publicChRef.current) {
          void trackPresence(
            publicChRef.current,
            {
              role: 'player',
              playerId,
              name: nameCheck.sanitized,
              sessionId,
              joinedAt: Date.now(),
            },
            `player:${playerId}`,
          );
        }
      };

      const pubCh = joinChannel(getRoomPublicChannel(targetCode), {
        presenceKey: params.playerId ? `player:${params.playerId}` : `guest:${sessionId}`,
        onStatus: (status) => {
          if (gen !== connectGenRef.current) return;
          setSocketConnected(status === 'SUBSCRIBED');
          openedNow('room', status === 'SUBSCRIBED');
          // The socket came back by itself: the TV sees this phone again.
          const creds = activeCredsRef.current;
          if (status === 'SUBSCRIBED' && settled && creds)
            void trackPresence(
              pubCh,
              {
                role: 'player',
                playerId: creds.playerId,
                name: creds.name,
                sessionId,
                joinedAt: Date.now(),
              },
              `player:${creds.playerId}`,
            );
        },
        onPresenceSync: (state) => {
          const entries = getPresenceEntries(state);
          const hasHost = entries.some((e) => e.role === 'host');
          if (hasHost) {
            const wasDisconnected = !hostSeenInPresence;
            hostSeenInPresence = true;
            setHostConnected(true);
            // M4.4: When TV host returns after disconnect, resend JOIN_REQUEST automatically
            if (wasDisconnected && activeCredsRef.current && actionsChRef.current) {
              const creds = activeCredsRef.current;
              const rejoinMsg: JoinRequestMessage = {
                v: PROTOCOL_VERSION,
                type: 'JOIN_REQUEST',
                name: creds.name,
                sessionId: sessionIdRef.current,
                handshakeId,
                playerId: creds.playerId,
                token: creds.secret,
              };
              void send(actionsChRef.current, 'JOIN_REQUEST', rejoinMsg);
            }
          } else {
            hostSeenInPresence = false;
            // With the internet down the TV may still be heard on the direct line.
            if (stepRef.current === 'joined' && !line.alive()) setHostConnected(false);
          }
        },
      });
      publicChRef.current = pubCh;

      for (const event of ROOM_EVENTS)
        onMessage<PublicChannelMessage>(pubCh, event, (msg) => {
          if (gen !== connectGenRef.current) return;
          if (isValidProtocolMessage(msg) && msg.type === event) hearTvRef.current(msg);
        });

      const actionsCh = joinChannel(getRoomActionsChannel(targetCode), {
        onStatus: (s) => {
          if (actionsChRef.current === actionsCh) openedNow('ask', s === 'SUBSCRIBED');
        },
      });
      actionsChRef.current = actionsCh;

      const handshakeCh = joinChannel(getHandshakeChannel(targetCode, handshakeId), {
        onStatus: (s) => openedNow('answer', s === 'SUBSCRIBED'),
      });
      handshakeChRef.current = handshakeCh;

      onMessage<PrivateChannelMessage>(handshakeCh, 'JOIN_ACCEPTED', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'JOIN_ACCEPTED') return;
        if (msg.sessionId !== sessionId) return;
        // The same answer twice (a request that was repeated): already listening.
        const again =
          settled &&
          !!privateChRef.current &&
          activeCredsRef.current?.playerId === msg.playerId &&
          activeCredsRef.current.secret === msg.secret;
        settled = true;
        heardAtRef.current = Date.now();
        newestRef.current.reset();
        debugLog(`JOIN_ACCEPTED ${msg.playerId}`);
        if (joinTimeoutRef.current) {
          clearTimeout(joinTimeoutRef.current);
          joinTimeoutRef.current = null;
        }

        const matchedPlayer = msg.state.players.find((p) => p.id === msg.playerId) ?? {
          id: msg.playerId,
          name: nameCheck.sanitized,
          color: params.color ?? selectedColor,
          avatar: params.avatar ?? selectedAvatar,
          connected: true,
          joinedAt: Date.now(),
        };

        activeCredsRef.current = {
          code: targetCode,
          name: matchedPlayer.name,
          playerId: msg.playerId,
          secret: msg.secret,
        };

        savePlayerSession({
          code: targetCode,
          name: matchedPlayer.name,
          playerId: msg.playerId,
          secret: msg.secret,
          avatar: matchedPlayer.avatar,
          color: matchedPlayer.color,
        });

        setCode(targetCode);
        setName(matchedPlayer.name);
        setMe(matchedPlayer);
        setPhase(msg.state.phase);
        setRosterCount(msg.state.players.length);
        setRoster(msg.state.players);
        setHostConnected(true);
        setSocketConnected(true);
        setError(null);
        setStep('joined');
        setNet('ok');
        if (again) return;

        if (!params.isReconnect) {
          soundManager.play('join');
          triggerSuccessHaptic();
        }

        subscribePrivateChannel(msg.playerId, msg.secret);
      });

      onMessage<PrivateChannelMessage>(handshakeCh, 'JOIN_PENDING_APPROVAL', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'JOIN_PENDING_APPROVAL') return;
        if (msg.sessionId !== sessionId) return;
        settled = true;
        if (joinTimeoutRef.current) {
          clearTimeout(joinTimeoutRef.current);
          joinTimeoutRef.current = null;
        }
        setStep('pending_approval');
      });

      onMessage<PrivateChannelMessage>(handshakeCh, 'JOIN_REJECTED', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'JOIN_REJECTED') return;
        if (msg.sessionId !== sessionId) return;
        settled = true;
        debugLog(`JOIN_REJECTED ${msg.reason}`);
        if (joinTimeoutRef.current) {
          clearTimeout(joinTimeoutRef.current);
          joinTimeoutRef.current = null;
        }
        soundManager.play('error');
        if (msg.reason === 'INVALID_TOKEN') {
          clearPlayerSession();
          activeCredsRef.current = null;
        }
        setError(msg.message);
        setStep(msg.reason === 'ROOM_FULL' || msg.reason === 'GAME_STARTED' ? 'code' : 'name');
        void cleanupChannels();
      });

      // Asked the moment the channels are open, and again until the TV answers (the host
      // answers a repeat from this session with the same player).
      function sendJoin() {
        if (settled || gen !== connectGenRef.current) return;
        const req: JoinRequestMessage = {
          v: PROTOCOL_VERSION,
          type: 'JOIN_REQUEST',
          name: nameCheck.sanitized,
          sessionId,
          handshakeId,
          playerId: params.playerId,
          token: params.token,
          avatar: params.avatar,
          color: params.color,
        };
        void send(actionsCh, 'JOIN_REQUEST', req);
      }
      let asked = 0;
      const askAgain = () => {
        if (settled || gen !== connectGenRef.current) return;
        if (readyRef.current) {
          asked += 1;
          sendJoin();
        } else if (
          params.isReconnect &&
          Date.now() - startedAt > reopenAfter() &&
          document.visibilityState === 'visible' &&
          navigator.onLine
        ) {
          // A phone that was in the room never gives up: new channels, a new try.
          reopensRef.current += 1;
          void connectRef.current(params);
          return;
        }
        // (When the TV comes back its Presence says so, and this phone asks at once.)
        const slow = asked < JOIN_REST_AFTER ? JOIN_AGAIN_SLOW_MS : JOIN_AGAIN_REST_MS;
        setTimeout(askAgain, asked < 6 ? JOIN_AGAIN_MS : slow);
      };
      setTimeout(askAgain, JOIN_AGAIN_MS);
      if (params.isReconnect) return;

      joinTimeoutRef.current = setTimeout(() => {
        if (!settled && stepRef.current === 'connecting' && gen === connectGenRef.current) {
          debugLog('join timed out');
          soundManager.play('error');
          setError(
            !readyRef.current
              ? 'הטלפון לא מצליח להתחבר. בדקו את האינטרנט ונסו שוב'
              : hostSeenInPresence
                ? 'הטלוויזיה לא ענתה. נסו שוב'
                : 'חדר לא נמצא — בדקו שהקוד נכון ושהטלוויזיה פתוחה',
          );
          setStep(normalizedInitial ? 'name' : 'code');
          connectGenRef.current += 1;
          void cleanupChannels();
        }
      }, 13500);
    },
    [cleanupChannels, normalizedInitial, selectedAvatar, selectedColor],
  );

  const connectRef = useRef(connectAndJoin);
  connectRef.current = connectAndJoin;

  /** Back into the room this phone was in, with the key the TV gave it. */
  const comeBack = useCallback(() => {
    const creds = activeCredsRef.current;
    if (!creds) return;
    void connectRef.current({
      roomCode: creds.code,
      playerName: creds.name,
      playerId: creds.playerId,
      token: creds.secret,
      isReconnect: true,
    });
  }, []);

  // M4.2: Auto-reconnect on mount if matching session exists in localStorage
  useEffect(() => {
    const saved = loadPlayerSession(normalizedInitial || undefined);
    if (saved) {
      setCode(saved.code);
      setName(saved.name);
      if (saved.avatar) setSelectedAvatar(saved.avatar);
      if (saved.color) setSelectedColor(saved.color);
      activeCredsRef.current = {
        code: saved.code,
        name: saved.name,
        playerId: saved.playerId,
        secret: saved.secret,
      };
      tryingSinceRef.current = Date.now();
      setStep('returning');
      comeBack();
    }
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** On the direct line when there is one, or else on the room channel. */
  const sayPing = (msg: PingMessage) => {
    const link = lineRef.current?.current;
    if (link?.alive() && link.send(JSON.stringify(['a', msg])) && !msg.away) return;
    if (actionsChRef.current) void send(actionsChRef.current, 'PING', msg);
  };
  const sayPingRef = useRef(sayPing);
  sayPingRef.current = sayPing;
  /** "I am here, and this is the newest I have." */
  const ping = () => {
    const creds = activeCredsRef.current;
    if (!creds || document.visibilityState !== 'visible') return;
    const have = newestRef.current;
    sayPing({
      v: PROTOCOL_VERSION,
      type: 'PING',
      ts: Date.now(),
      from: 'player',
      playerId: creds.playerId,
      sessionId: sessionIdRef.current,
      seen: {
        evening: have.newest('EVENING_STATE'),
        wallet: have.newest('WALLET_STATE'),
        game: have.newest('GAME_PRIVATE'),
        room: have.newest('PLAYER_LIST'),
      },
    });
  };
  /** Are the room channels still good? The TV answers a ping at once. */
  const probe = () => {
    if (!suspectRef.current) suspectRef.current = Date.now();
    ping();
  };
  const probeRef = useRef(probe);
  probeRef.current = probe;
  const pingRef = useRef(ping);
  pingRef.current = ping;

  // M4.1 & M4.2: Handle Safari / mobile visibilitychange & periodic heartbeat
  useEffect(() => {
    let lastReconnect = 0;
    const handleVisibility = () => {
      const creds = activeCredsRef.current;
      if (!creds) return;
      if (document.visibilityState === 'hidden') {
        // Stage 6.5: tell the TV right away that this phone is going to sleep, so the
        // game does not wait for it (it is marked asleep a few seconds later).
        sayPingRef.current({
          v: PROTOCOL_VERSION,
          type: 'PING',
          ts: Date.now(),
          from: 'player',
          playerId: creds.playerId,
          sessionId: sessionIdRef.current,
          away: true,
        });
        return;
      }
      // "visible" and "online" often fire together: one reconnect for both.
      if (Date.now() - lastReconnect < 1500) return;
      if (document.visibilityState === 'visible') {
        lastReconnect = Date.now();
        debugLog('page visible/online → reconnect');
        setSocketConnected(false);
        comeBack();
      }
    };
    // The way to the TV, looked at twice a second: what to say, and when to open it anew.
    const watch = setInterval(() => {
      const creds = activeCredsRef.current;
      const step = stepRef.current;
      if (!creds || (step !== 'joined' && step !== 'returning')) return;
      const now = Date.now();
      if (document.visibilityState !== 'visible') {
        // Asleep: the silence meanwhile means nothing.
        heardAtRef.current = now;
        tryingSinceRef.current = now;
        return;
      }
      const onLine = lineRef.current?.current?.alive() ?? false;
      if (onLine || (readyRef.current && step === 'joined')) {
        tryingSinceRef.current = now;
        setNet('ok');
        if (onLine) heardAtRef.current = now;
        if (heardAtRef.current >= suspectRef.current) suspectRef.current = 0;
        if (
          now - heardAtRef.current > SILENT_TV_MS ||
          (suspectRef.current && now - suspectRef.current > PROBE_MS)
        ) {
          suspectRef.current = 0;
          debugLog('nothing from the TV → reconnect');
          heardAtRef.current = now;
          comeBack();
        }
      } else if (!navigator.onLine) setNet('offline');
      else if (now - tryingSinceRef.current > (readyRef.current ? TV_QUIET_MS : 3000))
        setNet(readyRef.current ? 'no-tv' : 'slow');
      else setNet('ok');
      // Channels that do not come back by themselves are opened anew.
      if (
        !onLine &&
        !readyRef.current &&
        navigator.onLine &&
        now - tryingSinceRef.current > reopenAfter() &&
        now - connectAtRef.current > reopenAfter() + 2 * JOIN_AGAIN_MS
      )
        comeBack();
    }, 500);

    const handleOnline = () => {
      if (!activeCredsRef.current || document.visibilityState !== 'visible') return;
      lastReconnect = Date.now();
      // Another network, most likely: the old socket may still say "open".
      resetSocket();
      comeBack();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    const heartbeat = setInterval(() => pingRef.current(), PHONE_HEARTBEAT_SECONDS * 1000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      clearInterval(heartbeat);
      clearInterval(watch);
    };
  }, [comeBack]);

  // Keep the saved session and "last look" in step with what the TV assigned me.
  useEffect(() => {
    const creds = activeCredsRef.current;
    if (!me || !creds) return;
    savePlayerSession({
      code: creds.code,
      name: me.name,
      playerId: creds.playerId,
      secret: creds.secret,
      avatar: me.avatar,
      color: me.color,
    });
    saveLook({ name: me.name, avatar: me.avatar, color: me.color });
  }, [me]);

  const sendAction = useCallback(
    (build: (creds: { playerId: string; token: string }) => ActionChannelMessage) => {
      const creds = activeCredsRef.current;
      const ch = actionsChRef.current;
      if (!creds || !ch) return;
      const msg = build({ playerId: creds.playerId, token: creds.secret });
      const link = lineRef.current?.current;
      if (link?.alive() && link.send(JSON.stringify(['a', msg]))) return;
      void send(ch, msg.type, msg);
    },
    [],
  );
  /** The same, repeated until the TV says it got it. For everything a player presses. */
  const sendSure = useCallback(
    (
      build: (creds: { playerId: string; token: string }) => ActionChannelMessage,
      { quiet, ...opts }: PushOptions & { quiet?: boolean } = {},
    ) => {
      const creds = activeCredsRef.current;
      if (!creds) return;
      outboxRef.current!.push(build({ playerId: creds.playerId, token: creds.secret }), {
        ...opts,
        onResult: (r) => {
          if (r.code === 'NO_ANSWER' && !opts.giveUpMs) probeRef.current();
          if (!quiet && r.code === 'NO_ANSWER') {
            soundManager.play('error');
            setOops((o) => ({ n: (o?.n ?? 0) + 1, text: TAP_LOST }));
          }
          opts.onResult?.(r);
        },
      });
    },
    [],
  );
  useEffect(() => {
    hostClock.connect((t) =>
      sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'CLOCK_PING', ...c, t })),
    );
    return () => hostClock.connect(null);
  }, [sendAction]);

  const liveGameKind = evening?.state.phase === 'playing' ? evening.state.game?.kind : undefined;
  const handleBet = (roundId: string, amount: number, confirm: boolean) =>
    sendSure(
      (c) => ({ v: PROTOCOL_VERSION, type: 'BET_REQUEST', ...c, roundId, amount, confirm }),
      { key: 'bet', quiet: !confirm },
    );
  const handleChoose = (gameId: string) =>
    sendSure((c) => ({ v: PROTOCOL_VERSION, type: 'GAME_VOTE', ...c, gameId }));
  const handleBuyIn = (tableId: string, amount: number, confirm: boolean) =>
    sendSure(
      (c) => ({ v: PROTOCOL_VERSION, type: 'BUY_IN_REQUEST', ...c, tableId, amount, confirm }),
      { key: 'buyin', quiet: !confirm },
    );
  const handleGameAction = (action: unknown, onResult?: (r: OutboxResult) => void) => {
    const build = (c: { playerId: string; token: string }): ActionChannelMessage => ({
      v: PROTOCOL_VERSION,
      type: 'GAME_ACTION',
      ...c,
      gameNumber: evening?.state.gameNumber ?? 0,
      action,
    });
    const type = (action as { type?: string } | null)?.type;
    if (type === 'input') {
      // The joystick, when its own link is not up: the evening's line carries it as well.
      const creds = activeCredsRef.current;
      const link = lineRef.current?.current;
      if (creds && link?.alive()) {
        const msg = JSON.stringify(['a', build({ playerId: creds.playerId, token: creds.secret })]);
        if (link.sendQuick(msg) || link.send(msg)) return;
      }
      sendAction(build);
      return;
    }
    // The drawing counts and repeats its own bundles.
    if (type === 'draw') return sendAction(build);
    sendSure(build, {
      onResult,
      // Only the last place of a cursor matters.
      key:
        type === 'dive' || (type === 'move' && liveGameKind === 'memory')
          ? (type as string)
          : undefined,
      // Grabbing the statue a second late would be a mistake the player did not make.
      giveUpMs: type === 'grab' ? 700 : undefined,
      quiet:
        type === 'grab' ||
        type === 'feedback' ||
        type === 'ready' ||
        // A penalty has its own clock: too late says so on the screen.
        type === 'stop' ||
        type === 'shoot' ||
        type === 'dive',
    });
  };
  const handleRtcOffer = (linkId: string, sdp: string) =>
    sendSure((c) => ({ v: PROTOCOL_VERSION, type: 'RTC_OFFER', ...c, linkId, sdp }), {
      key: 'rtc',
      quiet: true,
    });
  const handleReady = () => {
    soundManager.play('click');
    sendSure((c) => ({
      v: PROTOCOL_VERSION,
      type: 'READY_NEXT',
      ...c,
      gameNumber: evening?.state.gameNumber ?? 0,
    }));
  };
  /** Stage 20: "אני כאן", a veto, a joker, a duel… */
  const handleFull = (action: FullAction) => {
    soundManager.play('click');
    sendSure((c) => ({
      v: PROTOCOL_VERSION,
      type: 'EVENING_ACTION',
      ...c,
      gameNumber: evening?.state.gameNumber ?? 0,
      action,
    }));
  };
  const handleAudienceBet = (targetId: string, amount: number) =>
    sendSure((c) => ({ v: PROTOCOL_VERSION, type: 'AUDIENCE_BET', ...c, targetId, amount }));
  const profileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Live look change after joining: the TV updates as you slide (debounced). */
  const handleLookChange = (next: { avatar: string; color: string }) => {
    setSelectedAvatar(next.avatar);
    setSelectedColor(next.color);
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    profileTimerRef.current = setTimeout(() => {
      sendAction((c) => ({
        v: PROTOCOL_VERSION,
        type: 'PROFILE_UPDATE',
        ...c,
        avatar: next.avatar,
        color: next.color,
      }));
    }, 250);
  };
  const handleSpin = (power: number) =>
    sendSure((c) => ({ v: PROTOCOL_VERSION, type: 'WHEEL_SPIN_REQUEST', ...c, power }));

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    soundManager.play('click');
    const clean = normalizeRoomCodeInput(code);
    if (clean.length !== ROOM_CODE_LENGTH) {
      setError('יש להזין 6 אותיות/ספרות');
      return;
    }
    setCode(clean);
    setError(null);
    setStep('name');
  };

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePlayerName(name);
    if (!check.valid) {
      setError(check.error ?? 'שם לא תקין');
      return;
    }
    soundManager.play('click');
    setError(null);
    // The look is picked in the lobby: open the editor once we are in.
    openLookOnJoinRef.current = true;
    // The same person in the same room: the key they already have, and not a second player.
    const saved = loadPlayerSession(normalizeRoomCodeInput(code));
    const mine = saved && saved.name === check.sanitized ? saved : null;
    void connectAndJoin({
      roomCode: code,
      playerName: name,
      playerId: mine?.playerId,
      token: mine?.secret,
      avatar: selectedAvatar,
      color: selectedColor,
    });
  };

  const handleLeaveRoom = async () => {
    soundManager.play('click');
    activeCredsRef.current = null;
    clearPlayerSession();
    setMe(null);
    setEvening(null);
    setWallet(null);
    await cleanupChannels();
    setStep(normalizedInitial ? 'name' : 'code');
  };

  /** From "coming back" to the plain way in: another room, or another person's phone. */
  const handleNotMe = () => {
    soundManager.play('click');
    connectGenRef.current += 1;
    activeCredsRef.current = null;
    void cleanupChannels();
    setError(null);
    setStep(normalizedInitial ? 'name' : 'code');
  };

  const nameCharsCount = Array.from(name.trim()).length;
  const supabaseConfigured = isSupabaseConfigured();
  // The evening itself decides, not `phase`: that one comes in another message, which can be lost.
  const inEvening = Boolean(step === 'joined' && me && evening && evening.state.phase !== 'lobby');
  const others = roster.filter((p) => p.id !== me?.id);
  // Stage 11: a mini game I am in takes the whole phone (a gamepad layer).
  const liveGame = evening?.state.phase === 'playing' ? evening.state.game : null;
  const liveMini =
    liveGame && isRealtimeGame(liveGame.kind) ? (liveGame.view as PublicMiniState) : null;
  const miniView = liveMini && me && liveMini.playerIds.includes(me.id) ? liveMini : null;
  // The drawing board covers the phone too (רמז הציור, on my turn).
  const sketch = liveGame?.kind === 'sketch' ? (liveGame.view as PublicSketchState) : null;
  const drawing =
    !!me && sketch?.drawer === me.id && (sketch.stage === 'word' || sketch.stage === 'draw');
  const lookColor = me?.color ?? selectedColor;
  // The phone sits in the same world as the TV.
  const world = worldOfEvening(inEvening ? evening!.state : null);
  const worldPicture = useWorldPicture(world, 0.5);

  return (
    <main
      className={styles.shell}
      data-evening={inEvening ? '' : undefined}
      style={{ ['--me' as string]: lookColor }}
    >
      {worldPicture && (
        <div
          key={world}
          className={styles.world}
          style={{ backgroundImage: worldPicture }}
          aria-hidden
        />
      )}
      {step === 'joined' && (
        <TalkLine
          onRtcOffer={(linkId, sdp) =>
            sendSure(
              (c) => ({ v: PROTOCOL_VERSION, type: 'RTC_OFFER', ...c, linkId, sdp, use: 'talk' }),
              { key: 'rtc-talk', quiet: true },
            )
          }
          rtcAnswer={rtcAnswer}
          onMessage={hearLine}
          onLost={probe}
          lineRef={lineRef}
        />
      )}
      {step === 'joined' && (net === 'offline' || net === 'slow') && !oops && (
        <p className={styles.oops} role="status">
          📡 {net === 'offline' ? 'אין אינטרנט בטלפון, נחזור לבד כשיחזור' : 'החיבור נפל, חוזרים...'}
        </p>
      )}
      {oops && (
        <p key={oops.n} className={styles.oops} role="alert">
          📡 {oops.text}
        </p>
      )}
      <div className={styles.glowA} aria-hidden />
      <div className={styles.glowB} aria-hidden />

      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          <LogoMark />
          <span className={styles.brandMega}>מגה</span>
          <span className={styles.brandGame}>גיים</span>
        </Link>
        {step === 'joined' && me?.isManager && (
          <RemoteControl
            floating={!!miniView || drawing}
            onRtcOffer={(linkId, sdp) =>
              sendSure(
                (c) => ({
                  v: PROTOCOL_VERSION,
                  type: 'RTC_OFFER',
                  ...c,
                  linkId,
                  sdp,
                  use: 'remote',
                }),
                { key: 'rtc-remote', quiet: true },
              )
            }
            rtcAnswer={rtcAnswer}
            onSend={(ops) =>
              ops.some(([op]) => op === 'move')
                ? sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'REMOTE_CONTROL', ...c, ops }))
                : sendSure((c) => ({ v: PROTOCOL_VERSION, type: 'REMOTE_CONTROL', ...c, ops }))
            }
          />
        )}
        {step === 'joined' && inEvening && (
          <WeakNet lineRef={lineRef} floating={!!miniView || drawing} />
        )}
        {inEvening && (
          <ReactionButton
            onSend={(emoji) =>
              sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'REACTION', ...c, emoji }))
            }
          />
        )}
        {code.length === ROOM_CODE_LENGTH && (
          <span className={styles.roomBadge}>
            <span className={styles.roomBadgeLabel}>חדר</span>
            {code}
          </span>
        )}
      </header>

      {!supabaseConfigured && !inEvening && (
        <div className={styles.warningBox}>
          מצב הדגמה: החיבור פועל רק באותו דפדפן. כדי לחבר לטלוויזיה צריך להגדיר את Supabase
          ב־Vercel.
        </div>
      )}

      <FitBox className={styles.stage}>
        {step === 'code' && (
          <form onSubmit={handleCodeSubmit} className={styles.screen} data-screen="code">
            <div className={styles.hero}>
              <Logo3D className={styles.heroLogo} />
              <h1 className={styles.heroTitle}>
                מצטרפים <span className={styles.shine}>לחגיגה</span>
              </h1>
              <p className={styles.subtitle}>הקלידו את הקוד שמופיע על מסך הטלוויזיה</p>
            </div>

            <div className={styles.formCol}>
              <CodeInputBoxes
                value={code}
                onChange={(next) => {
                  setCode(next);
                  setError(null);
                }}
              />

              {error && (
                <div className={styles.errorBox} role="alert">
                  {error}
                </div>
              )}

              <Button
                type="submit"
                variant="secondary"
                size="xl"
                fullWidth
                disabled={code.length !== ROOM_CODE_LENGTH}
              >
                המשך ←
              </Button>
              <p className={styles.tip}>💡 אפשר גם לסרוק את ה-QR עם המצלמה</p>
            </div>
          </form>
        )}

        {step === 'name' && (
          <form onSubmit={handleNameSubmit} className={styles.screen} data-screen="name">
            <div className={styles.hero}>
              <div className={styles.namePreview} aria-hidden>
                <Avatar value={selectedAvatar} color={selectedColor} />
              </div>
              <h1 className={styles.heroTitle}>
                איך <span className={styles.shine}>קוראים</span> לך?
              </h1>
            </div>

            <div className={styles.formCol}>
              <Input
                label="השם שיופיע על המסך"
                placeholder="לדוגמה: דני"
                maxLength={MAX_NAME_LENGTH}
                value={name}
                className={styles.nameInput}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                hint={`${nameCharsCount}/${MAX_NAME_LENGTH} · עברית, אנגלית או אימוג'י`}
                error={error}
                autoFocus
              />

              <Button type="submit" variant="primary" size="xl" fullWidth disabled={!name.trim()}>
                כניסה לחדר 🚀
              </Button>

              {!normalizedInitial && (
                <Button variant="ghost" size="sm" onClick={() => setStep('code')}>
                  שינוי קוד חדר
                </Button>
              )}
            </div>
          </form>
        )}

        {step === 'connecting' && (
          <div className={styles.screen} data-screen="status">
            <div className={styles.loader} aria-hidden>
              <Avatar value={selectedAvatar} color={selectedColor} />
            </div>
            <h1 className={styles.title}>נכנסים לחדר {code}...</h1>
            <p className={styles.subtitle}>מחפשים את הטלוויזיה</p>
          </div>
        )}

        {step === 'returning' && (
          <div className={styles.screen} data-screen="status">
            <div className={styles.loader} aria-hidden>
              <Avatar value={selectedAvatar} color={selectedColor} />
            </div>
            <h1 className={styles.title}>
              {net === 'offline' ? 'אין אינטרנט בטלפון' : `חוזרים לחדר ${code}...`}
            </h1>
            <p className={styles.subtitle}>
              {net === 'offline'
                ? 'המקום שלך שמור. ברגע שהאינטרנט יחזור, נכנסים לבד'
                : net === 'slow'
                  ? 'החיבור איטי, ממשיכים לנסות. המקום שלך שמור'
                  : net === 'no-tv'
                    ? 'הטלוויזיה עוד לא עונה. ממשיכים לנסות, ונכנסים לבד כשהיא תחזור'
                    : 'עוד רגע בפנים, המקום שלך שמור'}
            </p>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => {
                soundManager.play('click');
                resetSocket();
                comeBack();
              }}
            >
              לנסות עכשיו
            </Button>
            <Button variant="ghost" size="sm" onClick={handleNotMe}>
              {normalizedInitial ? 'כניסה כשחקן/ית אחר/ת' : 'כניסה לחדר אחר'}
            </Button>
          </div>
        )}

        {step === 'pending_approval' && (
          <div className={styles.screen} data-screen="status">
            <div className={styles.bigEmoji}>✋</div>
            <h1 className={styles.title}>ממתין לאישור בטלוויזיה</h1>
            <p className={styles.subtitle}>
              השם כבר קיים בחדר. בקשו מהמארח לאשר בטלוויזיה שזה באמת אתם.
            </p>
            <Button variant="ghost" size="md" onClick={() => setStep('name')}>
              חזרה לבחירת שם אחר
            </Button>
          </div>
        )}

        {inEvening && me && evening && (
          <Card className={styles.eveningCard} style={{ borderColor: me.color }}>
            {!hostConnected && (
              <div className={styles.warningBox}>הטלוויזיה מנותקת, ממתינים לחזרת המארח...</div>
            )}
            <EveningPanel
              rtc={{ onRtcOffer: handleRtcOffer, rtcAnswer }}
              evening={evening.state}
              deadline={evening.deadline}
              wallet={wallet}
              lastAck={lastAck}
              me={me}
              players={roster}
              gamePrivate={
                gamePrivate?.gameNumber === evening.state.gameNumber ? gamePrivate : null
              }
              onBet={handleBet}
              onBuyIn={handleBuyIn}
              onGameAction={handleGameAction}
              onChoose={handleChoose}
              onSpin={handleSpin}
              onAudienceBet={handleAudienceBet}
              onReady={handleReady}
              onFull={handleFull}
            />
          </Card>
        )}

        {step === 'joined' && me && !inEvening && (
          <motion.div
            className={styles.screen}
            data-screen="lobby"
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          >
            <div className={styles.meCol}>
              <div className={styles.meStage}>
                <div className={styles.meRing} aria-hidden />
                <motion.div
                  className={styles.meAvatar}
                  animate={{ y: [0, -6, 0] }}
                  transition={{ repeat: Infinity, duration: 2.6, ease: 'easeInOut' }}
                >
                  <Avatar value={me.avatar} color={me.color} />
                </motion.div>
              </div>
              <div className={styles.meName}>{me.name}</div>
              <button
                type="button"
                className={styles.editLook}
                onClick={() => {
                  setSelectedAvatar(me.avatar);
                  setSelectedColor(me.color);
                  setEditingLook(true);
                }}
              >
                ✏️ שינוי מראה
              </button>
            </div>

            <div className={styles.lobbyCol}>
              <h1 className={styles.joinedHeadline}>
                {phase === 'playing' ? 'הערב התחיל! 🎬' : 'את/ה בפנים! 🎉'}
              </h1>

              {!hostConnected ? (
                <div className={styles.warningBox}>הטלוויזיה מנותקת, ממתינים לחזרת המארח...</div>
              ) : (
                <div className={styles.statusPill}>
                  <span className={styles.statusDot} data-on={socketConnected ? '' : undefined} />
                  {socketConnected ? 'מחובר ללובי' : 'מתחבר מחדש...'}
                </div>
              )}

              <div className={styles.rosterBox}>
                <div className={styles.rosterTitle}>
                  {rosterCount} {rosterCount === 1 ? 'שחקן' : 'שחקנים'} בחדר
                </div>
                <div className={styles.roster}>
                  {roster.map((p) => (
                    <span
                      key={p.id}
                      className={styles.rosterItem}
                      data-me={p.id === me.id ? '' : undefined}
                      data-off={p.connected ? undefined : ''}
                      style={{ ['--c' as string]: p.color }}
                      title={p.name}
                    >
                      <Avatar value={p.avatar} color={p.color} />
                    </span>
                  ))}
                </div>
              </div>

              <p className={styles.subtitle}>
                {phase === 'playing' ? 'הביטו למסך הטלוויזיה' : 'ממתינים שהמארח יתחיל את הערב'}
                <span className={styles.dots} aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              </p>

              <Button variant="ghost" size="sm" onClick={handleLeaveRoom}>
                יציאה מהחדר
              </Button>
            </div>
          </motion.div>
        )}

        {step === 'replaced' && (
          <div className={styles.screen} data-screen="status">
            <div className={styles.bigEmoji}>📱</div>
            <h1 className={styles.title}>התחברת ממכשיר אחר</h1>
            <p className={styles.subtitle}>{error}</p>
            <Button variant="primary" size="lg" fullWidth onClick={() => setStep('code')}>
              חזרה למסך הכניסה
            </Button>
          </div>
        )}
      </FitBox>

      {!inEvening && (
        <footer className={styles.footerNote}>השאירו את הדף פתוח, המסך יישאר ער</footer>
      )}

      {me && miniView && (
        <MiniController
          view={miniView}
          me={
            gamePrivate?.gameNumber === evening?.state.gameNumber &&
            gamePrivate?.kind === miniView.kind
              ? (gamePrivate.view as PrivateMiniState)
              : null
          }
          meId={me.id}
          color={me.color}
          nameOf={(id) => roster.find((p) => p.id === id)?.name ?? ''}
          title={GAME_CATALOG[miniView.kind as keyof typeof GAME_CATALOG]?.name ?? ''}
          onAction={handleGameAction}
          onRtcOffer={handleRtcOffer}
          rtcAnswer={rtcAnswer}
        />
      )}

      <DebugLog who="phone" />
      <PhoneSheet
        open={editingLook && !!me}
        accent={selectedColor}
        title="✨ המראה שלי"
        onClose={() => setEditingLook(false)}
      >
        <div style={{ ['--me' as string]: selectedColor }} className={styles.sheetStudio}>
          <AvatarStudio
            name={me?.name ?? name}
            avatar={selectedAvatar}
            color={selectedColor}
            takenAvatars={others.map((p) => p.avatar)}
            takenBy={others.map((p) => ({ color: p.color, name: p.name }))}
            onChange={(next) => {
              setLookError(null);
              handleLookChange(next);
            }}
          />
          {lookError && <p className={styles.lookError}>{lookError}</p>}
          <Button variant="primary" size="lg" fullWidth onClick={() => setEditingLook(false)}>
            שמירה ✓
          </Button>
        </div>
      </PhoneSheet>
    </main>
  );
}
