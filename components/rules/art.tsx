'use client';

import React from 'react';
import { Dial } from '@/components/aim/Dial';
import { CARD_LOOK, CardArt } from '@/components/scratch/CardArt';
import { TileFace } from '@/components/scratch/TileFace';
import { SCRATCH_CARDS } from '@/lib/games/scratch/cards';
import type { ScratchTile } from '@/lib/protocol/scratch';
import { GameIcon } from '@/components/games/GameIcon';
import { GrabCardFace } from '@/components/grab/GrabCard';
import { DieFace } from '@/components/liar/dice';
import { hexCentre, hexPoints } from '@/components/aim/hex';
import { cellDistance, cellName, cellOf, GRID } from '@/lib/games/aim/colour';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { TriplesCard } from '@/components/triples/TriplesCard';
import { MemoryCard } from '@/components/memory/Card';
import { DoubleCard } from '@/components/double/DoubleCard';
import { cardSymbols, shared } from '@/lib/games/double/deck';
import { TownArt } from '@/components/tv/town/TownArt';
import styles from './Rules.module.css';

/**
 * Stage 7.5: the little animated pictures on the rules cards. Each loops on its own
 * (CSS only), built from the games' real pieces: cards, dice, chips, the statue.
 */

const Chip = ({ color = '#1f6fe0', delay = 0 }: { color?: string; delay?: number }) => (
  <i className={styles.chip} style={{ background: color, animationDelay: `${delay}s` }} />
);

/** The breaking floor: one stack of up to three slabs, `y` is its foot. */
const HEX_TINT = ['#ff4a30', '#ffc933', '#2fbfb4'];
const hexTop = (x: number, y: number) =>
  `M${x - 12} ${y - 4} L${x} ${y - 9} L${x + 12} ${y - 4} L${x + 12} ${y + 4} L${x} ${y + 9} L${x - 12} ${y + 4} Z`;
const HexStack = ({ x, y, n, crack }: { x: number; y: number; n: number; crack?: boolean }) => (
  <g stroke="#2a0f45" strokeLinejoin="round">
    {Array.from({ length: n }, (_, i) => {
      const t = y + 16 - (i + 1) * 6;
      return (
        <g key={i}>
          <path
            d={`M${x - 12} ${t + 4} L${x} ${t + 9} L${x + 12} ${t + 4} v6 L${x} ${t + 15} L${x - 12} ${t + 10} Z`}
            fill={HEX_TINT[i]}
            style={{ filter: 'brightness(0.7)' }}
          />
          <path d={hexTop(x, t)} fill={HEX_TINT[i]} />
        </g>
      );
    })}
    {crack && (
      <path
        d={`M${x - 8} ${y - 4} L${x - 1} ${y - 2} L${x + 3} ${y - 7} M${x - 1} ${y - 2} L${x + 6} ${y + 1}`}
        stroke="#3c0a2a"
        strokeWidth="1.6"
        fill="none"
      />
    )}
  </g>
);
/** A little player, feet at (x, y). */
const MiniMan = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <g transform={`translate(${x} ${y})`} stroke="#22122e" strokeWidth="0.8">
    <path d="M-2 -6 V0 M2 -6 V0" stroke="#f3c69a" strokeWidth="2.4" strokeLinecap="round" />
    <path
      d="M-4 -12 L-7 -18 M4 -12 L7 -18"
      stroke={color}
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <rect x="-4.5" y="-14" width="9" height="9" rx="3.4" fill={color} />
    <circle cx="0" cy="-18" r="4.6" fill="#f3c69a" />
  </g>
);
const BeachCourt = () => (
  <>
    <path d="M6 56 L114 56 L108 74 L0 74 Z" fill="#f0c284" />
    <path d="M6 56 L60 56 L54 74 L0 74 Z" fill="#f0a184" />
    <path d="M60 24 V56 M54 40 V74" stroke="#ffb03b" strokeWidth="2.4" />
    <path d="M60 25 L54 41 V53 L60 38 Z" fill="#fff" opacity="0.55" stroke="#fff" />
  </>
);

/** Two real cards of the short deck of סמל כפול, and the symbol they share. */
const DOUBLE_IDS = Array.from(
  { length: 31 },
  (_, i) => `MEM-${String(i * 4 + 2).padStart(3, '0')}`,
);
const PAIR = shared(5, DOUBLE_IDS, 3, 17);
const pairOf = (mark: string | null, bad = false) => (
  <div className={styles.pairRow}>
    <DoubleCard order={5} symbols={DOUBLE_IDS} card={3} mark={bad ? null : mark} />
    <DoubleCard order={5} symbols={DOUBLE_IDS} card={17} mark={mark} tone={bad ? 'bad' : 'good'} />
  </div>
);

function MiniCup({ x, y = 0, on }: { x: number; y?: number; on?: boolean }) {
  return (
    <g transform={`translate(${x} ${48 + y})`}>
      <path
        d="M-7 -27 Q0 -30 7 -27 L11 0 Q0 4 -11 0 Z"
        fill="#2257d8"
        stroke={on ? '#fff' : '#122f80'}
        strokeWidth={on ? 2.5 : 1}
      />
      <path d="M-10.3 -5 Q0 -1 10.3 -5 L11 0 Q0 4 -11 0 Z" fill="#f2c14e" />
    </g>
  );
}

function CupsArt({ up, picked, gold }: { up?: number; picked?: number; gold?: boolean }) {
  return (
    <div className={styles.artCenter}>
      <svg viewBox="0 0 120 60" className={styles.miniSvg} direction="ltr">
        {[0, 1, 2, 3, 4].map((i) => (
          <React.Fragment key={i}>
            {up === i && (
              <circle cx={12 + i * 24} cy="45" r="6.5" fill={gold ? '#ffc21f' : '#e0142f'} />
            )}
            <g className={up === i ? styles.cupUp : undefined}>
              <MiniCup x={12 + i * 24} on={picked === i} />
            </g>
          </React.Fragment>
        ))}
      </svg>
    </div>
  );
}

