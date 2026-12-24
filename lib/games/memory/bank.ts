import type { Rng } from '@/lib/random';
import { shuffle } from '@/lib/random';
import raw from './symbols.he.json';

/** Stage 17: the symbols on the memory cards, one glyph each from the font in public/fonts. */
export type SymbolShape = 'round' | 'tall' | 'wide' | 'pointed' | 'complex';
export interface MemorySymbol {
  id: string;
  char: string;
  name: string;
  group: string;
  shape: SymbolShape;
}
export interface SymbolBank {
  version: number;
  kind: string;
  symbols: MemorySymbol[];
  /** Pairs that look too much alike from the sofa: never on the same board. */
  conflicts: string[][];
}

export const SYMBOLS = raw as SymbolBank;
const BY_ID = new Map(SYMBOLS.symbols.map((s) => [s.id, s]));
export const symbolOf = (id: string | null | undefined): MemorySymbol | null =>
  (id && BY_ID.get(id)) || null;

/** Everything wrong with a bank, in words (empty: fine). `cmap`: code points in the font. */
export function validateSymbols(bank: SymbolBank, cmap: readonly number[]): string[] {
  const out: string[] = [];
  const has = new Set(cmap);
  if (bank.symbols.length < 100) out.push(`only ${bank.symbols.length} symbols`);
  const ids = new Set<string>();
  const chars = new Set<string>();
  for (const s of bank.symbols) {
    if (!/^MEM-\d{3}$/.test(s.id) || ids.has(s.id)) out.push(`bad or repeated id ${s.id}`);
    ids.add(s.id);
    if (chars.has(s.char)) out.push(`repeated symbol ${s.char}`);
    chars.add(s.char);
    const points = Array.from(s.char);
    const cp = s.char.codePointAt(0) ?? 0;
    // One code point: no skin tones, ZWJ sequences or variation selectors.
    if (points.length !== 1) out.push(`${s.id}: not one code point`);
    if (cp >= 0x1f1e6 && cp <= 0x1f1ff) out.push(`${s.id}: a flag`);
    if (cp < 0x2300 || (cp >= 0x1f100 && cp < 0x1f300)) out.push(`${s.id}: a text symbol`);
    if (!has.has(cp)) out.push(`${s.id} ${s.name}: not in the font`);
    if (!s.name || !s.group) out.push(`${s.id}: no name or group`);
    if (!['round', 'tall', 'wide', 'pointed', 'complex'].includes(s.shape))
      out.push(`${s.id}: bad shape`);
  }
  for (const c of bank.conflicts)
    if (c.length !== 2 || c[0] === c[1] || !c.every((id) => ids.has(id)))
      out.push(`bad conflict ${c.join('/')}`);
  return out;
}

/** `n` different symbols, no two of them in conflict. */
export function drawSymbols(n: number, rng: Rng, bank: SymbolBank = SYMBOLS): string[] {
  const against = new Map<string, Set<string>>();
  for (const [a, b] of bank.conflicts) {
    against.set(a, (against.get(a) ?? new Set()).add(b));
    against.set(b, (against.get(b) ?? new Set()).add(a));
  }
  const out: string[] = [];
  for (const s of shuffle(bank.symbols, rng)) {
    if (out.length === n) break;
    if (!out.some((id) => against.get(s.id)?.has(id))) out.push(s.id);
  }
  if (out.length < n) throw new Error('memory: not enough symbols');
  return out;
}
