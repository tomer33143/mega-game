'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorldPicture } from '@/components/world/WorldBackdrop';
import type {
  PrivateMiniState,
  PrivateShooterState,
  PrivateSnakeState,
  PrivateSoccerState,
  PublicMiniState,
  RtcAnswerMessage,
  ShooterAbility,
} from '@/lib/protocol';
import { BTN_A } from '@/lib/minigames/core';
import { aimOf, SOCCER_STICK, STICK_FEEL } from '@/lib/minigames/controls/joystick';
import {
  LINK_OPEN_TIMEOUT_MS,
  openPhoneLink,
  packInput,
  type PhoneLink,
} from '@/lib/minigames/net/rtc';
import {
  MINI_INPUT_FALLBACK_HZ,
  MINI_INPUT_GAP_MS,
  MINI_INPUT_HZ,
  SHOOTER_HP,
  SHOOTER_MAGAZINE,
  SHOOTER_RELOAD_MS,
  SOCCER_BUFFER_MS,
  SOCCER_DASH_COOLDOWN_MS,
} from '@/lib/economy/config';
import { TEAM_COLOR } from '@/components/tv/minigames/drawSoccer';
import { useHostClock } from '@/components/ui/useHostClock';
import { useWakeLock } from '@/lib/wakeLock';
import { Joystick } from './Joystick';
import styles from './MiniController.module.css';

/**
 * Stage 11: the phone as a gamepad for the mini games. A full-screen layer of its own
 * (outside the page's FitBox): first full screen, then "turn sideways", then a
 * floating joystick on the left and buttons on the right. The joystick goes 30 times
 * a second (and at once on a change) over a WebRTC data channel straight to the TV;
 * while that link is missing or silent it goes over the room channel at 8 Hz (the TV
 * shows "slow connection") and a new link is opened. Once the round runs, nothing takes
 * the controls off the screen: leaving full screen only brings up a small ⛶ button.
 */

const ABILITY_ICON: Record<ShooterAbility, string> = {
  missile: '🚀',
  bomb: '💣',
  ricochet: '🪃',
  heal: '❤️',
};
const ABILITY_NAME: Record<ShooterAbility, string> = {
  missile: 'טיל',
  bomb: 'פצצה',
  ricochet: 'קפיצות',
  heal: 'ריפוי',
};

const buzz = (ms: number | number[] = 10) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // No vibration.
  }
};

/** Keep the finger's events on the button (never fails a press if the browser refuses). */
const capture = (e: React.PointerEvent) => {
  try {
    (e.target as Element).setPointerCapture?.(e.pointerId);
  } catch {
    // No active pointer (a synthetic event): fine.
  }
};

const fsSupported = () =>
  typeof document !== 'undefined' &&
  typeof document.documentElement.requestFullscreen === 'function';

async function goFullscreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Refused (iPhone Safari has no full screen for pages): the CSS layer still fills.
  }
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.('landscape');
  } catch {
    // Most browsers only lock in full screen, some never: the rotate sign covers it.
  }
}

