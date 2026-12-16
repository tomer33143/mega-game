/**
 * Stage 4.5: a connection debug log, on when the page is opened with `?debug=1`.
 * The host and the phone record joins, rejections, Presence events and device
 * replacements with the time and the connection (session) id, and show them in
 * a small overlay (`components/ui/DebugLog.tsx`).
 */
export interface DebugEntry {
  at: number;
  text: string;
}

const MAX = 200;
const entries: DebugEntry[] = [];
const listeners = new Set<() => void>();
let enabled: boolean | null = null;

export function debugEnabled(): boolean {
  if (enabled === null) {
    enabled =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('debug') === '1';
  }
  return enabled;
}

export function debugLog(text: string): void {
  if (!debugEnabled()) return;
  entries.push({ at: Date.now(), text });
  if (entries.length > MAX) entries.shift();
  // eslint-disable-next-line no-console
  console.info('[mega-debug]', text);
  listeners.forEach((l) => l());
}

export function debugEntries(): readonly DebugEntry[] {
  return entries;
}

export function onDebugLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
