'use client';

import React, { useEffect } from 'react';
import { GameIcon } from '@/components/games/GameIcon';
import { Button } from '@/components/ui';
import { CATEGORIES } from '@/lib/evening/categories';
import { GAME_CATALOG, GameId } from '@/lib/evening/games';
import { gameMinutes } from '@/lib/economy/config';
import { PRIZE_LINE } from './prize';
import { GAME_RULES } from './rules';
import styles from './Rules.module.css';

/**
 * Stage 7.5, on the TV: the rules of the picked game as a row of animated cards that
 * come in one by one, what you do on the phone, and how you win. The game starts
 * only when the host presses "▶ התחל משחק" (or Enter); "משחק אחר" (or Backspace)
 * goes back to the picker.
 */
export function GameRules({
  gameId,
  onStart,
  onBack,
  children,
}: {
  gameId: string;
  onStart?: () => void;
  onBack?: () => void;
  /** Stage 20: what the full evening put on this game. */
  children?: React.ReactNode;
}) {
  const game = GAME_CATALOG[gameId as GameId];
  const sheet = GAME_RULES[gameId as GameId];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held key (the Enter that picked the game) or Enter on a focused button
      // (it clicks by itself) must not start twice.
      if (e.repeat || (e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
      if (e.key === 'Enter' && onStart) {
        e.preventDefault();
        onStart();
      } else if (e.key === 'Backspace' && onBack) {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart, onBack]);

  if (!game || !sheet) return null;
  const color = CATEGORIES[game.category]?.color ?? '#22e3ff';
  return (
    <div className={styles.rules} style={{ ['--cat' as string]: color }}>
      <header className={styles.head}>
        <span className={styles.headIcon}>
          <GameIcon id={gameId} size="100%" />
        </span>
        <div>
          <h2 className={styles.title}>איך משחקים {game.name}?</h2>
          <p className={styles.tagline}>{sheet.tagline}</p>
        </div>
      </header>

      <ol className={styles.steps} data-n={sheet.steps.length}>
        {sheet.steps.map((step, i) => (
          <li
            key={step.title}
            className={styles.step}
            style={{ animationDelay: `${0.15 + i * 0.35}s` }}
          >
            <span className={styles.num}>{i + 1}</span>
            <div className={styles.art}>
              <step.art />
            </div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>

      <div className={styles.facts}>
        <span>⏱ כ-{gameMinutes(gameId)} דקות</span>
        <span>📱 {sheet.phone}</span>
        <span>🏆 {sheet.win}</span>
        <span>{sheet.chips ?? PRIZE_LINE[game.kind]}</span>
      </div>

      {children}

      {(onStart || onBack) && (
        <div className={styles.actions}>
          {onStart && (
            <Button variant="primary" size="lg" onClick={onStart} autoFocus data-remote-main="">
              ▶ התחל משחק
            </Button>
          )}
          {onBack && (
            <Button variant="ghost" size="lg" onClick={onBack}>
              ← משחק אחר
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** On the phone while the host explains: the same rules as a short list. */
export function RulesPhone({
  gameId,
  live,
}: {
  gameId: string;
  /** Opened from the menu, with the game already on. */
  live?: boolean;
}) {
  const game = GAME_CATALOG[gameId as GameId];
  const sheet = GAME_RULES[gameId as GameId];
  if (!game || !sheet) return null;
  return (
    <div className={styles.phone}>
      <span className={styles.phoneIcon}>
        <GameIcon id={gameId} size="3.2rem" />
      </span>
      <h2>{game.name}</h2>
      <p className={styles.phoneTag}>{sheet.tagline}</p>
      <ol>
        {sheet.steps.map((s) => (
          <li key={s.title}>
            <b>{s.title}:</b> {s.text}
          </li>
        ))}
      </ol>
      <p className={styles.phoneTag}>📱 {sheet.phone}</p>
      <p className={styles.phoneTag}>🏆 {sheet.win}</p>
      {!live && <p className={styles.phoneWait}>⏳ מתחילים עוד רגע, מהטלוויזיה</p>}
    </div>
  );
}
