'use client';

import { clockText } from '@/lib/clock';
import React, { useEffect, useRef, useState } from 'react';
import { Dial } from '@/components/aim/Dial';
import { useHostClock } from '@/components/ui/useHostClock';
import { AIM_CLUE_MAX_CHARS, AIM_CLUE_MAX_WORDS } from '@/lib/economy/config';
import { cellName, cellOf, COLS, GRID, placeOf, ROW_LETTERS } from '@/lib/games/aim/colour';
import { cleanClue } from '@/lib/games/aim/round';
import type { PrivateAimState, PublicAimState, PublicPlayer } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './Aim.module.css';

type Kind = 'wavelength' | 'colour_cue';

/**
 * Stage 15, על הסקאלה and רמז הצבע on the phone. My turn: the hidden place and a field for the
 * clue. Else: aim and lock. In רמז הצבע the board is only on the TV; here there are only letters
 * and numbers, so every phone shows the same colours (none).
 */
export function AimPhone({
  kind,
  meId,
  view,
  me,
  players,
  onAction,
}: {
  kind: Kind;
  meId: string;
  view: PublicAimState;
  me: PrivateAimState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const name = (id: string | null) => players.find((p) => p.id === id)?.name ?? '?';
  const { stage, turn, reveal } = view;
  const mine = view.giver === meId;
  const send = (action: object) => {
    triggerSuccessHaptic();
    soundManager.effect('lock');
    onAction({ turn, ...action });
  };
  const myTurn = mine && stage === 'clue';
  useEffect(() => {
    if (!myTurn) return;
    vibrate([40, 50, 40]);
    soundManager.effect('turn');
  }, [myTurn]);
  const guessing = !mine && stage === 'guess';
  useEffect(() => {
    if (guessing) vibrate(30);
  }, [guessing]);
  const got = reveal?.points?.[meId];
  useEffect(() => {
    if (got === undefined) return;
    if (got >= 7) triggerSuccessHaptic();
    else vibrate(40);
  }, [got]);

  const place = Object.values(view.scores).filter((v) => v > (view.scores[meId] ?? 0)).length + 1;
  const score = `${view.scores[meId] ?? 0} נקודות · מקום ${place}`;

  if (stage === 'setup') {
    const at = view.order.indexOf(meId);
    return (
      <Center emoji={kind === 'wavelength' ? '📻' : '🎨'} title="עוד רגע מתחילים">
        <p>{at === 0 ? 'את/ה נותן/ת את הרמז הראשון!' : `תורך לתת רמז: מספר ${at + 1}`}</p>
      </Center>
    );
  }
  if (stage === 'table' || stage === 'over')
    return (
      <Center emoji={stage === 'over' ? '🏁' : '📊'} title={`מקום ${place}`}>
        <p>{view.scores[meId] ?? 0} נקודות</p>
      </Center>
    );
  if (stage === 'skip')
    return (
      <Center emoji="⏭️" title={mine ? 'הזמן לרמז נגמר' : 'אין רמז הפעם'}>
        <p>עוברים לתור הבא</p>
      </Center>
    );

  if (stage === 'reveal') {
    if (got === undefined && (!reveal?.points || !(meId in reveal.guesses)))
      return (
        <Center emoji="📺" title={reveal?.points ? 'לא ננעל ניחוש' : 'מסתכלים בטלוויזיה'}>
          <p>{score}</p>
        </Center>
      );
    return (
      <Center emoji={got! >= 10 ? '🎯' : got! > 0 ? '👏' : '🫥'} title={`+${got}`} ltr>
        <p>
          {mine
            ? `הבינו אותך ${reveal!.hits}`
            : got! >= 10
              ? 'בול!'
              : got! >= 7
                ? 'ממש קרוב'
                : got! > 0
                  ? 'בכיוון'
                  : 'רחוק הפעם'}
        </p>
        <p>{score}</p>
      </Center>
    );
  }

  if (mine) {
    if (me?.target == null) return <Center emoji="⏳" title="רגע..." />;
    return (
      <GiverScreen
        key={turn}
        kind={kind}
        view={view}
        target={me.target}
        onSend={(text) => send({ type: 'clue', text })}
      />
    );
  }

  if (stage === 'clue')
    return (
      <Center emoji="💭" title={`${name(view.giver)} חושב/ת על רמז`}>
        {view.scale && <Dial scale={view.scale} />}
        <p>{score}</p>
      </Center>
    );

  const locked = me?.myGuess ?? null;
  if (view.locked.includes(meId))
    return (
      <Center emoji="🔒" title="ננעל">
        {locked !== null &&
          (view.scale ? (
            <Dial scale={view.scale} value={locked} />
          ) : (
            <b className={styles.cell}>{cellName(locked)}</b>
          ))}
        <p>
          נעלו {view.locked.length} מתוך {view.guessers.length}
        </p>
      </Center>
    );
  return view.scale ? (
    <WaveGuess
      key={turn}
      view={view}
      scale={view.scale}
      onLock={(guess) => send({ type: 'guess', guess })}
    />
  ) : (
    <ColourGuess key={turn} view={view} onLock={(guess) => send({ type: 'guess', guess })} />
  );
}

function Center({
  emoji,
  title,
  ltr,
  children,
}: {
  emoji: string;
  title: string;
  ltr?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.center}>
      <span className={styles.emoji}>{emoji}</span>
      <h2 dir={ltr ? 'ltr' : 'auto'}>{title}</h2>
      {children}
    </div>
  );
}

