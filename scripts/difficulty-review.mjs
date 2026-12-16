/**
 * Stage 5.5: difficulty review of the trivia banks.
 *
 *   node scripts/difficulty-review.mjs          # print the suspect groups, with a suggestion
 *   node scripts/difficulty-review.mjs --apply  # apply scripts/difficulty-5.5.json
 *
 * The rule (also in banks/FORMAT.md): a level is how many people in the living
 * room know the answer, not how learned the topic sounds. 1 = almost everyone,
 * 2 = about half, 3 = one or two, or nobody.
 *
 * Suspect groups: true/false at level 3 (hard only when the fact itself is
 * surprising), holidays and the calendar (everyone who grew up here knows them),
 * flags and country shapes (their level came from the country, not the picture).
 * Question ids keep their old level prefix (BIB-L3-...): ids are stable keys.
 * Prints the level shares before and after, and warns when a level drops under
 * 15% of a bank.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BANKS = path.join(here, '..', 'lib', 'games', 'trivia', 'banks');
const DECISIONS = JSON.parse(fs.readFileSync(path.join(here, 'difficulty-5.5.json'), 'utf8'));
const APPLY = process.argv.includes('--apply');

const groups = {
  'נכון/לא נכון ברמה 3': (q) => q.type === 'tf' && q.level === 3,
  'חגים ולוח השנה ברמה 2-3': (q) => /חג|לוח השנה/.test(q.topic) && q.level >= 2,
  דגלים: (q) => q.media?.kind === 'flag',
  'צורות מדינה': (q) => q.media?.kind === 'shape',
};

/** The decided level, if any. */
function decided(q) {
  if (DECISIONS.byId[q.id] !== undefined) return DECISIONS.byId[q.id];
  if (q.media?.kind === 'flag' && DECISIONS.flag[q.media.code] !== undefined)
    return DECISIONS.flag[q.media.code];
  if (q.media?.kind === 'shape' && DECISIONS.shape[q.media.code] !== undefined)
    return DECISIONS.shape[q.media.code];
  return undefined;
}

const shares = (qs) => {
  const n = [0, 0, 0, 0];
  for (const q of qs) n[q.level]++;
  return n.slice(1).map((x) => `${Math.round((x / qs.length) * 100)}%`);
};

let changed = 0;
for (const file of fs.readdirSync(BANKS).filter((f) => f.endsWith('.json'))) {
  const full = path.join(BANKS, file);
  const bank = JSON.parse(fs.readFileSync(full, 'utf8'));
  const before = shares(bank.questions);
  console.log(`\n=== ${file}`);
  for (const [name, test] of Object.entries(groups)) {
    const qs = bank.questions.filter(test);
    if (!qs.length) continue;
    console.log(`--- ${name} (${qs.length})`);
    for (const q of qs) {
      const d = decided(q);
      const mark = d !== undefined && d !== q.level ? `→ ${d}` : '  =';
      const what = q.media ? `${q.media.kind}:${q.media.code} ${q.answer}` : q.q;
      console.log(`  ${q.id.padEnd(12)} ${q.level} ${mark}  ${what}`);
    }
  }
  if (APPLY) {
    for (const q of bank.questions) {
      const d = decided(q);
      if (d !== undefined && d !== q.level) {
        q.level = d;
        changed++;
      }
    }
    fs.writeFileSync(full, JSON.stringify(bank, null, 2) + '\n');
  }
  const after = shares(bank.questions);
  console.log(`levels 1/2/3: ${before.join(' ')} → ${after.join(' ')}`);
  after.forEach((s, i) => {
    if (parseInt(s, 10) < 15) console.log(`  ⚠ level ${i + 1} is under 15% in ${file}`);
  });
}
if (APPLY) console.log(`\n${changed} questions changed (run prettier on the banks).`);
