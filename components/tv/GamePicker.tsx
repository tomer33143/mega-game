'use client';

import { getGameModule } from '@/lib/games/registry';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_ORDER } from '@/lib/evening/categories';
import { PublicEveningState, PublicGameOption } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import styles from './GamePicker.module.css';

type Choice = NonNullable<PublicEveningState['choice']>;

const KIND_LABEL: Record<PublicGameOption['kind'], string> = {
  ranked: '🎯 הימור על דירוג',
  pure: '💰 קונים צ׳יפים לשולחן',
  house: '🏦 נגד הבית',
  prize: '🎁 פרס לפי ניקוד',
};

/** How many can play a game at once (the rest watch). */
const seatsOf = (id: string) => getGameModule(id)?.maxPlayers ?? Infinity;

/**
 * Stage 4: the host picks the next game on the TV, like a streaming menu: a row
 * per category with big cards. Mouse (hover = preview, click = pick) or keyboard
 * (arrows move, Enter picks). Greyed cards show why they cannot be picked.
 */
export function GamePicker({
  choice,
  onPick,
  players = 0,
}: {
  choice: Choice;
  onPick?: (gameId: string) => void;
  /** Players in the evening: games with fewer seats say who will watch. */
  players?: number;
}) {
  const rows = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        cat: CATEGORIES[cat],
        games: choice.options.filter((g) => g.category === cat),
      })).filter((r) => r.games.length > 0),
    [choice.options],
  );
  const flat = rows.flatMap((r) => r.games);
  const firstEnabled = flat.find((g) => !g.disabled)?.id ?? flat[0]?.id ?? null;
  const [focus, setFocus] = useState<string | null>(firstEnabled);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const picked = choice.picked;

  // Keyboard: arrows move inside a row (RTL: left = next) and between rows; Enter picks.
  useEffect(() => {
    if (picked || !onPick) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      const r = rows.findIndex((row) => row.games.some((g) => g.id === focus));
      const row = rows[Math.max(0, r)];
      if (!row) return;
      const c = Math.max(
        0,
        row.games.findIndex((g) => g.id === focus),
      );
      // The nearest enabled card in `games` from index `from`, walking by `step`.
      const walk = (games: PublicGameOption[], from: number, step: number) => {
        for (let i = from; i >= 0 && i < games.length; i += step)
          if (!games[i].disabled) return games[i].id;
        return null;
      };
      let next: string | null = null;
      if (e.key === 'ArrowLeft') next = walk(row.games, c + 1, 1);
      else if (e.key === 'ArrowRight') next = walk(row.games, c - 1, -1);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        for (let t = r + dir; t >= 0 && t < rows.length && !next; t += dir) {
          const to = rows[t].games;
          const at = Math.min(to.length - 1, c);
          next = walk(to, at, -1) ?? walk(to, at, 1);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        const g = flat.find((x) => x.id === focus);
        if (g && !g.disabled) {
          e.preventDefault();
          onPick(g.id);
        }
        return;
      } else return;
      e.preventDefault();
      if (next && next !== focus) {
        setFocus(next);
        soundManager.tick(0.15);
        cardRefs.current.get(next)?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, rows, flat, onPick, picked]);

  const pickedGame = picked ? flat.find((g) => g.id === picked) : null;

  return (
    <div className={styles.root} data-picked={picked ? '' : undefined}>
      <h2 className={styles.title}>
        {pickedGame ? (
          <span className={styles.pickedTitle}>
            {pickedGame.emoji} {pickedGame.name}!
          </span>
        ) : (
          <>🎮 מה משחקים עכשיו?</>
        )}
      </h2>
      {!picked && (
        <p className={styles.hint}>עכבר או מקלדת: ← → בין משחקים, ↑ ↓ בין קטגוריות, Enter בוחר</p>
      )}
      {rows.map(({ cat, games }, ri) => (
        <section
          key={cat.id}
          className={styles.row}
          style={{ ['--cat' as string]: cat.color, animationDelay: `${ri * 0.12}s` }}
        >
          <header className={styles.rowHead}>
            <span className={styles.rowEmoji}>{cat.emoji}</span>
            <span className={styles.rowName}>{cat.name}</span>
            <span className={styles.rowTag}>{cat.tagline}</span>
          </header>
          <div className={styles.cards}>
            {games.map((g, gi) => {
              const isPicked = picked === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  ref={(el) => {
                    if (el) cardRefs.current.set(g.id, el);
                    else cardRefs.current.delete(g.id);
                  }}
                  className={styles.card}
                  style={{ animationDelay: `${ri * 0.12 + gi * 0.06}s` }}
                  data-focus={focus === g.id && !picked ? '' : undefined}
                  data-disabled={g.disabled ? '' : undefined}
                  data-picked={isPicked ? '' : undefined}
                  data-other={picked && !isPicked ? '' : undefined}
                  disabled={!!g.disabled || !!picked || !onPick}
                  onMouseEnter={() => !g.disabled && setFocus(g.id)}
                  onFocus={() => setFocus(g.id)}
                  onClick={() => !g.disabled && onPick?.(g.id)}
                  aria-label={`${g.name}${g.disabled ? `: ${g.disabled}` : ''}`}
                >
                  <GamePreview id={g.id} emoji={g.emoji} live={focus === g.id || isPicked} />
                  <span className={styles.name}>{g.name}</span>
                  <span className={styles.blurb}>{g.blurb}</span>
                  <span className={styles.kind}>{KIND_LABEL[g.kind]}</span>
                  {g.disabled && <span className={styles.reason}>🔒 {g.disabled}</span>}
                  {!g.disabled && seatsOf(g.id) < players && (
                    <span className={styles.seats}>
                      🪑 {seatsOf(g.id)} יושבים, {players - seatsOf(g.id)} צופים ומהמרים מהצד
                    </span>
                  )}
                  {isPicked && <span className={styles.stamp}>נבחר!</span>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** A small animated scene per game; plays while the card is focused or hovered. */
function GamePreview({ id, emoji, live }: { id: string; emoji: string; live: boolean }) {
  const kind =
    (
      {
        coin_flip: 'coin',
        poker: 'cards',
        blackjack: 'cards',
        roulette: 'spin',
        crash: 'rocket',
        trivia: 'quiz',
      } as Record<string, string>
    )[id] ?? (id.startsWith('trivia') ? 'quiz' : 'bounce');
  return (
    <span className={styles.preview} data-anim={kind} data-live={live ? '' : undefined}>
      {kind === 'cards' ? (
        <>
          <span className={styles.fan}>🂡</span>
          <span className={styles.fan}>🂮</span>
          <span className={styles.fan}>{emoji}</span>
        </>
      ) : kind === 'quiz' ? (
        <>
          <span className={styles.q}>?</span>
          <span className={styles.big}>{emoji}</span>
          <span className={styles.q}>!</span>
        </>
      ) : kind === 'rocket' ? (
        <>
          <span className={styles.graph} />
          <span className={styles.big}>{emoji}</span>
        </>
      ) : (
        <span className={styles.big}>{emoji}</span>
      )}
    </span>
  );
}
