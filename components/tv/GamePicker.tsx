'use client';

import { getGameModule } from '@/lib/games/registry';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_ORDER, CategoryId } from '@/lib/evening/categories';
import { PublicEveningState, PublicGameOption } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { useWorldPicture } from '@/components/world/WorldBackdrop';
import { CATEGORY_WORLD, worldOf } from '@/components/world/worlds';
import styles from './GamePicker.module.css';
import { GameIcon } from '@/components/games/GameIcon';
import { gameMinutes } from '@/lib/economy/config';
import { GAME_CATALOG, type GameId } from '@/lib/evening/games';
import { cryptoRandom } from '@/lib/random';

type Choice = NonNullable<PublicEveningState['choice']>;

/**
 * The icons of a category's games under its name. When they do not all fit, they
 * scroll in a loop to the right (out on the right, back in on the left), so every
 * game is seen; when they fit they stand still.
 */
function IconStrip({ games }: { games: PublicGameOption[] }) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const rowRef = useRef<HTMLSpanElement>(null);
  const [scroll, setScroll] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    const row = rowRef.current;
    if (!box || !row) return;
    const check = () => setScroll(row.scrollWidth > box.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box);
    return () => ro.disconnect();
  }, [games.length]);
  const icons = (copy: number) =>
    games.map((g) => (
      <span key={`${copy}-${g.id}`} data-off={g.disabled ? '' : undefined}>
        <GameIcon id={g.id} />
      </span>
    ));
  return (
    <span
      ref={boxRef}
      className={styles.catIcons}
      data-scroll={scroll ? '' : undefined}
      aria-hidden
    >
      <span
        className={styles.iconTrack}
        style={{ ['--strip-s' as string]: `${Math.max(6, games.length * 1.6)}s` }}
      >
        <span ref={rowRef} className={styles.iconRow}>
          {icons(0)}
        </span>
        {scroll && <span className={styles.iconRow}>{icons(1)}</span>}
      </span>
    </span>
  );
}

const KIND_LABEL: Record<PublicGameOption['kind'], string> = {
  ranked: '🎯 הימור על דירוג',
  pure: '💰 קונים צ׳יפים לשולחן',
  house: '🏦 נגד הבית',
  prize: '🎁 פרס לפי ניקוד',
};

/** How many can play a game at once (the rest watch). */
const seatsOf = (id: string) => getGameModule(id)?.maxPlayers ?? Infinity;

/** "2–8", or "4+" when the whole room fits. */
function seatsText(id: string): string {
  const min = GAME_CATALOG[id as GameId]?.minPlayers ?? 1;
  const max = seatsOf(id);
  return max >= 12 ? `${min}+` : `${min}–${max}`;
}

/**
 * "🎲 הפתעה": one of the open games, the ones played least tonight first. The light runs
 * over the cards before it lands, so the room can guess.
 */
export function surpriseOf(
  options: PublicGameOption[],
  played: Readonly<Record<string, number>>,
  rng: () => number,
): PublicGameOption | null {
  const open = options.filter((g) => !g.disabled && !GAME_CATALOG[g.id as GameId]?.shop);
  if (!open.length) return null;
  const least = Math.min(...open.map((g) => played[g.id] ?? 0));
  const fresh = open.filter((g) => (played[g.id] ?? 0) === least);
  // A category first: trivia has many games and would win most of the time.
  const cats = [...new Set(fresh.map((g) => g.category))];
  const cat = cats[Math.floor(rng() * cats.length)];
  const inside = fresh.filter((g) => g.category === cat);
  return inside[Math.floor(rng() * inside.length)];
}

/** The world a category plays in, as a small picture behind its card. */
function CategoryPicture({ id }: { id: CategoryId }) {
  const pic = useWorldPicture(CATEGORY_WORLD[id], 0.4, true);
  return (
    <span
      className={styles.catWorld}
      style={pic ? { ['--pic' as string]: pic } : undefined}
      aria-hidden
    />
  );
}

