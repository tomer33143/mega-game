/**
 * Stage 7, "שקרן!": the reveal on the TV, in ms from the call. The scene (cups
 * lifting, dice glowing) and the labels (the live count, the verdict) both read it,
 * so they stay in step. It fits in LIAR_REVEAL_SECONDS (8 s) with 8 cups.
 */
export const REVEAL_ZOOM_MS = 700;
const LIFT_GAP_MS = 420;

/** When cup `i` (in seat order from the bidder) lifts. */
export function cupLiftAt(i: number): number {
  return REVEAL_ZOOM_MS + i * LIFT_GAP_MS;
}

/** When the verdict lands (after the last cup and a beat). */
export function verdictAt(cups: number): number {
  return cupLiftAt(Math.max(0, cups - 1)) + 900;
}

/** The order the cups open in: starting with the bidder, round the table. */
export function liftOrder(seatIds: string[], bidder: string): string[] {
  const i = Math.max(0, seatIds.indexOf(bidder));
  return [...seatIds.slice(i), ...seatIds.slice(0, i)];
}
