'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { PEN } from '@/lib/economy/config';
import {
  AIM_START,
  GOAL_H,
  GOAL_HALF,
  keeperPose,
  moveAim,
  powerAt,
  whereAt,
  type Pt,
} from '@/lib/games/soccer/penalty';
import { SOCCER_STICK } from '@/lib/minigames/controls/joystick';
import type { PublicPens } from '@/lib/protocol';
import { Joystick } from './Joystick';
import { TEAM_COLOR } from '@/components/tv/minigames/teamColor';
import styles from './PenaltyPad.module.css';

/**
 * A penalty on the phone. The shooter stops a needle that runs all the time, then pushes the
 * aim from the middle of the goal with the stick: letting go shoots, holding on goes past the
 * post. The keeper touches the place to jump to and sees how much of the goal the body will
 * cover. Everything moves on the phone's own clock, so a slow network changes nothing: only
 * the result goes to the TV. The others watch.
 */

const buzz = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // No vibration.
  }
};

/** The goal and its net, in metres (y down on the screen). */
function Goal({
  margin,
  children,
}: {
  margin: { x: number; top: number };
  children?: React.ReactNode;
}) {
  const x = GOAL_HALF + margin.x;
  const lines: string[] = [];
  for (let i = -8; i <= 8; i++) lines.push(`M${(i / 8) * GOAL_HALF} 0V${-GOAL_H}`);
  for (let i = 0; i <= 6; i++) lines.push(`M${-GOAL_HALF} ${(-i / 6) * GOAL_H}H${GOAL_HALF}`);
  return (
    <svg
      viewBox={`${-x} ${-GOAL_H - margin.top} ${x * 2} ${GOAL_H + margin.top + 0.35}`}
      className={styles.goalSvg}
      data-goal=""
    >
      <rect x={-x} y={-0.02} width={x * 2} height={0.4} className={styles.grass} />
      <rect
        x={-GOAL_HALF}
        y={-GOAL_H}
        width={GOAL_HALF * 2}
        height={GOAL_H}
        className={styles.inside}
      />
      <path d={lines.join('')} className={styles.net} />
      <path
        d={`M${-GOAL_HALF} 0V${-GOAL_H}H${GOAL_HALF}V0`}
        className={styles.frame}
        strokeLinejoin="round"
      />
      {children}
    </svg>
  );
}