/** A row of small cards for גבוה או נמוך; a null is a closed one. */
const hiloRow = (cards: Array<string | null>, note?: React.ReactNode) => (
  <div className={styles.artCenter}>
    <div style={{ display: 'grid', justifyItems: 'center', gap: '0.7rem' }}>
      <div dir="ltr" style={{ display: 'flex', gap: '0.35rem' }}>
        {cards.map((c, i) => (
          <PlayingCard key={i} card={c} size={cards.length > 3 ? 'sm' : 'md'} />
        ))}
      </div>
      {note}
    </div>
  </div>
);
const arrowText = (text: string, color: string) => (
  <b className={styles.bob} style={{ color, fontSize: '1.7rem', fontWeight: 900 }}>
    {text}
  </b>
);
const scratchRow = (tiles: ScratchTile[], foil = 0) => (
  <div className={styles.artCenter}>
    <div style={{ display: 'flex', gap: '0.6rem', fontSize: '1.35rem' }}>
      {tiles.map((t, i) => (
        <span
          key={i}
          style={{
            width: '4.4rem',
            height: '4.4rem',
            overflow: 'hidden',
            borderRadius: '0.9rem',
            background:
              i >= tiles.length - foil
                ? 'repeating-linear-gradient(45deg, #9a96b8 0 7px, #c9c5e0 7px 14px)'
                : '#fff6df',
          }}
        >
          {i < tiles.length - foil && <TileFace tile={t} i={i} />}
        </span>
      ))}
    </div>
  </div>
);

