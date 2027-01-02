/**
 * Adds questions to a trivia bank from a plain text file, and finds questions
 * that ask the same thing twice (in one bank or across banks).
 *
 *   node scripts/trivia-add.mjs <bank> <file.txt> [--write]   check a file, and add it
 *   node scripts/trivia-add.mjs --dups                         look over all the banks
 *
 * The text file, one question per line:
 *   ## topic
 *   2|question|right answer|wrong|wrong|wrong      multiple choice (the first digit is the level)
 *   1|question|V      or  X                        true / false
 *   2|question|#1945~60 unit                       slider: the answer, the width of the range, the unit
 *   3|question|first < second < third < fourth     put in order
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BANKS = ['general', 'geography', 'history', 'bible', 'israel', 'sports'];
const PREFIX = {
  general: 'GEN',
  geography: 'GEO',
  history: 'HIS',
  bible: 'BIB',
  israel: 'ISR',
  sports: 'SPO',
};
const path = (b) => new URL(`../lib/games/trivia/banks/${b}.he.json`, import.meta.url);
const load = (b) => JSON.parse(readFileSync(path(b), 'utf8'));

const STOP = new Set(
  'של את על מה מי איזה איזו היא הוא מהו מהי היה הייתה הם יש לא גם זה או עם כל לפי בו בה שבו שבה נקרא נקראת איך כמה באיזה באיזו כמו אל אם בין בשם ידוע ידועה נמצא נמצאת נמצאים מאיזה מאיזו לאיזה לאיזו שם השם מסופר בתנ"ך תנ"ך תפקידו עיסוקו מדינה הגיע הגיעה מגיע מגיעה מאכל אחד אחת'.split(
    ' ',
  ),
);
const clean = (s) =>
  String(s)
    .replace(/["'״׳.,?!():;\-–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const stem = (w) => (w.length > 4 ? w.replace(/^[והבלמשכ]/, '') : w);
const words = (s) =>
  new Set(
    clean(s)
      .split(' ')
      .filter((w) => w && !STOP.has(w))
      .map(stem),
  );
const answerOf = (q) => clean(Array.isArray(q.answer) ? q.answer.join(' ') : q.answer);

/** How much two questions ask the same thing (0–1). */
function same(a, b) {
  const shared = [...a.w].filter((x) => b.w.has(x)).length;
  const small = Math.min(a.w.size, b.w.size) || 1;
  const all = a.w.size + b.w.size - shared || 1;
  const sameAnswer = a.a === b.a && !['true', 'false'].includes(a.a);
  return sameAnswer ? Math.max(shared / small, shared / all) : shared / all;
}
const view = (q, bank) => ({ q, bank, w: words(q.q), a: answerOf(q) });
/** Pairs made to look alike on purpose (flags, years, order...) are not compared. */
const skip = (q) => q.media || q.type === 'order';
function near(x, y) {
  if (skip(x.q) || skip(y.q)) return false;
  if (x.q.fact && x.q.fact === y.q.fact) return false;
  const score = same(x, y);
  return x.a === y.a && !['true', 'false'].includes(x.a) ? score >= 0.6 : score >= 0.8;
}

function rng(seed) {
  let s = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
/** A range where the answer falls in a different place every time, never in the middle. */
function range(answer, span, q) {
  const r = rng(q);
  for (let i = 0; i < 5; i++) r();
  const pos = r() < 0.5 ? 0.06 + r() * 0.3 : 0.64 + r() * 0.3;
  const step =
    [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000].filter((x) => x <= span / 10).pop() ??
    1;
  let min = Math.round((answer - pos * span) / step) * step;
  if (answer >= 0 && !/צלזיוס/.test(q)) min = Math.max(0, min);
  let max = min + Math.max(10, Math.round(span / step) * step);
  const year = new Date().getFullYear();
  if (/שנה/.test(q) && answer > 1000 && max > year - 1) max = year - 1;
  if (min > answer) min = answer;
  if (max < answer) max = answer;
  return { min, max };
}

function parse(text, bank, start) {
  const out = [];
  const bad = [];
  let topic = 'כללי';
  let n = start;
  text.split(/\r?\n/).forEach((line, i) => {
    const at = `${i + 1}: ${line}`;
    if (!line.trim()) return;
    if (line.startsWith('## ')) return void (topic = line.slice(3).trim());
    const p = line.split('|').map((x) => x.trim());
    const level = Number(p[0]);
    if (![1, 2, 3].includes(level) || p.some((x) => !x)) return void bad.push(at);
    const base = { id: `${PREFIX[bank]}-N${String(n).padStart(4, '0')}`, level };
    if (p.length === 6) {
      if (new Set(p.slice(2)).size !== 4) return void bad.push(at);
      out.push({ ...base, type: 'mc', topic, q: p[1], answer: p[2], wrong: p.slice(3) });
    } else if (p.length === 3 && /^[VX]$/.test(p[2])) {
      out.push({ ...base, type: 'tf', topic, q: p[1], answer: p[2] === 'V' });
    } else if (p.length === 3 && p[2].startsWith('#')) {
      const m = /^#(-?\d+)~(\d+)\s*(.*)$/.exec(p[2]);
      if (!m) return void bad.push(at);
      const answer = Number(m[1]);
      out.push({
        ...base,
        type: 'slider',
        topic,
        q: p[1],
        answer,
        ...range(answer, Number(m[2]), p[1]),
        unit: m[3],
      });
    } else if (p.length === 3 && p[2].split(' < ').length === 4) {
      out.push({ ...base, type: 'order', topic, q: p[1], answer: p[2].split(' < ') });
    } else return void bad.push(at);
    n++;
  });
  return { out, bad };
}

const show = (v) => `${v.q.id} ${v.q.q} > ${v.a}`;
const args = process.argv.slice(2);
const all = BANKS.flatMap((b) => load(b).questions.map((q) => view(q, b)));

if (args[0] === '--dups') {
  let n = 0;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++)
      if (near(all[i], all[j])) console.log(`${++n}. ${show(all[i])}\n   ${show(all[j])}`);
  console.log(`${all.length} questions, ${n} suspicious pairs`);
} else {
  const [bank, file] = args;
  const data = load(bank);
  const last = Math.max(0, ...data.questions.map((q) => Number(/-N(\d+)$/.exec(q.id)?.[1] ?? 0)));
  const { out, bad } = parse(readFileSync(file, 'utf8'), bank, last + 1);
  const drop = new Set();
  const seen = [...all];
  for (const q of out) {
    const v = view(q, bank);
    const twin = seen.find((o) => near(o, v));
    if (twin) {
      console.log(`TWIN ${show(v)}\n     ${show(twin)}`);
      drop.add(q.id);
    } else seen.push(v);
  }
  bad.forEach((b) => console.log(`BAD ${b}`));
  const keep = out.filter((q) => !drop.has(q.id));
  const by = (k) =>
    JSON.stringify(keep.reduce((o, q) => ({ ...o, [q[k]]: (o[q[k]] ?? 0) + 1 }), {}));
  console.log(
    `${bank}: ${keep.length} new (${drop.size} twins, ${bad.length} bad) levels ${by('level')} types ${by('type')}, total ${data.questions.length + keep.length}`,
  );
  if (args.includes('--write')) {
    data.questions.push(...keep);
    writeFileSync(path(bank), JSON.stringify(data, null, 1) + '\n');
  }
}
