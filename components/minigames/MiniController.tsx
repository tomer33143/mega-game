'use client';

import { fsSupported, goFullscreen, useFullscreen, useLandscape } from './fullscreen';
import { usePhoneLink } from './usePhoneLink';
import { line } from '@/lib/net/line';
import { flagBits } from '@/lib/games/flag/bits';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorldPicture } from '@/components/world/WorldBackdrop';
import type {
  PrivateBrawlState,
  PrivateFlagState,
  PrivateHexState,
  PrivatePongState,
  PrivateRaceState,
  PrivateMiniState,
  PrivateShooterState,
  PrivateSnakeState,
  PrivateSoccerState,
  PrivateVolleyState,
  PublicMiniState,
  ShooterAbility,
  VolleyHint,
} from '@/lib/protocol';
import { BTN_A, BTN_B, STEP_MS } from '@/lib/minigames/core';
import { aimOf, SOCCER_STICK, STICK_FEEL } from '@/lib/minigames/controls/joystick';
import { packInput, type SendDescription } from '@/lib/minigames/net/rtc';
import {
  BRAWL_BUFFER_TICKS,
  FLAG_DASH,
  HEX_JUMP,
  HEX_PUSH,
  BRAWL_DASH,
  BRAWL_PUNCH,
  RACE_INPUT_GAP_MS,
  RACE_INPUT_HZ,
  MINI_INPUT_GAP_MS,
  MINI_INPUT_HZ,
  PONG_LIVES,
  SHOOTER_MAGAZINE,
  SHOOTER_RELOAD_MS,
  SOCCER_BUFFER_MS,
  SOCCER_DASH_COOLDOWN_MS,
} from '@/lib/economy/config';
import { TEAM_COLOR } from '@/components/tv/minigames/drawSoccer';
import { pctColor } from '@/components/tv/minigames/drawBrawl';
import { useHostClock } from '@/components/ui/useHostClock';
import { setPhonePrefs, usePhonePrefs } from '@/lib/device/phonePrefs';
import { vibrate as buzz } from '@/lib/sound';
import { useWakeLock } from '@/lib/wakeLock';
import { Joystick } from './Joystick';
import { Pedals } from './Pedals';
import { PenaltyPad } from './PenaltyPad';
import { PongMap, PongPad } from './PongPad';
import { SteerWheel } from './SteerWheel';
import styles from './MiniController.module.css';

