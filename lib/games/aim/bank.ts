import file from './banks/spectra.he.json';

/** Stage 15: the scales of על הסקאלה (format in `banks/FORMAT.md`). */
export interface Spectrum {
  id: string;
  topic: string;
  /** The end at 0 and the end at 100. */
  left: string;
  right: string;
  /** Never shown: they prove the scale has a low, a middle and a high. */
  anchors: Array<{ word: string; at: number }>;
}

export const SPECTRA = file.spectra as Spectrum[];

/** One anchor in each. */
const ZONES = [
  [0, 30],
  [35, 65],
  [70, 100],
] as const;
/** What still fits on the phone at the end of the scale. */
const MAX_END_CHARS = 18;

/** Every problem in the bank (empty = good). */
export function validateSpectra(rows: Spectrum[]): string[] {
  const bad: string[] = [];
  const clean = (s: unknown): s is string => typeof s === 'string' && !!s && s === s.trim();
  const ids = new Set<string>();
  const pairs = new Set<string>();
  for (const r of rows) {
    if (![r.id, r.topic, r.left, r.right].every(clean)) {
      bad.push(`${r.id}: empty field or edge spaces`);
      continue;
    }
    if (ids.has(r.id)) bad.push(`${r.id}: id twice`);
    ids.add(r.id);
    const pair = [r.left, r.right].sort().join('|');
    if (r.left === r.right) bad.push(`${r.id}: both ends are the same`);
    if (pairs.has(pair)) bad.push(`${r.id}: scale twice (${pair})`);
    pairs.add(pair);
    if ([r.left, r.right].some((x) => x.length > MAX_END_CHARS)) bad.push(`${r.id}: end too long`);
    const a = r.anchors ?? [];
    if (a.length !== 3) bad.push(`${r.id}: ${a.length} anchors`);
    if (a.some((x) => !clean(x.word) || !Number.isInteger(x.at) || x.at < 0 || x.at > 100))
      bad.push(`${r.id}: bad anchor`);
    if (new Set(a.map((x) => x.word)).size !== a.length) bad.push(`${r.id}: anchor twice`);
    if (!ZONES.every(([lo, hi]) => a.filter((x) => x.at >= lo && x.at <= hi).length === 1))
      bad.push(`${r.id}: needs a low, a middle and a high anchor`);
  }
  return bad;
}