function Clock({ view }: { view: PublicAimState }) {
  const now = useHostClock(view.now, true, 200);
  const left = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  return (
    <span className={styles.clock} data-low={left <= 5 ? '' : undefined}>
      {clockText(left)}
    </span>
  );
}

/**
 * The square's colour, painted on a canvas: a phone browser's own dark mode darkens light
 * CSS backgrounds, and never touches a canvas, so this is the TV's colour to the digit.
 */
function Paint({ color }: { color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.fillStyle = color;
    g.fillRect(0, 0, 8, 8);
  }, [color]);
  return <canvas ref={ref} width={8} height={8} aria-hidden />;
}

function GiverScreen({
  kind,
  view,
  target,
  onSend,
}: {
  kind: Kind;
  view: PublicAimState;
  target: number;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const writing = view.stage === 'clue';
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const clue = cleanClue(text);
  return (
    <div className={styles.root}>
      <div className={styles.secret}>
        {kind === 'wavelength' && view.scale ? (
          <Dial scale={view.scale} target={target} />
        ) : (
          <div className={styles.swatch}>
            <Paint color={GRID[target]} />
            <b>{cellName(target)}</b>
          </div>
        )}
      </div>
      {writing ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (clue) onSend(clue);
          }}
        >
          <div className={styles.head}>
            <p>
              <b>הרמז שלך</b>
              {kind === 'wavelength' ? 'שכולם יכוונו הכי קרוב' : 'שכולם יבינו'}
            </p>
            <Clock view={view} />
          </div>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={AIM_CLUE_MAX_CHARS}
            placeholder={`עד ${AIM_CLUE_MAX_WORDS} מילים`}
            aria-label="הרמז שלי"
            enterKeyHint="send"
            autoComplete="off"
          />
          <button type="submit" className={styles.main} disabled={!clue}>
            {words > AIM_CLUE_MAX_WORDS ? `עד ${AIM_CLUE_MAX_WORDS} מילים` : 'שולחים (אין חרטות)'}
          </button>
        </form>
      ) : (
        <div className={styles.form}>
          <p className={styles.sent} dir="auto">
            {view.clue}
          </p>
          <p className={styles.note}>
            נעלו {view.locked.length} מתוך {view.guessers.length}. לא מגלים כלום!
          </p>
        </div>
      )}
    </div>
  );
}

/** What was aimed but not locked goes in by itself as the time runs out. */
function useLastMoment(view: PublicAimState, guess: number | null, onLock: (g: number) => void) {
  const now = useHostClock(view.now, true, 200);
  const sent = useRef(false);
  const due = view.endsAt !== null && now >= view.endsAt - 900;
  useEffect(() => {
    if (!due || guess === null || sent.current) return;
    sent.current = true;
    onLock(guess);
  }, [due, guess, onLock]);
}

function WaveGuess({
  view,
  scale,
  onLock,
}: {
  view: PublicAimState;
  scale: NonNullable<PublicAimState['scale']>;
  onLock: (guess: number) => void;
}) {
  const [value, setValue] = useState<number | null>(null);
  useLastMoment(view, value, onLock);
  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <p className={styles.sent} dir="auto">
          {view.clue}
        </p>
        <Clock view={view} />
      </div>
      <div className={styles.aim}>
        <Dial
          scale={scale}
          value={value ?? 50}
          onChange={(v) => {
            if (v !== value && v % 5 === 0) vibrate(5);
            setValue(v);
          }}
        />
      </div>
      <button
        type="button"
        className={styles.main}
        disabled={value === null}
        onClick={() => value !== null && onLock(value)}
      >
        {value === null ? 'גוררים למקום הנכון' : '🔒 נועלים'}
      </button>
    </div>
  );
}

function ColourGuess({ view, onLock }: { view: PublicAimState; onLock: (guess: number) => void }) {
  const [row, setRow] = useState<number | null>(null);
  const [col, setCol] = useState<number | null>(null);
  const guess = row !== null && col !== null ? cellOf(col, row) : null;
  useLastMoment(view, guess, onLock);
  const pick = (f: () => void) => {
    vibrate(8);
    f();
  };
  return (
    <div className={styles.root} data-colour="">
      <div className={styles.head}>
        <p className={styles.sent} dir="auto">
          {view.clue}
        </p>
        <b className={styles.cell}>
          {row === null ? '?' : ROW_LETTERS[row]}-{col === null ? '?' : col + 1}
        </b>
        <Clock view={view} />
      </div>
      <div className={styles.keys}>
        <div className={styles.letters}>
          {ROW_LETTERS.map((l, i) => (
            <button
              key={l}
              type="button"
              data-on={row === i ? '' : undefined}
              onClick={() => pick(() => setRow(i))}
            >
              {l}
            </button>
          ))}
        </div>
        <div className={styles.numbers} dir="ltr">
          {Array.from({ length: COLS }, (_, i) => (
            <button
              key={i}
              type="button"
              data-on={col === i ? '' : undefined}
              onClick={() => pick(() => setCol(i))}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className={styles.main}
        disabled={guess === null}
        onClick={() => guess !== null && onLock(guess)}
      >
        {guess === null
          ? 'מחפשים בטלוויזיה: אות ומספר'
          : `🔒 נועלים ${ROW_LETTERS[placeOf(guess).row]}-${placeOf(guess).col + 1}`}
      </button>
    </div>
  );
}
