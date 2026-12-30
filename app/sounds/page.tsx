'use client';

import { useEffect, useState } from 'react';
import { EFFECT_NAMES, soundManager } from '@/lib/sound';
import { measureEffects, measureSongs } from '@/lib/sound/measure';
import { tableMusic, type MusicFlavor } from '@/lib/sound/music';
import { GAME_TRANSITIONS, ROUND_TICK } from '@/lib/sound/tones';

/** Every song of the evening, by where it plays. */
const SONGS: Array<[MusicFlavor, string]> = [
  ['city', '🌃 לובי ובחירת משחק'],
  ['rules', '📖 הסבר החוקים'],
  ['bets', '⏳ הימורים'],
  ['tension', '😬 רגע מתוח'],
  ['party', '🎉 תוצאות ופודיום'],
  ['wheel', '🎡 גלגל'],
  ['casino', '🎰 קזינו'],
  ['quiz', '🧠 טריוויה'],
  ['world', '🌍 גאוגרפיה'],
  ['ancient', '📜 היסטוריה ותנ"ך'],
  ['home', '🏡 ישראל'],
  ['sport', '🏅 ספורט'],
  ['neon', '💡 מתמטיקה ורמז'],
  ['tavern', '🍺 קלפים ושקרן'],
  ['playroom', '🐱 חטוף!'],
  ['noir', '🕵️ אימפוסטר'],
  ['arcade', '🐍 נחשים'],
  ['rooftop', '🔫 קרב על הגג'],
  ['stadium', '⚽ כדורגל'],
  ['ring', '🥊 זירת מכות'],
  ['magic', '🪄 הכוסות של הקוסם'],
  ['race', '🏎️ מרוץ מכוניות'],
  ['pong', '🏓 פונג זירה'],
  ['skyfall', '🕳️ הרצפה בורחת'],
  ['beach', '🏐 כדורעף'],
  ['meadow', '🚩 תפוס ת׳דגל'],
  ['doodle', '✏️ רמז הציור'],
  ['memory', '🐘 זיכרון'],
];

/**
 * Stage 5.5: listen to the between-games variants and pick one. The pick is
 * saved on this computer (`mega_game_transition_v1`), so open it on the TV computer.
 */
export default function SoundsPage() {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(soundManager.transitionVariant()), []);

  const [song, setSong] = useState<MusicFlavor | null>(null);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug'))
      Object.assign(window, {
        megaMeasure: async () => ({
          songs: await measureSongs(),
          effects: await measureEffects(EFFECT_NAMES),
        }),
      });
    return () => tableMusic.setBase(null);
  }, []);
  const playSong = (f: MusicFlavor) => {
    const next = song === f ? null : f;
    tableMusic.setBase(next, 3);
    setSong(next);
  };

  const btn: React.CSSProperties = {
    font: 'inherit',
    fontSize: '1.2rem',
    padding: '0.7em 1.2em',
    borderRadius: 14,
    border: '2px solid #ffffff33',
    background: '#ffffff12',
    color: '#fff',
    cursor: 'pointer',
  };

  const row: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.6rem',
    justifyContent: 'center',
    maxWidth: 1100,
  };

  return (
    <main
      dir="rtl"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeContent: 'center',
        gap: '1.2rem',
        padding: '2rem',
        background: '#0b0820',
        color: '#fff',
        fontFamily: 'inherit',
        textAlign: 'center',
      }}
    >
      <h1 style={{ margin: 0 }}>🔊 צליל המעבר בין משחקים</h1>
      <p style={{ margin: 0, opacity: 0.75 }}>
        לחצו ▶ כדי לשמוע, ו&quot;לבחור&quot; כדי שהטלוויזיה במחשב הזה תשתמש בו.
      </p>
      {Object.entries(GAME_TRANSITIONS).map(([id, v]) => (
        <div
          key={id}
          style={{ display: 'flex', gap: '0.8rem', justifyContent: 'center', alignItems: 'center' }}
        >
          <button style={btn} onClick={() => soundManager.preview(v.spec)}>
            ▶ {v.name}
          </button>
          <button
            style={{ ...btn, background: picked === id ? '#2bd97c' : btn.background }}
            onClick={() => {
              soundManager.setTransitionVariant(id);
              setPicked(id);
            }}
          >
            {picked === id ? '✓ נבחר' : 'לבחור'}
          </button>
        </div>
      ))}
      <hr style={{ width: '100%', opacity: 0.2 }} />
      <button style={btn} onClick={() => soundManager.preview(ROUND_TICK)}>
        ▶ בין סיבובים בתוך משחק
      </button>
      <h2 style={{ margin: '1rem 0 0' }}>🎵 המוזיקה</h2>
      <div style={row}>
        {SONGS.map(([id, name]) => (
          <button
            key={id}
            style={{ ...btn, background: song === id ? '#2bd97c' : btn.background }}
            onClick={() => playSong(id)}
          >
            {song === id ? '⏹' : '▶'} {name}
          </button>
        ))}
      </div>
      <h2 style={{ margin: '1rem 0 0' }}>💥 אפקטים</h2>
      <div style={row} dir="ltr">
        {EFFECT_NAMES.map((n) => (
          <button
            key={n}
            style={{ ...btn, fontSize: '1rem' }}
            onClick={() => soundManager.effect(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </main>
  );
}
