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
  colorHue,
  hueToNeon,
  isColorTaken,
  parseCharacter,
  randomCharacter,
} from '@/lib/avatar';
import { PLAYER_COLORS } from '@/lib/host';
import { vibrate } from '@/lib/sound';
import styles from './AvatarStudio.module.css';

interface AvatarStudioProps {
  name: string;
  avatar: string;
  color: string;
  /** Looks of the other players in the room (shown as taken). */
  takenAvatars?: readonly string[];
  takenColors?: readonly string[];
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
  takenColors = [],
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
  const hue = useMemo(() => Math.round(colorHue(color)), [color]);
  const colorTaken = isColorTaken(color, takenColors);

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
    onChange({ avatar: characterToAvatar(next), color: hueToNeon(Math.random() * 360) });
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
            <span>🎨 צבע ניאון</span>
            {colorTaken && <span className={styles.warn}>דומה לצבע של מישהו</span>}
          </div>
          <div className={styles.hueWrap}>
            {takenColors.map((c) => (
              <span
                key={c}
                className={styles.takenMark}
                style={{ insetInlineStart: `${(colorHue(c) / 360) * 100}%`, background: c }}
                aria-hidden
              />
            ))}
            <input
              type="range"
              min={0}
              max={359}
              value={hue}
              dir="ltr"
              className={styles.hue}
              aria-label="גוון הצבע"
              onChange={(e) => setColor(hueToNeon(Number(e.target.value)))}
            />
          </div>
          <div className={styles.presets}>
            {PLAYER_COLORS.slice(0, 8).map((c) => (
              <button
                key={c}
                type="button"
                className={styles.preset}
                data-on={c.toUpperCase() === color.toUpperCase() ? '' : undefined}
                data-taken={isColorTaken(c, takenColors) ? '' : undefined}
                style={{ background: c }}
                aria-label={`צבע ${c}`}
                onClick={() => setColor(c)}
              />
            ))}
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
