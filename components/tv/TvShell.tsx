'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/ui';
import { TV_CURSOR_HIDE_SECONDS } from '@/lib/economy/config';
import { PublicPlayer } from '@/lib/protocol';
import { loadCrashes } from '@/lib/recovery';
import { soundManager } from '@/lib/sound';
import { getVolumes, type Volumes } from '@/lib/sound/bus';
import { TvDialog } from './TvDialog';
import styles from './TvShell.module.css';

/** The frame around the TV: the clock, the settings, the shortcuts and small notices. */

/** The time, so nobody has to look for a phone. */
export function TvClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  return (
    <span className={styles.clock} aria-label="השעה">
      {now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}
    </span>
  );
}

/** The mouse pointer leaves the picture when nobody moves it. */
export function useIdleCursor() {
  useEffect(() => {
    const root = document.documentElement;
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      root.classList.remove('tv-idle');
      clearTimeout(t);
      t = setTimeout(() => root.classList.add('tv-idle'), TV_CURSOR_HIDE_SECONDS * 1000);
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('mousedown', wake);
    return () => {
      clearTimeout(t);
      root.classList.remove('tv-idle');
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('mousedown', wake);
    };
  }, []);
}

/** M, F and ? from anywhere (the same keys on a Hebrew keyboard). */
export function useTvKeys(on: { mute: () => void; full: () => void; help: () => void }) {
  const ref = useRef(on);
  ref.current = on;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.code === 'KeyM') ref.current.mute();
      else if (e.code === 'KeyF') ref.current.full();
      else if (e.code === 'Slash') ref.current.help();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

const STEPS = 5;

/** Five steps and not a slider: real buttons, so the manager's remote can press them. */
function Level({
  icon,
  name,
  value,
  onChange,
}: {
  icon: string;
  name: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const now = Math.round(value * STEPS);
  return (
    <div className={styles.level}>
      <span>
        {icon} {name}
      </span>
      <div className={styles.bars} role="group" aria-label={name}>
        {Array.from({ length: STEPS + 1 }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-label={i === 0 ? `${name}: כבוי` : `${name}: ${i} מתוך ${STEPS}`}
            aria-pressed={i === now}
            data-on={i > 0 && i <= now ? '' : undefined}
            data-off={i === 0 ? '' : undefined}
            style={{ ['--h' as string]: `${35 + i * 13}%` }}
            onClick={() => onChange(i / STEPS)}
          >
            {i === 0 ? '🔇' : ''}
          </button>
        ))}
      </div>
    </div>
  );
}

const KEYS: Array<[string, string]> = [
  ['חצים + Enter', 'בוחרים קטגוריה ומשחק'],
  ['Backspace', 'חזרה אחורה'],
  ['P', 'עצירה והמשך'],
  ['Esc', 'יציאה מהמשחק'],
  ['M', 'השתקה'],
  ['F', 'מסך מלא'],
  ['R', 'משחק בהפתעה'],
  ['?', 'החלון הזה'],
];

/** Volumes, the frame, and what every key does. */
export function TvSettings({
  muted,
  wide,
  onMute,
  onWide,
  onClose,
}: {
  muted: boolean;
  wide: boolean;
  onMute: () => void;
  onWide: () => void;
  onClose: () => void;
}) {
  const [v, setV] = useState<Volumes>(getVolumes);
  const [crash] = useState(() => loadCrashes().pop() ?? null);
  const change = (next: Volumes) => {
    setV(next);
    soundManager.setVolumes(next);
    if (muted) onMute();
  };
  return (
    <TvDialog wide title="⚙️ הגדרות הטלוויזיה" onClose={onClose} closeLabel="סגירה">
      <div className={styles.cols}>
        <div className={styles.settings}>
          <Level
            icon="🎵"
            name="מוזיקה"
            value={muted ? 0 : v.music}
            onChange={(music) => change({ ...v, music })}
          />
          <Level
            icon="🔔"
            name="אפקטים"
            value={muted ? 0 : v.sfx}
            onChange={(sfx) => {
              change({ ...v, sfx });
              soundManager.effect('correct');
            }}
          />
          <Button variant="ghost" size="sm" onClick={onMute}>
            {muted ? '🔊 להחזיר את הצליל' : '🔇 להשתיק הכול'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onWide}>
            {wide ? '📺 שוליים רחבים' : '📺 שוליים רגילים'}
          </Button>
          <small>שוליים רחבים: לטלוויזיה שחותכת את קצות המסך</small>
        </div>
        <dl className={styles.keys}>
          {KEYS.map(([k, what]) => (
            <div key={k}>
              <dt>
                <bdi>{k}</bdi>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
      {crash && (
        <small className={styles.crash}>
          🛠️ תקלה אחרונה ({new Date(crash.at).toLocaleString('he-IL')}):{' '}
          <bdi dir="ltr">
            {crash.where}: {crash.text.slice(0, 140)}
          </bdi>
        </small>
      )}
    </TvDialog>
  );
}

interface Note {
  key: number;
  who: PublicPlayer;
  text: string;
}

/**
 * Who came and who left, in a small sign at the edge of the picture. In the lobby a
 * newcomer has the big welcome, so there only the goodbyes are here.
 */
export function RoomNotes({ players, arrivals }: { players: PublicPlayer[]; arrivals: boolean }) {
  const seen = useRef<Map<string, PublicPlayer> | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const nextKey = useRef(0);
  useEffect(() => {
    const now = new Map(players.map((p) => [p.id, p]));
    const was = seen.current;
    seen.current = now;
    if (!was) return;
    const fresh: Note[] = [];
    for (const p of players)
      if (arrivals && !was.has(p.id))
        fresh.push({ key: nextKey.current++, who: p, text: 'הצטרף/ה למסיבה 🎉' });
    // Another room altogether (a new code) is not everyone leaving.
    if (now.size > 0 || was.size === 1)
      for (const [id, p] of was)
        if (!now.has(id)) fresh.push({ key: nextKey.current++, who: p, text: 'יצא/ה מהחדר 👋' });
    if (!fresh.length) return;
    setNotes((n) => [...n, ...fresh].slice(-3));
    if (fresh.some((n) => now.has(n.who.id))) soundManager.play('join');
  }, [players, arrivals]);
  useEffect(() => {
    if (!notes.length) return;
    const t = setTimeout(() => setNotes((n) => n.slice(1)), 3600);
    return () => clearTimeout(t);
  }, [notes]);
  if (!notes.length) return null;
  return (
    <div className={styles.notes} role="status">
      {notes.map((n) => (
        <div key={n.key} style={{ ['--c' as string]: n.who.color }}>
          <span className={styles.noteFace}>
            <Avatar value={n.who.avatar} color={n.who.color} />
          </span>
          <span>
            <b>{n.who.name}</b> {n.text}
          </span>
        </div>
      ))}
    </div>
  );
}
