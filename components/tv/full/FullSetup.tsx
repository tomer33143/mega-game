'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui';
import {
  FULL_MINUTES_DEFAULT,
  FULL_MINUTES_MAX,
  FULL_MINUTES_MIN,
  FULL_MINUTES_SHORTCUTS,
  FULL_MINUTES_STEP,
} from '@/lib/economy/config';
import type { FullSettings } from '@/lib/evening/full';
import { GAME_CATALOG, getPlayableGames, peopleOnly, unavailableReason } from '@/lib/evening/games';
import type { PublicPlayer } from '@/lib/protocol';
import { TvDialog } from '../TvDialog';
import styles from './Full.module.css';

const hours = (m: number) =>
  m < 60
    ? `${m} דקות`
    : `${Math.floor(m / 60) === 1 ? 'שעה' : Math.floor(m / 60) === 2 ? 'שעתיים' : `${Math.floor(m / 60)} שעות`}${m % 60 ? ` ו-${m % 60} דקות` : ''}`;

/** Stage 20: how long, and with or without bots. The rest runs by itself. */
export function FullSetup({
  players,
  running,
  onStart,
  onClose,
}: {
  players: PublicPlayer[];
  /** An evening is on: everyone goes on with the chips they have. */
  running: boolean;
  onStart: (settings: FullSettings) => void;
  onClose: () => void;
}) {
  const bots = players.filter((p) => p.isBot).length;
  const people = players.filter((p) => !p.isBot && p.connected).length;
  const [minutes, setMinutes] = useState(FULL_MINUTES_DEFAULT);
  const [withBots, setWithBots] = useState(bots > 0);
  const count = withBots ? people + bots : people;
  const games = getPlayableGames().filter(
    (id) =>
      !GAME_CATALOG[id].shop &&
      !unavailableReason(id, {
        players: count,
        withChips: count,
        people,
        bots: withBots ? bots : 0,
      }) &&
      !(withBots && (peopleOnly(id) || GAME_CATALOG[id].botsSupported === false)),
  ).length;
  const step = (by: number) =>
    setMinutes((m) => Math.min(FULL_MINUTES_MAX, Math.max(FULL_MINUTES_MIN, m + by)));
  return (
    <TvDialog title="🌙 ערב שלם" wide onClose={onClose}>
      <p className={styles.setupLead}>
        הטלוויזיה מנהלת את הערב לפי השעון: שלושה קלפים, הצבעה, דו-קרבות, מחצית, ובסוף מכתירים מלך/ה.
      </p>
      <div className={styles.setupTime}>
        <b>{hours(minutes)}</b>
        <div className={styles.setupSlider}>
          <Button
            variant="ghost"
            size="lg"
            onClick={() => step(-FULL_MINUTES_STEP)}
            aria-label="פחות זמן"
          >
            −
          </Button>
          <input
            type="range"
            min={FULL_MINUTES_MIN}
            max={FULL_MINUTES_MAX}
            step={FULL_MINUTES_STEP}
            value={minutes}
            aria-label="אורך הערב בדקות"
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
          <Button
            variant="ghost"
            size="lg"
            onClick={() => step(FULL_MINUTES_STEP)}
            aria-label="יותר זמן"
          >
            +
          </Button>
        </div>
        <div className={styles.setupRow}>
          {FULL_MINUTES_SHORTCUTS.map((m) => (
            <Button
              key={m}
              variant={m === minutes ? 'secondary' : 'ghost'}
              size="lg"
              onClick={() => setMinutes(m)}
            >
              {hours(m)}
            </Button>
          ))}
        </div>
      </div>
      <div className={styles.setupRow}>
        <Button
          variant={withBots ? 'ghost' : 'secondary'}
          size="lg"
          aria-pressed={!withBots}
          onClick={() => setWithBots(false)}
        >
          👥 בלי בוטים
        </Button>
        <Button
          variant={withBots ? 'secondary' : 'ghost'}
          size="lg"
          aria-pressed={withBots}
          onClick={() => setWithBots(true)}
        >
          🤖 עם בוטים
        </Button>
      </div>
      <p className={styles.setupNote}>
        {count < 2 ? 'צריך לפחות 2 שחקנים מחוברים.' : `${count} שחקנים, ${games} משחקים מתאימים.`}
        {!withBots && bots > 0 && count >= 2 && ' הבוטים יוצאים מהחדר.'}
        {withBots && bots === 0 && ' עוד אין בוטים בחדר: מוסיפים אותם ליד השחקנים.'}
        {running && ' כולם ממשיכים עם הצ׳יפים שיש להם.'}
      </p>
      <Button
        variant="success"
        size="xl"
        disabled={count < 2 || games === 0}
        autoFocus
        onClick={() => onStart({ minutes, bots: withBots })}
      >
        🌙 מתחילים ערב שלם
      </Button>
    </TvDialog>
  );
}