/**
 * Stage 5: the host picks the next game on the TV in two steps. First a big
 * button per category (casino, trivia, board games) with its neon colour and how
 * many games are open; then that category's games, with "back to categories".
 * Mouse or keyboard (arrows move, Enter opens or picks, Backspace goes back).
 * Greyed cards show why they cannot be picked.
 */
export function GamePicker({
  choice,
  onPick,
  players = 0,
  lastPlayed = null,
  played = {},
  backTo = null,
  above = null,
}: {
  /** Coming back from this game's rules: open its category, with the light on it. */
  backTo?: string | null;
  /** Over the categories only (the full evening); inside a category the games get the room. */
  above?: React.ReactNode;
  /** How many times each game was played tonight. */
  played?: Readonly<Record<string, number>>;
  choice: Choice;
  onPick?: (gameId: string) => void;
  /** Players in the evening: games with fewer seats say who will watch. */
  players?: number;
  /** The game just played: may be picked again (stage 6.5), and says so with a small tag. */
  lastPlayed?: string | null;
}) {
  const cats = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        cat: CATEGORIES[cat],
        games: choice.options.filter((g) => g.category === cat),
      })).filter((r) => r.games.length > 0),
    [choice.options],
  );
  const picked = choice.picked;
  const pickedGame = picked ? choice.options.find((g) => g.id === picked) : null;
  const [open, setOpen] = useState<CategoryId | null>(
    () => (choice.options.find((g) => g.id === backTo)?.category as CategoryId | undefined) ?? null,
  );
  // Once a game is picked, everyone sees it inside its category.
  const shownCat = pickedGame?.category ?? open;
  const row = cats.find((r) => r.cat.id === shownCat) ?? null;
  // The light starts where the last game was: the next one is often its neighbour.
  const [focusCat, setFocusCat] = useState<CategoryId | null>(
    () =>
      (cats.find((r) => r.games.some((g) => g.id === lastPlayed))?.cat.id as
        CategoryId | undefined) ??
      cats[0]?.cat.id ??
      null,
  );
  const [focus, setFocus] = useState<string | null>(backTo);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const catRefs = useRef(new Map<string, HTMLButtonElement>());

  const enter = (id: CategoryId) => {
    setOpen(id);
    const games = cats.find((r) => r.cat.id === id)?.games ?? [];
    setFocus(games.find((g) => !g.disabled)?.id ?? games[0]?.id ?? null);
    soundManager.effect('whoosh');
  };
  const back = () => {
    if (open) setFocusCat(open);
    setOpen(null);
    soundManager.tick(0.15);
  };

  const [running, setRunning] = useState(false);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const surprise = () => {
    const game = surpriseOf(choice.options, played, cryptoRandom);
    if (!game || running || picked || !onPick) return;
    setRunning(true);
    setOpen(null);
    soundManager.effect('drumroll');
    const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));
    const target = cats.findIndex((r) => r.cat.id === game.category);
    // Round the categories, slower and slower, and it stops on the right one.
    const hops = cats.length * 2 + target;
    let t = 0;
    for (let i = 0; i <= hops; i++) {
      at(t, () => {
        setFocusCat(cats[i % cats.length].cat.id);
        soundManager.tick(i / hops);
      });
      t += 60 + 190 * Math.pow(i / hops, 3);
    }
    at(t + 250, () => {
      setOpen(game.category as CategoryId);
      setFocus(game.id);
      soundManager.effect('whoosh');
    });
    at(t + 1100, () => {
      setRunning(false);
      onPick(game.id);
    });
  };
  const surpriseRef = useRef(surprise);
  surpriseRef.current = surprise;

  // Keyboard. RTL: left = next.
  useEffect(() => {
    if (picked || !onPick || running) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey) return surpriseRef.current();
      if (!row) {
        const i = Math.max(
          0,
          cats.findIndex((r) => r.cat.id === focusCat),
        );
        let to = i;
        // Stage 10: the categories sit in a 2×2 grid (RTL: left = next).
        if (e.key === 'ArrowLeft') to = Math.min(cats.length - 1, i + 1);
        else if (e.key === 'ArrowRight') to = Math.max(0, i - 1);
        // Rows of 2 (stage 10), or 3 over 2 when there are five (stage 11).
        else if (e.key === 'ArrowDown')
          to =
            cats.length === 5
              ? i < 3
                ? Math.min(4, 3 + Math.floor(i / 2))
                : i
              : cats.length === 6
                ? i < 3
                  ? i + 3
                  : i
                : Math.min(cats.length - 1, i + 2);
        else if (e.key === 'ArrowUp')
          to =
            cats.length === 5
              ? i >= 3
                ? i === 3
                  ? 0
                  : 2
                : i
              : cats.length === 6
                ? i >= 3
                  ? i - 3
                  : i
                : i >= 2
                  ? i - 2
                  : i;
        else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (cats[i]) enter(cats[i].cat.id);
          return;
        } else return;
        e.preventDefault();
        if (to !== i) {
          setFocusCat(cats[to].cat.id);
          soundManager.tick(0.15);
          catRefs.current.get(cats[to].cat.id)?.focus({ preventScroll: true });
        }
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        back();
        return;
      }
      const games = row.games;
      const c = Math.max(
        0,
        games.findIndex((g) => g.id === focus),
      );
      const walk = (from: number, step: number) => {
        for (let i = from; i >= 0 && i < games.length; i += step)
          if (!games[i].disabled) return games[i].id;
        return null;
      };
      let next: string | null = null;
      if (e.key === 'ArrowLeft') next = walk(c + 1, 1);
      else if (e.key === 'ArrowRight') next = walk(c - 1, -1);
      else if (e.key === 'ArrowDown') next = walk(c + COLS, 1);
      else if (e.key === 'ArrowUp') next = walk(c - COLS, -1);
      else if (e.key === 'Enter' || e.key === ' ') {
        const g = games.find((x) => x.id === focus);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, focusCat, row, cats, onPick, picked, running]);

  return (
    <div
      className={styles.root}
      data-picked={picked ? '' : undefined}
      style={row ? { ['--cat' as string]: row.cat.color } : undefined}
      data-running={running ? '' : undefined}
      data-above={!picked && !row && above ? '' : undefined}
    >
      {!picked && !row && above}
      {!picked && onPick && row && (
        <button type="button" className={styles.backBtn} onClick={back}>
          → חזרה לקטגוריות
        </button>
      )}
      {!picked && onPick && !row && (
        <button type="button" className={styles.surprise} disabled={running} onClick={surprise}>
          <span aria-hidden>🎲</span> תפתיעו אותנו
        </button>
      )}
      <h2 className={styles.title}>
        {pickedGame ? (
          <span className={styles.pickedTitle}>
            <GameIcon id={pickedGame.id} /> {pickedGame.name}!
          </span>
        ) : row ? (
          <>
            {row.cat.emoji} {row.cat.name}
          </>
        ) : (
          <>🎮 מה משחקים עכשיו?</>
        )}
      </h2>
      {!picked && (
        <p className={styles.hint}>
          {running
            ? 'מי יצא בגורל?'
            : row
              ? 'חצים בין משחקים, Enter בוחר, Backspace חוזר לקטגוריות'
              : 'בוחרים קטגוריה: עכבר, או חצים ו-Enter'}
        </p>
      )}

      {!row ? (
        <div className={styles.catGrid} data-count={cats.length}>
          {cats.map(({ cat, games }, i) => {
            const open = games.filter((g) => !g.disabled).length;
            return (
              <button
                key={cat.id}
                type="button"
                ref={(el) => {
                  if (el) catRefs.current.set(cat.id, el);
                  else catRefs.current.delete(cat.id);
                }}
                className={styles.catBtn}
                style={{ ['--cat' as string]: cat.color, animationDelay: `${i * 0.1}s` }}
                data-focus={focusCat === cat.id ? '' : undefined}
                disabled={!onPick}
                onMouseEnter={() => setFocusCat(cat.id)}
                onFocus={() => setFocusCat(cat.id)}
                onClick={() => enter(cat.id)}
              >
                <CategoryPicture id={cat.id} />
                <span className={styles.catGlow} aria-hidden />
                <span className={styles.catEmoji}>{cat.emoji}</span>
                <span className={styles.catName}>{cat.name}</span>
                <span className={styles.catTag}>{cat.tagline}</span>
                <span className={styles.catCount}>
                  {open === games.length
                    ? `${games.length} משחקים`
                    : `${open} מתוך ${games.length} משחקים פתוחים`}
                </span>
                <IconStrip games={games} />
              </button>
            );
          })}
        </div>
      ) : (
        <section className={styles.inside} style={{ ['--cat' as string]: row.cat.color }}>
          <div
            className={styles.cards}
            style={{ ['--rows' as string]: Math.ceil(row.games.length / COLS) }}
          >
            {row.games.map((g, gi) => {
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
                  style={{ animationDelay: `${gi * 0.05}s` }}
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
                  <GamePreview id={g.id} live={focus === g.id || isPicked} />
                  <span className={styles.name}>{g.name}</span>
                  <span className={styles.blurb}>{g.blurb}</span>
                  <span className={styles.facts}>
                    <span>⏱ {gameMinutes(g.id)} דק׳</span>
                    <span>
                      👥 <bdi dir="ltr">{seatsText(g.id)}</bdi>
                    </span>
                  </span>
                  <span className={styles.kind}>{KIND_LABEL[g.kind]}</span>
                  {g.disabled && <span className={styles.reason}>🔒 {g.disabled}</span>}
                  {!g.disabled && seatsOf(g.id) < players && (
                    <span className={styles.seats}>
                      🪑 {seatsOf(g.id)} יושבים, {players - seatsOf(g.id)} צופים ומהמרים מהצד
                    </span>
                  )}
                  {lastPlayed === g.id && !isPicked && (
                    <span className={styles.lastTag}>↺ האחרון</span>
                  )}
                  {!isPicked && lastPlayed !== g.id && (played[g.id] ?? 0) > 0 && (
                    <span className={styles.lastTag}>
                      {played[g.id] === 1 ? '✓ שיחקנו' : `✓ שיחקנו ${played[g.id]} פעמים`}
                    </span>
                  )}
                  {isPicked && <span className={styles.stamp}>נבחר!</span>}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

/** Cards per row inside a category (for ↑ ↓). */
const COLS = 4;

/** A small animated scene per game; plays while the card is focused or hovered. */
function GamePreview({ id, live }: { id: string; live: boolean }) {
  // Stage 7: every game draws its own icon (GameIcon); the card only picks a motion.
  const kind =
    ({ roulette: 'spin', crash: 'rocket' } as Record<string, string>)[id] ??
    (id.startsWith('trivia') ? 'quiz' : 'bounce');
  const icon = <GameIcon id={id} size="3.6rem" className={styles.big} />;
  const pic = useWorldPicture(worldOf(id), 0.4, true);
  return (
    <span
      className={styles.preview}
      data-anim={kind}
      data-live={live ? '' : undefined}
      style={pic ? { ['--pic' as string]: pic } : undefined}
    >
      {kind === 'quiz' ? (
        <>
          <span className={styles.q}>?</span>
          {icon}
          <span className={styles.q}>!</span>
        </>
      ) : kind === 'rocket' ? (
        <>
          <span className={styles.graph} />
          {icon}
        </>
      ) : (
        icon
      )}
    </span>
  );
}
