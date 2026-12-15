'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GAME_CATALOG, getPlayableGames } from '@/lib/evening';
import { PublicPlayer } from '@/lib/protocol';
import styles from './LobbyFx.module.css';

/**
 * The room code as 6 glowing tiles. Sized with container units so it always
 * fits inside its frame, whatever the screen width or TV text scale.
 */
export function RoomCodeTiles({ code }: { code: string }) {
  return (
    <div className={styles.codeWrap}>
      <div className={styles.codeTiles} data-testid="tv-room-code" aria-label={`קוד החדר ${code}`}>
        {Array.from(code).map((ch, i) => (
          <span
            key={`${i}-${ch}`}
            className={styles.codeTile}
            style={{ animationDelay: `${i * 0.12}s` }}
          >
            {ch}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A spinning neon frame around the QR code. */
export function QrFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.qrFrame}>
      <div className={styles.qrSpin} aria-hidden />
      <div className={styles.qrInner}>{children}</div>
    </div>
  );
}

const NICKNAMES = [
  '🔥 להבה',
  '🦈 כריש',
  '🧠 מוח',
  '🃏 ג׳וקר',
  '🚀 טיל',
  '💎 יהלום',
  '🌪️ סופה',
  '🎯 צלף',
  '🐍 נחש',
  '⚡ ברק',
  '🍀 תלתן',
  '🌋 הר געש',
  '🦊 שועל',
  '🎩 קוסם',
  '🧊 קרח',
  '🎰 ג׳קפוט',
];

/** A fun lobby nickname, stable per player. */
export function nicknameFor(playerId: string): string {
  let h = 0;
  for (const c of playerId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return NICKNAMES[h % NICKNAMES.length];
}

/** "Welcome, Dana!": a big burst on the TV when a new player joins. */
export function WelcomeToast({ players }: { players: PublicPlayer[] }) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<PublicPlayer[]>([]);

  useEffect(() => {
    if (seen.current === null) {
      // Players already in the room when the TV opened are not "new".
      seen.current = new Set(players.map((p) => p.id));
      return;
    }
    const fresh = players.filter((p) => !seen.current!.has(p.id));
    if (fresh.length === 0) return;
    fresh.forEach((p) => seen.current!.add(p.id));
    setQueue((q) => [...q, ...fresh]);
  }, [players]);

  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 2600);
    return () => clearTimeout(t);
  }, [current]);

  if (!current) return null;
  const live = players.find((p) => p.id === current.id) ?? current;
  return (
    <div className={styles.toastLayer} key={current.id} aria-live="polite">
      <div className={styles.toast} style={{ ['--c' as string]: live.color }}>
        <div className={styles.burst} aria-hidden>
          {Array.from({ length: 14 }).map((_, i) => (
            <i key={i} style={{ ['--a' as string]: `${(i * 360) / 14}deg` }} />
          ))}
        </div>
        <div className={styles.toastAvatar}>
          <Avatar value={live.avatar} color={live.color} />
        </div>
        <div className={styles.toastText}>
          <span className={styles.toastHello}>ברוכים הבאים</span>
          <span className={styles.toastName}>{live.name}!</span>
        </div>
      </div>
    </div>
  );
}

/** The games that can be voted on tonight. */
export function GamesStrip() {
  const games = getPlayableGames().map((id) => GAME_CATALOG[id]);
  return (
    <div className={styles.games}>
      <span className={styles.gamesTitle}>🎮 משחקים הערב</span>
      {games.map((g, i) => (
        <div key={g.id} className={styles.game} style={{ animationDelay: `${i * 0.6}s` }}>
          <span className={styles.gameEmoji}>{g.emoji}</span>
          <span className={styles.gameText}>
            <strong>{g.name}</strong>
            <em data-kind={g.kind}>{g.kind === 'pure' ? 'הימור חובה' : 'הימור אופציונלי'}</em>
          </span>
        </div>
      ))}
      <div className={styles.game} data-soon="">
        <span className={styles.gameEmoji}>✨</span>
        <span className={styles.gameText}>
          <strong>ועוד בקרוב</strong>
          <em>טריוויה, מאפיה ועוד</em>
        </span>
      </div>
    </div>
  );
}

const TIPS = [
  '💡 כל אחד מתחיל עם 1,000 צ׳יפים. מי שמסיים עם הכי הרבה, מנצח את הערב',
  '🗳️ לפני כל משחק כולם מצביעים מה משחקים. בתיקו, הגלגל מכריע',
  '🃏 בפוקר הקלפים שלכם רק בטלפון: גוררים למעלה כדי להציץ',
  '⚔️ אפשר לאתגר חבר לדו-קרב על צ׳יפים בזמן ההימורים',
  '🎡 נגמרו הצ׳יפים? גלגל פושטי הרגל נותן הזדמנות שנייה',
  '🔥 המשחק האחרון הוא "הכל או כלום": התקרה מוכפלת',
  '✏️ אפשר לשנות אווטאר וצבע מהטלפון גם אחרי שנכנסתם',
];

/** A slow ticker of tips at the bottom of the lobby. */
export function TipsTicker() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % TIPS.length), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className={styles.ticker}>
      <span key={i} className={styles.tickerText}>
        {TIPS[i]}
      </span>
    </div>
  );
}

/** Evening length as big chips instead of a dropdown. */
export function GamesCountPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className={styles.count} role="radiogroup" aria-label="מספר משחקים בערב">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          className={styles.countChip}
          data-on={value === n ? '' : undefined}
          data-final={n === value ? '' : undefined}
          onClick={() => onChange(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
