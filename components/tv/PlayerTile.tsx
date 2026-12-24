'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { PublicPlayer } from '@/lib/protocol';
import styles from './PlayerTile.module.css';
import { Avatar } from '@/components/avatar';

interface PlayerTileProps {
  player: PublicPlayer;
  /** A fun lobby nickname under the name. */
  nickname?: string;
  /** The tile is a button: the profile (manager, remove). */
  onOpen: (playerId: string) => void;
}

export function PlayerTile({ player, nickname, onOpen }: PlayerTileProps) {
  const tileRef = useRef<HTMLDivElement | null>(null);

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
        ['--c' as string]: player.color,
        borderColor: player.connected ? `${player.color}88` : undefined,
        boxShadow: player.connected
          ? `0 12px 28px rgba(0, 0, 0, 0.45), 0 0 22px ${player.color}33`
          : undefined,
      }}
    >
      <span className={styles.shine} aria-hidden />
      <div
        className={styles.avatarBadge}
        style={{
          color: player.color,
          boxShadow: player.connected ? `0 0 18px ${player.color}44` : 'none',
        }}
        aria-hidden="true"
      >
        <Avatar value={player.avatar} color={player.color} />
      </div>

      <div className={styles.info}>
        <span
          className={styles.name}
          style={{ color: player.connected ? player.color : undefined }}
        >
          {player.name}
        </span>
        {nickname && <span className={styles.nickname}>{nickname}</span>}
        <span className={styles.statusRow}>
          <span
            className={styles.dot}
            style={{
              backgroundColor: player.connected ? 'var(--neon-lime)' : 'var(--text-muted)',
              boxShadow: player.connected ? '0 0 8px var(--neon-lime)' : 'none',
            }}
          />
          {player.connected ? 'מחובר' : 'מנותק (נרדם)'}
          {player.isManager && ' · 🎛️ מנהל/ת'}
        </span>
      </div>

      <button
        type="button"
        className={styles.open}
        aria-label={`הפרופיל של ${player.name}`}
        onClick={() => onOpen(player.id)}
      />
    </div>
  );
}

export function EmptyPlayerSlot({ index }: { index?: number }) {
  return (
    <div className={styles.emptySlot}>
      <span className={styles.emptyIcon}>📱</span>
      <span>{index ? `מקום ${index} פנוי` : 'מקום פנוי'}</span>
    </div>
  );
}
