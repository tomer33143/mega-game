'use client';

import React from 'react';
import { Avatar } from '@/components/avatar';
import { PublicPlayer } from '@/lib/protocol';
import { QrFrame, RoomCodeTiles } from './LobbyFx';
import styles from './JoinPanel.module.css';
import { QrDisplay } from './QrDisplay';
import { RollingNumber } from './ShowFx';
import { TvBotAdd } from './TvBotAdd';
import type { BotLevel } from '@/lib/bots/brain';

/**
 * Beside the game picker (stage 9, laid out again in stage 10): the way in stays
 * on screen. From the top: the QR (still, no animation), the room code under it,
 * then a small circle for every player in the room, avatar and name, four in a
 * row (12 at most, so three rows). An asleep phone is dimmed with 📵. During the
 * evening each circle also shows the player's chips (the leader gets a 👑), since the
 * names bar at the bottom of the TV is gone (stage 10).
 */
export function JoinPanel({
  code,
  joinUrl,
  players,
  wallets,
  net,
  onAddBot,
  onRemoveBot,
  onProfile,
}: {
  code: string;
  joinUrl: string;
  players: PublicPlayer[];
  /** Stage 10: each player's chips under the circle (the bottom bar is gone). */
  wallets?: Record<string, number>;
  /** What each one won or lost in the last game. */
  net?: Record<string, number>;
  /** Stage 10: add a bot from the TV, between games. */
  onAddBot?: (level: BotLevel) => void;
  /** Stage 10: a bot's circle gets a small ✕ that removes it (between games). */
  onRemoveBot?: (botId: string) => void;
  /** A person's circle opens their profile (name them manager). */
  onProfile?: (playerId: string) => void;
}) {
  const awake = players.filter((p) => p.connected).length;
  // The leader gets a 👑, only when there is exactly one (not at the start, all on 1,000).
  const amounts = wallets ? players.map((p) => wallets[p.id] ?? 0) : [];
  const best = Math.max(0, ...amounts);
  const top = amounts.filter((a) => a === best).length === 1 ? best : -1;
  return (
    <aside className={styles.panel} data-testid="join-panel">
      <div className={styles.qr}>
        <QrFrame>
          <QrDisplay joinUrl={joinUrl} />
        </QrFrame>
      </div>
      <div className={styles.code}>
        <span className={styles.label}>קוד החדר</span>
        <RoomCodeTiles code={code} />
      </div>
      <div className={styles.head}>
        <span>בחדר</span>
        <b>
          {awake}
          {awake !== players.length ? ` / ${players.length}` : ''}
        </b>
      </div>
      <ul className={styles.players}>
        {players.map((p, i) => (
          <li
            key={p.id}
            data-off={p.connected ? undefined : ''}
            style={{ ['--c' as string]: p.color, animationDelay: `${i * 50}ms` }}
          >
            <span className={styles.circle}>
              <Avatar value={p.avatar} color={p.color} />
              {!p.connected && <span className={styles.off}>📵</span>}
              {p.isManager && <span className={styles.manager}>🎛️</span>}
              {!p.isBot && onProfile && (
                <button
                  type="button"
                  className={styles.profile}
                  title={`הפרופיל של ${p.name}`}
                  aria-label={`הפרופיל של ${p.name}`}
                  onClick={() => onProfile(p.id)}
                />
              )}
              {p.isBot && onRemoveBot && (
                <button
                  type="button"
                  className={styles.removeBot}
                  title={`להסיר את ${p.name}`}
                  aria-label={`להסיר את ${p.name}`}
                  onClick={() => onRemoveBot(p.id)}
                >
                  ✕
                </button>
              )}
            </span>
            <span className={styles.name}>{p.name}</span>
            {wallets && wallets[p.id] !== undefined && (
              <span className={styles.chips} data-top={wallets[p.id] === top ? '' : undefined}>
                {wallets[p.id] === top ? '👑 ' : '🪙 '}
                <RollingNumber value={wallets[p.id]} />
                {!!net?.[p.id] && (
                  <i data-sign={net[p.id] > 0 ? 'up' : 'down'} aria-label="במשחק האחרון">
                    {net[p.id] > 0 ? '▲' : '▼'}
                  </i>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {onAddBot && <TvBotAdd onAdd={onAddBot} compact />}
    </aside>
  );
}