function useLandscape(): boolean {
  const [land, setLand] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape)');
    const on = () => setLand(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    window.addEventListener('resize', on);
    return () => {
      mq.removeEventListener?.('change', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return land;
}

function useFullscreen(): boolean {
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    on();
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  return fs;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export interface MiniControllerProps {
  view: PublicMiniState;
  me: PrivateMiniState | null;
  meId: string;
  color: string;
  title: string;
  onAction: (action: unknown) => void;
  onRtcOffer: (linkId: string, sdp: string) => void;
  rtcAnswer: RtcAnswerMessage | null;
}

export function MiniController(props: MiniControllerProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useWakeLock(true);
  if (!mounted) return null;
  return createPortal(<Controller {...props} />, document.body);
}

function Controller({
  view,
  me,
  meId,
  color,
  title,
  onAction,
  onRtcOffer,
  rtcAnswer,
}: MiniControllerProps) {
  const worldPicture = useWorldPicture('arcade', 0.5);
  const landscape = useLandscape();
  const fullscreen = useFullscreen();
  const [skipFs, setSkipFs] = useState(() => !fsSupported());
  const hostNow = useHostClock(view.now, true, 200);
  const shooter = view.kind === 'shooter';
  const snakeMe = me && me.game === 'snake' ? (me as PrivateSnakeState) : null;
  const shootMe = me && me.game === 'shooter' ? (me as PrivateShooterState) : null;
  const soccerMe = me && me.game === 'soccer' ? (me as PrivateSoccerState) : null;
  const soccer = view.kind === 'soccer';
  const myTeam = soccer ? (view.teams?.[meId] ?? soccerMe?.team ?? null) : null;

  // While this layer is up the page under it never scrolls or bounces.
  useEffect(() => {
    document.documentElement.classList.add(styles.lockedRoot);
    return () => document.documentElement.classList.remove(styles.lockedRoot);
  }, []);

  // Back out of full screen when the game ends (the next screens are normal pages).
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [],
  );

  // --- soccer: is the ball at my feet? -------------------------------------------------
  // The TV says so on the link the moment it changes; the private view (slower) is the
  // fallback, and is not trusted for a moment after the link said otherwise.
  const [hasBall, setHasBall] = useState(false);
  const hintAtRef = useRef(0);
  const hintRef = useRef((m: unknown[]) => {
    hintAtRef.current = Date.now();
    setHasBall(m[1] === 1);
  });
  const privBall = soccerMe?.hasBall ?? false;
  useEffect(() => {
    if (Date.now() - hintAtRef.current > 1500) setHasBall(privBall);
  }, [privBall, soccerMe]);
  const hadBall = useRef(false);
  const pressedAAt = useRef(0);
  useEffect(() => {
    if (hasBall && !hadBall.current) buzz([18, 30, 18]);
    // Gone without a kick: someone took it.
    if (!hasBall && hadBall.current && Date.now() - pressedAAt.current > 600) buzz(70);
    hadBall.current = hasBall;
  }, [hasBall]);

  // --- the link ----------------------------------------------------------------------
  const linkRef = useRef<PhoneLink | null>(null);
  const [open, setOpen] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const offerRef = useRef(onRtcOffer);
  offerRef.current = onRtcOffer;
  useEffect(() => {
    let mounted = true;
    let gen = 0;
    let tries = 0;
    let startedAt = 0;
    let deadSince = 0;
    const connect = async () => {
      const mine = ++gen;
      tries += 1;
      startedAt = Date.now();
      linkRef.current?.close();
      linkRef.current = null;
      const l = await openPhoneLink({
        sendOffer: (id, sdp) => offerRef.current(id, sdp),
        onHint: (m) => hintRef.current(m),
        onStatus: (s) => {
          if (mounted && mine === gen && s === 'open') tries = 0;
        },
      });
      if (!mounted || mine !== gen) l?.close();
      else linkRef.current = l;
    };
    void connect();
    // Watch the link: dead or silent, the room channel carries the joystick (see
    // `sendInput`) and a new link is opened.
    const watch = setInterval(() => {
      const now = Date.now();
      const good = linkRef.current?.alive() ?? false;
      setOpen(good);
      setConnecting(now - startedAt < LINK_OPEN_TIMEOUT_MS);
      if (good) {
        deadSince = 0;
        return;
      }
      if (!deadSince) deadSince = now;
      if (now - startedAt > LINK_OPEN_TIMEOUT_MS + 1000 && now - deadSince > 2000 && tries < 6)
        void connect();
    }, 300);
    return () => {
      mounted = false;
      clearInterval(watch);
      linkRef.current?.close();
      linkRef.current = null;
    };
  }, []);
  useEffect(() => {
    const l = linkRef.current;
    if (rtcAnswer && l && rtcAnswer.linkId === l.linkId) void l.accept(rtcAnswer.sdp);
  }, [rtcAnswer]);

  // --- input state, sent on a fixed beat -----------------------------------------------
  // `seq` starts from the clock, so a phone that reloads mid-round is ahead of what it sent
  // before (the TV takes only newer messages).
  const inp = useRef({ x: 0, y: 0, b: 0, ax: 0, ay: 0, f: 0, u: 0, seq: 0 });
  if (!inp.current.seq) inp.current.seq = Math.floor(Date.now() / 10);
  const aimHold = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The host's counters are the floor: a reloaded phone carries on from them.
  const counters = shootMe ?? soccerMe;
  useEffect(() => {
    if (!counters) return;
    inp.current.f = Math.max(inp.current.f, counters.shots);
    inp.current.u = Math.max(inp.current.u, counters.uses);
  }, [counters]);

  const actRef = useRef(onAction);
  actRef.current = onAction;
  const sending = view.phase === 'countdown' || view.phase === 'play';
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  const sentAt = useRef({ link: 0, room: 0 });
  /** Sends the joystick now. `urgent`: a press or a release, not just a small move. */
  const sendInput = useCallback((urgent: boolean) => {
    if (!sendingRef.current) return;
    const now = Date.now();
    const sent = sentAt.current;
    const l = linkRef.current;
    const alive = l?.alive() ?? false;
    const viaRoom = !alive && now - sent.room >= (urgent ? 60 : 1000 / MINI_INPUT_FALLBACK_HZ);
    const viaLink = !!l && (urgent || now - sent.link >= MINI_INPUT_GAP_MS);
    if (!viaRoom && !viaLink) return;
    const i = inp.current;
    i.seq += 1;
    const msg = { seq: i.seq, x: i.x, y: i.y, b: i.b, ax: i.ax, ay: i.ay, f: i.f, u: i.u };
    if (viaLink && l.send(packInput(msg))) sent.link = now;
    if (viaRoom) {
      sent.room = now;
      actRef.current({ type: 'input', ...msg });
    }
  }, []);
  useEffect(() => {
    if (!sending) return;
    const t = setInterval(() => sendInput(false), 1000 / MINI_INPUT_HZ);
    return () => clearInterval(t);
  }, [sending, sendInput]);
  // The page goes to the background: let go of everything, so nobody runs on alone.
  useEffect(() => {
    const drop = () => {
      if (document.visibilityState !== 'hidden') return;
      Object.assign(inp.current, { x: 0, y: 0, b: 0, ax: 0, ay: 0 });
      setBoosting(false);
      sendInput(true);
    };
    document.addEventListener('visibilitychange', drop);
    return () => document.removeEventListener('visibilitychange', drop);
  }, [sendInput]);

  // --- ready: sent once the phone is sideways (and in full screen, or skipped) ----------
  const placed = landscape && (fullscreen || skipFs);
  const amReady = view.ready.includes(meId);
  useEffect(() => {
    if (view.phase !== 'ready' || !placed || amReady) return;
    actRef.current({ type: 'ready' });
    const t = setInterval(() => actRef.current({ type: 'ready' }), 2500);
    return () => clearInterval(t);
  }, [view.phase, placed, amReady]);

  // --- joystick ----------------------------------------------------------------------------
  const onStick = useCallback(
    (x: number, y: number, edge: boolean) => {
      inp.current.x = x;
      inp.current.y = y;
      sendInput(edge);
    },
    [sendInput],
  );

  // --- buttons -------------------------------------------------------------------------------
  const canBoost = snakeMe?.canBoost ?? true;
  const [boosting, setBoosting] = useState(false);
  const boostDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    buzz();
    inp.current.b |= BTN_A;
    sendInput(true);
    setBoosting(true);
  };
  const boostUp = () => {
    inp.current.b &= ~BTN_A;
    sendInput(true);
    setBoosting(false);
  };

  const fireStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const [aim, setAim] = useState<{ ax: number; ay: number } | null>(null);
  const fireDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    fireStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    buzz();
  };
  const fireMove = (e: React.PointerEvent) => {
    const s = fireStart.current;
    if (!s || s.id !== e.pointerId) return;
    const a = aimOf(s.x, s.y, e.clientX, e.clientY);
    inp.current.ax = a.ax;
    inp.current.ay = a.ay;
    setAim(a.aiming ? a : null);
  };
  const fireUp = (e: React.PointerEvent) => {
    const s = fireStart.current;
    if (!s || s.id !== e.pointerId) return;
    fireStart.current = null;
    inp.current.f += 1;
    sendInput(true);
    setAim(null);
    // Keep the aim a moment, so the shot goes where it was dragged.
    if (aimHold.current) clearTimeout(aimHold.current);
    aimHold.current = setTimeout(() => {
      inp.current.ax = 0;
      inp.current.ay = 0;
    }, 300);
  };
  const ability = shootMe?.ability ?? null;
  const useAbility = () => {
    if (!ability) return;
    buzz();
    inp.current.u += 1;
    sendInput(true);
  };

  // Soccer: A kicks with the ball and steals without it; B dashes (with a cool down,
  // shown on the button; a tap while it cools does nothing).
  const [pressed, setPressed] = useState<'a' | 'dash' | null>(null);
  const [dashAt, setDashAt] = useState(0);
  const dashCooling = soccer && Date.now() - dashAt < SOCCER_DASH_COOLDOWN_MS;
  const tapA = (e: React.PointerEvent) => {
    capture(e);
    buzz(hasBall ? 22 : 10);
    pressedAAt.current = Date.now();
    inp.current.f += 1;
    sendInput(true);
    setPressed('a');
  };
  const tapDash = (e: React.PointerEvent) => {
    capture(e);
    // A tap just before the cool down ends counts (the TV holds it until then).
    const readyAt = dashAt + SOCCER_DASH_COOLDOWN_MS;
    if (readyAt - Date.now() > SOCCER_BUFFER_MS) return;
    buzz(14);
    inp.current.u += 1;
    sendInput(true);
    setDashAt(Math.max(Date.now(), readyAt));
    setPressed('dash');
  };
  const untap = () => setPressed(null);
  // Redraw when the cool down ends.
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!dashAt) return;
    const t = setTimeout(() => redraw((n) => n + 1), SOCCER_DASH_COOLDOWN_MS + 20);
    return () => clearTimeout(t);
  }, [dashAt]);
  const teamPick = soccer && view.phase === 'ready' && (
    <TeamPick
      view={view}
      meId={meId}
      team={myTeam}
      onTeam={(team) => {
        buzz();
        actRef.current({ type: 'team', team });
      }}
      onSplit={() => {
        buzz();
        actRef.current({ type: 'split' });
      }}
    />
  );

  // --- what to show --------------------------------------------------------------------------
  const style = {
    ['--me' as string]: myTeam ? TEAM_COLOR[myTeam] : color,
    ['--world' as string]: worldPicture ?? 'none',
  } as React.CSSProperties;
  if (!fullscreen && !skipFs && view.phase === 'ready') {
    return (
      <div className={styles.layer} style={style}>
        <div className={styles.gate}>
          <b className={styles.gateTitle}>{title}</b>
          {teamPick}
          <button
            type="button"
            className={styles.fsButton}
            onClick={() => {
              buzz();
              void goFullscreen();
            }}
          >
            ⛶ מסך מלא ומתחילים
          </button>
          <span className={styles.gateHint}>ג׳ויסטיק משמאל, כפתורים מימין. הטלפון לרוחב.</span>
          <button type="button" className={styles.skip} onClick={() => setSkipFs(true)}>
            להמשיך בלי מסך מלא
          </button>
        </div>
      </div>
    );
  }
  const left = view.phase === 'play' ? view.endsAt - hostNow : null;
  const dead = me && !me.alive && view.phase === 'play';
  const respawnIn = me?.respawnAt ? me.respawnAt - hostNow : 0;
  const readyCount = view.ready.length;

  return (
    <div className={styles.layer} style={style} data-kind={view.kind}>
      <div className={styles.hud}>
        <span className={styles.timer}>{left !== null ? `⏱ ${clock(left)}` : title}</span>
        {snakeMe && (
          <span className={styles.stats}>
            <b>📏 {snakeMe.len}</b>
            <span>🏆 {snakeMe.best}</span>
            <span>⚔️ {snakeMe.kills}</span>
          </span>
        )}
        {shootMe && (
          <span className={styles.stats}>
            <span className={styles.hearts}>
              {Array.from({ length: SHOOTER_HP }, (_, i) => (
                <i key={i} data-on={i < shootMe.hp ? '' : undefined} />
              ))}
            </span>
            <span>🎯 {shootMe.kills}</span>
            <span>💀 {shootMe.deaths}</span>
          </span>
        )}
        {soccerMe && (
          <span className={styles.stats}>
            <b dir="ltr" className={styles.soccerScore}>
              <i style={{ color: TEAM_COLOR.red }}>{view.score?.red ?? 0}</i> :{' '}
              <i style={{ color: TEAM_COLOR.blue }}>{view.score?.blue ?? 0}</i>
            </b>
            <span>⚽ {soccerMe.goals}</span>
            <span>🅰️ {soccerMe.assists}</span>
            {hostNow < soccerMe.dizzyUntil && <span>💫</span>}
            {hasBall && <span className={styles.ballTag}>⚽ אצלך</span>}
          </span>
        )}
        <span className={styles.net} data-slow={open ? undefined : ''}>
          {open ? '⚡' : connecting ? '…' : '🐢 איטי'}
        </span>
      </div>

      <Joystick feel={soccer ? SOCCER_STICK : STICK_FEEL} onChange={onStick} />
      {!fullscreen && fsSupported() && view.phase !== 'over' && (
        <button
          type="button"
          className={styles.fsSmall}
          aria-label="מסך מלא"
          onClick={() => void goFullscreen()}
        >
          ⛶
        </button>
      )}

      <div className={styles.buttons}>
        {view.kind === 'snake' && (
          <button
            type="button"
            className={styles.boost}
            data-off={canBoost ? undefined : ''}
            data-on={boosting && canBoost ? '' : undefined}
            onPointerDown={boostDown}
            onPointerUp={boostUp}
            onPointerCancel={boostUp}
          >
            <span>⚡</span>
            <small>{canBoost ? 'האצה' : 'קצר מדי'}</small>
          </button>
        )}
        {soccer && (
          <>
            <button
              type="button"
              className={styles.dash}
              data-on={pressed === 'dash' ? '' : undefined}
              data-cool={dashCooling ? '' : undefined}
              onPointerDown={tapDash}
              onPointerUp={untap}
              onPointerCancel={untap}
            >
              {dashCooling && (
                <i className={styles.coolClip}>
                  <i
                    key={dashAt}
                    className={styles.cool}
                    style={{ animationDuration: `${SOCCER_DASH_COOLDOWN_MS}ms` }}
                  />
                </i>
              )}
              <span>💨</span>
              <small>דאש</small>
            </button>
            <button
              type="button"
              className={styles.kick}
              data-ball={hasBall ? '' : undefined}
              data-on={pressed === 'a' ? '' : undefined}
              onPointerDown={tapA}
              onPointerUp={untap}
              onPointerCancel={untap}
            >
              <span>{hasBall ? '⚽' : '🦶'}</span>
              <small>{hasBall ? 'בעיטה' : 'חטיפה'}</small>
              <em>{hasBall ? 'הכדור אצלך!' : 'קרוב ליריב/ה עם הכדור'}</em>
            </button>
          </>
        )}
        {shooter && shootMe && (
          <>
            <button
              type="button"
              className={styles.ability}
              data-full={ability ? '' : undefined}
              onPointerDown={useAbility}
            >
              <span>{ability ? ABILITY_ICON[ability] : '✦'}</span>
              <small>{ability ? ABILITY_NAME[ability] : 'יכולת'}</small>
            </button>
            <FireButton
              me={shootMe}
              hostNow={hostNow}
              aim={aim}
              onDown={fireDown}
              onMove={fireMove}
              onUp={fireUp}
            />
          </>
        )}
      </div>

      {view.phase === 'ready' && (
        <div className={styles.cover}>
          <b>{amReady ? 'מוכנים! ✅' : 'מתכוננים...'}</b>
          {teamPick}
          <span>
            מחכים לכולם ({readyCount}/{view.playerIds.length}) · מתחילים לבד בעוד{' '}
            {Math.max(0, Math.ceil((view.readyUntil - hostNow) / 1000))}
          </span>
          <small>אפשר כבר לנסות את הג׳ויסטיק</small>
        </div>
      )}
      {view.phase === 'countdown' && (
        <div className={styles.countdown} key={Math.ceil((view.countdownEnds - hostNow) / 1000)}>
          {Math.max(1, Math.ceil((view.countdownEnds - hostNow) / 1000))}
        </div>
      )}
      {dead && (
        <div className={styles.deadCover}>
          <b>💥 נפסלת!</b>
          <span>חוזר/ת בעוד {Math.max(0, Math.ceil(respawnIn / 1000))}</span>
        </div>
      )}
      {view.phase === 'over' && (
        <div className={styles.cover}>
          <b>🏁 הסיבוב נגמר!</b>
          <span>התוצאות על המסך הגדול</span>
        </div>
      )}
      {!landscape && <RotateSign style={style} />}
    </div>
  );
}

