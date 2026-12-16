/**
 * Trivia pictures (stage 4.5): files built by scripts/build-trivia-media.mjs
 * into public/trivia/. Loaded once on demand (and early from the lobby).
 */
export interface ShapesData {
  /** World outline, equirectangular, w × h user units (no Antarctica). */
  world: { w: number; h: number; d: string };
  /** Per country: path in a 100×100 box; x, y = its place on the world map; span = its size there (degrees). */
  shapes: Record<string, { d: string; x: number; y: number; span: number }>;
}

export interface IsraelData {
  proj: { lng0: number; latTop: number; cos: number; k: number };
  /** viewBox: x, y, w, h */
  box: [number, number, number, number];
  d: string;
}

let shapes: Promise<ShapesData> | null = null;
let israel: Promise<IsraelData> | null = null;

const getJson = <T>(url: string): Promise<T> =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json() as Promise<T>;
  });

export function loadShapes(): Promise<ShapesData> {
  shapes ??= getJson<ShapesData>('/trivia/shapes.json').catch((e) => {
    shapes = null;
    throw e;
  });
  return shapes;
}

export function loadIsrael(): Promise<IsraelData> {
  israel ??= getJson<IsraelData>('/trivia/israel.json').catch((e) => {
    israel = null;
    throw e;
  });
  return israel;
}

export const flagUrl = (code: string) => `/trivia/flags/${code}.svg`;

/** Warm the cache (the TV calls this in the lobby). */
export function preloadTriviaMedia(): void {
  loadShapes().catch(() => undefined);
  loadIsrael().catch(() => undefined);
}

export function projectIsrael(d: IsraelData, lng: number, lat: number): [number, number] {
  return [(lng - d.proj.lng0) * d.proj.cos * d.proj.k, (d.proj.latTop - lat) * d.proj.k];
}
