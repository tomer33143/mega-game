/**
 * Stage 5.5: no TV screen ever needs a scroll.
 *
 * Plays evenings with the simulator (12 players, long and mixed names), keeps
 * snapshots of every kind of screen (lobby, picker, every game at a few points,
 * results, podium), restores each one in a real browser through the TV backup
 * and checks three resolutions: nothing overflows the page, and the FitBox did
 * not have to go below its floor (which would cut the content).
 *
 * Needs the dev server (`npm run dev`) and Edge or Chrome on the machine:
 *   npm run test:screens
 * E2E_URL (default http://localhost:3000) and E2E_CHANNEL (msedge / chrome).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, Browser, Page } from 'playwright-core';
import { PLAYER_PALETTE } from '@/lib/avatar';
import type { EveningState } from '@/lib/evening';
import type { GameId } from '@/lib/evening/games';
import { playEvening } from '@/lib/evening/simulate';
import type { HostPlayer, HostRoomState } from '@/lib/host';
import { HOST_BACKUP_KEY } from '@/lib/storage';

const BASE = process.env.E2E_URL ?? 'http://localhost:3000';
const CHANNEL = process.env.E2E_CHANNEL ?? 'msedge';
const SIZES = [
  [1920, 1080],
  [1366, 768],
  [2560, 1440],
] as const;

const NAMES = [
  'אלכסנדרה-מרגריטה',
  'Tom 🎉 טום',
  'נועה',
  'Bartholomew',
  'יוסי בן-חיים',
  'דנה',
  'מיכאל אנג׳לו',
  'Li',
  'שירה 💃',
  'עמית',
  'Christopher',
  'רוני',
];

function room(ids: string[], now: number): HostRoomState {
  const players: HostPlayer[] = ids.map((id, i) => ({
    id,
    name: NAMES[i % NAMES.length],
    color: PLAYER_PALETTE[i % PLAYER_PALETTE.length].color,
    avatar: ['🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '👾', '🤖', '🐉', '🦈', '🦉', '🐧'][i % 12],
    connected: true,
    joinedAt: now,
    secret: `s-${id}`,
    sessionId: `x-${id}`,
    lastSeenAt: now,
  }));
  return {
    code: 'QA55QA',
    phase: ids.length ? 'playing' : 'lobby',
    createdAt: now,
    minPlayers: 2,
    maxPlayers: 12,
    players,
    pendingTakeovers: [],
  };
}

/** Moves every host-clock time of a snapshot to "now", so a restore does not race to the end. */
function shiftTimes<T>(value: T): T {
  let latest = 0;
  const scan = (v: unknown, key = '') => {
    if (typeof v === 'number') {
      if (/^(at|startedAt|stageStartedAt|joinedAt)$/.test(key) && v > 1e12)
        latest = Math.max(latest, v);
    } else if (Array.isArray(v)) v.forEach((x) => scan(x));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) scan(x, k);
  };
  scan(value);
  const delta = Date.now() - (latest || Date.now());
  const fix = (v: unknown): unknown => {
    if (typeof v === 'number') return v > 1e12 && v < 1e13 ? v + delta : v;
    if (Array.isArray(v)) return v.map(fix);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fix(x)]),
      );
    return v;
  };
  return fix(value) as T;
}

interface Shot {
  name: string;
  evening?: EveningState;
  ids: string[];
}