function FireButton({
  me,
  hostNow,
  aim,
  onDown,
  onMove,
  onUp,
}: {
  me: PrivateShooterState;
  hostNow: number;
  aim: { ax: number; ay: number } | null;
  onDown: (e: React.PointerEvent) => void;
  onMove: (e: React.PointerEvent) => void;
  onUp: (e: React.PointerEvent) => void;
}) {
  const reloading = me.reloadUntil !== null;
  const progress = reloading
    ? 1 - Math.max(0, Math.min(1, (me.reloadUntil! - hostNow) / SHOOTER_RELOAD_MS))
    : 1;
  const C = 2 * Math.PI * 46;
  return (
    <button
      type="button"
      className={styles.fire}
      data-reload={reloading ? '' : undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <svg viewBox="0 0 100 100" className={styles.ring} aria-hidden>
        {reloading ? (
          <circle
            cx="50"
            cy="50"
            r="46"
            className={styles.reloadArc}
            strokeDasharray={`${C * progress} ${C}`}
          />
        ) : (
          Array.from({ length: SHOOTER_MAGAZINE }, (_, i) => {
            const a = -Math.PI / 2 + (i / SHOOTER_MAGAZINE) * Math.PI * 2;
            return (
              <circle
                key={i}
                cx={50 + Math.cos(a) * 46}
                cy={50 + Math.sin(a) * 46}
                r="5"
                className={styles.pip}
                data-on={i < me.ammo ? '' : undefined}
              />
            );
          })
        )}
      </svg>
      <span>{reloading ? '⟳' : '🔥'}</span>
      <small>{reloading ? 'טוען...' : `${me.ammo} / ${SHOOTER_MAGAZINE}`}</small>
      {aim && (
        <i
          className={styles.aim}
          style={{ transform: `rotate(${Math.atan2(aim.ay, aim.ax)}rad)` }}
          aria-hidden
        />
      )}
    </button>
  );
}

function TeamPick({
  view,
  meId,
  team,
  onTeam,
  onSplit,
}: {
  view: PublicMiniState;
  meId: string;
  team: 'red' | 'blue' | null;
  onTeam: (t: 'red' | 'blue') => void;
  onSplit: () => void;
}) {
  const teams = view.teams ?? {};
  const count = (t: 'red' | 'blue') => view.playerIds.filter((id) => teams[id] === t).length;
  return (
    <div className={styles.teamPick}>
      <div className={styles.teamRow}>
        {(['red', 'blue'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={styles.teamBtn}
            data-on={team === t ? '' : undefined}
            style={{ ['--team' as string]: TEAM_COLOR[t] }}
            onClick={() => onTeam(t)}
          >
            {t === 'red' ? 'אדומים' : 'כחולים'} · {count(t)}
            {team === t && ' ✓'}
          </button>
        ))}
      </div>
      {view.teamsProblem && <small className={styles.teamWarn}>⚠️ {view.teamsProblem}</small>}
      <button type="button" className={styles.splitBtn} onClick={onSplit}>
        🎲 חלק אותנו
      </button>
      <span hidden>{meId}</span>
    </div>
  );
}

function RotateSign({ style }: { style: React.CSSProperties }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className={styles.layer} style={style}>
      <div className={styles.rotate}>
        <div className={styles.rotPhone} aria-hidden />
        <b>מסובבים את הטלפון לרוחב</b>
        {late && (
          <small>המסך לא מסתובב? כבו את נעילת הסיבוב (🔒) במרכז הבקרה או בהגדרות המהירות.</small>
        )}
      </div>
    </div>
  );
}
