'use client';

import React, { useEffect, useRef } from 'react';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/ui';
import type { PublicPlayer } from '@/lib/protocol';
import { vibrate } from '@/lib/sound';
import { drawEveningCard, shareEvening } from './shareEvening';
import chip3d from '@/components/chips/Chip3D.module.css';
import styles from './PhonePlate.module.css';

const fmt = (n: number) => n.toLocaleString('en-US');

/** The bet is in: its chips land in a stack (more chips for more money), and what happens next. */
export function LockedBet({ amount, children }: { amount: number; children?: React.ReactNode }) {
  const chips = amount >= 200 ? 5 : amount >= 100 ? 4 : amount >= 50 ? 3 : 2;
  return (
    <div className={styles.plate}>
      <div
        className={styles.stack}
        style={{ height: `calc(var(--e) + var(--t) * ${chips})` }}
        aria-hidden
      >
        {Array.from({ length: chips }, (_, i) => (
          <span
            key={i}
            className={`${styles.chip} ${chip3d.chip}`}
            style={{ bottom: `calc(var(--t) * ${i})`, animationDelay: `${i * 0.07}s` }}
          />
        ))}
      </div>
      <p className={styles.amount}>{fmt(amount)}</p>
      <p className={styles.label}>🔒 ההימור נעול</p>
      {children}
    </div>
  );
}

const MEDAL = ['#ffc21f', '#b9c6e2', '#d98945'];

/** The end of the evening on one phone: the place as a medal, and the chips it ended with. */
export function FinalPlace({
  place,
  of,
  chips,
  me,
}: {
  place: number;
  of: number;
  chips: number;
  me: PublicPlayer;
}) {
  const face = useRef<HTMLSpanElement>(null);
  const heat = MEDAL[place - 1] ?? '#8f7bff';
  useEffect(() => {
    if (place <= 3) vibrate([60, 50, 60, 50, 160]);
  }, [place]);
  return (
    <div className={styles.final}>
      {place <= 3 && (
        <div className={styles.confetti} aria-hidden>
          {Array.from({ length: 22 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                background: ['#ffc21f', '#19e3ff', '#ff4fa3', '#7dff6b'][i % 4],
                animationDelay: `${-((i * 0.47) % 4)}s`,
              }}
            />
          ))}
        </div>
      )}
      <div className={styles.plate} style={{ ['--heat' as string]: heat }} data-place={place}>
        <span className={styles.medal}>{place}</span>
        <p className={styles.place}>
          {place === 1 ? 'ניצחת את הערב!' : `מקום ${place} מתוך ${of}`}
        </p>
        <p className={styles.label}>🪙 {fmt(chips)} צ׳יפים</p>
      </div>
      <span ref={face} hidden>
        <Avatar value={me.avatar} color={me.color} />
      </span>
      <Button
        variant="secondary"
        size="md"
        onClick={async () => {
          const pic = await drawEveningCard({
            place,
            of,
            chips,
            name: me.name,
            color: me.color,
            face: face.current?.firstElementChild as HTMLElement | null,
          });
          if (pic) await shareEvening(pic);
        }}
      >
        📸 תמונה למזכרת
      </Button>
    </div>
  );
}
