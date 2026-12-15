'use client';

import dynamic from 'next/dynamic';
import React, { useEffect, useMemo, useState } from 'react';
import { COIN_SIDE_LABEL, CoinFlipState, correctGuessers } from '@/lib/games/coinFlip';
import { PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { PotPlaque } from './PotPile';
import styles from './CoinFlipStage.module.css';
import { FireAvatar } from './ExtrasTv';

// Three.js only on the client.
const CoinScene = dynamic(() => import('./CoinScene').then((m) => m.CoinScene), { ssr: false });

interface CoinFlipStageProps {
  game: CoinFlipState;
  players: PublicPlayer[];
  pot: number;
  bets: Record<string, number>;
  streaks?: Record<string, number>;
}

function useNow(ms = 200) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        x: (Math.random() - 0.5) * 320,
        y: -80 - Math.random() * 220,
        r: Math.random() * 720 - 360,
        c: ['#00f0ff', '#ff2e93', '#39ff14', '#ffb800', '#a855f7', '#ffffff'][i % 6],
        d: Math.random() * 0.15,
      })),
    [],
  );
  return (
    <div className={styles.confetti} aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          style={{
            background: p.c,
            animationDelay: `${p.d}s`,
            ['--x' as string]: `${p.x}px`,
            ['--y' as string]: `${p.y}px`,
            ['--r' as string]: `${p.r}deg`,
          }}
        />
      ))}
    </div>
  );
}

export function CoinFlipStage({ game, players, pot, bets, streaks = {} }: CoinFlipStageProps) {
  const now = useNow();
  const [lowQuality, setLowQuality] = useState(false);
  const result = game.results[game.flip - 1] ?? null;
  const landed = game.stage === 'reveal' || game.stage === 'done';
  const correct = useMemo(() => new Set(correctGuessers(game)), [game]);
  const secondsLeft =
    game.stageEndsAt === null ? null : Math.max(0, Math.ceil((game.stageEndsAt - now) / 1000));
  const tossStartedAt =
    game.stage === 'flipping' && game.stageEndsAt !== null
      ? game.stageEndsAt - game.config.flipSeconds * 1000
      : null;

  // Result sound once per flip.
  useEffect(() => {
    if (game.stage !== 'reveal') return;
    soundManager.effect(correct.size > 0 ? 'win' : 'lose');
  }, [game.stage, game.flip, correct.size]);

  return (
    <div className={styles.root}>
      <div className={styles.sceneBox}>
        <CoinScene
          stage={game.stage}
          result={result}
          tossStartedAt={tossStartedAt}
          tossDurationMs={game.config.flipSeconds * 1000}
          flip={game.flip}
          pot={pot}
          lowQuality={lowQuality}
          onQualityDrop={() => setLowQuality(true)}
        />

        <div className={styles.hud}>
          <div className={styles.flipCounter}>
            הטלה {game.flip} מתוך {game.config.totalFlips}
            <span className={styles.history}>
              {game.results.slice(0, landed ? game.flip : game.flip - 1).map((r, i) => (
                <span key={i} className={styles.historyChip} data-side={r}>
                  {COIN_SIDE_LABEL[r]}
                </span>
              ))}
            </span>
          </div>
          <div className={styles.potTop}>
            <PotPlaque amount={pot} />
          </div>
          {lowQuality && <div className={styles.lowQ}>איכות חסכונית</div>}
        </div>

        <div className={styles.banner} data-stage={game.stage}>
          {game.stage === 'guessing' && (
            <>
              <span className={styles.bannerMain}>🤫 עץ או פלי? בחרו בסתר בטלפון</span>
              {secondsLeft !== null && <span className={styles.bannerTimer}>{secondsLeft}</span>}
            </>
          )}
          {game.stage === 'flipping' && (
            <span className={styles.bannerMain}>🪙 המטבע באוויר...</span>
          )}
          {landed && result && (
            <span className={styles.bannerResult} data-side={result}>
              {COIN_SIDE_LABEL[result]}!
            </span>
          )}
        </div>
      </div>

      <div className={styles.players}>
        {players.map((p) => {
          const guessed = p.id in game.guesses;
          const isCorrect = landed && correct.has(p.id);
          const isWrong = landed && !correct.has(p.id);
          return (
            <div
              key={`${p.id}-${game.flip}`}
              className={styles.player}
              data-correct={isCorrect ? '' : undefined}
              data-wrong={isWrong ? '' : undefined}
              style={{ ['--c' as string]: p.color }}
            >
              {isCorrect && <Confetti />}
              <div className={styles.avatar}>
                <FireAvatar avatar={p.avatar} color={p.color} streak={streaks[p.id] ?? 0} />
              </div>
              <div className={styles.name}>{p.name}</div>
              <div className={styles.score}>
                {Array.from({ length: game.config.totalFlips }, (_, i) => (
                  <span key={i} data-on={i < (game.scores[p.id] ?? 0) ? '' : undefined} />
                ))}
              </div>
              <div className={styles.guess}>
                {landed
                  ? game.guesses[p.id]
                    ? COIN_SIDE_LABEL[game.guesses[p.id]]
                    : 'לא בחר'
                  : guessed
                    ? '🔒 בחר'
                    : game.stage === 'guessing'
                      ? 'חושב...'
                      : '—'}
              </div>
              {bets[p.id] > 0 && (
                <div className={styles.bet}>{bets[p.id].toLocaleString('he-IL')} 🪙</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
