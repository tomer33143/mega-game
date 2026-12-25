import { standings } from './plan';

/**
 * Stage 20, the announcer (כרוז): short lines between games, in writing. The state keeps
 * them as data and the screens put the names in, so a player who changed their name in the
 * middle of the evening is called by the new one.
 */
export type NewsLine =
  | { kind: 'lead'; id: string }
  | { kind: 'pass'; id: string; other: string }
  | { kind: 'gap'; chips: number }
  | { kind: 'broke'; id: string }
  | { kind: 'win'; id: string; chips: number };

type Wallets = Readonly<Record<string, number>>;

/** At most this many lines after a game. */
const LINES = 3;
/** A gap this small at the top is worth a line. */
const CLOSE_GAP = 100;

export function newsAfter(before: Wallets, now: Wallets, ids: ReadonlyArray<string>): NewsLine[] {
  const known = ids.filter((id) => id in before && id in now);
  if (known.length < 2) return [];
  const old = standings(before, known);
  const order = standings(now, known);
  const lines: NewsLine[] = [];
  const lead = order[0];
  if (before[lead] < before[old[0]] && now[lead] > now[order[1]])
    lines.push({ kind: 'lead', id: lead });
  // The biggest climb over someone who was ahead.
  const passes = known
    .filter((id) => id !== lead || lines.length === 0)
    .map((id) => ({
      id,
      over: known.filter((x) => before[x] > before[id] && now[x] < now[id]),
    }))
    .filter((p) => p.over.length)
    .sort((a, b) => b.over.length - a.over.length);
  if (passes.length)
    lines.push({ kind: 'pass', id: passes[0].id, other: standings(now, passes[0].over)[0] });
  for (const id of known) if (before[id] > 0 && now[id] === 0) lines.push({ kind: 'broke', id });
  const gap = now[lead] - now[order[1]];
  if (gap <= CLOSE_GAP) lines.push({ kind: 'gap', chips: gap });
  const best = [...known].sort((a, b) => now[b] - before[b] - (now[a] - before[a]))[0];
  if (now[best] > before[best])
    lines.push({ kind: 'win', id: best, chips: now[best] - before[best] });
  if (gap > CLOSE_GAP) lines.push({ kind: 'gap', chips: gap });
  return lines.slice(0, LINES);
}

const n = (chips: number) => chips.toLocaleString('en-US');

export function newsText(line: NewsLine, name: (id: string) => string): string {
  switch (line.kind) {
    case 'lead':
      return `${name(line.id)} במקום הראשון!`;
    case 'pass':
      return `${name(line.id)} עקף/ה את ${name(line.other)}!`;
    case 'gap':
      return line.chips === 0 ? 'תיקו בצמרת!' : `הפער בצמרת: ${n(line.chips)} צ׳יפים`;
    case 'broke':
      return `${name(line.id)} בלי צ׳יפים, לגלגל!`;
    case 'win':
      return `${name(line.id)} עם הזכייה הגדולה: ${n(line.chips)}`;
  }
}
