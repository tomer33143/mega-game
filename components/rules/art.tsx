'use client';

import React from 'react';
import { Dial } from '@/components/aim/Dial';
import { GameIcon } from '@/components/games/GameIcon';
import { GrabCardFace } from '@/components/grab/GrabCard';
import { DieFace } from '@/components/liar/dice';
import { cellName, cellOf, GRID } from '@/lib/games/aim/colour';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { TriplesCard } from '@/components/triples/TriplesCard';
import { MemoryCard } from '@/components/memory/Card';
import styles from './Rules.module.css';

/**
 * Stage 7.5: the little animated pictures on the rules cards. Each loops on its own
 * (CSS only), built from the games' real pieces: cards, dice, chips, the stick.
 */

const Chip = ({ color = '#1f6fe0', delay = 0 }: { color?: string; delay?: number }) => (
  <i className={styles.chip} style={{ background: color, animationDelay: `${delay}s` }} />
);

export const Art = {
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
  coinSpin() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.coinSpin}>
          <GameIcon id="coin_flip" size="5rem" />
        </span>
        <span className={styles.pickLeft}>עץ?</span>
        <span className={styles.pickRight}>פלי?</span>
      </div>
    );
  },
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
      '#e5484d',
      '#3b82f6',
      '#d9c7a3',
      '#e5484d',
      '#3b82f6',
      '#e5484d',
      '#d9c7a3',
      '#3b82f6',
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
  understood(all: boolean) {
    return function UnderstoodArt() {
      return (
        <div className={`${styles.artCenter} ${styles.liftArt}`}>
          <span className={styles.suspects}>
            <i>🦊</i>
            <i>🐼</i>
            <i data-hit={all ? undefined : ''}>🦁</i>
          </span>
          <span className={styles.caption}>{all ? 'כולם הבינו = הכי טוב' : 'כולם חוץ מאחד'}</span>
        </div>
      );
    };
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
    return (
      <div className={styles.artCenter}>
        <div className={styles.patch} dir="ltr">
          {[4, 5, 6, 7, 8].flatMap((row) =>
            [1, 2, 3, 4, 5, 6, 7].map((col) => {
              const far = Math.max(Math.abs(col - 4), Math.abs(row - 6));
              return (
                <i key={`${row}:${col}`} style={{ background: GRID[cellOf(col, row)] }}>
                  {[10, 7, 4, 2][far]}
                </i>
              );
            }),
          )}
        </div>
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
      <div className={styles.cardsRow}>
        <span className={styles.slap}>
          <GrabCardFace id={3} />
        </span>
        <span className={styles.slap} style={{ animationDelay: '0.6s' }}>
          <GrabCardFace id={21} />
        </span>
      </div>
    );
  },
  grabStick() {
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
  shooterAbility() {
    return (
      <div className={styles.artCenter}>
        <span className={styles.bob}>
          <span className={styles.abilityRow}>🚀 💣 🪃 ❤️</span>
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
