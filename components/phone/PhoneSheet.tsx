'use client';

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FitBox } from '@/components/ui';
import styles from './PhoneSheet.module.css';

interface PhoneSheetProps {
  open: boolean;
  onClose?: () => void;
  /** Accent color of the sheet's frame. */
  tone?: 'red' | 'purple' | 'cyan';
  title?: React.ReactNode;
  /** Exact frame color (e.g. the player's neon), instead of a tone. */
  accent?: string;
  children: React.ReactNode;
}

/**
 * A pop-up over the phone screen (duels, audience bets, editing my look).
 * It never scrolls: the content is fitted to the screen like everything else.
 */
export function PhoneSheet({
  open,
  onClose,
  tone = 'cyan',
  title,
  accent,
  children,
}: PhoneSheetProps) {
  useEffect(() => {
    if (!open || !onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.backdrop} role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className={styles.sheet}
        data-tone={tone}
        style={accent ? { ['--tone' as string]: accent, ['--me' as string]: accent } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || onClose) && (
          <div className={styles.head}>
            <div className={styles.title}>{title}</div>
            {onClose && (
              <button type="button" className={styles.close} onClick={onClose} aria-label="סגירה">
                ✕
              </button>
            )}
          </div>
        )}
        <FitBox className={styles.body} minScale={0.6} autoHeight>
          {children}
        </FitBox>
      </div>
    </div>,
    document.body,
  );
}