/**
 * Stage 11: the phone as a gamepad for the mini games. A full-screen layer of its own
 * (outside the page's FitBox): first full screen, then "turn sideways", then a
 * floating joystick on the left and buttons on the right. The joystick goes 30 times
 * a second (and at once on a change) over a WebRTC data channel straight to the TV;
 * while that link is missing or silent it goes on the evening's own line, and a new link
 * is opened. Once the round runs, nothing takes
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

const BRAWL_DASH_MS = Math.round(BRAWL_DASH.cooldown * STEP_MS);
const BRAWL_PUNCH_MS = Math.round(
  (BRAWL_PUNCH.windup + BRAWL_PUNCH.active + BRAWL_PUNCH.recovery) * STEP_MS,
);
const HEX_PUSH_MS = Math.round(HEX_PUSH.cooldown * STEP_MS);
const HEX_JUMP_MS = Math.round((HEX_JUMP.ticks + HEX_JUMP.cooldown) * STEP_MS);
const NO_BALL: VolleyHint = { big: 'set', to: null, mine: false, jump: null };
/** Points may be halves (a shared place). */
const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Keep the finger's events on the button (never fails a press if the browser refuses). */
const capture = (e: React.PointerEvent) => {
  try {
    (e.target as Element).setPointerCapture?.(e.pointerId);
  } catch {
    // No active pointer (a synthetic event): fine.
  }
};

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
  /** Another player's name (who kicks, who keeps). */
  nameOf: (id: string) => string;
  onAction: (action: unknown) => void;
  onRtcOffer: SendDescription;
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
  nameOf,
  onAction,
  onRtcOffer,
}: MiniControllerProps) {
  const worldPicture = useWorldPicture('arcade', 0.5);
  const landscape = useLandscape();
  const prefs = usePhonePrefs();
  const fullscreen = useFullscreen();
  const [skipFs, setSkipFs] = useState(() => !fsSupported());
  const hostNow = useHostClock(view.now, true, 200);
  const shooter = view.kind === 'shooter';
  const snakeMe = me && me.game === 'snake' ? (me as PrivateSnakeState) : null;
  const shootMe = me && me.game === 'shooter' ? (me as PrivateShooterState) : null;
  const soccerMe = me && me.game === 'soccer' ? (me as PrivateSoccerState) : null;
  const brawlMe = me && me.game === 'brawl' ? (me as PrivateBrawlState) : null;
  const raceMe = me && me.game === 'race' ? (me as PrivateRaceState) : null;
  const pongMe = me && me.game === 'pong' ? (me as PrivatePongState) : null;
  const pong = view.kind === 'pong';
  const flagMe = me && me.game === 'capture_flag' ? (me as PrivateFlagState) : null;
  const flag = view.kind === 'capture_flag';
  const hexMe = me && me.game === 'hexfall' ? (me as PrivateHexState) : null;
  const hex = view.kind === 'hexfall';
  const volleyMe = me && me.game === 'volleyball' ? (me as PrivateVolleyState) : null;
  const volley = view.kind === 'volleyball';
  const race = view.kind === 'race';
  const soccer = view.kind === 'soccer';
  const brawl = view.kind === 'brawl';
  /** The roof in teams. */
  const squads = shooter && view.fight === 'teams';
  const sides = soccer || flag || volley || squads;
  const myTeam = sides
    ? (view.teams?.[meId] ??
      soccerMe?.team ??
      flagMe?.team ??
      volleyMe?.team ??
      shootMe?.team ??
      null)
    : null;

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
  // Brawl and the roof: I hit somebody ("+1"), or somebody hit me (a red flash).
  const [felt, setFelt] = useState<{ kind: 'hit' | 'hurt'; n: number; points: number } | null>(
    null,
  );
  const feltAt = useRef(0);
  const feel = useRef((kind: 'hit' | 'hurt', points = 1) => {
    // One blast on several people: their points together.
    const same = Date.now() - feltAt.current < 60;
    feltAt.current = Date.now();
    buzz(kind === 'hit' ? [12, 20, 24] : 75);
    setFelt((f) => ({
      kind,
      n: (f?.n ?? 0) + 1,
      points: points + (same && f?.kind === 'hit' ? f.points : 0),
    }));
  });
  // Race: the boosts in store (the TV says so the moment it changes).
  const [charges, setCharges] = useState(0);
  const chargesAt = useRef(0);
  // Capture the flag: what the big button does here (bits, see `flagBits`).
  const [spot, setSpot] = useState(1);
  const spotAt = useRef(0);
  // Volleyball: what each button does now, and whether the ball is mine.
  const [volleyDo, setVolleyDo] = useState<VolleyHint>(NO_BALL);
  const volleyAt = useRef(0);
  const hintRef = useRef((m: unknown[]) => {
    if (m[0] === 'v') {
      volleyAt.current = Date.now();
      setVolleyDo({
        big: m[1] as VolleyHint['big'],
        to: (m[2] as string) ?? null,
        mine: m[3] === 1,
        jump: (m[4] as VolleyHint['jump']) ?? null,
      });
      return;
    }
    if (m[0] === 'z') {
      spotAt.current = Date.now();
      setSpot(Number(m[1]) || 0);
      return;
    }
    if (m[0] === 'c') {
      chargesAt.current = Date.now();
      setCharges(Number(m[1]) || 0);
      return;
    }
    if (m[0] === 'h') {
      if (race) return buzz(45);
      // Pong: my paddle met the ball, or I missed it.
      if (pong && m[1] === 1) return buzz(16);
      feel.current(m[1] === 1 ? 'hit' : 'hurt', Number(m[2]) || 1);
      return;
    }
    hintAtRef.current = Date.now();
    setHasBall(m[1] === 1);
  });
  const privVolley = volleyMe?.hint;
  useEffect(() => {
    if (privVolley && Date.now() - volleyAt.current > 1500) setVolleyDo(privVolley);
  }, [privVolley]);
  const myBall = volley && view.phase === 'play' && volleyDo.mine;
  const canSpike = volley && view.phase === 'play' && volleyDo.jump === 'attack';
  useEffect(() => {
    if (myBall) buzz([16, 28, 16]);
  }, [myBall]);
  useEffect(() => {
    if (canSpike) buzz([30, 30, 50]);
  }, [canSpike]);
  const privSpot = flagMe ? flagBits(flagMe) : 1;
  useEffect(() => {
    if (Date.now() - spotAt.current > 1500) setSpot(privSpot);
  }, [privSpot, flagMe]);
  const atHome = !!(spot & 1);
  const carrying = !!(spot & 2);
  const inReach = !!(spot & 4);
  const robbed = !!(spot & 8);
  useEffect(() => {
    if (robbed) buzz([70, 60, 70, 60, 70]);
  }, [robbed]);
  useEffect(() => {
    if (carrying) buzz([20, 30, 40]);
  }, [carrying]);
  const privCharges = raceMe?.charges ?? 0;
  useEffect(() => {
    if (Date.now() - chargesAt.current > 1500) setCharges(privCharges);
  }, [privCharges, raceMe]);
  const hadCharges = useRef(0);
  useEffect(() => {
    if (charges > hadCharges.current) buzz([14, 24, 26]);
    hadCharges.current = charges;
  }, [charges]);
  const privBall = soccerMe?.hasBall ?? false;
  useEffect(() => {
    if (Date.now() - hintAtRef.current > 1500) setHasBall(privBall);
  }, [privBall, soccerMe]);
  // Without the link the private view tells the same, a little later.
  const tally = shootMe
    ? {
        hit: squads ? shootMe.hits : shootMe.points + shootMe.deaths,
        hurt: shootMe.alive ? shootMe.max - shootMe.hp : 0,
      }
    : brawlMe
      ? { hit: 0, hurt: brawlMe.pct }
      : null;
  const tallyHit = tally?.hit ?? 0;
  const tallyHurt = tally?.hurt ?? 0;
  const tallyRef = useRef({ hit: tallyHit, hurt: tallyHurt });
  useEffect(() => {
    const was = tallyRef.current;
    tallyRef.current = { hit: tallyHit, hurt: tallyHurt };
    if (Date.now() - feltAt.current < 1500) return;
    if (tallyHit > was.hit) feel.current('hit', tallyHit - was.hit);
    else if (tallyHurt > was.hurt) feel.current('hurt');
  }, [tallyHit, tallyHurt]);
  const hadBall = useRef(false);
  const pressedAAt = useRef(0);
  useEffect(() => {
    if (hasBall && !hadBall.current) buzz([18, 30, 18]);
    // Gone without a kick: someone took it.
    if (!hasBall && hadBall.current && Date.now() - pressedAAt.current > 600) buzz(70);
    hadBall.current = hasBall;
  }, [hasBall]);

  // --- the link ----------------------------------------------------------------------
  const { linkRef, open } = usePhoneLink({
    onRtcOffer,
    onHint: (m) => hintRef.current(m),
  });
  // The same hints come on the evening's line while the game's own link is down.
  useEffect(() => {
    const hear = (m: unknown[]) => hintRef.current(m);
    line.hint = hear;
    return () => {
      if (line.hint === hear) line.hint = null;
    };
  }, []);

  // --- input state, sent on a fixed beat -----------------------------------------------
  // `seq` starts from the clock, so a phone that reloads mid-round is ahead of what it sent
  // before (the TV takes only newer messages).
  const inp = useRef({ x: 0, y: 0, b: 0, ax: 0, ay: 0, f: 0, u: 0, seq: 0 });
  if (!inp.current.seq) inp.current.seq = Math.floor(Date.now() / 10);
  // The host's counters are the floor: a reloaded phone carries on from them.
  const counters = shootMe ?? soccerMe ?? brawlMe ?? flagMe ?? raceMe ?? hexMe ?? volleyMe;
  useEffect(() => {
    if (!counters) return;
    inp.current.f = Math.max(inp.current.f, counters.shots);
    inp.current.u = Math.max(inp.current.u, counters.uses);
  }, [counters]);

  const actRef = useRef(onAction);
  actRef.current = onAction;
  // Capture the flag: the joystick already moves you while the others get ready.
  const warm = (flag || volley) && view.phase === 'ready' && view.ready.includes(meId);
  const sending = warm || view.phase === 'countdown' || view.phase === 'play';
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  const sentAt = useRef({ link: 0, line: 0 });
  /** Sends the joystick now. `urgent`: a press or a release, not just a small move. */
  const sendInput = useCallback(
    (urgent: boolean) => {
      if (!sendingRef.current) return;
      const now = Date.now();
      const sent = sentAt.current;
      const l = linkRef.current;
      const alive = l?.alive() ?? false;
      const i = inp.current;
      // The evening's own line is as good as the game's (it is up before the game starts).
      const gap = race ? RACE_INPUT_GAP_MS : MINI_INPUT_GAP_MS;
      const viaLine = !alive && line.alive() && (urgent || now - sent.line >= gap);
      const viaLink = !!l && (urgent || now - sent.link >= gap);
      if (!viaLine && !viaLink) return;
      i.seq += 1;
      const msg = { seq: i.seq, x: i.x, y: i.y, b: i.b, ax: i.ax, ay: i.ay, f: i.f, u: i.u };
      if (viaLink && l.send(packInput(msg))) sent.link = now;
      if (viaLine) {
        sent.line = now;
        actRef.current({ type: 'input', ...msg });
      }
    },
    [linkRef, race],
  );
  useEffect(() => {
    if (!sending) return;
    const t = setInterval(() => sendInput(false), 1000 / (race ? RACE_INPUT_HZ : MINI_INPUT_HZ));
    return () => clearInterval(t);
  }, [sending, sendInput, race]);
  // The page goes to the background: let go of everything, so nobody runs on alone.
  useEffect(() => {
    const drop = () => {
      if (document.visibilityState !== 'hidden') return;
      Object.assign(inp.current, { x: 0, y: 0, b: 0, ax: 0, ay: 0 });
      setBoosting(false);
      fireStart.current = null;
      setFiring(false);
      setAim(null);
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
    buzz(10);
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
  const [firing, setFiring] = useState(false);
  // Fires the moment it is pressed, at the nearest enemy (the TV aims), and keeps firing
  // while held; dragging meanwhile aims by hand.
  const fireDown = (e: React.PointerEvent) => {
    capture(e);
    fireStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    buzz(10);
    inp.current.f += 1;
    inp.current.b |= BTN_A;
    sendInput(true);
    setFiring(true);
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
    inp.current.b &= ~BTN_A;
    inp.current.ax = 0;
    inp.current.ay = 0;
    sendInput(true);
    setAim(null);
    setFiring(false);
  };
  const ability = shootMe?.ability ?? null;
  const useAbility = (e: React.PointerEvent) => {
    capture(e);
    if (!ability) return;
    buzz(10);
    inp.current.u += 1;
    sendInput(true);
  };

  // Soccer: A kicks with the ball and steals without it; B dashes (with a cool down,
  // shown on the button; a tap while it cools does nothing).
  const [pressed, setPressed] = useState<'a' | 'dash' | null>(null);
  const [dashAt, setDashAt] = useState(0);
  const dashMs = hex
    ? HEX_PUSH_MS
    : brawl
      ? BRAWL_DASH_MS
      : flag
        ? FLAG_DASH.cooldownMs
        : SOCCER_DASH_COOLDOWN_MS;
  const dashEarly = hex
    ? HEX_JUMP.bufferTicks * STEP_MS
    : brawl
      ? BRAWL_BUFFER_TICKS * STEP_MS
      : flag
        ? FLAG_DASH.bufferMs
        : SOCCER_BUFFER_MS;
  const dashCooling = (soccer || brawl || flag || hex) && Date.now() - dashAt < dashMs;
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
    const readyAt = dashAt + dashMs;
    if (readyAt - Date.now() > dashEarly) return;
    buzz(14);
    inp.current.u += 1;
    sendInput(true);
    setDashAt(Math.max(Date.now(), readyAt));
    setPressed('dash');
  };
  // The breaking floor: jump (held: it jumps again on landing) and a light push. Volleyball:
  // the pass waits for the ball while held, and so does the jump.
  const [coolA, setCoolA] = useState(0);
  const holdA = (e: React.PointerEvent) => {
    capture(e);
    buzz(14);
    inp.current.f += 1;
    inp.current.b |= BTN_A;
    sendInput(true);
    setPressed('a');
    if (hex) setCoolA(Date.now());
  };
  const holdB = (e: React.PointerEvent) => {
    capture(e);
    if (hex && dashAt + dashMs - Date.now() > dashEarly) return;
    buzz(14);
    inp.current.u += 1;
    inp.current.b |= BTN_B;
    sendInput(true);
    setPressed('dash');
    if (hex) setDashAt(Math.max(Date.now(), dashAt + dashMs));
  };
  const letGo = () => {
    setPressed(null);
    if (!inp.current.b) return;
    inp.current.b = 0;
    sendInput(true);
  };
  const untap = () => setPressed(null);
  const racing = !!raceMe && raceMe.moment === 'race' && raceMe.finished === null;
  const tapBoost = () => {
    if (!racing || charges < 1) return;
    buzz(30);
    inp.current.f += 1;
    sendInput(true);
    // At once; the TV's word follows.
    chargesAt.current = Date.now();
    hadCharges.current = charges - 1;
    setCharges(charges - 1);
  };
  const [pedal, setPedal] = useState(false);
  const onPedals = useCallback(
    (gas: boolean, brake: boolean) => {
      if (gas || brake) buzz(gas ? 8 : 14);
      inp.current.b = (gas ? BTN_A : 0) | (brake ? BTN_B : 0);
      sendInput(true);
      setPedal(gas || brake);
    },
    [sendInput],
  );
  const boostRef = useRef(tapBoost);
  boostRef.current = tapBoost;
  const onBoost = useCallback(() => boostRef.current(), []);
  // Brawl: punch at once on the press; the ring shows when the next one can come.
  const [punchAt, setPunchAt] = useState(0);
  const tapPunch = (e: React.PointerEvent) => {
    capture(e);
    buzz(14);
    inp.current.f += 1;
    // Held down: punch after punch.
    inp.current.b = BTN_A;
    sendInput(true);
    setPressed('a');
    if (Date.now() - punchAt > BRAWL_PUNCH_MS - dashEarly) setPunchAt(Date.now());
  };
  const endPunch = () => {
    untap();
    if (!inp.current.b) return;
    inp.current.b = 0;
    sendInput(true);
  };
  // The TV refused the dash (dizzy just then): the button is ready again.
  const dashReady = brawlMe?.dashReadyAt ?? 0;
  const brawlUses = brawlMe?.uses ?? 0;
  useEffect(() => {
    if (!brawl) return;
    if (dashReady === 0 && brawlUses >= inp.current.u && Date.now() - dashAt > 700) setDashAt(0);
  }, [brawl, dashReady, brawlUses, brawlMe, dashAt]);
  // Redraw when the cool down ends.
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!dashAt) return;
    const t = setTimeout(() => redraw((n) => n + 1), dashMs + 20);
    return () => clearTimeout(t);
  }, [dashAt, dashMs]);
  const teamPick = sides && view.phase === 'ready' && (
    <TeamPick
      view={view}
      meId={meId}
      team={myTeam}
      onTeam={(team) => {
        buzz(10);
        actRef.current({ type: 'team', team });
      }}
      onSplit={() => {
        buzz(10);
        actRef.current({ type: 'split' });
      }}
    />
  );

  // --- what to show --------------------------------------------------------------------------
  const style = {
    ['--me' as string]: myTeam ? TEAM_COLOR[myTeam] : color,
    ['--world' as string]: worldPicture ?? 'none',
  } as React.CSSProperties;
  const mine = prefs.lefty ? 'מימין' : 'משמאל';
  const other = prefs.lefty ? 'משמאל' : 'מימין';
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
              buzz(10);
              void goFullscreen();
            }}
          >
            ⛶ מסך מלא ומתחילים
          </button>
          <span className={styles.gateHint}>
            {race
              ? `הגה ${mine}, גז וברקס ${other}. `
              : pong
                ? 'שני כפתורים ענקיים, מחזיקים כדי לזוז. '
                : `ג׳ויסטיק ${mine}, כפתורים ${other}. `}
            הטלפון לרוחב.
          </span>
          {!pong && (
            <button
              type="button"
              className={styles.swap}
              onClick={() => {
                buzz(10);
                setPhonePrefs({ lefty: !prefs.lefty });
              }}
            >
              🔁 להחליף צדדים
            </button>
          )}
          <button type="button" className={styles.skip} onClick={() => setSkipFs(true)}>
            להמשיך בלי מסך מלא
          </button>
        </div>
      </div>
    );
  }
  const untilAt = flagMe?.until ?? (soccer ? view.until || null : view.endsAt);
  const left =
    view.phase === 'play' && !race && !pong && !hex && !volley && !squads && untilAt !== null
      ? untilAt - hostNow
      : null;
  const pens = soccer && view.phase === 'play' && view.moment === 'pens' ? view.pens : null;
  /** Soccer between its parts: the pitch is not played on. */
  const paused = soccer && view.phase === 'play' && (view.moment === 'break' || !!pens);
  const dead =
    me && !me.alive && view.phase === 'play' && !brawl && !race && !pong && !hex && !squads;
  /** In teams: out until the next round, or between two rounds. */
  const downMe =
    squads && shootMe && view.phase === 'play' && !(shootMe.moment === 'fight' && shootMe.alive)
      ? shootMe
      : null;
  const fighting = brawlMe?.moment === 'fight' && brawlMe.alive;
  const between = brawl && view.phase === 'play' && brawlMe && !fighting ? brawlMe : null;
  const hexOut =
    hexMe && view.phase === 'play' && !(hexMe.moment === 'fight' && hexMe.alive) ? hexMe : null;
  const respawnIn = me?.respawnAt ? me.respawnAt - hostNow : 0;
  const readyCount = view.ready.length;
  const myRow = view.board.find((r) => r.id === meId);
  const rank =
    myRow && myRow.score > 0 ? 1 + view.board.filter((r) => r.score > myRow.score).length : 0;

  return (
    <div
      className={styles.layer}
      style={style}
      data-kind={view.kind}
      data-lefty={prefs.lefty ? '' : undefined}
      data-big={prefs.big ? '' : undefined}
      data-idle={
        (between && between.moment !== 'countdown') ||
        (hexOut && hexOut.moment !== 'countdown') ||
        (downMe && downMe.moment !== 'countdown')
          ? ''
          : undefined
      }
    >
      {felt && (view.phase === 'play' || null) && (
        <div key={felt.n} className={styles.felt} data-kind={felt.kind} aria-hidden>
          {felt.kind === 'hit' && (
            <b>{hex ? '🫸' : brawl ? '🥊' : flag ? '✋' : `+${felt.points}`}</b>
          )}
        </div>
      )}
      <div className={styles.hud}>
        <span className={styles.timer}>
          {(brawlMe ?? hexMe) && view.phase !== 'ready'
            ? `סיבוב ${(brawlMe ?? hexMe)!.round}/${(brawlMe ?? hexMe)!.rounds}`
            : squads && shootMe && view.phase !== 'ready'
              ? `סיבוב ${shootMe.round}/${shootMe.rounds}`
              : left !== null
                ? `${view.part === 'extra' ? '⏱ הארכה' : '⏱'} ${clock(left)}`
                : raceMe && view.phase !== 'ready'
                  ? `מרוץ ${raceMe.race}/${raceMe.races}`
                  : pens
                    ? '🥅 פנדלים'
                    : title}
        </span>
        {(snakeMe || shootMe) && !squads && rank > 0 && view.phase === 'play' && (
          <b className={styles.rank} data-first={rank === 1 ? '' : undefined}>
            {rank === 1 ? '👑 ראשון/ה' : `מקום ${rank}`}
          </b>
        )}
        {snakeMe && (
          <span className={styles.stats}>
            <b>📏 {snakeMe.len}</b>
            <span>🏆 {snakeMe.best}</span>
            <span>⚔️ {snakeMe.kills}</span>
          </span>
        )}
        {shootMe && squads && (
          <span className={styles.stats}>
            <b dir="ltr" className={styles.soccerScore}>
              <i style={{ color: TEAM_COLOR.red }}>{view.score?.red ?? 0}</i> :{' '}
              <i style={{ color: TEAM_COLOR.blue }}>{view.score?.blue ?? 0}</i>
            </b>
            <span
              className={styles.life}
              data-low={shootMe.hp <= shootMe.max * 0.3 ? '' : undefined}
            >
              <i style={{ transform: `scaleX(${shootMe.hp / shootMe.max})` }} />
              <b>❤️ {shootMe.hp}</b>
            </span>
            <span>🎯 {shootMe.hits}</span>
            <span>💥 {shootMe.kills}</span>
          </span>
        )}
        {shootMe && !squads && (
          <span className={styles.stats}>
            <span className={styles.hearts}>
              {Array.from({ length: shootMe.max }, (_, i) => (
                <i key={i} data-on={i < shootMe.hp ? '' : undefined} />
              ))}
            </span>
            <b dir="ltr">⭐ {shootMe.points < 0 ? `−${-shootMe.points}` : shootMe.points}</b>
            <span>🎯 {shootMe.hits}</span>
            <span>💀 {shootMe.deaths}</span>
          </span>
        )}
        {raceMe && view.phase === 'play' && (
          <span className={styles.stats}>
            <b>
              מקום {raceMe.finished ?? raceMe.place}/{raceMe.of}
            </b>
            <span>
              🏁 הקפה {Math.min(raceMe.laps, raceMe.lap + 1)}/{raceMe.laps}
            </span>
            <span>⭐ {pts(raceMe.points)}</span>
          </span>
        )}
        {flagMe && (
          <span className={styles.stats}>
            <b dir="ltr" className={styles.soccerScore}>
              <i style={{ color: TEAM_COLOR.red }}>{(pens ?? view).score?.red ?? 0}</i> :{' '}
              <i style={{ color: TEAM_COLOR.blue }}>{(pens ?? view).score?.blue ?? 0}</i>
            </b>
            <span>🚩 {flagMe.flags}</span>
            <span>✋ {flagMe.catches}</span>
            {flagMe.golden ? <b>⚡ הבא מנצח</b> : flagMe.helped && <b>⚡ מהירים יותר</b>}
          </span>
        )}
        {pongMe && (
          <span className={styles.stats}>
            <span className={styles.hearts}>
              {Array.from({ length: PONG_LIVES }, (_, i) => (
                <i key={i} data-on={i < pongMe.lives ? '' : undefined} />
              ))}
            </span>
            {pongMe.final && <b>🏆 גמר</b>}
          </span>
        )}
        {hexMe && (
          <span className={styles.stats}>
            <b>
              👥 {hexMe.left}/{hexMe.of}
            </b>
            <span>🫸 {hexMe.kos}</span>
            <span>⭐ {pts(hexMe.points)}</span>
          </span>
        )}
        {volleyMe && (
          <span className={styles.stats}>
            <b dir="ltr" className={styles.soccerScore}>
              <i style={{ color: TEAM_COLOR.red }}>{view.score?.red ?? 0}</i> :{' '}
              <i style={{ color: TEAM_COLOR.blue }}>{view.score?.blue ?? 0}</i>
            </b>
            <span>🔥 {volleyMe.spikes}</span>
            <span>🧱 {volleyMe.blocks}</span>
          </span>
        )}
        {brawlMe && (
          <span className={styles.stats}>
            <b dir="ltr" style={{ color: pctColor(brawlMe.pct) }}>
              {brawlMe.pct}%
            </b>
            <span>🥊 {brawlMe.kos}</span>
            <span>⭐ {pts(brawlMe.points)}</span>
          </span>
        )}
        {soccerMe && (
          <span className={styles.stats}>
            <b dir="ltr" className={styles.soccerScore}>
              <i style={{ color: TEAM_COLOR.red }}>{(pens ?? view).score?.red ?? 0}</i> :{' '}
              <i style={{ color: TEAM_COLOR.blue }}>{(pens ?? view).score?.blue ?? 0}</i>
            </b>
            <span>⚽ {soccerMe.goals}</span>
            <span>🅰️ {soccerMe.assists}</span>
            {hostNow < soccerMe.dizzyUntil && <span>💫</span>}
            {hasBall && <span className={styles.ballTag}>⚽ אצלך</span>}
          </span>
        )}
        <span className={styles.net} data-slow={open || line.alive() ? undefined : ''}>
          {open || line.alive() ? '⚡' : '…'}
        </span>
      </div>

      {pong ? (
        <>
          <PongPad
            square={pongMe?.side != null}
            off={!!pongMe && !pongMe.alive}
            onMove={(way) => onStick(way, 0, true)}
          />
          {pongMe?.alive && (
            <div className={styles.pongMid}>
              {pongMe.side ? (
                <b className={styles.pongSide}>
                  את/ה בצד {pongMe.side === 'right' ? 'ימין' : 'שמאל'}
                </b>
              ) : (
                <PongMap angle={pongMe.angle} arc={pongMe.arc} />
              )}
            </div>
          )}
        </>
      ) : race ? (
        <SteerWheel heading={raceMe?.heading ?? null} onChange={onStick} />
      ) : paused ? null : (
        <Joystick feel={view.kind === 'snake' ? STICK_FEEL : SOCCER_STICK} onChange={onStick} />
      )}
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

      {race && (
        <Pedals
          charges={charges}
          boosting={!!raceMe?.boosting}
          onPedals={onPedals}
          onBoost={onBoost}
        />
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
        {soccer && !paused && (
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
        {flag && (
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
                <svg key={dashAt} viewBox="0 0 100 100" className={styles.ring} aria-hidden>
                  <circle
                    cx="50"
                    cy="50"
                    r="46"
                    className={styles.punchArc}
                    style={{ animationDuration: `${FLAG_DASH.cooldownMs}ms` }}
                  />
                </svg>
              )}
              <span>💨</span>
              <small>דאש</small>
            </button>
            <button
              type="button"
              className={styles.grab}
              data-home={atHome ? '' : undefined}
              data-ball={inReach || carrying ? '' : undefined}
              data-on={pressed === 'a' ? '' : undefined}
              data-lock={flagMe && hostNow < flagMe.lockUntil ? '' : undefined}
              onPointerDown={tapA}
              onPointerUp={untap}
              onPointerCancel={untap}
            >
              <span>{carrying ? '🏃' : atHome ? '✋' : '🚩'}</span>
              <small>{carrying ? 'הביתה!' : atHome ? 'תפוס שחקן' : 'רוצו לדגל'}</small>
            </button>
          </>
        )}
        {brawl && (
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
                    style={{ animationDuration: `${BRAWL_DASH_MS}ms` }}
                  />
                </i>
              )}
              <span>💨</span>
              <small>דאש</small>
            </button>
            <button
              type="button"
              className={styles.punch}
              data-on={pressed === 'a' ? '' : undefined}
              onPointerDown={tapPunch}
              onPointerUp={endPunch}
              onPointerCancel={endPunch}
              onLostPointerCapture={endPunch}
            >
              {punchAt > 0 && (
                <svg key={punchAt} viewBox="0 0 100 100" className={styles.ring} aria-hidden>
                  <circle
                    cx="50"
                    cy="50"
                    r="46"
                    className={styles.punchArc}
                    style={{ animationDuration: `${BRAWL_PUNCH_MS}ms` }}
                  />
                </svg>
              )}
              <span>🥊</span>
              <small>מכה</small>
            </button>
          </>
        )}
        {hex && (
          <>
            <button
              type="button"
              className={styles.dash}
              data-push=""
              data-on={pressed === 'dash' ? '' : undefined}
              data-cool={dashCooling ? '' : undefined}
              onPointerDown={holdB}
              onPointerUp={letGo}
              onPointerCancel={letGo}
              onLostPointerCapture={letGo}
            >
              {dashCooling && (
                <i className={styles.coolClip}>
                  <i
                    key={dashAt}
                    className={styles.cool}
                    style={{ animationDuration: `${HEX_PUSH_MS}ms` }}
                  />
                </i>
              )}
              <span>🫸</span>
              <small>דחיפה</small>
            </button>
            <button
              type="button"
              className={styles.jump}
              data-on={pressed === 'a' ? '' : undefined}
              onPointerDown={holdA}
              onPointerUp={letGo}
              onPointerCancel={letGo}
              onLostPointerCapture={letGo}
            >
              {coolA > 0 && (
                <svg key={coolA} viewBox="0 0 100 100" className={styles.ring} aria-hidden>
                  <circle
                    cx="50"
                    cy="50"
                    r="46"
                    className={styles.punchArc}
                    style={{ animationDuration: `${HEX_JUMP_MS}ms` }}
                  />
                </svg>
              )}
              <span>⬆</span>
              <small>קפיצה</small>
            </button>
          </>
        )}
        {volley && (
          <>
            <button
              type="button"
              className={styles.jump}
              data-small=""
              data-hot={canSpike ? '' : undefined}
              data-on={pressed === 'dash' ? '' : undefined}
              onPointerDown={holdB}
              onPointerUp={letGo}
              onPointerCancel={letGo}
              onLostPointerCapture={letGo}
            >
              <span>{canSpike ? '🔥' : volleyDo.jump === 'block' ? '🧱' : '⬆'}</span>
              <small>
                {canSpike ? 'הנחתה!' : volleyDo.jump === 'block' ? 'קפיצה לחסימה' : 'קפיצה'}
              </small>
            </button>
            <button
              type="button"
              className={styles.kick}
              data-volley=""
              data-ball={myBall ? '' : undefined}
              data-on={pressed === 'a' ? '' : undefined}
              onPointerDown={holdA}
              onPointerUp={letGo}
              onPointerCancel={letGo}
              onLostPointerCapture={letGo}
            >
              <span>{volleyDo.big === 'serve' ? '🏐' : '🙌'}</span>
              <small>{volleyDo.big === 'serve' ? 'פתיחה' : 'הרמה'}</small>
              <em>
                {!myBall
                  ? 'כשהכדור מגיע אליך'
                  : volleyDo.big === 'serve'
                    ? 'הג׳ויסטיק בוחר לאן'
                    : volleyDo.big === 'over'
                      ? 'לצד השני!'
                      : volleyDo.to && volleyDo.to !== meId
                        ? `אל ${nameOf(volleyDo.to)}`
                        : 'לעצמך, ואז קופצים'}
              </em>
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
              firing={firing}
              onDown={fireDown}
              onMove={fireMove}
              onUp={fireUp}
            />
          </>
        )}
      </div>

      {pens && (
        <PenaltyPad pens={pens} meId={meId} hostNow={hostNow} nameOf={nameOf} onAction={onAction} />
      )}
      {paused && !pens && (
        <div className={styles.cover}>
          <b>{view.part === 'extra' ? '🥅 עדיין תיקו: פנדלים!' : '⏱ תיקו: הארכה של דקה!'}</b>
          <span>
            {view.part === 'extra'
              ? 'כל פעם מישהו אחר בועט ומישהו אחר בשער'
              : 'אם גם היא נגמרת בתיקו, עוברים לפנדלים'}
          </span>
        </div>
      )}
      {view.phase === 'ready' && (
        <div className={styles.cover}>
          <b>{amReady ? 'מוכנים! ✅' : 'מתכוננים...'}</b>
          {teamPick}
          {shooter && view.picked === false && (
            <span>📺 בוחרים בטלוויזיה: כל אחד לעצמו או קבוצות</span>
          )}
          <span>
            מחכים לכולם ({readyCount}/{view.playerIds.length}) · מתחילים לבד בעוד{' '}
            {Math.max(0, Math.ceil((view.readyUntil - hostNow) / 1000))}
          </span>
          <small>
            {race
              ? 'ההגה מצביע לאן נוסעים על המסך. מחזיקים גז, וברקס לפני פנייה חדה'
              : pong
                ? 'הכיוונים כמו שרואים בטלוויזיה. מחזיקים כדי לזוז'
                : flag || volley
                  ? 'אפשר כבר לרוץ: הג׳ויסטיק מזיז אותך בטלוויזיה'
                  : 'אפשר כבר לנסות את הג׳ויסטיק'}
          </small>
        </div>
      )}
      {flagMe && view.phase === 'play' && flagMe.alive && (robbed || carrying) && (
        <div className={styles.raceNote} data-bad={carrying ? undefined : ''}>
          {carrying ? '🚩 הדגל אצלך! מעבר לקו האמצע' : '🚨 לקחו לנו את הדגל!'}
        </div>
      )}
      {myBall && volleyMe?.moment === 'rally' && !canSpike && (
        <div className={styles.raceNote}>🏐 הכדור שלך! רצים לטבעת ומרימים</div>
      )}
      {canSpike && <div className={styles.raceNote}>🔥 קופצים עכשיו להנחתה!</div>}
      {volleyMe?.moment === 'serve' && myBall && (
        <div className={styles.raceNote}>🏐 הפתיחה שלך</div>
      )}
      {downMe?.moment === 'countdown' && (
        <div className={styles.countdown} key={Math.ceil((downMe.momentUntil - hostNow) / 1000)}>
          {Math.max(1, Math.ceil((downMe.momentUntil - hostNow) / 1000))}
        </div>
      )}
      {downMe && downMe.moment !== 'countdown' && (
        <div
          className={styles.outCover}
          data-win={downMe.moment === 'table' && downMe.roundWon === downMe.team ? '' : undefined}
        >
          <b>
            {downMe.moment === 'fight'
              ? '💥 יצאת עד הסיבוב הבא'
              : downMe.roundWon === downMe.team
                ? '🏆 הסיבוב שלנו!'
                : 'הסיבוב שלהם'}
          </b>
          <span className={styles.outRow}>
            {downMe.moment === 'fight' ? (
              <i>
                נשארו {downMe.mates} שלנו מול {downMe.foes}
              </i>
            ) : (
              <i dir="ltr">
                <span style={{ color: TEAM_COLOR.red }}>{view.score?.red ?? 0}</span> :{' '}
                <span style={{ color: TEAM_COLOR.blue }}>{view.score?.blue ?? 0}</span>
              </i>
            )}
          </span>
          <small>
            {downMe.moment === 'fight'
              ? 'מעודדים את הקבוצה, רואים על המסך הגדול'
              : 'כולם חוזרים לסיבוב הבא עם כל החיים'}
          </small>
        </div>
      )}
      {hexOut?.moment === 'countdown' && (
        <div className={styles.countdown} key={Math.ceil((hexOut.momentUntil - hostNow) / 1000)}>
          {Math.max(1, Math.ceil((hexOut.momentUntil - hostNow) / 1000))}
        </div>
      )}
      {hexOut && hexOut.moment !== 'countdown' && (
        <div className={styles.outCover} data-win={hexOut.place === 1 ? '' : undefined}>
          {!hexOut.inRound ? (
            <b>😴 נחים בסיבוב הזה</b>
          ) : hexOut.place === 1 ? (
            <b>👑 נשארת אחרון/ה!</b>
          ) : (
            <b>🕳️ נפלת · מקום {pts(hexOut.place ?? 0)}</b>
          )}
          <span className={styles.outRow}>
            {hexOut.kos > 0 && <i>🫸 {hexOut.kos} הפלות</i>}
            {hexOut.moment === 'table' && <i dir="ltr">+{pts(hexOut.gained)} ⭐</i>}
            <i>סה״כ {pts(hexOut.points)}</i>
          </span>
          <small>
            {hexOut.moment === 'table'
              ? hexOut.round < hexOut.rounds
                ? 'הסיבוב הבא מתחיל עוד רגע'
                : 'זה היה הסיבוב האחרון'
              : `נשארו ${hexOut.left}. רואים על המסך הגדול מי מחזיק/ה`}
          </small>
        </div>
      )}
      {pongMe && view.phase === 'play' && pongMe.alive && pongMe.moment === 'final' && (
        <div
          className={styles.countdown}
          key={`f${Math.ceil((pongMe.momentUntil - hostNow) / 1000)}`}
        >
          {Math.max(1, Math.ceil((pongMe.momentUntil - hostNow) / 1000))}
        </div>
      )}
      {pongMe && view.phase === 'play' && !pongMe.alive && (
        <div className={styles.outCover} data-win={pongMe.place === 1 ? '' : undefined}>
          <b>{pongMe.place === 1 ? '🏆 ניצחת!' : `💥 יצאת · מקום ${pongMe.place}`}</b>
          <span className={styles.outRow}>
            <i dir="ltr">+{pongMe.points} ⭐</i>
          </span>
          <small>רואים על המסך הגדול מי נשאר/ת</small>
        </div>
      )}
      {race && view.phase === 'countdown' && (
        <div className={styles.raceNote}>👀 המסלול על המסך הגדול</div>
      )}
      {raceMe && view.phase === 'play' && racing && raceMe.wrong && (
        <div className={styles.raceNote} data-bad="">
          ↩️ כיוון הפוך!
        </div>
      )}
      {raceMe && view.phase === 'play' && raceMe.moment === 'grid' && (
        <div className={styles.raceNote}>🚦 אגודל על הגז, מביטים באורות</div>
      )}
      {racing && view.phase === 'play' && !pedal && !raceMe.wrong && (
        <div className={styles.raceNote} data-late="">
          👉 מחזיקים גז!
        </div>
      )}
      {raceMe && view.phase === 'play' && raceMe.moment !== 'grid' && !racing && (
        <div className={styles.outCover} data-win={raceMe.finished === 1 ? '' : undefined}>
          <b>
            {raceMe.finished === 1
              ? '🏆 ניצחת במרוץ!'
              : raceMe.finished
                ? `🏁 סיימת במקום ${raceMe.finished}`
                : `⏱ נגמר הזמן · מקום ${raceMe.place}`}
          </b>
          <span className={styles.outRow}>
            {raceMe.moment !== 'race' && <i dir="ltr">+{pts(raceMe.gained)} ⭐</i>}
            <i>סה״כ {pts(raceMe.points)}</i>
          </span>
          <small>
            {raceMe.moment === 'race'
              ? 'רואים על המסך הגדול מי עוד מגיע/ה'
              : raceMe.race < raceMe.races
                ? 'המרוץ הבא מתחיל עוד רגע'
                : 'זה היה המרוץ האחרון'}
          </small>
        </div>
      )}
      {!race && view.phase === 'countdown' && (
        <div className={styles.countdown} key={Math.ceil((view.countdownEnds - hostNow) / 1000)}>
          {Math.max(1, Math.ceil((view.countdownEnds - hostNow) / 1000))}
        </div>
      )}
      {dead && (
        <div className={styles.deadCover}>
          <b>{flag ? '✋ תפסו אותך!' : '💥 נפסלת!'}</b>
          <span>חוזר/ת בעוד {Math.max(0, Math.ceil(respawnIn / 1000))}</span>
        </div>
      )}
      {between?.moment === 'countdown' && (
        <div className={styles.countdown} key={Math.ceil((between.momentUntil - hostNow) / 1000)}>
          {Math.max(1, Math.ceil((between.momentUntil - hostNow) / 1000))}
        </div>
      )}
      {between && between.moment !== 'countdown' && (
        <div className={styles.outCover} data-win={between.place === 1 ? '' : undefined}>
          {!between.inRound ? (
            <b>😴 נחים בסיבוב הזה</b>
          ) : between.place === 1 ? (
            <b>👑 ניצחת בסיבוב!</b>
          ) : (
            <b>💥 עפת מהזירה · מקום {pts(between.place ?? 0)}</b>
          )}
          <span className={styles.outRow}>
            <i>🥊 {between.kos} נוקאאוט</i>
            {between.moment === 'table' && <i dir="ltr">+{pts(between.gained)} ⭐</i>}
            <i>סה״כ {pts(between.points)}</i>
          </span>
          <small>
            {between.moment === 'table'
              ? between.round < between.rounds
                ? 'הסיבוב הבא מתחיל עוד רגע'
                : 'זה היה הסיבוב האחרון'
              : 'רואים על המסך הגדול מי נשאר/ת'}
          </small>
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
  firing,
  onDown,
  onMove,
  onUp,
}: {
  me: PrivateShooterState;
  hostNow: number;
  aim: { ax: number; ay: number } | null;
  firing: boolean;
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
      data-on={firing ? '' : undefined}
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
      <small dir={reloading ? undefined : 'ltr'}>
        {reloading ? 'טוען...' : `${me.ammo} / ${SHOOTER_MAGAZINE}`}
      </small>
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
      {view.kind === 'soccer' && (
        <small className={styles.modeNote}>
          {!view.picked
            ? '📺 בוחרים את סוג המשחק בטלוויזיה'
            : view.mode === 'plus'
              ? '🥅 בתיקו: הארכה ופנדלים'
              : '⚽ משחק רגיל, אפשר לסיים בתיקו'}
        </small>
      )}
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
