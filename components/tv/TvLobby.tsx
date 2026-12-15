'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import gsap from 'gsap';
import { Button, Card } from '@/components/ui';
import {
  addOrReconnectPlayer,
  approveTakeoverRequest,
  canStartGame,
  createRoomState,
  generateRoomCode,
  HostRoomState,
  rejectTakeoverRequest,
  removePlayer,
  setPlayerConnection,
  setRoomPhase,
  toPublicRoomState,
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
  PongMessage,
  PROTOCOL_VERSION,
  SessionReplacedMessage,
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
import { clearHostRoomBackup, loadHostRoomBackup, saveHostRoomBackup } from '@/lib/storage';
import { useWakeLock } from '@/lib/wakeLock';
import { PixiBackdrop } from './PixiBackdrop';
import { EmptyPlayerSlot, PlayerTile } from './PlayerTile';
import { QrDisplay } from './QrDisplay';
import styles from './TvLobby.module.css';

export function TvLobby() {
  const [room, setRoom] = useState<HostRoomState | null>(null);
  const [backupPrompt, setBackupPrompt] = useState<HostRoomState | null>(null);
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const splashRef = useRef<HTMLDivElement | null>(null);

  const supabaseConfigured = isSupabaseConfigured();
  useWakeLock(Boolean(room));

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  // M5: Animated intro splash screen
  useEffect(() => {
    const el = splashRef.current;
    if (!showSplash || !el) return;
    const tl = gsap.timeline({
      onComplete: () => setShowSplash(false),
    });
    tl.fromTo(
      el.querySelector('[data-splash-logo]'),
      { scale: 0.72, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.55, ease: 'back.out(1.6)' },
    ).to(el, { opacity: 0, duration: 0.35, delay: 0.45, ease: 'power2.out' });

    return () => {
      tl.kill();
    };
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
      setBackupPrompt(backup.room);
    } else {
      void allocateUniqueRoom();
    }
  }, [allocateUniqueRoom]);

  // M2.4: Debounced localStorage save when room changes
  useEffect(() => {
    if (!room) return;
    const timer = setTimeout(() => {
      saveHostRoomBackup(room);
    }, 300);
    return () => clearTimeout(timer);
  }, [room]);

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
      payload: SessionReplacedMessage | PlayerKickedMessage,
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

        setRoom((prev) => {
          if (!prev) return prev;
          let updated = prev;
          for (const p of prev.players) {
            if (presentPlayerIds.has(p.id)) {
              if (!p.connected) {
                updated = setPlayerConnection(updated, p.id, true);
              }
            } else if (seenPlayersOnceRef.current.has(p.id) && p.connected) {
              updated = setPlayerConnection(updated, p.id, false);
            }
          }
          return updated;
        });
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
      });

      if (outcome.status === 'accepted') {
        seenPlayersOnceRef.current.add(outcome.player.id);
        setRoom(outcome.room);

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
        const rejectedPayload: JoinRejectedMessage = {
          v: PROTOCOL_VERSION,
          type: 'JOIN_REJECTED',
          reason: outcome.reason,
          message: outcome.message,
          sessionId: msg.sessionId,
        };
        void sendToHandshake(current.code, msg.handshakeId, 'JOIN_REJECTED', rejectedPayload);
      }
    });

    onMessage<ActionChannelMessage>(actionsCh, 'PING', (msg) => {
      if (disposed || !isValidProtocolMessage(msg) || msg.type !== 'PING') return;
      if (msg.playerId) {
        seenPlayersOnceRef.current.add(msg.playerId);
        setRoom((prev) => (prev ? setPlayerConnection(prev, msg.playerId!, true) : prev));
      }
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
      publicChannelRef.current = null;
      actionsChannelRef.current = null;
      void publicCh.unsubscribe();
      void actionsCh.unsubscribe();
    };
  }, [activeCode, broadcastPublicState, sendToHandshake, sendToPlayerPrivate]);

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
      // Ignore browser blocks
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundManager.setMuted(next);
  };

  const handleRemovePlayer = (playerId: string) => {
    if (!room) return;
    soundManager.play('click');
    const target = room.players.find((p) => p.id === playerId);
    setRoom((prev) => (prev ? removePlayer(prev, playerId) : prev));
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

  const handlePhaseTransition = (nextPhase: 'lobby' | 'playing') => {
    if (!room) return;
    soundManager.play('transition');
    if (stageRef.current) {
      gsap.fromTo(
        stageRef.current,
        { opacity: 0.35, scale: 0.98 },
        { opacity: 1, scale: 1, duration: 0.4, ease: 'power2.out' },
      );
    }
    setRoom((prev) => (prev ? setRoomPhase(prev, nextPhase) : prev));
  };

  const handleStartFresh = () => {
    soundManager.play('click');
    clearHostRoomBackup();
    setBackupPrompt(null);
    void allocateUniqueRoom();
  };

  const handleContinueBackup = () => {
    if (!backupPrompt) return;
    soundManager.play('transition');
    const restored: HostRoomState = {
      ...backupPrompt,
      // On TV refresh, players start disconnected until their auto-reconnect / Presence arrives
      players: backupPrompt.players.map((p) => ({ ...p, connected: false })),
      pendingTakeovers: [],
    };
    backupPrompt.players.forEach((p) => seenPlayersOnceRef.current.add(p.id));
    setBackupPrompt(null);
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
  const realtimeReady = channelReady && supabaseConfigured;

  return (
    <>
      <PixiBackdrop lowQuality={lowQuality} onQualityDrop={() => setLowQuality(true)} />

      {showSplash && (
        <div
          ref={splashRef}
          className={styles.splashOverlay}
          onClick={() => setShowSplash(false)}
          role="presentation"
        >
          <div className={styles.splashLogo} data-splash-logo="">
            מגה גיים
          </div>
          <p className={styles.splashSub}>מכין את הבמה...</p>
        </div>
      )}

      <main className={styles.page}>
        <header className={styles.topBar}>
          <div className={styles.brandGroup}>
            <Link href="/" className={styles.brandTitle}>
              מגה גיים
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
          </div>

          <div className={styles.controls}>
            <Button variant="ghost" size="sm" onClick={toggleMute}>
              {muted ? '🔇 מושתק' : '🔊 צלילים פעילים'}
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleFullscreen}>
              {isFullscreen ? 'יציאה ממסך מלא' : '⛶ מסך מלא'}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleStartFresh}>
              חדר חדש
            </Button>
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
          <div ref={stageRef} className={styles.mainGrid}>
            <Card glow="cyan" className={styles.joinPanel}>
              <p className={styles.joinInstruction}>היכנסו לאתר והקלידו את הקוד</p>

              <QrDisplay joinUrl={fullJoinUrl} />

              <div className={styles.codeBox}>
                <div className={styles.codeLabel}>קוד החדר</div>
                <div className={styles.roomCode} data-testid="tv-room-code">
                  {room.code}
                </div>
              </div>

              <div className={styles.shortLink}>{displayShortUrl || joinPath}</div>
            </Card>

            {room.phase === 'lobby' ? (
              <Card className={styles.lobbyPanel}>
                <div className={styles.lobbyHeader}>
                  <h1 className={styles.lobbyTitle}>לובי השחקנים</h1>
                  <div className={styles.playerCounter}>
                    {room.players.length} / {room.maxPlayers} שחקנים (מחוברים: {connectedCount})
                  </div>
                </div>

                <div className={styles.playersGrid}>
                  {room.players.map((player) => (
                    <PlayerTile key={player.id} player={player} onRemove={handleRemovePlayer} />
                  ))}
                  {Array.from({ length: emptySlotsCount }).map((_, idx) => (
                    <EmptyPlayerSlot key={`empty-${idx}`} />
                  ))}
                </div>

                <div className={styles.lobbyFooter}>
                  <span className={styles.minPlayersNote}>
                    {canStartGame(room)
                      ? 'הכול מוכן! אפשר להתחיל את הערב.'
                      : `נדרשים לפחות ${room.minPlayers} שחקנים כדי להתחיל`}
                  </span>
                  <Button
                    variant="success"
                    size="xl"
                    disabled={!canStartGame(room)}
                    onClick={() => handlePhaseTransition('playing')}
                  >
                    התחילו 🚀
                  </Button>
                </div>
              </Card>
            ) : (
              <Card glow="pink" className={styles.playingStage}>
                <h1 className={styles.playingTitle}>הערב מתחיל! 🎮</h1>
                <p className={styles.playingSub}>
                  שלב 1 הושלם בהצלחה — כל השחקנים מחוברים ללובי ומוכנים למשחקים הבאים.
                </p>
                <div className={styles.playingRoster}>
                  {room.players.map((p) => (
                    <span
                      key={p.id}
                      className={styles.playingChip}
                      style={{
                        borderColor: p.connected ? p.color : 'var(--border-subtle)',
                        opacity: p.connected ? 1 : 0.45,
                      }}
                    >
                      <span>{p.avatar}</span>
                      <span>{p.name}</span>
                    </span>
                  ))}
                </div>
                <Button variant="ghost" size="lg" onClick={() => handlePhaseTransition('lobby')}>
                  חזרה ללובי
                </Button>
              </Card>
            )}
          </div>
        )}
      </main>

      {backupPrompt && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <Card glow="cyan" className={styles.modalCard}>
            <h2 className={styles.modalTitle}>נמצא ערב קודם, להמשיך?</h2>
            <p className={styles.modalText}>
              חדר <strong>{backupPrompt.code}</strong> עם {backupPrompt.players.length} שחקנים נשמר
              בדפדפן. המשך יחזיר את כולם אוטומטית בלי סריקה מחדש.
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
