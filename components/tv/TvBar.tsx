'use client';

import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Button, type ButtonProps } from '@/components/ui';
import styles from './TvBar.module.css';

/**
 * One line on top of the TV for everything that is not the game: which game, its score sign
 * and all the buttons. The lobby page owns the bar; the evening and a game put their parts in
 * its places, so the whole height under it belongs to the game. (Inside `<header>`, so the
 * remote control still starts from the game's own buttons.)
 */
export interface BarPlaces {
  game: HTMLElement | null;
  sign: HTMLElement | null;
  buttons: HTMLElement | null;
}
export const TvBarContext = createContext<BarPlaces | null>(null);

export function InBar({ at, children }: { at: keyof BarPlaces; children: React.ReactNode }) {
  const bar = useContext(TvBarContext);
  // Without a bar (tests that draw one stage) the part stays where it is written.
  if (!bar) return <>{children}</>;
  const place = bar[at];
  return place ? createPortal(children, place) : null;
}

/** A small key of the bar: an icon with its word under it. */
export function BarButton({
  icon,
  label,
  full,
  ...rest
}: Omit<ButtonProps, 'children' | 'size'> & { icon: string; label: string; full?: string }) {
  return (
    <Button
      variant="ghost"
      {...rest}
      size="sm"
      className={`${styles.key} ${rest.className ?? ''}`}
      title={full ?? label}
      aria-label={full ?? label}
    >
      <i aria-hidden>{icon}</i>
      <span>{label}</span>
    </Button>
  );
}
