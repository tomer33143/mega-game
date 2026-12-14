'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { PublicPlayer } from '@/lib/protocol';
import styles from './PlayerTile.module.css';

interface PlayerTileProps {
  player: PublicPlayer;
  onRemove: (playerId: string) => void;
}

export function PlayerTile({ player, onRemove }: PlayerTileProps) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // M2.2: GSAP entrance animation (pop + glow) on mount
  useEffect(() => {
    const el = tileRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { scale: 0.65, opacity: 0, y: 18 },
        {
          scale: 1,
          opacity: 1,
          y: 0,
          duration: 0.48,
          ease: 'back.out(1.7)',
        },
      );
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <div
      ref={tileRef}
      className={`${styles.tile} ${player.connected ? styles.tileConnected : styles.tileDisconnected}`}
      style={{
        borderColor: player.connected ? `${player.color}88` : undefined,
        boxShadow: player.connected
          ? `0 12px 28px rgba(0, 0, 0, 0.45), 0 0 22px ${player.color}33`
          : undefined,
      }}
    >
      <div
        className={styles.avatarBadge}
        style={{
          color: player.color,
          boxShadow: player.connected ? `0 0 18px ${player.color}44` : 'none',
        }}
        aria-hidden="true"
      >
        {player.avatar}
      </div>

      <div className={styles.info}>
        <span className={styles.name}>{player.name}</span>
        <span className={styles.statusRow}>
          <span
            className={styles.dot}
            style={{
              backgroundColor: player.connected ? 'var(--neon-lime)' : 'var(--text-muted)',
              boxShadow: player.connected ? '0 0 8px var(--neon-lime)' : 'none',
            }}
          />
          {player.connected ? 'מחובר' : 'מנותק (נרדם)'}
        </span>
      </div>

      <div className={styles.menuWrap}>
        <button
          type="button"
          className={styles.menuTrigger}
          aria-label={`אפשרויות עבור ${player.name}`}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          ⋮
        </button>
        {menuOpen && (
          <div className={styles.dropdown}>
            <button
              type="button"
              className={styles.removeBtn}
              onClick={() => {
                setMenuOpen(false);
                onRemove(player.id);
              }}
            >
              הסר שחקן
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyPlayerSlot() {
  return <div className={styles.emptySlot}>ממתין לשחקן...</div>;
}
