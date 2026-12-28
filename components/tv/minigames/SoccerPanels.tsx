'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PenResult,
  PublicMiniState,
  PublicPlayer,
  PublicSoccerWorld,
  SoccerMode,
} from '@/lib/protocol';
import { PEN_KICKS } from '@/lib/economy/config';
import { powerAt } from '@/lib/games/soccer/penalty';
import { frames } from '@/components/minigames/feed';
import { Avatar } from '@/components/avatar';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { soundManager } from '@/lib/sound';
import { TEAM_COLOR } from './teamColor';
import { FlatPenalty, PenaltyScene, type LivePens } from './penalty/PenaltyScene';
import styles from './Soccer.module.css';

type ById = Map<string, PublicPlayer>;

const MODES: Array<{ id: SoccerMode; icon: string; name: string; text: string }> = [
  { id: 'regular', icon: '⚽', name: 'משחק רגיל', text: '3 דקות · אפשר לסיים בתיקו' },
  { id: 'plus', icon: '🥅', name: 'הארכה + פנדלים', text: 'בתיקו: עוד דקה, ואז פנדלים' },
];

/** Before the start: which match is it? The TV (or the manager's remote) picks. */
export function SoccerSetup({
  mode,
  picked,
  onPick,
}: {
  mode: SoccerMode;
  picked: boolean;
  onPick?: (mode: SoccerMode) => void;
}) {
  return (
    <div className={styles.modes} role="group" aria-label="סוג המשחק">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          autoFocus={m.id === 'plus'}
          data-on={picked && mode === m.id ? '' : undefined}
          onClick={() => {
            soundManager.effect('pop');
            onPick?.(m.id);
          }}
        >
          <i>{m.icon}</i>
          <b>{m.name}</b>
          <small>{m.text}</small>
          {picked && mode === m.id && <em>✓</em>}
        </button>
      ))}
    </div>
  );
}

/** Between the parts: what comes now. */
export function SoccerBreak({ world, now }: { world: PublicSoccerWorld; now: number }) {
  const pens = world.part === 'extra';
  return (
    <div className={styles.break} key={world.part}>
      <small>
        תיקו {world.score.red}:{world.score.blue}
      </small>
      <b>{pens ? 'פנדלים!' : 'הארכה!'}</b>
      <span>
        {pens
          ? `${PEN_KICKS} בעיטות לכל קבוצה, כל פעם בועט/ת ושוער/ת אחרים`
          : 'עוד דקה אחת. עדיין תיקו? עוברים לפנדלים'}
      </span>
      <em>{Math.max(1, Math.ceil((world.momentUntil - now) / 1000))}</em>
    </div>
  );
}

const WORD: Record<PenResult, string> = {
  goal: 'גוֹל!',
  save: 'הצלה!',
  post: 'לקורה!',
  miss: 'החוצה!',
};

function Who({ id, byId, icon }: { id: string | null; byId: ById; icon: string }) {
  const p = id ? byId.get(id) : undefined;
  return (
    <span className={styles.who}>
      <span className={styles.face}>{p && <Avatar value={p.avatar} color={p.color} />}</span>
      <b>{p?.name ?? '—'}</b>
      <i>{icon}</i>
    </span>
  );
}

/** Each team's kicks so far, as dots: at least the first five. */
function Dots({ pens, side }: { pens: LivePens; side: 'red' | 'blue' }) {
  const mine = pens.kicks.filter((k) => k.side === side);
  const from = Math.max(0, mine.length - Math.max(0, PEN_KICKS));
  const shown = mine.length > PEN_KICKS ? mine.slice(from) : mine;
  return (
    <span className={styles.dots}>
      {Array.from({ length: PEN_KICKS }, (_, i) => {
        const k = shown[i];
        return (
          <i key={i} data-r={k ? (k.result === 'goal' ? 'goal' : 'no') : undefined}>
            {k ? (k.result === 'goal' ? '✓' : '✕') : ''}
          </i>
        );
      })}
    </span>
  );
}

