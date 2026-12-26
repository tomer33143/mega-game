import { useSyncExternalStore } from 'react';

/**
 * The cursor on the board, straight from the phone's arrows. A step moves one square on the
 * screen and nothing else: no render of the stage, no backup, no message to the phones.
 */
let cursor: { by: string; cell: number } | null = null;
const listeners = new Set<() => void>();

export function setMemoryCursor(next: { by: string; cell: number } | null) {
  cursor = next;
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const get = () => cursor;

/** Where `by`'s cursor is now; the state's own place until the first arrow. */
export function useMemoryCursor(by: string | null, fallback: number): number {
  const c = useSyncExternalStore(subscribe, get, () => null);
  return c && c.by === by ? c.cell : fallback;
}
