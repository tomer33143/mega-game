'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { debugLog } from '@/lib/debug/log';
import styles from './FitBox.module.css';

interface FitBoxProps {
  children: React.ReactNode;
  className?: string;
  /** Never shrink below this (text must stay readable). */
  minScale?: number;
  /**
   * Take only the height the content needs (up to the CSS max-height of the box)
   * instead of filling the parent. For pop-ups.
   */
  autoHeight?: boolean;
  /** Name for the debug log when the content needs more than `minScale` (stage 5.5). */
  label?: string;
}

/**
 * Fills the space it is given and never scrolls: when the content is taller (or wider)
 * than the box, it is scaled down to fit. Content can grow with `flex: 1` because the
 * inner box is at least as tall as the outer one.
 */
export function FitBox({
  children,
  className,
  minScale = 0.5,
  autoHeight = false,
  label,
}: FitBoxProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    let floored = false;
    let retry = 0;
    const measure = () => {
      const availW = outer.clientWidth;
      // Not laid out yet (stage 6.5): try again next frame instead of staying unscaled.
      if (!availW) {
        if (!retry) retry = requestAnimationFrame(() => ((retry = 0), measure()));
        return;
      }
      // Natural size: without the stretch to full height and without the current scale.
      const prevMin = inner.style.minHeight;
      const prevTransform = inner.style.transform;
      inner.style.minHeight = '0px';
      inner.style.transform = 'none';
      const h = inner.scrollHeight;
      const w = inner.scrollWidth;
      inner.style.minHeight = prevMin;
      inner.style.transform = prevTransform;
      if (autoHeight) outer.style.height = `${h}px`;
      const availH = outer.clientHeight;
      if (!availH) {
        if (!retry) retry = requestAnimationFrame(() => ((retry = 0), measure()));
        return;
      }
      const want = Math.min(1, availH / h, availW / w);
      const next = Math.max(minScale, want);
      // A screen that needs the floor has a layout to fix: say so in ?debug=1.
      if (want < minScale && label && !floored) {
        floored = true;
        debugLog(`FitBox ${label}: צריך ${want.toFixed(2)}, מוגבל ל-${minScale}`);
      } else if (want >= minScale) floored = false;
      // Shrinking always applies (a tall screen cut a few pixels below a 0.005 step);
      // growing waits for a real step, so small changes don't make the screen jitter.
      setScale((prev) => (next < prev - 0.0005 || next > prev + 0.005 ? next : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    ro.observe(inner);
    // Content that changes size without resizing the inner box (e.g. images) is caught here.
    // Coalesced: counters and timers change text many times a second.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        measure();
      }, 120);
    };
    const mo = new MutationObserver(later);
    mo.observe(inner, { childList: true, subtree: true, characterData: true });
    // Stage 6.5: an image that finishes loading (a trivia flag) or an entrance animation
    // changes the height with no DOM change, and the inner box (stretched by min-height)
    // does not resize: measure again then too. 'load' does not bubble, so capture it.
    inner.addEventListener('load', later, true);
    // The window itself (fullscreen, a TV that changes mode): measure again once settled.
    window.addEventListener('resize', later);
    document.addEventListener('fullscreenchange', later);
    inner.addEventListener('animationend', later);
    inner.addEventListener('transitionend', later);
    return () => {
      ro.disconnect();
      mo.disconnect();
      inner.removeEventListener('load', later, true);
      window.removeEventListener('resize', later);
      document.removeEventListener('fullscreenchange', later);
      cancelAnimationFrame(retry);
      inner.removeEventListener('animationend', later);
      inner.removeEventListener('transitionend', later);
      if (pending) clearTimeout(pending);
    };
  }, [minScale, autoHeight, label]);

  return (
    <div ref={outerRef} className={`${styles.outer} ${className ?? ''}`}>
      <div
        ref={innerRef}
        className={styles.inner}
        data-fitbox-inner=""
        style={
          scale < 1
            ? {
                transform: `scale(${scale})`,
                // Scaled down, the content still reaches the bottom of the box.
                minHeight: `${100 / scale}%`,
              }
            : undefined
        }
        data-scaled={scale < 1 ? '' : undefined}
      >
        {children}
      </div>
    </div>
  );
}
