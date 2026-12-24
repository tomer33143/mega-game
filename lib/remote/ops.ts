import type { RemoteOp } from '@/lib/protocol/remote';

const DIRS = ['up', 'down', 'left', 'right'];
/** More than this in one message is not a finger. */
const MAX_OPS = 20;

/** What a phone sent, with everything that is not a real op left out. */
export function cleanOps(raw: unknown): RemoteOp[] {
  if (!Array.isArray(raw)) return [];
  const out: RemoteOp[] = [];
  for (const op of raw.slice(0, MAX_OPS)) {
    if (!Array.isArray(op)) continue;
    const [kind, a, b] = op;
    if (kind === 'go' && DIRS.includes(a)) out.push(['go', a]);
    else if (kind === 'ok' || kind === 'back' || kind === 'pause' || kind === 'tap')
      out.push([kind]);
    else if (kind === 'move' && Number.isFinite(a) && Number.isFinite(b))
      out.push(['move', limit(a), limit(b)]);
  }
  return out;
}

const limit = (v: number) => Math.max(-1000, Math.min(1000, v));
