/**
 * Stage 6.5: the vertical field of view that keeps a 3D table whole on any screen.
 *
 * A fixed vertical FOV shows less and less of the table's width as the screen gets
 * narrower (4:3 TVs, a 1024×768 projector), so the sides of the table were cut.
 * Below `designAspect` the vertical FOV grows so that the horizontal view stays what
 * it is on a wide screen; at or above it nothing changes.
 */
export function fitFov(baseFov: number, aspect: number, designAspect: number, max = 80): number {
  if (!(aspect > 0) || aspect >= designAspect) return baseFov;
  const half = (baseFov * Math.PI) / 360;
  const wanted = (2 * Math.atan((Math.tan(half) * designAspect) / aspect) * 180) / Math.PI;
  return Math.min(max, wanted);
}
