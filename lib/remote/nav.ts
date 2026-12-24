import type { RemoteDir } from '@/lib/protocol/remote';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The arrows of the remote: from one button to the nearest one that way. Buttons in the
 * same row (or column) win over closer ones aside; with nothing that way the answer is −1
 * and the ring stays.
 */
export function nextBox(from: Box, all: Box[], dir: RemoteDir): number {
  const flat = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const lo = (b: Box, main: boolean) => (main === flat ? b.left : b.top);
  const hi = (b: Box, main: boolean) => (main === flat ? b.right : b.bottom);
  const mid = (b: Box, main: boolean) => (lo(b, main) + hi(b, main)) / 2;
  let best = -1;
  let bestScore = Infinity;
  all.forEach((b, i) => {
    const ahead = (mid(b, true) - mid(from, true)) * sign;
    if (ahead <= 2) return;
    const gap = Math.max(0, sign > 0 ? lo(b, true) - hi(from, true) : lo(from, true) - hi(b, true));
    const aside = Math.max(0, lo(b, false) - hi(from, false), lo(from, false) - hi(b, false));
    // Nearly beside and not really that way: only when there is nothing better.
    const steep = aside > ahead * 2 ? 10_000 : 0;
    const score =
      gap + aside * 2.5 + Math.abs(mid(b, false) - mid(from, false)) * 0.2 + ahead * 0.1 + steep;
    if (score < bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}
