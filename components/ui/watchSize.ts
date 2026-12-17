/**
 * Stage 6.5: canvases jumped when the TV went fullscreen. The size changes in steps
 * (the window, then the FitBox scale, then the box), and the screen's pixel ratio can
 * change too (another monitor, browser zoom), which a ResizeObserver alone misses.
 *
 * watchSize listens to all of them (ResizeObserver, window resize, fullscreenchange
 * and a devicePixelRatio media query), folds a burst of events into one call on the
 * next animation frame, and calls back only when the CSS size or the ratio really
 * changed. Returns a function that stops watching.
 */
export function watchSize(
  el: HTMLElement,
  onSize: (width: number, height: number, dpr: number) => void,
): () => void {
  let raf = 0;
  let last = '';
  let mq: MediaQueryList | null = null;

  const measure = () => {
    raf = 0;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const key = `${w}x${h}@${dpr}`;
    if (key === last) return;
    last = key;
    onSize(w, h, dpr);
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(measure);
  };
  const onDpr = () => {
    listenDpr();
    schedule();
  };
  // A media query for the current ratio fires once when it stops matching.
  const listenDpr = () => {
    mq?.removeEventListener('change', onDpr);
    mq = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) ?? null;
    mq?.addEventListener('change', onDpr);
  };

  measure();
  listenDpr();
  const ro = new ResizeObserver(schedule);
  ro.observe(el);
  window.addEventListener('resize', schedule);
  document.addEventListener('fullscreenchange', schedule);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('resize', schedule);
    document.removeEventListener('fullscreenchange', schedule);
    mq?.removeEventListener('change', onDpr);
  };
}
