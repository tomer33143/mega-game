'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { BotLevel } from '@/lib/bots/brain';
import styles from './TvBotAdd.module.css';

const LEVELS: Array<{ id: BotLevel; emoji: string; name: string }> = [
  { id: 'easy', emoji: '🐣', name: 'קל' },
  { id: 'normal', emoji: '🙂', name: 'רגיל' },
  { id: 'shark', emoji: '🦈', name: 'כריש' },
];

/**
 * Stage 10: "🤖 הוסף בוט" on the TV, for the host's mouse (the phones have their
 * own button). A click opens the three levels in place; a bot is removed with
 * the ✕ on its tile in the lobby.
 */
export function TvBotAdd({
  onAdd,
  disabled = false,
  compact = false,
}: {
  onAdd: (level: BotLevel) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className={styles.wrap} ref={ref} data-compact={compact ? '' : undefined}>
      {open ? (
        <div className={styles.levels}>
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={styles.level}
              data-level={l.id}
              onClick={() => onAdd(l.id)}
            >
              {l.emoji} {l.name}
            </button>
          ))}
          <button type="button" className={styles.close} onClick={() => setOpen(false)}>
            ✕
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.add}
          disabled={disabled}
          onClick={() => setOpen(true)}
          title={disabled ? 'החדר מלא' : 'הוספת בוט'}
        >
          🤖 + הוסף בוט
        </button>
      )}
      {open && (
        <p className={styles.note}>במשחקי חברה הבוטים רק צופים, ולאימפוסטר צריך להסיר אותם</p>
      )}
    </div>
  );
}
