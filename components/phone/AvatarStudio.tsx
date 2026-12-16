'use client';

import React, { useMemo, useState } from 'react';
import { Avatar } from '@/components/avatar';
import {
  AVATAR_CATEGORIES,
  CHARACTER_OPTIONS,
  CHARACTER_PART_ORDER,
  CHARACTER_PARTS,
  Character,
  characterToAvatar,
  paletteEntry,
  parseCharacter,
  PLAYER_PALETTE,
  randomCharacter,
} from '@/lib/avatar';
import { vibrate } from '@/lib/sound';
import styles from './AvatarStudio.module.css';

interface AvatarStudioProps {
  name: string;
  avatar: string;
  color: string;
  /** Looks of the other players in the room (shown as taken). */
  takenAvatars?: readonly string[];
  /** Colors other players already have, with their names (stage 4.5 palette). */
  takenBy?: ReadonlyArray<{ color: string; name: string }>;
  onChange: (next: { avatar: string; color: string }) => void;
}

const PART_TITLES: Record<keyof typeof CHARACTER_PARTS, string> = {
  body: 'גוף',
  eyes: 'עיניים',
  mouth: 'פה',
  top: 'על הראש',
};

/** Pick a look: build a character or choose an emoji, and slide to any neon color. */
export function AvatarStudio({
  name,
  avatar,
  color,
  takenAvatars = [],
  takenBy = [],
  onChange,
}: AvatarStudioProps) {
  const initialTab = parseCharacter(avatar)
    ? 'build'
    : (AVATAR_CATEGORIES.find((c) => c.emojis.includes(avatar))?.id ?? 'build');
  const [tab, setTab] = useState<string>(initialTab);
  const character = parseCharacter(avatar);
  const [lastCharacter, setLastCharacter] = useState<Character>(
    () => character ?? randomCharacter(),
  );
  const owners = useMemo(
    () => new Map(takenBy.map((t) => [t.color.toUpperCase(), t.name])),
    [takenBy],
  );
  const mine = paletteEntry(color);

  const setAvatar = (a: string) => {
    vibrate(8);
    onChange({ avatar: a, color });
  };
  const setColor = (c: string) => onChange({ avatar, color: c });
  const setPart = (part: keyof Character, delta: number) => {
    const base = character ?? lastCharacter;
    const next = {
      ...base,
      [part]: (base[part] + delta + CHARACTER_OPTIONS) % CHARACTER_OPTIONS,
    };
    setLastCharacter(next);
    setAvatar(characterToAvatar(next));
  };
  const randomize = () => {
    const next = randomCharacter();
    setLastCharacter(next);
    vibrate([8, 30, 8]);
    const free = PLAYER_PALETTE.filter((p) => !owners.has(p.color));
    const pick = free.length ? free[Math.floor(Math.random() * free.length)].color : color;
    onChange({ avatar: characterToAvatar(next), color: pick });
  };

  const category = AVATAR_CATEGORIES.find((c) => c.id === tab);

  return (
    <div className={styles.studio} style={{ ['--me' as string]: color }}>
      <div className={styles.previewCol}>
        <div className={styles.preview}>
          <div className={styles.ring} aria-hidden />
          <div className={styles.badge} key={avatar}>
            <Avatar value={avatar} color={color} />
          </div>
          <div className={styles.previewName}>{name.trim() || 'השם שלך'}</div>
        </div>

        <div className={styles.colorBlock}>
          <div className={styles.colorHead}>
            <span>🎨 הצבע שלי</span>
            {mine && (
              <span className={styles.colorName}>
                {mine.symbol} {mine.name}
              </span>
            )}
          </div>
          <div className={styles.palette}>
            {PLAYER_PALETTE.map((p) => {
              const owner = owners.get(p.color);
              const on = p.color === color.toUpperCase();
              return (
                <button
                  key={p.color}
                  type="button"
                  className={styles.swatch}
                  data-on={on ? '' : undefined}
                  data-taken={owner ? '' : undefined}
                  disabled={!!owner}
                  style={{ ['--sw' as string]: p.color }}
                  aria-label={owner ? `${p.name}, תפוס של ${owner}` : p.name}
                  onClick={() => {
                    vibrate(8);
                    setColor(p.color);
                  }}
                >
                  <span className={styles.swatchSym}>{p.symbol}</span>
                  {owner && <span className={styles.swatchOwner}>{owner}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className={styles.pickCol}>
        <div className={styles.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'build'}
            className={styles.tab}
            data-on={tab === 'build' ? '' : undefined}
            onClick={() => setTab('build')}
          >
            🧩 <span>בנה דמות</span>
          </button>
          {AVATAR_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={tab === c.id}
              aria-label={c.label}
              className={styles.tab}
              data-on={tab === c.id ? '' : undefined}
              onClick={() => setTab(c.id)}
            >
              {c.icon}
            </button>
          ))}
        </div>

        {tab === 'build' ? (
          <div className={styles.builder}>
            {CHARACTER_PART_ORDER.map((part) => {
              const value = (character ?? lastCharacter)[part];
              return (
                <div key={part} className={styles.partRow}>
                  <button
                    type="button"
                    className={styles.arrow}
                    aria-label={`${PART_TITLES[part]} הקודם`}
                    onClick={() => setPart(part, -1)}
                  >
                    ›
                  </button>
                  <div className={styles.partText}>
                    <span className={styles.partTitle}>{PART_TITLES[part]}</span>
                    <span className={styles.partValue}>{CHARACTER_PARTS[part][value]}</span>
                  </div>
                  <button
                    type="button"
                    className={styles.arrow}
                    aria-label={`${PART_TITLES[part]} הבא`}
                    onClick={() => setPart(part, 1)}
                  >
                    ‹
                  </button>
                </div>
              );
            })}
            <button type="button" className={styles.dice} onClick={randomize}>
              🎲 תפתיעו אותי
            </button>
          </div>
        ) : (
          <div className={styles.emojiGrid}>
            {category?.emojis.map((e) => {
              const taken = takenAvatars.includes(e);
              return (
                <button
                  key={e}
                  type="button"
                  className={styles.emoji}
                  data-on={avatar === e ? '' : undefined}
                  disabled={taken}
                  aria-label={`אווטאר ${e}${taken ? ' (תפוס)' : ''}`}
                  onClick={() => setAvatar(e)}
                >
                  {e}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