/** The meter: `t` counts from the moment it appears. */
function PowerMeter({ onStop }: { onStop: (t: number, power: number) => void }) {
  const needle = useRef<HTMLElement>(null);
  const from = useRef(0);
  const stopped = useRef(false);
  const stopRef = useRef(onStop);
  stopRef.current = onStop;
  useEffect(() => {
    from.current = performance.now();
    let raf = 0;
    const loop = () => {
      if (stopped.current) return;
      raf = requestAnimationFrame(loop);
      const p = powerAt(performance.now() - from.current);
      if (needle.current) needle.current.style.transform = `translateX(${p * 100}%)`;
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);
  const stop = () => {
    if (stopped.current) return;
    stopped.current = true;
    const t = performance.now() - from.current;
    buzz(30);
    stopRef.current(t, powerAt(t));
  };
  return (
    <button type="button" className={styles.power} onPointerDown={stop} data-pen="power">
      <b>💥 עוצרים כמה שיותר חזק!</b>
      <span className={styles.track} dir="ltr">
        <i ref={needle} className={styles.needle}>
          <em />
        </i>
      </span>
      <span className={styles.scale} dir="ltr">
        <i>חלש</i>
        <i>חזק 🔥</i>
      </span>
      <small>לוחצים בכל מקום על המסך</small>
    </button>
  );
}

function AimPad({ power, onShoot }: { power: number; onShoot: (aim: Pt) => void }) {
  const aim = useRef<Pt>({ ...AIM_START });
  const stick = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  const done = useRef(false);
  const ball = useRef<SVGGElement>(null);
  const [out, setOut] = useState(false);
  const [left, setLeft] = useState(1);
  const shootRef = useRef(onShoot);
  shootRef.current = onShoot;
  const shoot = useCallback(() => {
    if (done.current) return;
    done.current = true;
    buzz([20, 30, 50]);
    shootRef.current(aim.current);
  }, []);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const from = last;
    const loop = () => {
      if (done.current) return;
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const { x, y } = stick.current;
      if (x || y) aim.current = moveAim(aim.current, x, y, Math.min(100, now - last));
      last = now;
      ball.current?.setAttribute('transform', `translate(${aim.current.x} ${-aim.current.y})`);
      setOut(whereAt(aim.current) !== 'in');
      setLeft(Math.ceil((1 - (now - from) / PEN.aimMs) * 20) / 20);
      if (now - from > PEN.aimMs) shoot();
    };
    loop();
    return () => {
      // The page closes the stick on its way out: that is not a shot.
      done.current = true;
      cancelAnimationFrame(raf);
    };
  }, [shoot]);
  const onStick = useCallback(
    (x: number, y: number, edge: boolean) => {
      if (edge && !x && !y) {
        stick.current = { x: 0, y: 0 };
        if (moved.current) shoot();
        return;
      }
      if (Math.hypot(x, y) > 0.15) moved.current = true;
      stick.current = { x, y };
    },
    [shoot],
  );
  return (
    <div className={styles.aim} data-pen="aim">
      <Joystick feel={SOCCER_STICK} onChange={onStick} />
      <div className={styles.aimGoal}>
        <b data-bad={out ? '' : undefined}>
          {out ? '⚠️ הכדור יוצא החוצה!' : '🎯 מכוונים עם הג׳ויסטיק, עוזבים = בעיטה'}
        </b>
        <Goal margin={{ x: 1.9, top: 1.4 }}>
          <g ref={ball}>
            <circle r="0.34" className={styles.ringAim} data-bad={out ? '' : undefined} />
            <circle r="0.15" className={styles.ball} />
          </g>
        </Goal>
        <span className={styles.timeBar}>
          <i style={{ transform: `scaleX(${Math.max(0, left)})` }} />
        </span>
        <small>כוח {Math.round(power * 100)}% · מחזיקים יותר מדי? הכדור מפספס את השער</small>
      </div>
    </div>
  );
}

const line = (a: Pt, b: Pt) => `M${a.x} ${-a.y}L${b.x} ${-b.y}`;

