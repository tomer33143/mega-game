/**
 * Stage 6.5: how much the TV's FitBox shrinks this element on screen (1 = not at all).
 *
 * getBoundingClientRect() gives sizes after the shrink, but a translate inside the
 * shrunk tree is shrunk again. Anything placed or animated by measured screen
 * positions divides by this, or it lands too close to the corner on small screens
 * (it was why the blackjack avatars sat on the felt on a 1366 or 4:3 TV).
 */
export function renderScale(el: HTMLElement | null | undefined): number {
  if (!el || !el.offsetWidth) return 1;
  const k = el.getBoundingClientRect().width / el.offsetWidth;
  return k > 0 && Number.isFinite(k) ? k : 1;
}
