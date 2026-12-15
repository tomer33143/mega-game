'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Button, Card, Input } from '@/components/ui';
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
  PublicChannelMessage,
  PublicEveningState,
  PublicPlayer,
  RoomPhase,
  WalletStateMessage,
} from '@/lib/protocol';
import {
  getPresenceEntries,
  isSupabaseConfigured,
  joinChannel,
  onMessage,
  RealtimeChannelHandle,
  send,
  trackPresence,
} from '@/lib/realtime';
import { soundManager, triggerSuccessHaptic } from '@/lib/sound';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from '@/lib/storage';
import { useWakeLock } from '@/lib/wakeLock';
import { initPhoneFx } from '@/lib/device/phoneFx';
import { CodeInputBoxes } from './CodeInputBoxes';
import { EveningPanel } from './EveningPanel';
import styles from './PhoneController.module.css';

type PhoneStep = 'code' | 'name' | 'connecting' | 'pending_approval' | 'joined' | 'replaced';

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

  const sessionIdRef = useRef<string>(createRandomToken(16));
  const publicChRef = useRef<RealtimeChannelHandle | null>(null);
  const actionsChRef = useRef<RealtimeChannelHandle | null>(null);
  const privateChRef = useRef<RealtimeChannelHandle | null>(null);
  const handshakeChRef = useRef<RealtimeChannelHandle | null>(null);
  const joinTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepRef = useRef<PhoneStep>(step);
  const activeCredsRef = useRef<{
    code: string;
    name: string;
    playerId: string;
    secret: string;
  } | null>(null);

  useWakeLock(step === 'joined' || step === 'pending_approval');

  // M7: light effects on weak phones.
  useEffect(() => initPhoneFx(), []);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const cleanupChannels = useCallback(async () => {
    if (joinTimeoutRef.current) {
      clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    const handles = [
      publicChRef.current,
      actionsChRef.current,
      privateChRef.current,
      handshakeChRef.current,
    ];
    publicChRef.current = null;
    actionsChRef.current = null;
    privateChRef.current = null;
    handshakeChRef.current = null;
    await Promise.all(handles.map((h) => h?.unsubscribe().catch(() => {})));
  }, []);

  useEffect(() => {
    return () => {
      void cleanupChannels();
    };
  }, [cleanupChannels]);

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

      await cleanupChannels();
      setError(null);
      if (!params.isReconnect) {
        setStep('connecting');
      }

      const sessionId = sessionIdRef.current;
      const handshakeId = createRandomToken(18);
      let hostSeenInPresence = false;
      let settled = false;

      const subscribePrivateChannel = (playerId: string, secret: string) => {
        if (privateChRef.current) {
          void privateChRef.current.unsubscribe();
        }
        const privCh = joinChannel(getPlayerPrivateChannel(targetCode, secret));
        privateChRef.current = privCh;

        onMessage<PrivateChannelMessage>(privCh, 'SESSION_REPLACED', (msg) => {
          if (!isValidProtocolMessage(msg) || msg.type !== 'SESSION_REPLACED') return;
          if (msg.newSessionId !== sessionIdRef.current) {
            activeCredsRef.current = null;
            clearPlayerSession();
            setError('התחברת לחדר ממכשיר או לשונית אחרת');
            setStep('replaced');
            void cleanupChannels();
          }
        });

        onMessage<PrivateChannelMessage>(privCh, 'WALLET_STATE', (msg) => {
          if (!isValidProtocolMessage(msg) || msg.type !== 'WALLET_STATE') return;
          if (msg.playerId === playerId) setWallet(msg);
        });

        onMessage<PrivateChannelMessage>(privCh, 'GAME_PRIVATE', (msg) => {
          if (!isValidProtocolMessage(msg) || msg.type !== 'GAME_PRIVATE') return;
          if (msg.playerId === playerId) setGamePrivate(msg);
        });

        onMessage<PrivateChannelMessage>(privCh, 'BET_ACK', (msg) => {
          if (!isValidProtocolMessage(msg) || msg.type !== 'BET_ACK') return;
          setLastAck(msg);
          if (!msg.ok) soundManager.play('error');
        });

        onMessage<PrivateChannelMessage>(privCh, 'PLAYER_KICKED', (msg) => {
          if (!isValidProtocolMessage(msg) || msg.type !== 'PLAYER_KICKED') return;
          activeCredsRef.current = null;
          clearPlayerSession();
          setMe(null);
          setError(msg.reason ?? 'הוסרת מהחדר על ידי המארח');
          setStep('code');
          void cleanupChannels();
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
          setSocketConnected(status === 'SUBSCRIBED');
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
          } else if (stepRef.current === 'joined') {
            setHostConnected(false);
          }
        },
      });
      publicChRef.current = pubCh;

      onMessage<PublicChannelMessage>(pubCh, 'PLAYER_LIST', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'PLAYER_LIST') return;
        setRosterCount(msg.players.length);
        setRoster(msg.players);
        const creds = activeCredsRef.current;
        if (creds) {
          const found = msg.players.find((p) => p.id === creds.playerId);
          if (found) setMe(found);
        }
      });

      onMessage<PublicChannelMessage>(pubCh, 'EVENING_STATE', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'EVENING_STATE') return;
        // Convert the host's "time left" to a local deadline (devices' clocks differ).
        const deadline = msg.state.remainingMs === null ? null : Date.now() + msg.state.remainingMs;
        setEvening({ state: msg.state, deadline });
      });

      onMessage<PublicChannelMessage>(pubCh, 'HOST_STATE', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'HOST_STATE') return;
        setPhase(msg.phase);
        setHostConnected(true);
      });

      const actionsCh = joinChannel(getRoomActionsChannel(targetCode));
      actionsChRef.current = actionsCh;

      const handshakeCh = joinChannel(getHandshakeChannel(targetCode, handshakeId));
      handshakeChRef.current = handshakeCh;

      onMessage<PrivateChannelMessage>(handshakeCh, 'JOIN_ACCEPTED', (msg) => {
        if (!isValidProtocolMessage(msg) || msg.type !== 'JOIN_ACCEPTED') return;
        if (msg.sessionId !== sessionId) return;
        settled = true;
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

      // Wait briefly for channel subscriptions to settle before sending JOIN_REQUEST
      setTimeout(() => {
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
      }, 220);

      joinTimeoutRef.current = setTimeout(() => {
        if (!settled && stepRef.current === 'connecting') {
          soundManager.play('error');
          setError('חדר לא נמצא — בדקו שהקוד נכון ושהטלוויזיה פתוחה');
          setStep(normalizedInitial ? 'name' : 'code');
          void cleanupChannels();
        }
      }, 4500);
    },
    [cleanupChannels, normalizedInitial, selectedAvatar, selectedColor],
  );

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
      void connectAndJoin({
        roomCode: saved.code,
        playerName: saved.name,
        playerId: saved.playerId,
        token: saved.secret,
        avatar: saved.avatar,
        color: saved.color,
        isReconnect: true,
      });
    }
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // M4.1 & M4.2: Handle Safari / mobile visibilitychange & periodic heartbeat
  useEffect(() => {
    const handleVisibility = () => {
      const creds = activeCredsRef.current;
      if (!creds) return;
      if (document.visibilityState === 'visible') {
        setSocketConnected(false);
        void connectAndJoin({
          roomCode: creds.code,
          playerName: creds.name,
          playerId: creds.playerId,
          token: creds.secret,
          isReconnect: true,
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleVisibility);

    const heartbeat = setInterval(() => {
      const creds = activeCredsRef.current;
      if (!creds || !actionsChRef.current || document.visibilityState !== 'visible') return;
      void send(actionsChRef.current, 'PING', {
        v: PROTOCOL_VERSION,
        type: 'PING',
        ts: Date.now(),
        from: 'player',
        playerId: creds.playerId,
        sessionId: sessionIdRef.current,
      });
    }, 12000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleVisibility);
      clearInterval(heartbeat);
    };
  }, [connectAndJoin]);

  const sendAction = useCallback(
    (build: (creds: { playerId: string; token: string }) => ActionChannelMessage) => {
      const creds = activeCredsRef.current;
      const ch = actionsChRef.current;
      if (!creds || !ch) return;
      const msg = build({ playerId: creds.playerId, token: creds.secret });
      void send(ch, msg.type, msg);
    },
    [],
  );

  const handleBet = (roundId: string, amount: number, confirm: boolean) =>
    sendAction((c) => ({
      v: PROTOCOL_VERSION,
      type: 'BET_REQUEST',
      ...c,
      roundId,
      amount,
      confirm,
    }));
  const handleChoose = (gameId: string) =>
    sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'GAME_VOTE', ...c, gameId }));
  const handleBuyIn = (tableId: string, amount: number, confirm: boolean) =>
    sendAction((c) => ({
      v: PROTOCOL_VERSION,
      type: 'BUY_IN_REQUEST',
      ...c,
      tableId,
      amount,
      confirm,
    }));
  const handleGameAction = (action: unknown) =>
    sendAction((c) => ({
      v: PROTOCOL_VERSION,
      type: 'GAME_ACTION',
      ...c,
      gameNumber: evening?.state.gameNumber ?? 0,
      action,
    }));
  const handleGuess = (flip: number, side: 'heads' | 'tails') =>
    sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'COIN_GUESS', ...c, flip, side }));
  const handleChallenge = (toId: string, amount: number) =>
    sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'CHALLENGE_SEND', ...c, toId, amount }));
  const handleChallengeRespond = (challengeId: string, accept: boolean) =>
    sendAction((c) => ({
      v: PROTOCOL_VERSION,
      type: 'CHALLENGE_RESPOND',
      ...c,
      challengeId,
      accept,
    }));
  const handleAudienceBet = (targetId: string, amount: number) =>
    sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'AUDIENCE_BET', ...c, targetId, amount }));
  const handleSpin = (power: number) =>
    sendAction((c) => ({ v: PROTOCOL_VERSION, type: 'WHEEL_SPIN_REQUEST', ...c, power }));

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

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    soundManager.play('click');
    void connectAndJoin({
      roomCode: code,
      playerName: name,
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

  const nameCharsCount = Array.from(name.trim()).length;
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          מגה גיים
        </Link>
        {code.length === ROOM_CODE_LENGTH && <span className={styles.roomBadge}>{code}</span>}
      </header>

      {!supabaseConfigured && (
        <div className={styles.warningBox}>
          מצב הדגמה בלבד — החיבור פועל רק באותו דפדפן. כדי לחבר לטלוויזיה, הגדירו ב־Vercel את{' '}
          <code>NEXT_PUBLIC_SUPABASE_URL</code> ואת <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> עבור
          Production, ואז פרסו מחדש.
        </div>
      )}

      <div className={styles.centerCard}>
        {step === 'code' && (
          <Card glow="pink" compact>
            <form onSubmit={handleCodeSubmit} className={styles.cardBody}>
              <h1 className={styles.title}>הצטרפות לחדר</h1>
              <p className={styles.subtitle}>הקלידו את הקוד בן 6 התווים שמופיע על הטלוויזיה</p>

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
                המשך
              </Button>
            </form>
          </Card>
        )}

        {step === 'name' && (
          <Card glow="cyan" compact>
            <form onSubmit={handleJoinSubmit} className={styles.cardBody}>
              <h1 className={styles.title}>איך קוראים לך?</h1>

              <Input
                label="שם שחקן"
                placeholder="לדוגמה: דני"
                maxLength={MAX_NAME_LENGTH}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                hint={`${nameCharsCount}/${MAX_NAME_LENGTH} תווים (עברית, אנגלית או אימוג'י)`}
                error={error}
                autoFocus
              />

              <div className={styles.pickerGroup}>
                <span className={styles.pickerLabel}>בחירת אווטאר</span>
                <div className={styles.avatarGrid}>
                  {PLAYER_AVATARS.map((av) => (
                    <button
                      key={av}
                      type="button"
                      className={`${styles.avatarBtn} ${
                        selectedAvatar === av ? styles.avatarBtnSelected : ''
                      }`}
                      onClick={() => setSelectedAvatar(av)}
                      aria-label={`בחירת אווטאר ${av}`}
                    >
                      {av}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.pickerGroup}>
                <span className={styles.pickerLabel}>צבע ניאון</span>
                <div className={styles.colorRow}>
                  {PLAYER_COLORS.slice(0, 6).map((clr) => (
                    <button
                      key={clr}
                      type="button"
                      className={`${styles.colorSwatch} ${
                        selectedColor === clr ? styles.colorSwatchSelected : ''
                      }`}
                      style={{ backgroundColor: clr }}
                      onClick={() => setSelectedColor(clr)}
                      aria-label={`בחירת צבע ${clr}`}
                    />
                  ))}
                </div>
              </div>

              <Button type="submit" variant="primary" size="xl" fullWidth disabled={!name.trim()}>
                כניסה ללובי 🚀
              </Button>

              {!normalizedInitial && (
                <Button variant="ghost" size="sm" onClick={() => setStep('code')}>
                  שינוי קוד חדר
                </Button>
              )}
            </form>
          </Card>
        )}

        {step === 'connecting' && (
          <Card glow="cyan">
            <div className={styles.controllerView}>
              <div className={styles.bigAvatar} style={{ color: 'var(--neon-cyan)' }}>
                ⏳
              </div>
              <h1 className={styles.title}>מתחבר לחדר {code}...</h1>
              <p className={styles.subtitle}>בודק שהטלוויזיה זמינה</p>
            </div>
          </Card>
        )}

        {step === 'pending_approval' && (
          <Card glow="pink">
            <div className={styles.controllerView}>
              <div className={styles.bigAvatar} style={{ color: 'var(--neon-amber)' }}>
                ✋
              </div>
              <h1 className={styles.title}>ממתין לאישור בטלוויזיה</h1>
              <p className={styles.subtitle}>
                השם כבר קיים בחדר. בקשו מהמארח לאשר בטלוויזיה שזה באמת אתם.
              </p>
              <Button variant="ghost" size="md" onClick={() => setStep('name')}>
                חזרה לבחירת שם אחר
              </Button>
            </div>
          </Card>
        )}

        {step === 'joined' &&
          me &&
          evening &&
          evening.state.phase !== 'lobby' &&
          phase === 'playing' && (
            <Card style={{ borderColor: me.color }}>
              {!hostConnected && (
                <div className={styles.warningBox}>הטלוויזיה מנותקת, ממתינים לחזרת המארח...</div>
              )}
              <EveningPanel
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
                onGuess={handleGuess}
                onSpin={handleSpin}
                onChallenge={handleChallenge}
                onChallengeRespond={handleChallengeRespond}
                onAudienceBet={handleAudienceBet}
              />
            </Card>
          )}

        {step === 'joined' &&
          me &&
          !(evening && evening.state.phase !== 'lobby' && phase === 'playing') && (
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            >
              <Card
                style={{
                  borderColor: me.color,
                  boxShadow: `0 18px 45px rgba(0, 0, 0, 0.55), 0 0 30px ${me.color}33`,
                }}
              >
                <div className={styles.controllerView}>
                  <motion.div
                    className={styles.bigAvatar}
                    style={{ color: me.color, boxShadow: `0 0 26px ${me.color}55` }}
                    animate={{ y: [0, -5, 0] }}
                    transition={{ repeat: Infinity, duration: 2.6, ease: 'easeInOut' }}
                  >
                    {me.avatar}
                  </motion.div>

                  <h1 className={styles.joinedHeadline}>אתה בפנים! 🎉</h1>
                  <div className={styles.playerNameDisplay} style={{ color: me.color }}>
                    {me.name}
                  </div>

                  {!hostConnected ? (
                    <div className={styles.warningBox}>
                      הטלוויזיה מנותקת, ממתינים לחזרת המארח...
                    </div>
                  ) : (
                    <div className={styles.statusPill}>
                      <span
                        className={styles.statusDot}
                        style={{
                          backgroundColor: socketConnected
                            ? 'var(--neon-lime)'
                            : 'var(--neon-amber)',
                          boxShadow: socketConnected ? '0 0 8px var(--neon-lime)' : 'none',
                        }}
                      />
                      {socketConnected ? 'מחובר ללובי' : 'מתחבר מחדש...'}
                    </div>
                  )}

                  <p className={styles.subtitle}>
                    {phase === 'playing'
                      ? 'הערב התחיל! הביטו למסך הטלוויזיה.'
                      : `ממתינים לתחילת המשחק (${rosterCount} שחקנים בלובי)`}
                  </p>

                  <Button variant="ghost" size="sm" onClick={handleLeaveRoom}>
                    יציאה מהחדר
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}

        {step === 'replaced' && (
          <Card glow="pink">
            <div className={styles.controllerView}>
              <div className={styles.bigAvatar} style={{ color: 'var(--neon-red)' }}>
                📱
              </div>
              <h1 className={styles.title}>התחברת ממכשיר אחר</h1>
              <p className={styles.subtitle}>{error}</p>
              <Button variant="primary" size="lg" fullWidth onClick={() => setStep('code')}>
                חזרה למסך הכניסה
              </Button>
            </div>
          </Card>
        )}
      </div>

      <footer className={styles.footerNote}>שמור את הדף פתוח — המסך יישאר ער אוטומטית</footer>
    </main>
  );
}