/** The keeper: touch the goal; the shadow is the body in that jump. */
function DivePad({
  mark,
  locked,
  onDive,
}: {
  mark: Pt | null;
  locked: boolean;
  onDive: (at: Pt) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const down = (e: React.PointerEvent) => {
    const svg = box.current?.querySelector('svg') as SVGSVGElement | null;
    const m = svg?.getScreenCTM();
    if (!svg || !m || locked) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    buzz(18);
    onDive({
      x: Math.max(-GOAL_HALF, Math.min(GOAL_HALF, p.x)),
      y: Math.max(0.12, Math.min(GOAL_H, -p.y)),
    });
  };
  const pose = mark ? keeperPose(mark, mark, 0.6) : null;
  return (
    <div ref={box} className={styles.dive} data-pen="dive" onPointerDown={down}>
      <b>
        {locked
          ? '🧤 קופצים!'
          : mark
            ? '✓ לשם תקפצו. אפשר עוד לשנות'
            : '🧤 את/ה בשער! נוגעים בנקודה שאליה קופצים'}
      </b>
      <Goal margin={{ x: 0.35, top: 0.3 }}>
        {pose && mark && (
          <g className={styles.keeper} key={`${mark.x}:${mark.y}`}>
            <path d={line(pose.head, pose.feet)} strokeWidth="0.54" />
            <path d={line(pose.shoulder, pose.hand)} strokeWidth="0.28" />
            <circle cx={pose.head.x} cy={-pose.head.y} r="0.2" className={styles.head} />
            <circle cx={mark.x} cy={-mark.y} r="0.25" className={styles.glove} />
            <circle cx={mark.x} cy={-mark.y} r="0.42" className={styles.ringAim} />
          </g>
        )}
      </Goal>
    </div>
  );
}

const RESULT = {
  goal: '⚽ גוֹל!',
  save: '🧤 נעצר!',
  post: '🥅 לקורה!',
  miss: '😬 החוצה!',
} as const;

export const PenaltyPad = memo(function PenaltyPad({
  pens,
  meId,
  hostNow,
  nameOf,
  onAction,
}: {
  pens: PublicPens;
  meId: string;
  hostNow: number;
  nameOf: (id: string) => string;
  onAction: (action: unknown) => void;
}) {
  const { turn, stage } = pens;
  const shooter = pens.shooter === meId;
  const keeper = pens.keeper === meId;
  // What this phone has done in this kick already (the TV's word comes a moment later).
  const [mine, setMine] = useState<{ turn: number; power?: number; shot?: boolean; dive?: Pt }>({
    turn,
  });
  const now = mine.turn === turn ? mine : { turn };
  const act = useRef(onAction);
  act.current = onAction;
  useEffect(() => {
    if (shooter || keeper) buzz([40, 60, 40, 60, 90]);
  }, [turn, shooter, keeper]);
  const last = pens.kicks[turn];
  const result = stage === 'result' ? last?.result : undefined;
  useEffect(() => {
    if (!result || (!shooter && !keeper)) return;
    const good = (result === 'goal') === shooter;
    buzz(good ? [30, 40, 30, 40, 160] : 260);
  }, [result, shooter, keeper]);

  const power = now.power ?? pens.power;
  const names = (
    <span className={styles.duel}>
      <i style={{ color: TEAM_COLOR[pens.side] }}>⚽ {pens.shooter ? nameOf(pens.shooter) : ''}</i>
      <em>מול</em>
      <i style={{ color: TEAM_COLOR[pens.side === 'red' ? 'blue' : 'red'] }}>
        🧤 {pens.keeper ? nameOf(pens.keeper) : ''}
      </i>
    </span>
  );
  if (result)
    return (
      <div className={styles.watch} data-pen="result" data-result={result}>
        <b className={styles.big}>{RESULT[result]}</b>
        {names}
        {pens.winner && (
          <span className={styles.won} style={{ color: TEAM_COLOR[pens.winner] }}>
            🏆 {pens.winner === 'red' ? 'האדומים' : 'הכחולים'} מנצחים!
          </span>
        )}
      </div>
    );
  if (keeper)
    return (
      <DivePad
        mark={now.dive ?? null}
        locked={stage === 'fly'}
        onDive={(at) => {
          setMine({ ...now, turn, dive: at });
          act.current({ type: 'dive', turn, ...at });
        }}
      />
    );
  if (shooter && stage === 'power' && now.power === undefined)
    return (
      <PowerMeter
        key={turn}
        onStop={(t, p) => {
          setMine({ turn, power: p });
          act.current({ type: 'stop', turn, t });
        }}
      />
    );
  if (shooter && !now.shot && power !== null && (stage === 'aim' || stage === 'power'))
    return (
      <AimPad
        key={turn}
        power={power}
        onShoot={(aim) => {
          setMine({ turn, power, shot: true });
          act.current({ type: 'shoot', turn, ...aim });
        }}
      />
    );
  return (
    <div className={styles.watch} data-pen="watch">
      {shooter ? (
        <>
          <b>{stage === 'ready' ? '⚽ תורך לבעוט!' : '📺 מביטים בטלוויזיה...'}</b>
          {stage === 'ready' && (
            <span>
              קודם עוצרים את מד הכוח, ואז מכוונים · עוד{' '}
              {Math.max(1, Math.ceil((pens.until - hostNow) / 1000))}
            </span>
          )}
        </>
      ) : (
        <b>👀 מביטים בטלוויזיה</b>
      )}
      {names}
    </div>
  );
});
