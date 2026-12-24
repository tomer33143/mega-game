/**
 * One thumb on a zone of the controller. It must never get stuck, whatever happens to the
 * finger:
 * - it listens on the window, so a finger that slides off the zone (or whose element
 *   changed under it) is still followed;
 * - a new touch in the zone always takes over, even if the old one never said goodbye;
 * - no fingers on the screen, a lost window or a hidden page let go;
 * - a finger that is still down after such a break picks it up again.
 * Returns the clean-up, which lets go too.
 */
export function followThumb(
  zone: HTMLElement,
  on: {
    grab: (x: number, y: number) => void;
    move: (x: number, y: number) => void;
    letGo: () => void;
  },
  /** `raw`: also between frames, where the browser can (Chrome): a few ms sooner. */
  { raw = false }: { raw?: boolean } = {},
): () => void {
  /** The finger on the zone, and the last one that was (it may still be down). */
  let finger: number | null = null;
  let last: number | null = null;

  const at = (e: PointerEvent): [number, number] => {
    const r = zone.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const grab = (e: PointerEvent) => {
    finger = last = e.pointerId;
    on.grab(...at(e));
  };
  const letGo = () => {
    if (finger === null) return;
    finger = null;
    on.letGo();
  };
  const down = (e: PointerEvent) => {
    e.preventDefault();
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {
      // No active pointer (a synthetic event): the window listeners are enough.
    }
    grab(e);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== finger) {
      // Still the same thumb after a break (a lost window, a rotation): carry on.
      if (finger !== null || e.pointerId !== last || !e.buttons) return;
      grab(e);
      return;
    }
    on.move(...at(e));
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId === last) last = null;
    if (e.pointerId === finger) letGo();
  };
  const touches = (e: TouchEvent) => {
    if (e.touches.length > 0) return;
    last = null;
    letGo();
  };
  const hidden = () => {
    if (document.visibilityState === 'hidden') letGo();
  };
  zone.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  if (raw) window.addEventListener('pointerrawupdate' as 'pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('touchend', touches);
  window.addEventListener('touchcancel', touches);
  window.addEventListener('blur', letGo);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    zone.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerrawupdate' as 'pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('touchend', touches);
    window.removeEventListener('touchcancel', touches);
    window.removeEventListener('blur', letGo);
    document.removeEventListener('visibilitychange', hidden);
    letGo();
  };
}
