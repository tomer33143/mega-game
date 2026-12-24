'use client';

import React, { useEffect, useRef } from 'react';
import { Button, Card } from '@/components/ui';
import styles from './TvLobby.module.css';

/**
 * A question over the TV. In the page and not `window.confirm`: the browser's own window
 * stops everything and the manager's remote cannot answer it. Esc and Backspace close it,
 * before any screen under it hears them.
 */
export function TvDialog({
  title,
  onClose,
  children,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        closeRef.current();
      }
      // Enter and Space work on the focused button by themselves.
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
      <Card glow="cyan" className={styles.modalCard}>
        <h2 className={styles.modalTitle}>{title}</h2>
        {children}
        {/* The ring starts here, unless the question marked another button. */}
        <Button variant="ghost" size="lg" onClick={onClose} data-remote-main="">
          ביטול
        </Button>
      </Card>
    </div>
  );
}
