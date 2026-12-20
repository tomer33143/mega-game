'use client';

import { setSemanticProvider, type SemanticProvider } from '@/lib/games/clue/semantic';
import { debugLog } from '@/lib/debug/log';

/**
 * Stage 10: the TV's language model for the מבצע רמז bots (see lib/games/clue/semantic.ts
 * and public/ai/clue-worker.js). Started once, when a room with bots picks מבצע רמז (the
 * model downloads while the host explains the rules), and kept for the evening.
 */
let started = false;

export function ensureClueAi(): void {
  if (started || typeof window === 'undefined' || typeof Worker === 'undefined') return;
  started = true;
  let worker: Worker;
  try {
    worker = new Worker('/ai/clue-worker.js', { type: 'module' });
  } catch {
    return;
  }
  const vectors = new Map<string, Float32Array>();
  const asked = new Map<string, number>();
  const inFlight = new Set<string>();
  let state: 'loading' | 'ready' | 'off' = 'loading';
  let seq = 0;
  const t0 = Date.now();

  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as {
      type: string;
      texts?: string[];
      vectors?: number[][];
      error?: string;
    };
    if (m.type === 'ready') {
      state = 'ready';
      debugLog(`🧠 מודל השפה נטען (${Math.round((Date.now() - t0) / 1000)} שניות)`);
    } else if (m.type === 'vectors' && m.texts && m.vectors) {
      m.texts.forEach((t, i) => {
        vectors.set(t, Float32Array.from(m.vectors![i]));
        inFlight.delete(t);
      });
      state = 'ready';
    } else if (m.type === 'failed') {
      debugLog(`🧠 מודל השפה לא נטען: ${m.error}`);
      state = 'off';
      inFlight.clear();
    }
  };
  worker.onerror = () => {
    state = 'off';
  };
  worker.postMessage({ type: 'load' });

  const provider: SemanticProvider = {
    want(texts) {
      const now = Date.now();
      const fresh = texts.filter((t) => !vectors.has(t) && !inFlight.has(t));
      for (const t of texts) if (!asked.has(t)) asked.set(t, now);
      if (!fresh.length || state === 'off') return;
      fresh.forEach((t) => inFlight.add(t));
      worker.postMessage({ type: 'embed', id: ++seq, texts: fresh });
    },
    vector: (t) => vectors.get(t),
    state: () => state,
    waited: (t) => {
      const at = asked.get(t);
      return at ? Date.now() - at : 0;
    },
  };
  setSemanticProvider(provider);
}
