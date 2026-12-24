'use client';

import React, { useEffect, useRef } from 'react';
import { REMOTE_HIDE_SECONDS } from '@/lib/economy/config';
import type { RemoteOp } from '@/lib/protocol';
import { nextBox, type Box } from '@/lib/remote/nav';
import styles from './TvRemote.module.css';

const BUTTONS = 'button:not(:disabled):not([aria-disabled="true"])';
/** Two presses closer than this are one finger. */
const PRESS_GAP_MS = 220;

/** The button can be seen and pressed: on the screen, and nothing (a question) over it. */
function reachable(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
  const top = document.elementFromPoint(x, y);
  // The middle may be under a small thing of its own (a ✕ on the corner is not).
  return !!top && (el.contains(top) || top.contains(el));
}

const labelOf = (el: Element): string =>
  (el.getAttribute('aria-label') || (el as HTMLElement).innerText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);

/**
 * The manager's remote on the TV: a ring round the button the arrows are on, and a mouse
 * pointer. It presses the page's own buttons, so whatever the TV can do, the remote can.
 */
export function TvRemote({
  runRef,
  color,
  onTarget,
}: {
  runRef: React.MutableRefObject<((ops: RemoteOp[]) => void) | null>;
  color?: string;
  /** The name of the button in the ring ('' = none), for the phone. */
  onTarget: (label: string) => void;
}) {
  const ring = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef(onTarget);
  targetRef.current = onTarget;

  useEffect(() => {
    let target: HTMLElement | null = null;
    let label = '';
    let hovered: Element | null = null;
    // The pointer: where it is, and where it is drawn (a frame or two behind, smooth).
    const at = { x: innerWidth / 2, y: innerHeight / 2 };
    const drawn = { ...at };
    let mouse = false;
    let awake = false;
    let heardAt = 0;
    let checkedAt = 0;
    let pressedAt = 0;
    let raf = 0;

    const tell = () => {
      const next = target ? labelOf(target) : '';
      if (next === label) return;
      label = next;
      targetRef.current(next);
    };
    // What a real mouse would do to the page (the cards that open under the pointer).
    const hover = (el: Element | null) => {
      if (el === hovered) return;
      const say = (to: Element | null, type: string, from: Element | null) =>
        to?.isConnected &&
        to.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: from }));
      say(hovered, 'mouseout', el);
      say(el, 'mouseover', hovered);
      hovered = el;
    };
    const aim = (el: HTMLElement | null) => {
      target = el;
      if (el) hover(el);
      tell();
    };
    const all = () => [...document.querySelectorAll<HTMLElement>(BUTTONS)].filter(reachable);
    /** The button a screen or a question offers first (marked, or focused by the page). */
    const main = (): HTMLElement | null => {
      const marked = [...document.querySelectorAll<HTMLElement>('[data-remote-main]')];
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && !focused.closest('header')) marked.push(focused);
      return marked.find((el) => el.matches(BUTTONS) && reachable(el)) ?? null;
    };
    let offered: HTMLElement | null = null;
    /** Where the ring starts on a new screen: its main button, else the biggest one. */
    const first = () => {
      const list = all();
      const size = (el: Element) => {
        const r = el.getBoundingClientRect();
        return el.closest('header') ? 0 : r.width * r.height;
      };
      return main() ?? list.sort((a, b) => size(b) - size(a))[0] ?? null;
    };
    const alive = () => !!target?.isConnected && target.matches(BUTTONS) && reachable(target);
    const key = (k: string) =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    const pulse = () =>
      ring.current?.animate([{ scale: '1' }, { scale: '0.93' }, { scale: '1' }], 180);

    const press = (el: HTMLElement) => {
      const now = Date.now();
      if (now - pressedAt < PRESS_GAP_MS) return;
      pressedAt = now;
      pulse();
      el.click();
    };

    const one = (op: RemoteOp) => {
      // The ring was hidden: the first touch only shows where it is.
      const shown = awake;
      if (op[0] === 'move') {
        mouse = true;
        at.x = Math.max(0, Math.min(innerWidth - 1, at.x + (op[1] / 1000) * innerWidth));
        at.y = Math.max(0, Math.min(innerHeight - 1, at.y + (op[2] / 1000) * innerWidth));
        const under = document.elementFromPoint(at.x, at.y);
        hover(under);
        target = under?.closest<HTMLElement>(BUTTONS) ?? null;
        tell();
      } else if (op[0] === 'tap') {
        if (!shown || !mouse) {
          mouse = true;
          return;
        }
        const under = document.elementFromPoint(at.x, at.y);
        const button = under?.closest<HTMLElement>('button');
        if (button) press(button);
        // Never a link: it would take the TV away from the game.
        else if (under && !under.closest('a')) press(under as HTMLElement);
      } else if (op[0] === 'go') {
        const wasMouse = mouse;
        mouse = false;
        if (!alive()) {
          if (!wasMouse) return aim(first());
          target = null;
        } else if (!shown) return;
        const list = all().filter((el) => el !== target);
        const from: Box = target
          ? target.getBoundingClientRect()
          : { left: at.x, right: at.x, top: at.y, bottom: at.y };
        const i = nextBox(
          from,
          list.map((el) => el.getBoundingClientRect()),
          op[1],
        );
        if (i >= 0) aim(list[i]);
        else if (!target) aim(first());
      } else if (op[0] === 'ok') {
        mouse = false;
        if (alive() && shown) press(target!);
        else if (!alive()) aim(first());
      } else if (op[0] === 'back')
        key(document.querySelector('[role="dialog"]') ? 'Escape' : 'Backspace');
      else key('p');
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = Date.now();
      if (now - heardAt > REMOTE_HIDE_SECONDS * 1000) {
        awake = false;
        hover(null);
        target = null;
        tell();
      } else if (now - checkedAt > 250) {
        // The screen changed under the ring: on to the new screen's button.
        checkedAt = now;
        const now1 = main();
        const opened = now1 && now1 !== offered;
        offered = now1;
        if (target && !alive()) aim(mouse ? null : first());
        else if (opened && target && !mouse) aim(now1);
        else tell();
      }
      const r = awake && target?.isConnected ? target.getBoundingClientRect() : null;
      if (ring.current) {
        const s = ring.current.style;
        s.opacity = r ? '1' : '0';
        if (r) {
          s.transform = `translate(${r.left - 7}px, ${r.top - 7}px)`;
          s.width = `${r.width + 14}px`;
          s.height = `${r.height + 14}px`;
        }
      }
      if (pointer.current) {
        drawn.x += (at.x - drawn.x) * 0.45;
        drawn.y += (at.y - drawn.y) * 0.45;
        pointer.current.style.opacity = awake && mouse ? '1' : '0';
        pointer.current.style.transform = `translate(${drawn.x}px, ${drawn.y}px)`;
      }
      if (!awake) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    runRef.current = (ops) => {
      heardAt = Date.now();
      for (const op of ops) one(op);
      if (!awake) offered = main();
      awake = true;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    return () => {
      runRef.current = null;
      cancelAnimationFrame(raf);
    };
  }, [runRef]);

  return (
    <div className={styles.layer} style={{ ['--c' as string]: color }} aria-hidden>
      <div ref={ring} className={styles.ring} data-testid="remote-ring" />
      <div ref={pointer} className={styles.pointer} data-testid="remote-pointer">
        <svg viewBox="0 0 24 32">
          <path d="M2 2 L2 25 L8 20 L12 30 L17 28 L13 18 L21 18 Z" />
        </svg>
      </div>
    </div>
  );
}
