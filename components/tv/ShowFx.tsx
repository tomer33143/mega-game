'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@/components/avatar';
import { isReactionWord, WIN_TIER_LABEL, WinTier, winTier } from '@/lib/evening';
import { PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { REACTION_SHOW_MS } from '@/lib/economy/config';
import type { TvReaction } from './useEveningHost';
import styles from './ShowFx.module.css';
import { renderScale } from '@/components/ui/renderScale';

/**
 * Stage 4.5 M6: the show on top of the evening. Rolling numbers, a wallet race in
 * the bottom bar, emoji reactions floating over the players, and BIG / MEGA / EPIC
 * win banners.
 */

const chips = (n: number) => Math.round(n).toLocaleString('he-IL');

/** A number that rolls from its previous value to the new one. */
export function RollingNumber({ value, ms = 900 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    if (a === value) return;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const v = a + (value - a) * (1 - Math.pow(1 - p, 3));
      from.current = v;
      setShown(v);
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [value, ms]);
  return <>{chips(shown)}</>;
}

/**
 * Children keyed by player that slide to their new place when the order changes
 * (FLIP). Each child must carry data-pid.
 */
export function useFlip(container: React.RefObject<HTMLElement>, order: string) {
  const last = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>('[data-pid]'));
    const prev = last.current;
    const next = new Map<string, DOMRect>();
    for (const item of items) {
      const id = item.dataset.pid!;
      const r = item.getBoundingClientRect();
      next.set(id, r);
      const p = prev.get(id);
      if (!p) continue;
      const k = renderScale(item);
      const dx = (p.left - r.left) / k;
      const dy = (p.top - r.top) / k;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      item.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 700, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    last.current = next;
  }, [container, order]);
}

/** Emojis rising from each player's place in the bottom bar. */
export function ReactionLayer({
  reactions,
  anchor,
  players,
}: {
  reactions: TvReaction[];
  anchor: React.RefObject<HTMLElement>;
  players: Map<string, PublicPlayer>;
}) {
  const [, force] = useState(0);
  useEffect(() => {
    if (reactions.length) soundManager.play('click');
    force((n) => n + 1);
  }, [reactions.length]);
  const root = anchor.current;
  if (!root || reactions.length === 0) return null;
  // The layer fills the footer (the names bar's parent): measure from there.
  const box = (root.parentElement ?? root).getBoundingClientRect();
  return (
    <div className={styles.reactions} aria-hidden>
      {reactions.map((r) => {
        const el = root.querySelector<HTMLElement>(`[data-pid="${CSS.escape(r.playerId)}"]`);
        const rect = el?.getBoundingClientRect();
        // Screen pixels → the layer's own pixels (inside the TV's FitBox, stage 6.5).
        const k = renderScale(root.parentElement ?? root);
        const x = rect ? (rect.left + rect.width / 2 - box.left) / k : box.width / 2 / k;
        // A little sideways drift so a burst does not stack in one column.
        const drift = ((r.id * 37) % 60) - 30;
        const p = players.get(r.playerId);
        return (
          <span
            key={r.id}
            className={styles.reaction}
            style={
              {
                left: x,
                ['--drift' as string]: `${drift}px`,
                ['--ms' as string]: `${REACTION_SHOW_MS}ms`,
                ['--c' as string]: p?.color ?? '#fff',
              } as React.CSSProperties
            }
          >
            <span className={isReactionWord(r.emoji) ? styles.reactionWord : styles.reactionEmoji}>
              {r.emoji}
            </span>
            {p && (
              <span className={styles.reactionWho}>
                <Avatar value={p.avatar} color={p.color} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** The biggest winner of the game gets a banner (BIG / MEGA / EPIC) for a few seconds. */
export function WinBanner({
  net,
  players,
  gameKey,
}: {
  net: Record<string, number>;
  players: Map<string, PublicPlayer>;
  gameKey: string;
}) {
  const top = Object.entries(net).sort((a, b) => b[1] - a[1])[0];
  const tier: WinTier | null = top ? winTier(top[1]) : null;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!tier) return;
    setOpen(true);
    soundManager.effect(tier === 'big' ? 'win' : 'tada');
    const t = setTimeout(() => setOpen(false), tier === 'epic' ? 5200 : 4200);
    return () => clearTimeout(t);
  }, [gameKey, tier]);
  if (!open || !tier || !top) return null;
  const p = players.get(top[0]);
  // Over the whole screen: inside the stage it would be cut to the (scaled) FitBox.
  return createPortal(
    <div className={styles.banner} data-tier={tier} role="status">
      <div className={styles.rays} />
      <div className={styles.bannerInner}>
        <span className={styles.tier}>{WIN_TIER_LABEL[tier]}</span>
        <span className={styles.who}>
          {p && <Avatar value={p.avatar} color={p.color} />}
          <b>{p?.name ?? ''}</b>
        </span>
        <span className={styles.amount}>
          +<RollingNumber value={top[1]} ms={1800} /> 🪙
        </span>
      </div>
      {Array.from({ length: tier === 'epic' ? 40 : tier === 'mega' ? 26 : 14 }, (_, i) => (
        <span
          key={i}
          className={styles.coin}
          style={
            {
              left: `${(i * 53) % 100}%`,
              animationDelay: `${(i % 10) * 0.12}s`,
              ['--spin' as string]: `${(i % 2 ? 1 : -1) * (360 + i * 20)}deg`,
            } as React.CSSProperties
          }
        >
          🪙
        </span>
      ))}
    </div>,
    document.body,
  );
}

/** Bars of every wallet, from before this game to now, re-sorting as they grow. */
export function WalletRace({
  wallets,
  net,
  players,
}: {
  wallets: Record<string, number>;
  net: Record<string, number>;
  players: Map<string, PublicPlayer>;
}) {
  const ids = Object.keys(wallets);
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 900);
    return () => clearTimeout(t);
  }, []);
  const value = (id: string) => (grown ? wallets[id] : wallets[id] - (net[id] ?? 0));
  const max = Math.max(1, ...ids.map((id) => Math.max(wallets[id], wallets[id] - (net[id] ?? 0))));
  const order = [...ids].sort((a, b) => value(b) - value(a));
  const ref = useRef<HTMLDivElement>(null);
  useFlip(ref, order.join(','));
  return (
    <div className={styles.race} ref={ref}>
      <span className={styles.raceTitle}>🏁 מרוץ הארנקים</span>
      {order.map((id) => {
        const p = players.get(id);
        const d = net[id] ?? 0;
        return (
          <div key={id} className={styles.raceRow} data-pid={id}>
            <span className={styles.raceName}>
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
              {p?.name ?? id}
            </span>
            <span className={styles.raceTrack}>
              <span
                className={styles.raceBar}
                style={{ width: `${(value(id) / max) * 100}%`, background: p?.color }}
              />
            </span>
            <span className={styles.raceValue}>
              <RollingNumber value={value(id)} ms={1400} />
              {d !== 0 && (
                <small data-sign={d > 0 ? 'up' : 'down'}>
                  {d > 0 ? '+' : '−'}
                  {chips(Math.abs(d))}
                </small>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** A film look over the whole TV: a soft vignette and a fine moving grain. */
export function TvFilm() {
  return <div className={styles.film} aria-hidden />;
}