export const Art = {
  // --- the casino's two new ones ----------------------------------------------------
  hiloPanel: () => hiloRow(['7s', null, null, null, null, null, null]),
  hiloGuess: () => hiloRow(['7s', null], arrowText('▲ גבוה  |  נמוך ▼', '#ffd257')),
  hiloWin: () => hiloRow(['7s', 'Qh'], arrowText('▲ גבוה! כפול', '#41e08a')),
  hiloStrikes: () => hiloRow(['7s', '7d'], arrowText('אותו קלף? ✕', '#ff8a9d')),
  scratchWall: () => (
    <div className={styles.artCenter}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 5.6rem)',
          gap: '0.45rem',
        }}
      >
        {SCRATCH_CARDS.map((c) => (
          <span
            key={c.id}
            style={{
              overflow: 'hidden',
              height: '3.1rem',
              borderRadius: '0.7rem',
              background: `linear-gradient(170deg, ${CARD_LOOK[c.id].a}, ${CARD_LOOK[c.id].b})`,
              outline: c.id === 'island' ? '4px solid #fff' : undefined,
            }}
          >
            <CardArt card={c.id} />
          </span>
        ))}
      </div>
    </div>
  ),
  scratchRub: () =>
    scratchRow(
      [
        { k: 'fruit', v: 3 },
        { k: 'fruit', v: 3 },
        { k: 'fruit', v: 3 },
      ],
      1,
    ),
  scratchGames: () =>
    scratchRow([
      { k: 'chest', v: 200 },
      { k: 'ledge', v: 480 },
      { k: 'gem', v: 5000 },
    ]),

  // --- stage 19 ---------------------------------------------------------------------
  doubleCards: () => pairOf(null),
  doubleMatch: () => pairOf(PAIR),
  doubleLock() {
    const wrong = cardSymbols(5, DOUBLE_IDS, 17).find((x) => x !== PAIR)!;
    return (
      <div className={styles.artCenter}>
        {pairOf(wrong, true)}
        <b className={styles.lockNumber}>5</b>
      </div>
    );
  },
  townRoles() {
    return (
      <div className={styles.secretRow}>
        {['תושב/ת', 'רוצח/ת', 'שוטר/ת'].map((w, i) => (
          <span key={w} data-red={i === 1 ? '' : undefined}>
            {w}
          </span>
        ))}
      </div>
    );
  },
  townNight: () => <TownArt />,
  townMorning: () => <TownArt scene="storm" />,

  icon: (id: string) =>
    function IconArt() {
      return (
        <div className={styles.artCenter}>
          <span className={styles.bob}>
            <GameIcon id={id} size="5.5rem" />
          </span>
        </div>
      );
    },

  // --- casino ---------------------------------------------------------------------
  chipsIn() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.chipStack}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Chip
              key={i}
              delay={i * 0.25}
              color={['#1f6fe0', '#e5484d', '#22c55e', '#f2c94c', '#a855f7'][i]}
            />
          ))}
        </div>
        <span className={styles.potLabel}>🪙 קופה</span>
      </div>
    );
  },
  podium() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.podium}>
          <span style={{ height: '55%' }}>2</span>
          <span style={{ height: '85%' }} data-gold="">
            1
          </span>
          <span style={{ height: '40%' }}>3</span>
        </div>
      </div>
    );
  },
  holeCards() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.fan}>
          <span>
            <PlayingCard card="As" size="md" />
          </span>
          <span>
            <PlayingCard card="Ah" size="md" />
          </span>
        </div>
        <span className={styles.peek}>☝️</span>
      </div>
    );
  },
  board() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.dealRow}>
          {['Kd', '7c', '2s', 'Ks', 'Qh'].map((c, i) => (
            <span key={c} style={{ animationDelay: `${i * 0.35}s` }}>
              <PlayingCard card={c} size="sm" />
            </span>
          ))}
        </div>
      </div>
    );
  },
  pokerMoves() {
    return (
      <div className={styles.artButtons}>
        <b data-c="grey">פולד</b>
        <b data-c="blue">צ׳ק</b>
        <b data-c="green">קול</b>
        <b data-c="gold">העלאה</b>
      </div>
    );
  },
  twentyOne() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.fan}>
          <span>
            <PlayingCard card="Ac" size="md" />
          </span>
          <span>
            <PlayingCard card="Kd" size="md" />
          </span>
        </div>
        <span className={styles.badge21}>21!</span>
      </div>
    );
  },
  dealerFlip() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.fan}>
          <span>
            <PlayingCard card="9s" size="md" />
          </span>
          <span className={styles.flip}>
            <PlayingCard card={null} size="md" />
          </span>
        </div>
        <span className={styles.caption}>הדילר עומד על 17</span>
      </div>
    );
  },
  bjMoves() {
    return (
      <div className={styles.artButtons}>
        <b data-c="green">קלף</b>
        <b data-c="red">עומד</b>
        <b data-c="gold">הכפלה</b>
        <b data-c="blue">פיצול</b>
      </div>
    );
  },
  rouletteSpin() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.spin}>
          <GameIcon id="roulette" size="6rem" />
        </span>
      </div>
    );
  },
  rouletteBoard() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.miniBoard}>
          {[3, 6, 9, 2, 5, 8, 1, 4, 7].map((n) => (
            <span key={n} data-red={[3, 9, 5, 1, 7].includes(n) ? '' : undefined}>
              {n}
            </span>
          ))}
          <Chip color="#22c55e" />
        </div>
      </div>
    );
  },
  rocket() {
    return (
      <div className={styles.artRocket}>
        <span className={styles.rocketLine} />
        <span className={styles.rocketShip}>🚀</span>
        <span className={styles.mult}>
          <span>1.00×</span>
          <span>2.40×</span>
          <span>💥</span>
        </span>
      </div>
    );
  },
  cashOut() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bigButton} data-c="green">
          קח!
        </span>
      </div>
    );
  },

  // --- trivia -----------------------------------------------------------------------
  answers() {
    return (
      <div className={styles.answers}>
        <b data-c="red">▲</b>
        <b data-c="blue" data-right="">
          ◆
        </b>
        <b data-c="gold">●</b>
        <b data-c="green">■</b>
      </div>
    );
  },
  speed() {
    return (
      <div className={styles.artCenter}>
        <svg className={styles.ring} viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="16" />
          <circle cx="20" cy="20" r="16" className={styles.ringRun} />
        </svg>
        <span className={styles.ringText}>⚡</span>
      </div>
    );
  },
  questionTypes() {
    return (
      <div className={styles.tags}>
        <span>אמריקאית</span>
        <span>נכון / לא נכון</span>
        <span>סליידר</span>
        <span>סידור</span>
        <span>מספר מדויק</span>
      </div>
    );
  },

  // --- board games --------------------------------------------------------------------
  clueTeams() {
    const c = [
      '#ff8412',
      '#9a4dff',
      '#d9c7a3',
      '#ff8412',
      '#9a4dff',
      '#ff8412',
      '#d9c7a3',
      '#9a4dff',
      '#222',
    ];
    return (
      <div className={styles.clueGrid}>
        {c.map((bg, i) => (
          <span key={i} style={{ ['--bg' as string]: bg, animationDelay: `${i * 0.25}s` }} />
        ))}
      </div>
    );
  },
  clueHint() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bubble}>
          ים · <b>3</b>
        </span>
        <span className={styles.caption}>המפקד/ת נותן/ת מילה ומספר</span>
      </div>
    );
  },
  clueBomb() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bomb}>💣</span>
        <span className={styles.caption}>פצצה = הפסד מיידי</span>
      </div>
    );
  },
  // --- the detective games (stage 13) ---------------------------------------------------
  secretCards() {
    return (
      <div className={styles.secretRow}>
        {['פלאפל', '', 'פלאפל'].map((w, i) => (
          <span key={i} data-red={w ? undefined : ''}>
            {w || (
              <>
                אימפוסטר<small>רמז: דוכן</small>
              </>
            )}
          </span>
        ))}
      </div>
    );
  },
  saidWords() {
    return (
      <div className={`${styles.artCenter} ${styles.liftArt}`}>
        <span className={styles.bubble}>טחינה</span>
        <span className={styles.caption}>רמז דק, לא ברור מדי</span>
      </div>
    );
  },
  twoQuestions() {
    return (
      <div className={styles.secretRow} data-wide="">
        <span>מה הכי חשוב בזוגיות?</span>
        <span data-red="">מה הכי חשוב בחברות?</span>
      </div>
    );
  },
  talkItOver() {
    return (
      <div className={`${styles.artCenter} ${styles.liftArt}`}>
        <span className={styles.bubble}>💬 30</span>
        <span className={styles.caption}>&quot;רגע, למה ענית ככה?&quot;</span>
      </div>
    );
  },
  suspects() {
    return (
      <div className={`${styles.artCenter} ${styles.liftArt}`}>
        <span className={styles.suspects}>
          <i>🦊</i>
          <i data-hit="">🐼</i>
          <i>🦁</i>
        </span>
        <span className={styles.caption}>🗳️ כולם מצביעים ביחד, בסתר</span>
      </div>
    );
  },
  // --- the aim games (stage 15) ---------------------------------------------------------
  scaleTarget() {
    return (
      <div className={styles.scaleArt}>
        <Dial scale={{ left: 'קר', right: 'לוהט', flip: false }} target={72} />
      </div>
    );
  },
  scaleGuesses() {
    return (
      <div className={styles.scaleArt}>
        <Dial
          scale={{ left: 'קר', right: 'לוהט', flip: false }}
          target={72}
          marks={[
            { id: 'a', value: 70, color: '#ff5470', avatar: '🦊', points: 10 },
            { id: 'b', value: 41, color: '#35c26b', avatar: '🐼', points: 0 },
            { id: 'c', value: 80, color: '#4d8dff', avatar: '🦁', points: 7 },
          ]}
        />
      </div>
    );
  },
  // --- הכי אני ---------------------------------------------------------------------------
  notes(numbers: boolean) {
    return function NotesArt() {
      return (
        <div className={`${styles.artCenter} ${styles.liftArt}`}>
          <span className={styles.notes}>
            {['פיצה', 'שינה', 'קריוקי'].map((t, i) => (
              <i key={t} data-hit={numbers && i === 1 ? '' : undefined}>
                <b>{i + 1}</b>
                {t}
              </i>
            ))}
          </span>
          <span className={styles.caption}>
            {numbers ? '2 זה הכי אני!' : 'מי כתב מה? עוד לא יודעים'}
          </span>
        </div>
      );
    };
  },
  clueWord(text: string, under: string) {
    return function ClueWordArt() {
      return (
        <div className={`${styles.artCenter} ${styles.liftArt}`}>
          <span className={styles.bubble}>{text}</span>
          <span className={styles.caption}>{under}</span>
        </div>
      );
    };
  },
  understood() {
    return (
      <div className={`${styles.artCenter} ${styles.liftArt}`}>
        <span className={styles.suspects}>
          <i>🦊</i>
          <i>🐼</i>
          <i>🦁</i>
        </span>
        <span className={styles.caption}>כולם הבינו = הכי טוב</span>
      </div>
    );
  },
  colourCell() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.swatch} style={{ background: GRID[cellOf(4, 6)] }}>
          {cellName(cellOf(4, 6))}
        </span>
      </div>
    );
  },
  colourPatch() {
    const target = cellOf(4, 6);
    const c = hexCentre(target);
    return (
      <div className={styles.artCenter}>
        <svg className={styles.patch} viewBox={`${c.x - 3.6} ${c.y - 2.9} 7.2 5.8`} aria-hidden>
          {GRID.map((fill, i) => ({ fill, i, far: cellDistance(i, target) }))
            .filter((t) => t.far <= 3)
            .map(({ fill, i, far }) => (
              <g key={i}>
                <polygon points={hexPoints(i)} fill={fill} />
                <text x={hexCentre(i).x} y={hexCentre(i).y + 0.16}>
                  {[10, 7, 4, 2][far]}
                </text>
              </g>
            ))}
          <polygon points={hexPoints(target)} data-target="" fill="none" />
        </svg>
      </div>
    );
  },
  triplesGood() {
    return (
      <div className={styles.cardsRow}>
        {[0, 13, 26].map((id, i) => (
          <span key={id} style={{ animationDelay: `${i * 0.2}s` }}>
            <TriplesCard id={id} />
          </span>
        ))}
        <span className={styles.tick}>✔</span>
      </div>
    );
  },
  triplesBad() {
    return (
      <div className={styles.cardsRow} data-bad="">
        {[0, 13, 25].map((id) => (
          <span key={id}>
            <TriplesCard id={id} />
          </span>
        ))}
        <span className={styles.cross}>✖</span>
      </div>
    );
  },
  grabFlip() {
    return (
      <div className={styles.grabRow}>
        <span className={styles.slap}>
          <GrabCardFace id={3} />
        </span>
        <span className={styles.slap} style={{ animationDelay: '0.6s' }}>
          <GrabCardFace id={21} />
        </span>
      </div>
    );
  },
  grabSpecial() {
    return (
      <div className={styles.grabRow}>
        {[72, 75, 78].map((id, i) => (
          <span key={id} className={styles.slap} style={{ animationDelay: `${i * 0.5}s` }}>
            <GrabCardFace id={id} />
          </span>
        ))}
      </div>
    );
  },
  grabStatue() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bob}>
          <GameIcon id="grab" size="5.5rem" />
        </span>
        <span className={styles.caption}>סמל זהה? חוטפים!</span>
      </div>
    );
  },
  // --- mini games (stage 11) -------------------------------------------------------
  miniPad() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.miniPhone}>
          <span className={styles.miniStick}>
            <i />
          </span>
          <span className={styles.miniBtn}>⚡</span>
        </div>
        <span className={styles.caption}>📱 לרוחב</span>
      </div>
    );
  },
  snakeEat() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <path
            className={styles.snakeBody}
            d="M10 40 Q 30 10 50 30 T 90 30"
            fill="none"
            stroke="#39ff88"
            strokeWidth="9"
            strokeLinecap="round"
          />
          {[98, 106, 114].map((x, i) => (
            <circle
              key={x}
              className={styles.food}
              cx={x}
              cy="30"
              r="3.5"
              fill="#ffcc33"
              style={{ animationDelay: `${i * 0.35}s` }}
            />
          ))}
        </svg>
      </div>
    );
  },
  snakeCut() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <path d="M60 4 V56" stroke="#4da3ff" strokeWidth="9" strokeLinecap="round" />
          <path
            className={styles.snakeDash}
            d="M6 30 H54"
            stroke="#ff5fa2"
            strokeWidth="9"
            strokeLinecap="round"
          />
          <text x="60" y="36" textAnchor="middle" fontSize="20" className={styles.boom}>
            💥
          </text>
        </svg>
      </div>
    );
  },
  shooterFight() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="52" y="8" width="14" height="22" rx="2" fill="#cfd6e4" />
          <circle cx="16" cy="40" r="8" fill="#ff8a1f" />
          <circle cx="104" cy="40" r="8" fill="#4da3ff" />
          <circle className={styles.bullet} cx="26" cy="40" r="2.5" fill="#ffe066" />
          {[0, 1, 2, 3].map((i) => (
            <circle key={i} cx={95 + i * 6} cy="26" r="2" fill={i < 3 ? '#ff3b5c' : '#444'} />
          ))}
        </svg>
      </div>
    );
  },
  shooterTeams() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="53" y="16" width="14" height="28" rx="2" fill="#cfd6e4" />
          {[16, 44].map((y, i) => (
            <g key={y}>
              <circle cx={i ? 26 : 14} cy={y} r="7" fill="#e8323f" stroke="#fff" />
              <rect x={(i ? 26 : 14) - 8} y={y - 13} width="16" height="3" fill="#52e07c" />
              <circle cx={i ? 94 : 106} cy={y} r="7" fill="#2f6bff" stroke="#fff" />
              <rect
                x={(i ? 94 : 106) - 8}
                y={y - 13}
                width={i ? 5 : 16}
                height="3"
                fill={i ? '#ffb02e' : '#52e07c'}
              />
            </g>
          ))}
          <circle className={styles.bullet} cx="36" cy="44" r="2.5" fill="#ffe066" />
        </svg>
        <span className={styles.caption}>10 חיים · הטוב מ-5 סיבובים</span>
      </div>
    );
  },
  soccerTeams() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="4" y="6" width="112" height="48" rx="6" fill="#1f8f3e" />
          <rect x="4" y="6" width="56" height="48" rx="6" fill="#26a047" />
          <path d="M60 6 V54" stroke="#fff" strokeOpacity="0.7" />
          <rect x="0" y="22" width="5" height="16" fill="#ff3b4e" />
          <rect x="115" y="22" width="5" height="16" fill="#2f7bff" />
          {[18, 30, 42].map((y, i) => (
            <circle key={y} cx={i === 1 ? 40 : 24} cy={y} r="5" fill="#ff3b4e" stroke="#fff" />
          ))}
          {[18, 30, 42].map((y, i) => (
            <circle key={y} cx={i === 1 ? 80 : 96} cy={y} r="5" fill="#2f7bff" stroke="#fff" />
          ))}
        </svg>
        <span className={styles.caption}>🎲 חלק אותנו</span>
      </div>
    );
  },
  soccerKick() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="4" y="6" width="112" height="48" rx="6" fill="#1f8f3e" />
          <path d="M106 20 H118 V40 H106" fill="none" stroke="#fff" strokeWidth="2.5" />
          <circle cx="22" cy="30" r="6" fill="#ff3b4e" stroke="#fff" />
          <circle cx="22" cy="28.5" r="2.6" fill="#ffd23f" />
          <circle className={styles.bullet} cx="34" cy="30" r="4" fill="#fff" stroke="#222" />
        </svg>
        <span className={styles.caption}>⚽ בעיטה, בדיוק לאן שמסתכלים</span>
      </div>
    );
  },
  soccerSteal() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="4" y="6" width="112" height="48" rx="6" fill="#1f8f3e" />
          <circle cx="78" cy="30" r="7" fill="#2f7bff" stroke="#fff" />
          <circle cx="68" cy="30" r="3.5" fill="#fff" stroke="#222" />
          <circle className={styles.bullet} cx="34" cy="30" r="7" fill="#ff3b4e" stroke="#fff" />
          <text x="54" y="18" textAnchor="middle" fontSize="11" className={styles.boom}>
            🦶
          </text>
        </svg>
        <span className={styles.caption}>🦶 חטיפה · 💨 דאש</span>
      </div>
    );
  },
  brawlPunch() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <path d="M10 34 V42 Q60 66 110 42 V34" fill="#3d2f78" />
          <ellipse
            cx="60"
            cy="34"
            rx="50"
            ry="20"
            fill="#7b69c8"
            stroke="#7ae7ff"
            strokeWidth="2"
          />
          <path d="M40 32 L66 20 A30 16 0 0 1 66 44 Z" fill="#fff" opacity="0.35" />
          <circle cx="38" cy="30" r="9" fill="#ff8a1f" stroke="#1b1030" strokeWidth="1.5" />
          <circle
            className={styles.jab}
            cx="48"
            cy="31"
            r="6"
            fill="#ffd9a8"
            stroke="#1b1030"
            strokeWidth="1.5"
          />
          <g className={styles.knocked}>
            <circle cx="70" cy="31" r="9" fill="#4da3ff" stroke="#1b1030" strokeWidth="1.5" />
          </g>
        </svg>
      </div>
    );
  },
  brawlPercent() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          {[
            { y: 15, w: 26, p: '0%', c: '#ffffff' },
            { y: 34, w: 52, p: '48%', c: '#ffe066' },
            { y: 53, w: 84, p: '96%', c: '#ff5a5a' },
          ].map((r, i) => (
            <g key={r.p}>
              <text x="2" y={r.y} direction="ltr" fontSize="11" fontWeight="900" fill={r.c}>
                {r.p}
              </text>
              <path
                className={styles.fly}
                style={{ animationDelay: `${i * 0.25}s` }}
                d={`M34 ${r.y - 4} h${r.w - 6}`}
                stroke={r.c}
                strokeWidth="3"
                strokeDasharray="6 4"
              />
              <path d={`M${28 + r.w} ${r.y - 9} l8 5 l-8 5 z`} fill={r.c} />
            </g>
          ))}
        </svg>
      </div>
    );
  },
  brawlShrink() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <ellipse cx="60" cy="30" rx="54" ry="24" fill="#4a3a92" />
          <ellipse className={styles.warnRing} cx="60" cy="30" rx="54" ry="24" fill="#ff3b4e" />
          <ellipse
            cx="60"
            cy="30"
            rx="34"
            ry="15"
            fill="#7b69c8"
            stroke="#ffe08a"
            strokeWidth="2"
            strokeDasharray="5 3"
          />
          <circle cx="50" cy="28" r="5" fill="#39d98a" stroke="#1b1030" />
          <circle cx="70" cy="32" r="5" fill="#ffcc33" stroke="#1b1030" />
        </svg>
        <span className={styles.caption}>⚠️ אדום = נופל עוד רגע</span>
      </div>
    );
  },
  memoryFlip() {
    return (
      <div className={styles.artCenter} dir="ltr">
        <div className={styles.memRow}>
          {['MEM-006', null, 'MEM-020', null].map((s, i) => (
            <span key={i} className={styles.memCard} data-turn={s ? '' : undefined}>
              <MemoryCard symbol={s} open={!!s} />
            </span>
          ))}
        </div>
      </div>
    );
  },
  memoryPair() {
    return (
      <div className={styles.artCenter} dir="ltr">
        <div className={styles.memRow}>
          {[0, 1].map((i) => (
            <span key={i} className={`${styles.memCard} ${styles.memWin}`}>
              <MemoryCard symbol="MEM-006" open />
            </span>
          ))}
          <span className={styles.memPlus}>+1</span>
        </div>
      </div>
    );
  },
  memoryMiss() {
    return (
      <div className={styles.artCenter} dir="ltr">
        <div className={styles.memRow}>
          {['MEM-006', 'MEM-057'].map((s) => (
            <span key={s} className={styles.memCard}>
              <MemoryCard symbol={s} open />
            </span>
          ))}
        </div>
        <span className={styles.caption} dir="rtl">
          👀 2 שניות
        </span>
      </div>
    );
  },
  raceSteer() {
    // The wheel on the phone and the car on the screen, turning together.
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <g className={styles.wheelTurn}>
            <circle cx="30" cy="30" r="20" fill="none" stroke="#2b2f45" strokeWidth="9" />
            <circle cx="30" cy="30" r="20" fill="none" stroke="#e9ecff" strokeWidth="6" />
            <path d="M50 23 L60 30 L50 37 Z" fill="#ffd23f" stroke="#2b2f45" />
            <circle cx="42" cy="30" r="6" fill="#ff3344" />
          </g>
          <rect x="66" y="2" width="54" height="56" rx="8" fill="#4a4d5e" />
          <g className={styles.wheelTurn} style={{ transformOrigin: '92px 30px' }}>
            <rect x="80" y="22" width="26" height="16" rx="6" fill="#ff3344" stroke="#3c0010" />
            <rect x="90" y="25" width="7" height="10" rx="2" fill="#dff6ff" />
            <path d="M109 25 L116 30 L109 35 Z" fill="#ffd23f" />
          </g>
        </svg>
      </div>
    );
  },
  raceBoost() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="0" y="16" width="120" height="30" fill="#4a4d5e" />
          <path d="M0 16 H120 M0 46 H120" stroke="#fff" strokeWidth="3" strokeDasharray="8 8" />
          <g className={styles.raceDash}>
            <path d="M2 25 H22 M6 31 H20 M2 37 H22" stroke="#7ae7ff" strokeWidth="2.6" />
            <rect x="26" y="23" width="26" height="16" rx="6" fill="#4da3ff" stroke="#10203c" />
            <rect x="36" y="26" width="7" height="10" rx="2" fill="#dff6ff" />
          </g>
          <g className={styles.bob}>
            <path d="M98 20 L88 34 H95 L92 44 L104 29 H97 Z" fill="#ffd23f" stroke="#7a4b00" />
          </g>
        </svg>
      </div>
    );
  },
  raceGrass() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect width="120" height="60" rx="8" fill="#3b9a4a" />
          <path d="M6 60 C6 18 40 10 120 12" fill="none" stroke="#4a4d5e" strokeWidth="18" />
          <g transform="rotate(-24 62 42)">
            <circle cx="44" cy="44" r="5" fill="#d8c28a" opacity="0.8" />
            <circle cx="37" cy="40" r="4" fill="#d8c28a" opacity="0.5" />
            <rect x="50" y="35" width="24" height="14" rx="5" fill="#ff8a1f" stroke="#3c1c00" />
            <rect x="59" y="37.5" width="6" height="9" rx="2" fill="#dff6ff" />
          </g>
          <text x="92" y="46" fontSize="13" fontWeight="900" fill="#fff" direction="ltr">
            ½
          </text>
        </svg>
      </div>
    );
  },
  sketchDraw() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          <rect
            x="22"
            y="3"
            width="76"
            height="57"
            rx="4"
            fill="#fffdf4"
            stroke="#a9773f"
            strokeWidth="3"
          />
          <g
            className={styles.sketchLines}
            fill="none"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path pathLength="100" d="M42 34 L60 16 L78 34" stroke="#e5253a" />
            <path pathLength="100" d="M46 33 V52 H74 V33" stroke="#2456e6" />
            <path pathLength="100" d="M56 52 V41 H64 V52" stroke="#27a844" />
          </g>
        </svg>
      </div>
    );
  },
  sketchGuess() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          {[
            [26, 'אוהל?', '#ff8a1f'],
            [94, 'בית', '#27a844'],
          ].map(([x, text, c], i) => (
            <g key={x}>
              <circle cx={x} cy="56" r="10" fill={String(c)} />
              <g className={i ? styles.sketchRight : styles.sketchWrong}>
                <rect x={Number(x) - 24} y="12" width="48" height="24" rx="8" fill="#fff" />
                <path d={`M${Number(x) - 5} 35 l5 8 l5 -8 z`} fill="#fff" />
                <text
                  x={x}
                  y="29"
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="900"
                  fill={i ? '#0f8f45' : '#33303c'}
                >
                  {i ? '✔' : text}
                </text>
              </g>
            </g>
          ))}
        </svg>
      </div>
    );
  },
  sketchPoints() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          {[200, 140, 80].map((n, i) => (
            <g key={n}>
              <rect
                x={20 + i * 30}
                y={64 - n / 4}
                width="22"
                height={n / 4}
                rx="4"
                fill={['#27a844', '#ffb51f', '#ff8a1f'][i]}
              />
              <text
                x={31 + i * 30}
                y={60 - n / 4}
                textAnchor="middle"
                fontSize="11"
                fontWeight="900"
                fill="#fff"
              >
                {n}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  },
  flagSteal() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          <rect x="2" y="6" width="58" height="58" rx="4" fill="#7fb253" />
          <rect x="60" y="6" width="58" height="58" rx="4" fill="#4f9a78" />
          <path d="M60 6 V64" stroke="#fff" strokeWidth="2.5" strokeDasharray="5 4" />
          <circle cx="102" cy="35" r="12" fill="#2f6bff44" stroke="#fff" strokeDasharray="4 3" />
          <g className={styles.flagRun}>
            <path d="M103 34 V14" stroke="#5b3a1c" strokeWidth="2.4" />
            <path d="M104 14 L117 19 L104 24 Z" fill="#2f6bff" />
            <circle cx="102" cy="36" r="6" fill="#e8323f" stroke="#fff" strokeWidth="1.6" />
          </g>
        </svg>
      </div>
    );
  },
  flagCatch() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          <rect x="2" y="6" width="58" height="58" rx="4" fill="#7fb253" />
          <rect x="60" y="6" width="58" height="58" rx="4" fill="#4f9a78" />
          <path d="M60 6 V64" stroke="#fff" strokeWidth="2.5" strokeDasharray="5 4" />
          <g className={styles.flagCatcher}>
            <circle cx="88" cy="35" r="7" fill="#2f6bff" stroke="#fff" strokeWidth="1.6" />
            <path d="M82 35 H74" stroke="#ffd9b5" strokeWidth="4" strokeLinecap="round" />
          </g>
          <circle
            className={styles.flagCaught}
            cx="68"
            cy="35"
            r="7"
            fill="#e8323f"
            stroke="#fff"
            strokeWidth="1.6"
          />
          <text
            x="14"
            y="41"
            fontSize="16"
            fontWeight="900"
            fill="#fff"
            className={styles.flagBack}
          >
            10
          </text>
        </svg>
      </div>
    );
  },
  flagSafe() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 70" className={styles.miniSvg}>
          <rect x="2" y="4" width="116" height="62" rx="5" fill="#4f9a78" />
          <circle cx="60" cy="35" r="24" fill="#2f6bff55" stroke="#fff" strokeDasharray="6 4" />
          <path d="M66 38 V14" stroke="#5b3a1c" strokeWidth="2.6" />
          <path d="M67 14 L82 20 L67 26 Z" fill="#2f6bff" />
          <circle cx="54" cy="40" r="7" fill="#e8323f" stroke="#fff" strokeWidth="1.6" />
          <circle
            className={styles.safeRing}
            cx="54"
            cy="40"
            r="11"
            fill="none"
            stroke="#fff6b0"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray="100"
          />
          <circle cx="100" cy="35" r="7" fill="#2f6bff" stroke="#fff" strokeWidth="1.6" />
        </svg>
      </div>
    );
  },
  hexCrack() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <HexStack x={38} y={44} n={2} />
          <g className={styles.hexShake}>
            <HexStack x={82} y={44} n={3} crack />
          </g>
          <g className={styles.hexRun}>
            <MiniMan x={0} y={38} color="#ffd34d" />
          </g>
        </svg>
      </div>
    );
  },
  hexLayers() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <HexStack x={20} y={40} n={3} />
          <HexStack x={47} y={40} n={2} />
          <HexStack x={74} y={40} n={1} />
          <path d={hexTop(101, 56)} fill="#12062e" stroke="#ff4a30" strokeDasharray="3 3" />
        </svg>
        <span className={styles.caption}>3 ← 2 ← 1 ← חור</span>
      </div>
    );
  },
  hexJump() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <HexStack x={22} y={46} n={2} />
          <path d={hexTop(60, 58)} fill="#12062e" stroke="#ff4a30" strokeDasharray="3 3" />
          <HexStack x={98} y={46} n={2} />
          <g className={styles.hexLeap}>
            <MiniMan x={0} y={42} color="#5ad1ff" />
          </g>
        </svg>
      </div>
    );
  },
  volleyRing() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <BeachCourt />
          <ellipse cx="30" cy="62" rx="5" ry="2.6" fill="#fff" />
          <ellipse
            className={styles.volleyRing}
            cx="30"
            cy="62"
            rx="15"
            ry="7"
            fill="none"
            stroke="#fff"
            strokeWidth="2"
          />
          <circle
            className={styles.volleyDrop}
            cx="30"
            cy="56"
            r="5"
            fill="#fff4d8"
            stroke="#6b2b46"
          />
        </svg>
        <span className={styles.caption}>עומדים בטבעת ומרימים 🙌</span>
      </div>
    );
  },
  volleySpike() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <BeachCourt />
          <MiniMan x={20} y={64} color="#ff4d5e" />
          <g className={styles.volleyHop}>
            <MiniMan x={48} y={60} color="#ff4d5e" />
          </g>
          <circle className={styles.volleySmash} r="4.5" fill="#ffd34d" stroke="#a83a10" />
        </svg>
        <span className={styles.caption}>🔥 כפתור כתום = קופצים עכשיו</span>
      </div>
    );
  },
  volleyBlock() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <BeachCourt />
          <g className={styles.volleyHop}>
            <MiniMan x={50} y={60} color="#ff4d5e" />
            <MiniMan x={71} y={60} color="#3b8bff" />
          </g>
          <circle className={styles.volleyBack} r="4.5" fill="#ffd34d" stroke="#a83a10" />
        </svg>
        <span className={styles.caption}>🧱 קופצים מול מי שמנחית/ה</span>
      </div>
    );
  },
  pongRing() {
    const cols = ['#2f8bff', '#ffb21f', '#31c96b', '#ff3b5c', '#b06bff'];
    const p = (a: number, r: number) => `${60 + Math.cos(a) * r} ${40 + Math.sin(a) * r}`;
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <circle cx="60" cy="40" r="32" fill="#22165a" />
          {cols.map((c, i) => {
            const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
            const m = a + Math.PI / 5;
            return (
              <g key={c} fill="none">
                <path
                  d={`M${p(a + 0.07, 34)} A34 34 0 0 1 ${p(a + 1.18, 34)}`}
                  stroke={c}
                  strokeWidth="6"
                />
                <path
                  d={`M${p(m - 0.17, 28)} A28 28 0 0 1 ${p(m + 0.17, 28)}`}
                  stroke="#fff"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
          <circle className={styles.pongBall} cx="60" cy="40" r="4" fill="#8ff0ff" />
        </svg>
      </div>
    );
  },
  pongAngle() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <rect x="30" y="66" width="60" height="8" rx="4" fill="#ffb21f" />
          {[
            { x: 34, tx: 8, ty: 26 },
            { x: 60, tx: 60, ty: 10 },
            { x: 86, tx: 112, ty: 26 },
          ].map((l, i) => (
            <g key={l.x} className={styles.arrowPulse} style={{ animationDelay: `${i * 0.5}s` }}>
              <path
                d={`M${l.x} 58 L${l.tx} ${l.ty}`}
                stroke="#8ff0ff"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="6 5"
              />
              <circle cx={l.tx} cy={l.ty} r="5" fill="#8ff0ff" />
            </g>
          ))}
        </svg>
      </div>
    );
  },
  pongFinal() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 80" className={styles.miniSvg}>
          <rect x="24" y="4" width="72" height="72" rx="3" fill="#22165a" />
          <path d="M24 5 H96 M24 75 H96" stroke="#8f9bd6" strokeWidth="5" />
          <path d="M97 4 V76" stroke="#2f8bff" strokeWidth="6" />
          <path d="M23 4 V76" stroke="#ff3b5c" strokeWidth="6" />
          <rect
            className={styles.padSlide}
            x="85"
            y="26"
            width="6"
            height="22"
            rx="3"
            fill="#cfe3ff"
          />
          <rect
            className={styles.padSlide}
            style={{ animationDelay: '-0.9s' }}
            x="29"
            y="26"
            width="6"
            height="22"
            rx="3"
            fill="#ffd0d8"
          />
          <circle className={styles.pongAcross} cx="60" cy="40" r="4" fill="#ffb02e" />
        </svg>
      </div>
    );
  },
  cupsShow: () => <CupsArt up={2} />,
  cupsMix() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <MiniCup x={18} />
          <g className={styles.cupRight}>
            <MiniCup x={46} />
          </g>
          <g className={styles.cupLeft}>
            <MiniCup x={74} />
          </g>
          <MiniCup x={102} />
        </svg>
      </div>
    );
  },
  cupsPick: () => <CupsArt picked={1} />,
  cupsGold: () => <CupsArt up={2} gold />,
  stopHide() {
    // The timer runs, and fog closes over it.
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <rect x="8" y="8" width="104" height="44" rx="9" fill="#141b3d" stroke="#2b3358" />
          <text
            x="60"
            y="40"
            fontSize="28"
            fontWeight="900"
            textAnchor="middle"
            fill="#ffd257"
            direction="ltr"
          >
            1.47
          </text>
          <g className={styles.fogIn}>
            {[22, 40, 58, 76, 96].map((x, i) => (
              <circle key={x} cx={x} cy={26 + (i % 2) * 9} r="17" fill="#cfd8f7" opacity="0.92" />
            ))}
          </g>
        </svg>
      </div>
    );
  },
  stopPress() {
    return (
      <div className={styles.artCenter}>
        <b className={styles.bigButton} data-c="red">
          עצור
        </b>
      </div>
    );
  },
  stopAxis() {
    return (
      <div className={styles.artCenter}>
        <svg viewBox="0 0 120 60" className={styles.miniSvg}>
          <path d="M6 44 H114" stroke="#8a93b5" strokeWidth="3" strokeLinecap="round" />
          <path d="M60 8 V52" stroke="#ffd257" strokeWidth="3" />
          {[
            { x: 98, c: '#ff8a1f', d: 0 },
            { x: 24, c: '#4da3ff', d: 0.35 },
            { x: 66, c: '#39d98a', d: 0.7 },
          ].map((p) => (
            <circle
              key={p.x}
              className={styles.dropIn}
              style={{ animationDelay: `${p.d}s` }}
              cx={p.x}
              cy="36"
              r="7.5"
              fill={p.c}
              stroke="#fff"
              strokeWidth="2"
            />
          ))}
        </svg>
      </div>
    );
  },
  shooterAbility() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bob}>
          <span className={styles.abilityRow} data-four>
            🚀 💣 🪃 ❤️
          </span>
        </span>
        <span className={styles.caption}>באמצע הגג, כל 12 שניות</span>
      </div>
    );
  },
  diceCup() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.cupWrap}>
          <span className={styles.cupDice}>
            {[5, 1, 3, 5, 2].map((f, i) => (
              <DieFace key={i} face={f} color="#e5484d" />
            ))}
          </span>
          <span className={styles.cup} />
        </div>
      </div>
    );
  },
  diceBid() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bidBig}>
          4 × <DieFace face={5} />
        </span>
        <span className={styles.caption}>
          <DieFace face={1} /> ג׳וקר: נספר כמו כל מספר
        </span>
      </div>
    );
  },
  diceCall() {
    return (
      <div className={styles.artButtons}>
        <b data-c="red">צ׳יט!</b>
        <b data-c="gold">בול!</b>
      </div>
    );
  },

  // --- card games (stage 8) -------------------------------------------------------
  /** A row of cards dealt one by one, with an optional label over some of them. */
  cards: (cards: Array<string | null>, tags: Record<number, string> = {}, note?: string) =>
    function CardsArt() {
      return (
        <div className={styles.artCenter}>
          <div className={styles.dealRow}>
            {cards.map((c, i) => (
              <span key={i} style={{ animationDelay: `${i * 0.3}s`, position: 'relative' }}>
                <PlayingCard card={c} size="sm" />
                {tags[i] && <em className={styles.cardTag}>{tags[i]}</em>}
              </span>
            ))}
          </div>
          {note && <span className={styles.cardNote}>{note}</span>}
        </div>
      );
    },
  yanivCall() {
    return (
      <div className={styles.artCenter}>
        <div className={styles.fan}>
          {['As', '2c', '3d'].map((c) => (
            <span key={c}>
              <PlayingCard card={c} size="sm" />
            </span>
          ))}
        </div>
        <span className={styles.cardNote}>6 ≤ 7 · יניב!</span>
      </div>
    );
  },
  queenEnd() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bob}>
          <PlayingCard card="Bs" size="md" />
        </span>
      </div>
    );
  },
};
