'use client';

import React, { useState } from 'react';
import { Avatar } from '@/components/avatar';
import type { PublicPlayer } from '@/lib/protocol';
import { PhoneSheet } from './PhoneSheet';
import styles from './BotControls.module.css';

export type BotLevelChoice = 'easy' | 'normal' | 'shark';

const LEVELS: Array<{ id: BotLevelChoice; emoji: string; name: string; blurb: string }> = [
  { id: 'easy', emoji: '🐣', name: 'קל', blurb: 'משחק/ת לפי החוקים, טועה הרבה' },
  { id: 'normal', emoji: '🙂', name: 'רגיל', blurb: 'משחק/ת כמו שחקן/ית ממוצע/ת' },
  { id: 'shark', emoji: '🦈', name: 'כריש', blurb: 'כמעט בלי טעויות. בהצלחה' },
];

/**
 * Stage 10: "+ הוסף בוט" for any player in the room, and a remove button for
 * any bot. The host makes the bot (name, colour, avatar); the phone only asks.
 */
export function BotControls({
  players,
  maxPlayers = 12,
  onAdd,
  onRemove,
  openFor,
  onOpenChange,
}: {
  players: PublicPlayer[];
  maxPlayers?: number;
  onAdd: (level: BotLevelChoice) => void;
  onRemove: (botId: string) => void;
  /** Open the sheet from outside (tapping a bot in the roster). */
  openFor?: string | null;
  onOpenChange?: (open: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const open = own || !!openFor;
  const bots = players.filter((p) => p.isBot);
  const full = players.length >= maxPlayers;
  const close = () => {
    setOwn(false);
    onOpenChange?.(false);
  };
  return (
    <>
      <button type="button" className={styles.addBtn} onClick={() => setOwn(true)}>
        🤖 {bots.length ? `בוטים (${bots.length})` : '+ הוסף בוט'}
      </button>
      <PhoneSheet open={open} accent="#9fb3ff" title="🤖 בוטים" onClose={close}>
        <div className={styles.sheet}>
          {full ? (
            <p className={styles.note}>החדר מלא ({maxPlayers}). אפשר להסיר בוט כדי לפנות מקום.</p>
          ) : (
            <>
              <p className={styles.note}>איזה בוט להוסיף?</p>
              <div className={styles.levels}>
                {LEVELS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className={styles.level}
                    data-level={l.id}
                    onClick={() => onAdd(l.id)}
                  >
                    <span className={styles.levelEmoji}>{l.emoji}</span>
                    <span className={styles.levelName}>{l.name}</span>
                    <span className={styles.levelBlurb}>{l.blurb}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {bots.length > 0 && (
            <div className={styles.list}>
              {bots.map((b) => (
                <div
                  key={b.id}
                  className={styles.bot}
                  data-focus={openFor === b.id ? '' : undefined}
                  style={{ ['--c' as string]: b.color }}
                >
                  <span className={styles.botAvatar}>
                    <Avatar value={b.avatar} color={b.color} />
                  </span>
                  <span className={styles.botName}>{b.name}</span>
                  <button type="button" className={styles.remove} onClick={() => onRemove(b.id)}>
                    הסר
                  </button>
                </div>
              ))}
            </div>
          )}
          <button type="button" className={styles.done} onClick={close}>
            סגירה
          </button>
        </div>
      </PhoneSheet>
    </>
  );
}