/** The shootout: the scene, and around it who, how hard, and the score. */
export function PenaltyStage({ view, byId }: { view: PublicMiniState; byId: ById }) {
  const first = (view.world as PublicSoccerWorld | undefined)?.pens ?? null;
  const [pens, setPens] = useState<LivePens | null>(first);
  const firstRef = useRef(first);
  firstRef.current = first;
  const read = useCallback(
    () =>
      (frames<PublicMiniState>().cur?.view.world as PublicSoccerWorld | undefined)?.pens ??
      firstRef.current,
    [],
  );
  // React follows the steps of a kick, not every frame.
  useEffect(() => {
    let was = '';
    const t = setInterval(() => {
      const p = read();
      const k = p ? `${p.turn}|${p.stage}|${p.set}|${p.shooter}|${p.keeper}` : '';
      if (k === was) return;
      was = k;
      setPens(p);
    }, 40);
    return () => clearInterval(t);
  }, [read]);

  const [hit, setHit] = useState<{ turn: number; result: PenResult } | null>(null);
  const [flat, setFlat] = useState(false);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const colorOf = useCallback((id: string) => byIdRef.current.get(id)?.color ?? '#888888', []);
  const numberOf = useCallback(
    (id: string) => Math.max(1, view.playerIds.indexOf(id) + 1),
    [view.playerIds],
  );

  // The needle on the TV runs as the shooter's does.
  const needle = useRef<HTMLElement>(null);
  const stage = pens?.stage;
  const stageAt = pens?.stageAt ?? 0;
  const power = pens?.power ?? null;
  useEffect(() => {
    if (stage !== 'power') return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (needle.current)
        needle.current.style.transform = `translateY(${-powerAt(Date.now() - stageAt) * 100}%)`;
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [stage, stageAt]);

  if (!pens) return null;
  const other = pens.side === 'red' ? 'blue' : 'red';
  const landed = hit?.turn === pens.turn ? hit.result : null;
  const name = pens.shooter ? byId.get(pens.shooter)?.name : '';
  const round = Math.floor(pens.turn / 2) + 1;
  const say =
    stage === 'power'
      ? `${name}: כמה חזק?`
      : stage === 'aim'
        ? `${name}: מכוונ/ת...`
        : stage === 'ready'
          ? round > PEN_KICKS
            ? 'מי שמחטיא/ה מפסיד/ה!'
            : `בעיטה ${round} מתוך ${PEN_KICKS}`
          : '';
  return (
    <div className={styles.pens} data-stage={stage} data-pens="">
      {flat ? (
        <FlatPenalty pens={pens} />
      ) : (
        <ErrorBoundary label="penalty scene" fallback={() => <FlatPenalty pens={pens} />}>
          <PenaltyScene
            read={read}
            colorOf={colorOf}
            numberOf={numberOf}
            onArrive={(turn, result) => setHit({ turn, result })}
            onFail={() => setFlat(true)}
          />
        </ErrorBoundary>
      )}
      <div className={styles.score} dir="ltr">
        {(['red', 'blue'] as const).map((side) => (
          <span
            key={side}
            data-now={pens.side === side ? '' : undefined}
            style={{ ['--team' as string]: TEAM_COLOR[side] }}
          >
            <b>{pens.score[side]}</b>
            <Dots pens={pens} side={side} />
          </span>
        ))}
      </div>
      <div
        className={styles.versus}
        key={`v${pens.turn}`}
        data-big={stage === 'ready' ? '' : undefined}
      >
        <span style={{ ['--team' as string]: TEAM_COLOR[pens.side] }}>
          <Who id={pens.shooter} byId={byId} icon="⚽" />
        </span>
        <em>מול</em>
        <span style={{ ['--team' as string]: TEAM_COLOR[other] }}>
          <Who id={pens.keeper} byId={byId} icon={pens.set ? '🧤✓' : '🧤'} />
        </span>
      </div>
      {say && (
        <div className={styles.say} key={say}>
          {say}
        </div>
      )}
      {(stage === 'power' || stage === 'aim' || stage === 'run') && (
        <div className={styles.meter} data-set={power !== null ? '' : undefined}>
          <span>
            <i
              ref={needle}
              style={power !== null ? { transform: `translateY(${-power * 100}%)` } : undefined}
            />
          </span>
          <b dir="ltr">{power !== null ? `${Math.round(power * 100)}%` : '💥'}</b>
        </div>
      )}
      {landed && !(pens.winner && stage === 'result') && (
        <div className={styles.word} data-r={landed} key={`w${pens.turn}`}>
          {WORD[landed]}
        </div>
      )}
      {pens.winner && stage === 'result' && (
        <div className={styles.winner} style={{ ['--team' as string]: TEAM_COLOR[pens.winner] }}>
          <b>🏆 {pens.winner === 'red' ? 'האדומים' : 'הכחולים'} מנצחים!</b>
          <span dir="ltr">
            {pens.score.red} : {pens.score.blue}
          </span>
        </div>
      )}
    </div>
  );
}
