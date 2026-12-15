/**
 * Stage 2, M7 tuning check: plays many simulated evenings with three kinds of
 * players and measures whether the caps, the prize weights and the bankrupt wheel
 * behave as intended. The asserts are loose sanity bounds; run with
 * `TUNING_REPORT=1 npx vitest run lib/evening/tuning` to print the full report
 * (the numbers in docs/economy.md come from it).
 */
import { describe, expect, it } from 'vitest';
import { EveningState } from './index';
import { granted, ids, injected, playEvening, seeded } from './simulate';

type Style = 'cautious' | 'regular' | 'gambler';
const STYLES: Style[] = ['cautious', 'regular', 'gambler'];

interface Stats {
  evenings: number;
  inflation: number[];
  bankruptPlayers: number;
  eveningsWithBankruptcy: number;
  spins: number;
  spinPrizes: number;
  zeroPrizes: number;
  returnedToBetting: number;
  bankruptAtEnd: number;
  winnerWallet: number[];
  spread: number[];
  comebacks: number;
  finalGameFlips: number;
  winsByStyle: Record<Style, number>;
  playersByStyle: Record<Style, number>;
  paidButLost: number;
  paidPlaces: number;
  noBetShare: number[];
}

function leader(s: EveningState): string {
  return [...s.playerIds].sort((a, b) => s.economy.wallets[b] - s.economy.wallets[a])[0];
}

