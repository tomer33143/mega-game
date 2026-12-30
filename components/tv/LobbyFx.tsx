'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GAME_CATALOG, getPlayableGames, unavailableReason } from '@/lib/evening';
import { CATEGORIES, CATEGORY_ORDER } from '@/lib/evening/categories';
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

/** A still neon frame around the QR code (stage 10: no animation). */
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

/** Something to say to each newcomer, by their place in the room. */
const HELLOS = [
  'הראשון/ה פותח/ת את המסיבה',
  'עכשיו יש עם מי לשחק',
  'שלישייה מנצחת',
  'מתחמם פה',
  'החדר מתמלא',
  'הגיע חיזוק רציני',
  'הסלון כבר קטן',
  'מישהו להביא עוד כיסא',
  'עוד מעט מלא',
  'עשירייה שלמה',
  'נשאר מקום אחד',
  'החדר מלא!',
];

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
          <span className={styles.toastLine}>
            {HELLOS[players.findIndex((p) => p.id === live.id)] ?? 'שיהיה בהצלחה'}
          </span>
        </div>
      </div>
    </div>
  );
}

/** The categories of tonight, and how many of the games this many players can already play. */
export function GamesStrip({ players }: { players: PublicPlayer[] }) {
  const games = getPlayableGames();
  const bots = players.filter((p) => p.isBot).length;
  const open = games.filter(
    (id) =>
      !unavailableReason(id, {
        players: players.length,
        withChips: players.length,
        people: players.length - bots,
        bots,
      }),
  ).length;
  // Stage 6: the lobby shows the categories only, not the games inside them: what is
  // in each category is a surprise for the host's picker.
  const cats = new Set(getPlayableGames().map((id) => GAME_CATALOG[id].category));
  return (
    <div className={styles.games}>
      <span className={styles.gamesTitle}>
        🎮{' '}
        {open === games.length
          ? `כל ${games.length} המשחקים פתוחים!`
          : players.length === 0
            ? `${games.length} משחקים מחכים לכם`
            : `${open} מתוך ${games.length} משחקים פתוחים לכם`}
      </span>
      {CATEGORY_ORDER.filter((cat) => cats.has(cat)).map((cat, i) => {
        const c = CATEGORIES[cat];
        return (
          <div
            key={cat}
            className={styles.game}
            style={{ animationDelay: `${i * 0.6}s`, borderColor: c.color }}
          >
            <span className={styles.gameEmoji}>{c.emoji}</span>
            <span className={styles.gameText}>
              <strong>{c.name}</strong>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Tips for the lobby. The first ones by how many are here, then the general ones. */
function tipsFor(count: number): string[] {
  const now =
    count === 0
      ? ['📷 מכוונים את המצלמה של הטלפון אל הקוד, ולוחצים על הקישור שקופץ']
      : count === 1
        ? ['🤖 לבד? "הוסף בוט" מביא יריבים בשלוש רמות']
        : count < 4
          ? ['👯 מארבעה שחקנים נפתחים הכדורגל, תפוס ת׳דגל והאימפוסטר']
          : count < 5
            ? ['🌙 עם עוד אחד/ת נפתחת גם עיירה, המשחק של הרוצחים והשוטר/ת']
            : ['🎉 אתם מספיק לכל המשחקים. יאללה!'];
  return [...now, ...TIPS];
}

const TIPS = [
  '📶 הכי טוב כשהטלפונים על אותו ווייפיי כמו המסך הזה, ולא על רשת אורחים',
  '💡 כל אחד מתחיל עם 1,000 צ׳יפים. מי שמסיים עם הכי הרבה, מנצח את הערב',
  '🎲 לא מחליטים מה לשחק? "תפתיעו אותנו" בוחר משחק שעוד לא שיחקתם',
  '🎨 לכל שחקן צבע וסמל משלו, ואף אחד לא יכול לקחת אותם',
  '🃏 הקלפים שלכם רק בטלפון: גוררים למעלה כדי להציץ',
  '🎡 נגמרו הצ׳יפים? גלגל פושטי הרגל נותן הזדמנות שנייה',
  '🌙 "ערב שלם": הטלוויזיה מנהלת הכול לפי השעון, עם הצבעות, דו-קרבות וסיכום',
  '🎰 בקזינו מהמרים נגד הבית: אפשר לנצח אותו באמת, ואפשר גם להפסיד לו',
  '🧠 בטריוויה אין הימורים: כולם משחקים, והפרס מתחלק לפי הניקוד',
  '✏️ אפשר לשנות אווטאר וצבע מהטלפון גם אחרי שנכנסתם',
  '😀 בזמן המשחק אפשר להעיף אימוג׳י מהטלפון אל הטלוויזיה',
  '🎛️ לוחצים כאן על שחקן/ית וממנים למנהל/ת: הטלפון שלו/ה הופך לשלט',
  '⌨️ במקלדת: M משתיק, F פותח מסך מלא, ו-? מראה את כל הקיצורים',
  '🖐️ שמאליים? בהגדרות שבטלפון אפשר להעביר את הג׳ויסטיק לצד ימין',
];

/** A slow ticker of tips at the bottom of the lobby. */
export function TipsTicker({ count }: { count: number }) {
  const [i, setI] = useState(0);
  const tips = tipsFor(count);
  // Somebody came: the tip for this many comes first.
  useEffect(() => setI(0), [count]);
  useEffect(() => {
    const t = setInterval(() => setI((x) => x + 1), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className={styles.ticker}>
      <span key={`${count}-${i}`} className={styles.tickerText}>
        {tips[i % tips.length]}
      </span>
    </div>
  );
}
