'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { EveningPhaseName, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { useCountUp } from './BetReveal';
import styles from './StageFx.module.css';
import { Avatar } from '@/components/avatar';

const chips = (n: number) => n.toLocaleString('he-IL');

/** How long the "all or nothing" intro covers the start of the last betting round. */
export const FINAL_INTRO_MS = 3600;

/**
 * Moving stage lights and drifting sparks behind every evening screen. Pure CSS
 * (transforms and opacity only), so it costs almost nothing. The colors follow
 * the phase; the last game turns everything red.
 */
export function StageLights({ phase, final }: { phase: EveningPhaseName; final: boolean }) {
  return (
    <div
      className={styles.lights}
      data-phase={phase}
      data-final={final ? '' : undefined}
      aria-hidden
    >
      <i className={styles.beam} />
      <i className={styles.beam} />
      <i className={styles.beam} />
      <i className={styles.beam} />
      <div className={styles.floor} />
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          className={styles.spark}
          style={{
            left: `${(i * 61) % 100}%`,
            animationDelay: `${-((i * 1.7) % 11)}s`,
            animationDuration: `${9 + ((i * 3) % 6)}s`,
            scale: `${0.6 + ((i * 7) % 5) / 5}`,
          }}
        />
      ))}
    </div>
  );
}

/** Full-screen "all or nothing" opener for the last game: shake, flames, big title. */
export function FinalIntro() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    soundManager.effect('fire');
  }, []);
  // Portal: the stage card is transformed (shake) and would trap a fixed overlay.
  if (!mounted) return null;
  return createPortal(
    <div className={styles.intro} aria-live="polite">
      <div className={styles.introFlames} aria-hidden>
        {Array.from({ length: 14 }, (_, i) => (
          <span
            key={i}
            style={{
              left: `${(i / 13) * 100}%`,
              animationDelay: `${(i * 0.13) % 0.5}s`,
              height: `${32 + ((i * 37) % 30)}%`,
            }}
          />
        ))}
      </div>
      <div className={styles.introText}>
        <span className={styles.introKicker}>המשחק האחרון</span>
        <span className={styles.introTitle}>🔥 הכל או כלום 🔥</span>
        <span className={styles.introSub}>התקרה כפולה · הכל על השולחן</span>
      </div>
    </div>,
    document.body,
  );
}

interface PodiumEntry {
  player: PublicPlayer | undefined;
  chips: number;
}

const PLACE_CLASS = ['first', 'second', 'third'] as const;

/** A podium step with a counting number. */
function Step({ entry, place }: { entry: PodiumEntry; place: number }) {
  const shown = useCountUp(entry.chips, 1600, 600 + (2 - place) * 350);
  return (
    <div
      className={`${styles.step} ${styles[PLACE_CLASS[place]]}`}
      style={{ ['--color' as string]: entry.player?.color ?? '#ffb800' }}
    >
      <div className={styles.who}>
        {place === 0 && <span className={styles.crown}>👑</span>}
        <span className={styles.podiumAvatar}>
          <Avatar value={entry.player?.avatar} color={entry.player?.color} />
        </span>
        <span className={styles.podiumName}>{entry.player?.name ?? '?'}</span>
        <span className={styles.podiumChips}>{chips(shown)} 🪙</span>
      </div>
      <div className={styles.block}>
        <span>{place + 1}</span>
      </div>
    </div>
  );
}

const BURSTS = [
  { x: 14, y: 22, d: 0, c: '#ffb800' },
  { x: 84, y: 18, d: 0.7, c: '#ff2e93' },
  { x: 30, y: 10, d: 1.4, c: '#00f0ff' },
  { x: 68, y: 30, d: 2.1, c: '#39ff88' },
  { x: 50, y: 8, d: 2.8, c: '#b56cff' },
  { x: 92, y: 42, d: 3.5, c: '#ffb800' },
  { x: 6, y: 46, d: 4.2, c: '#ff4d2e' },
];

/** The end of the evening: a podium for the top three, fireworks and confetti. */
export function FinalPodium({ standings }: { standings: PodiumEntry[] }) {
  // Visual order: 2nd, 1st, 3rd (the winner stands in the middle).
  const order = [1, 0, 2].filter((i) => i < standings.length);
  useEffect(() => {
    soundManager.effect('win');
  }, []);
  return (
    <div className={styles.podiumRoot}>
      <div className={styles.fireworks} aria-hidden>
        {BURSTS.map((b, bi) => (
          <div
            key={bi}
            className={styles.burst}
            style={{
              left: `${b.x}%`,
              top: `${b.y}%`,
              ['--c' as string]: b.c,
              ['--d' as string]: `${b.d}s`,
            }}
          >
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ ['--a' as string]: `${(i / 14) * 360}deg` }} />
            ))}
          </div>
        ))}
        {Array.from({ length: 36 }, (_, i) => (
          <span
            key={`c${i}`}
            className={styles.confetti}
            style={{
              left: `${(i * 29) % 100}%`,
              background: BURSTS[i % BURSTS.length].c,
              animationDelay: `${-((i * 0.53) % 6)}s`,
              animationDuration: `${4.5 + ((i * 7) % 5) * 0.4}s`,
            }}
          />
        ))}
      </div>
      <h2 className={styles.podiumTitle}>👑 {standings[0]?.player?.name ?? '?'} מנצח/ת את הערב!</h2>
      <div className={styles.podium}>
        {order.map((i) => (
          <Step key={i} entry={standings[i]} place={i} />
        ))}
      </div>
    </div>
  );
}