function simulate(players: number, games: number, evenings: number, seedBase: number): Stats {
  const st: Stats = {
    evenings,
    inflation: [],
    bankruptPlayers: 0,
    eveningsWithBankruptcy: 0,
    spins: 0,
    spinPrizes: 0,
    zeroPrizes: 0,
    returnedToBetting: 0,
    bankruptAtEnd: 0,
    winnerWallet: [],
    spread: [],
    comebacks: 0,
    finalGameFlips: 0,
    winsByStyle: { cautious: 0, regular: 0, gambler: 0 },
    playersByStyle: { cautious: 0, regular: 0, gambler: 0 },
    paidButLost: 0,
    paidPlaces: 0,
    noBetShare: [],
  };

  for (let e = 0; e < evenings; e++) {
    const seed = seedBase + e;
    const pick = seeded(seed * 13 + 5);
    const ps = ids(players);
    const style: Record<string, Style> = {};
    for (const id of ps) {
      style[id] = STYLES[Math.floor(pick() * 3)];
      st.playersByStyle[style[id]]++;
    }

    const { final, history } = playEvening(ps, games, seed, {
      bet: (id) => {
        const r = pick();
        switch (style[id]) {
          case 'cautious':
            return r < 0.3 ? null : Math.round(10 + r * 60);
          case 'regular':
            return r < 0.1 ? null : Math.round(40 + r * 200);
          case 'gambler':
            return r < 0.5 ? 'max' : Math.round(150 + r * 300);
        }
      },
    });

    st.inflation.push(injected(final) / granted(final));
    const everBankrupt = new Set<string>();
    for (const h of history)
      for (const id of h.playerIds)
        if (
          h.economy.wallets[id] === 0 &&
          h.phase !== 'betting' &&
          h.phase !== 'reveal' &&
          h.phase !== 'playing'
        )
          everBankrupt.add(id);
    st.bankruptPlayers += everBankrupt.size;
    if (everBankrupt.size) st.eveningsWithBankruptcy++;
    for (const id of final.playerIds) if (final.economy.wallets[id] === 0) st.bankruptAtEnd++;

    for (const entry of final.economy.ledger) {
      if (entry.type !== 'wheel_spin') continue;
      st.spins++;
      st.spinPrizes += entry.amount;
      if (entry.amount === 0) st.zeroPrizes++;
    }
    // Wheel winners who bet again in a later game.
    const paidOut = new Set(
      final.economy.ledger.filter((x) => x.type === 'wheel_injection').map((x) => x.playerId),
    );
    for (const id of paidOut) {
      const idx = history.findIndex((h) =>
        h.economy.ledger.some((x) => x.type === 'wheel_injection' && x.playerId === id),
      );
      if (history.slice(idx).some((h) => h.phase === 'reveal' && (h.round?.locked[id] ?? 0) > 0))
        st.returnedToBetting++;
    }

    const wallets = final.playerIds.map((id) => final.economy.wallets[id]);
    const winner = leader(final);
    st.winnerWallet.push(Math.max(...wallets));
    st.spread.push(Math.max(...wallets) - Math.min(...wallets));
    st.winsByStyle[style[winner]]++;

    // Leader after game 2 vs the final winner; leader before the final game.
    const after2 = history.find((h) => h.phase === 'choosing' && h.gameNumber === 3);
    if (after2 && leader(after2) !== winner) st.comebacks++;
    const beforeFinal = history.find((h) => h.phase === 'choosing' && h.gameNumber === games);
    if (beforeFinal && leader(beforeFinal) !== winner) st.finalGameFlips++;

    // Top-half finishers who still lost chips (the plan wants this to be possible).
    const results = history.filter(
      (h, i) => h.phase === 'results' && history[i - 1]?.phase !== 'results',
    );
    for (const h of results) {
      const r = h.lastResult!;
      if (r.refunded) continue;
      const bettors = Object.keys(r.bets).filter((id) => r.bets[id] > 0);
      st.noBetShare.push(1 - bettors.length / h.playerIds.length);
      for (const id of bettors) {
        if (r.payouts[id] > 0) {
          st.paidPlaces++;
          if (r.payouts[id] < r.bets[id]) st.paidButLost++;
        }
      }
    }
  }
  return st;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function report(title: string, st: Stats): string {
  const n = st.evenings;
  return [
    `### ${title} (${n} ערבים)`,
    `- ניפוח מהגלגל: ממוצע ${pct(avg(st.inflation))} מהצ'יפים שחולקו, מקסימום ${pct(Math.max(...st.inflation))}`,
    `- פשיטות רגל: ${(st.bankruptPlayers / n).toFixed(2)} שחקנים לערב, בערב אחד מכל ${(n / Math.max(1, st.eveningsWithBankruptcy)).toFixed(1)}`,
    `- סיבובי גלגל: ${(st.spins / n).toFixed(2)} לערב, פרס ממוצע בפועל ${(st.spinPrizes / Math.max(1, st.spins)).toFixed(1)}, "כלום" ב-${pct(st.zeroPrizes / Math.max(1, st.spins))}`,
    `- מי שקיבל צ'יפים מהגלגל וחזר להמר: ${pct(st.returnedToBetting / Math.max(1, st.spins - st.zeroPrizes))}`,
    `- פושטי רגל בסוף הערב: ${(st.bankruptAtEnd / n).toFixed(2)} לערב`,
    `- ארנק המנצח: ממוצע ${avg(st.winnerWallet).toFixed(0)}, פער ראשון-אחרון ממוצע ${avg(st.spread).toFixed(0)}`,
    `- מהפכים: המוביל אחרי 2 משחקים לא ניצח ב-${pct(st.comebacks / n)}, המשחק האחרון הפך את המנצח ב-${pct(st.finalGameFlips / n)}`,
    `- ניצחונות לפי סגנון (ביחס לחלקם): ${STYLES.map((s) => `${s} ${pct(st.winsByStyle[s] / n)} (מתוך ${pct(st.playersByStyle[s] / ((n * (st.playersByStyle.cautious + st.playersByStyle.regular + st.playersByStyle.gambler)) / n))})`).join(', ')}`,
    `- זכו במקום משולם אבל הפסידו כסף: ${pct(st.paidButLost / Math.max(1, st.paidPlaces))}`,
    `- לא הימרו במשחק: ${pct(avg(st.noBetShare))}`,
  ].join('\n');
}

describe('M7 tuning simulation', () => {
  const six = simulate(6, 5, 600, 1000);
  const ten = simulate(10, 6, 400, 5000);

  if (process.env.TUNING_REPORT) {
    console.log(
      `\n${report('6 שחקנים, 5 משחקים', six)}\n\n${report('10 שחקנים, 6 משחקים', ten)}\n`,
    );
  }

  it('the wheel does not inflate the evening', () => {
    for (const st of [six, ten]) {
      expect(avg(st.inflation)).toBeLessThan(0.05);
      expect(Math.max(...st.inflation)).toBeLessThan(0.15);
    }
  });

  it('wheel prizes follow the table and bring players back to betting', () => {
    // Bankruptcy is rare (the caps protect), so pool both table sizes.
    const spins = six.spins + ten.spins;
    const prizes = six.spinPrizes + ten.spinPrizes;
    const paid = spins - six.zeroPrizes - ten.zeroPrizes;
    if (spins === 0) return;
    expect(prizes / spins).toBeLessThan(150);
    if (paid > 0)
      expect((six.returnedToBetting + ten.returnedToBetting) / paid).toBeGreaterThan(0.5);
  });

  it('the evening stays open: comebacks happen and every style can win', () => {
    for (const st of [six, ten]) {
      expect(st.comebacks / st.evenings).toBeGreaterThan(0.2);
      for (const s of STYLES) expect(st.winsByStyle[s]).toBeGreaterThan(0);
    }
  });

  it('a paid place can still lose money (real risk, as the plan wants)', () => {
    for (const st of [six, ten]) expect(st.paidButLost).toBeGreaterThan(0);
  });
});
