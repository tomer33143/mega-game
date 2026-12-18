'use client';

import React from 'react';
import { Avatar } from '@/components/avatar';
import { PublicPlayer } from '@/lib/protocol';
import { QrFrame, RoomCodeTiles } from './LobbyFx';
import styles from './JoinPanel.module.css';
import { QrDisplay } from './QrDisplay';

/**
 * Stage 9: beside the game picker (categories and games) the way in stays on screen:
 * the QR, the room code and who is in the room, avatar and name. A phone that is asleep
 * is dimmed with 📵 (it will only watch the next game).
 */
export function JoinPanel({
  code,
  joinUrl,
  players,
}: {
  code: string;
  joinUrl: string;
  players: PublicPlayer[];
}) {
  const awake = players.filter((p) => p.connected).length;
  return (
    <aside className={styles.panel} data-testid="join-panel">
      <div className={styles.join}>
        <div className={styles.qr}>
          <QrFrame>
            <QrDisplay joinUrl={joinUrl} />
          </QrFrame>
        </div>
        <div className={styles.code}>
          <span className={styles.label}>קוד החדר</span>
          <RoomCodeTiles code={code} />
          <span className={styles.hint}>סורקים, או נכנסים לאתר ומקלידים את הקוד</span>
        </div>
      </div>
      <div className={styles.head}>
        <span>בחדר</span>
        <b>
          {awake}
          {awake !== players.length ? ` / ${players.length}` : ''}
        </b>
      </div>
      <ul className={styles.players} data-many={players.length > 6 ? '' : undefined}>
        {players.map((p, i) => (
          <li
            key={p.id}
            data-off={p.connected ? undefined : ''}
            style={{ ['--c' as string]: p.color, animationDelay: `${i * 50}ms` }}
          >
            <span className={styles.avatar}>
              <Avatar value={p.avatar} color={p.color} />
            </span>
            <span className={styles.name}>{p.name}</span>
            {!p.connected && <span className={styles.off}>📵</span>}
          </li>
        ))}
      </ul>
    </aside>
  );
}