/** A few snapshots of every game, from evenings of 12 players. */
function snapshots(): Shot[] {
  const ids = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
  const shots: Shot[] = [{ name: 'lobby', ids }];
  const games: GameId[] = [
    'coin_flip',
    'poker',
    'blackjack',
    'roulette',
    'crash',
    'trivia',
    'clue',
    'triples',
    'grab',
  ];
  games.forEach((game, gi) => {
    const { history } = playEvening(ids, 1, 101 + gi, {
      config: { chooser: 'host', gamePool: [game, 'coin_flip', 'crash'] },
      vote: () => game,
      bet: () => 50,
    });
    const playing = history.filter((s) => s.phase === 'playing');
    const pick = (name: string, s: EveningState | undefined) =>
      s && shots.push({ name, evening: s, ids });
    if (gi === 0)
      pick(
        'choosing',
        history.find((s) => s.phase === 'choosing'),
      );
    pick(
      `${game}:betting`,
      history.find((s) => s.phase === 'betting' || s.phase === 'buyin'),
    );
    pick(`${game}:early`, playing[Math.floor(playing.length * 0.15)]);
    pick(`${game}:mid`, playing[Math.floor(playing.length * 0.55)]);
    pick(`${game}:late`, playing[Math.floor(playing.length * 0.92)]);
    pick(
      `${game}:results`,
      history.find((s) => s.phase === 'results'),
    );
    if (gi === 0) pick('finished', history[history.length - 1]);
  });
  // Trivia pictures (stage 5.5): a flag and a country shape on screen, mid-question.
  const geo = playEvening(ids, 1, 303, {
    config: { chooser: 'host', gamePool: ['trivia_geography', 'coin_flip', 'crash'] },
    vote: () => 'trivia_geography',
  }).history;
  for (const kind of ['flag', 'shape']) {
    const at = geo.find((s) => {
      const g = s.game as {
        stage?: string;
        index?: number;
        questions?: Array<{ media?: { kind: string } | null }>;
      } | null;
      return (
        s.phase === 'playing' &&
        g?.stage === 'question' &&
        g.questions?.[g.index ?? 0]?.media?.kind === kind
      );
    });
    if (at) shots.push({ name: `trivia:${kind}`, evening: at, ids });
  }
  return shots;
}

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({ channel: CHANNEL, headless: true });
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

async function open(shot: Shot) {
  const now = Date.now();
  // Only the evening's times move (the room is made at "now" already, and would
  // otherwise make the shift zero).
  const record = {
    savedAt: now,
    room: room(shot.ids, now),
    evening: shot.evening ? shiftTimes(shot.evening) : undefined,
  };
  await page.goto(`${BASE}/`);
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [HOST_BACKUP_KEY, JSON.stringify(record)],
  );
  await page.goto(`${BASE}/tv`);
  const cont = page.getByRole('button', { name: 'המשך ערב קודם' });
  await cont.waitFor({ timeout: 20_000 });
  // The splash may sit over it: click the button itself.
  await page.evaluate(() =>
    [...document.querySelectorAll('button')]
      .find((b) => b.textContent === 'המשך ערב קודם')
      ?.click(),
  );
  await page.waitForSelector('[data-fitbox-inner]', { timeout: 10_000 });
  await page.waitForTimeout(900);
}

async function measure() {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector('main');
    const inner = main?.querySelector('[data-fitbox-inner]') as HTMLElement | null;
    const outer = inner?.parentElement ?? null;
    const m = inner?.style.transform.match(/scale\(([\d.]+)\)/);
    const scale = m ? Number(m[1]) : 1;
    // Natural height of the content against the room it has.
    let cut = 0;
    if (inner && outer) {
      const prevMin = inner.style.minHeight;
      const prevT = inner.style.transform;
      inner.style.minHeight = '0px';
      inner.style.transform = 'none';
      const h = inner.scrollHeight;
      inner.style.minHeight = prevMin;
      inner.style.transform = prevT;
      cut = Math.max(0, h * scale - outer.clientHeight);
    }
    return {
      hasStage: !!inner,
      phase: document.querySelector('[data-phase]')?.getAttribute('data-phase') ?? '',
      docScroll: doc.scrollHeight - doc.clientHeight,
      mainScroll: main ? main.scrollHeight - main.clientHeight : 0,
      scale,
      cut,
    };
  });
}

describe('TV screens never scroll (stage 5.5)', () => {
  for (const shot of snapshots()) {
    it(
      shot.name,
      async () => {
        await open(shot);
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(700);
          const r = await measure();
          const where = `${shot.name} @ ${width}×${height} (scale ${r.scale.toFixed(2)})`;
          if (process.env.E2E_VERBOSE) console.log(where, r.cut.toFixed(0));
          if (process.env.E2E_SHOTS)
            await page.screenshot({
              path: `${process.env.E2E_SHOTS}/${shot.name.replace(':', '-')}-${width}.png`,
            });
          expect(r.hasStage, `no stage: ${where}`).toBe(true);
          expect(r.docScroll, `page scrolls: ${where}`).toBeLessThanOrEqual(1);
          expect(r.mainScroll, `stage overflows: ${where}`).toBeLessThanOrEqual(1);
          expect(r.cut, `content cut below the floor: ${where}`).toBeLessThanOrEqual(2);
        }
      },
      60_000,
    );
  }
});
