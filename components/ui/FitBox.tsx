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
  /**
   * Stage 7.5 (no jitter on the TV): while this key stays the same the content only
   * ever shrinks, never grows back, so text and banners that come and go do not make
   * the screen pulse. A new key (a new phase or screen) or a new box size measures
   * from scratch.
   */
  stickyKey?: string;
  /** Stage 7.5: no scaling at all, the content simply fills the box (its own layout fits). */
  disabled?: boolean;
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
  stickyKey,
  disabled = false,
}: FitBoxProps) {
  const sticky = stickyKey !== undefined;
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    if (disabled) {
      setScale(1);
      return;
    }
    let floored = false;
    let retry = 0;
    let lastW = 0;
    let lastH = 0;
    const measure = (grow = true) => {
      const availW = outer.clientWidth;
      // A TV stage sizes itself by the room there really is (`--stage-h`).
      if (sticky) outer.style.setProperty('--fit-h', `${outer.clientHeight}px`);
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
      // A sticky box measures the laid-out content only: things that fly over it
      // (chips, confetti, banners, all absolutely positioned) must not shrink it for good.
      const h = sticky ? inner.offsetHeight : inner.scrollHeight;
      const w = sticky ? inner.offsetWidth : inner.scrollWidth;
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
      // A sticky box grows only on a new key or a new size.
      const mayGrow = !sticky || grow || availW !== lastW || availH !== lastH;
      lastW = availW;
      lastH = availH;
      setScale((prev) => (next < prev - 0.0005 || (mayGrow && next > prev + 0.005) ? next : prev));
    };
    measure(true);
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(outer);
    ro.observe(inner);
    // Content that changes size without resizing the inner box (e.g. images) is caught here.
    // Coalesced: counters and timers change text many times a second.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        measure(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minScale, autoHeight, label, stickyKey, disabled]);

  return (
    <div ref={outerRef} className={`${styles.outer} ${className ?? ''}`}>
      <div
        ref={innerRef}
        className={`${styles.inner} ${disabled ? styles.fill : ''}`}
        data-fitbox-inner=""
        data-fitbox-fixed={disabled ? '' : undefined}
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
