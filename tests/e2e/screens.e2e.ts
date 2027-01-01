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
 *
 * Stage 6.5: every screen also fails on a page error or a console error (a crash
 * that blanks the TV), and on a game screen with nothing drawn in it.
 * E2E_SIZES=all checks more kinds of TV (720p, 4K, 4:3, ultrawide, a tall screen);
 * E2E_SIZES=hd only 1920×1080 (quick shots).
 * E2E_PHONES=1 checks a phone instead of the TV: the first player that is in the game joins
 * the restored room from a second page, upright (375×812) and on its side (812×375),
 * and nothing may overflow or be cut there either.
 * E2E_ONLY=roulette,grab restricts to the screens whose name contains one of them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, Browser, Page } from 'playwright-core';
import { PLAYER_PALETTE } from '@/lib/avatar';
import type { EveningState } from '@/lib/evening';
import { getPlayableGames, type GameId } from '@/lib/evening/games';
import { finishTicket, printTicket, SCRATCH_CARDS, type Ticket } from '@/lib/games/scratch/cards';
import type { ScratchState } from '@/lib/games/scratch/module';
import { SHOOTER_MAPS } from '@/lib/games/shooter/map';
import { setMode, setRoof, startShooterWorld, type ShooterWorld } from '@/lib/games/shooter/engine';
import { hostPause, hostPickGame } from '@/lib/evening/evening';
import { playEvening, registerBot, seeded } from '@/lib/evening/simulate';
import { simulateFull } from '@/lib/evening/fullSim';
import { legalActions, type PokerState } from '@/lib/games/poker/engine';
import { pokerBotMove } from '@/lib/games/poker/bot';
import type { HostPlayer, HostRoomState } from '@/lib/host';
import { HOST_BACKUP_KEY, PLAYER_SESSION_KEY } from '@/lib/storage';
import { LOCAL_ONLY_KEY } from '@/lib/realtime';
import { ROOM_CODE_ALPHABET } from '@/lib/host/room';

const BASE = process.env.E2E_URL ?? 'http://localhost:3000';
const CHANNEL = process.env.E2E_CHANNEL ?? 'msedge';
const BASE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [1920, 1080],
  [1366, 768],
  [2560, 1440],
];
/** Stage 6.5: the kinds of screens a TV computer can have (some bugs showed only on some). */
const MORE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [1280, 720],
  [3840, 2160],
  [1024, 768],
  [2560, 1080],
  [1600, 900],
  [1080, 1920],
];
const SIZES =
  process.env.E2E_SIZES === 'all'
    ? [...BASE_SIZES, ...MORE_SIZES]
    : process.env.E2E_SIZES === 'hd'
      ? BASE_SIZES.slice(0, 1)
      : BASE_SIZES;
const ONLY = (process.env.E2E_ONLY ?? '').split(',').filter(Boolean);

const PHONES = !!process.env.E2E_PHONES;
/** With phones the room really talks, so parallel runs need rooms of their own. */
const ROOM_CODE = PHONES
  ? `ZZ${Array.from({ length: 4 }, () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]).join('')}`
  : 'QA55QA';
const PHONE_SIZES: ReadonlyArray<readonly [number, number]> = [
  [375, 812],
  [812, 375],
];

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
    // A phone only joins with a name it could have typed (12 characters).
    name: PHONES
      ? [...NAMES[i % NAMES.length]].slice(0, 12).join('').trim()
      : NAMES[i % NAMES.length],
    color: PLAYER_PALETTE[i % PLAYER_PALETTE.length].color,
    avatar: ['🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '👾', '🤖', '🐉', '🦈', '🦉', '🐧'][i % 12],
    connected: true,
    joinedAt: now,
    secret: `s-${id}`,
    sessionId: `x-${id}`,
    lastSeenAt: now,
  }));
  return {
    code: ROOM_CODE,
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
      if (/^(at|ts|startedAt|stageStartedAt|joinedAt)$/.test(key) && v > 1e12)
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
  /** Whose phone to show (default: whoever is on turn). */
  me?: string;
}

/** Stage 20: every screen of a full evening, by 12 and by 5 players. */
function fullShots(all: string[]): Shot[] {
  const found = new Map<string, Shot>();
  for (const count of [12, 5]) {
    const ids = all.slice(0, count);
    const add = (name: string, s: EveningState, me?: string) => {
      const key = `full:${name}${count === 5 ? ':p5' : ''}`;
      if (found.has(key)) return;
      // Nothing moves on by itself while the screen is looked at.
      const phaseEndsAt = s.phaseEndsAt === null ? null : s.phaseEndsAt + 3_600_000;
      found.set(key, { name: key, evening: { ...s, phaseEndsAt }, ids, me });
    };
    for (let seed = 1; seed <= 14; seed++)
      simulateFull({
        players: count,
        minutes: 180,
        seed,
        sleepy: seed % 2 ? 0.12 : 0,
        onStep: (s) => {
          const f = s.full!;
          const c = s.choice;
          const d = f.duel;
          if (s.phase === 'choosing' && c && !f.redeal) {
            if (c.picked && c.rules) {
              if (f.jokers.length === 0) add('rules', s);
              if (c.mystery === c.picked) add('rules-mystery', s);
              if (c.picker?.why === 'leader')
                add(
                  'rules-bounty',
                  s,
                  ids.find((x) => x !== c.picker!.id),
                );
            } else if (c.picked) add(c.wheelFrom ? 'tie' : 'picked', s);
            else if (c.picker) {
              add(`pick-${c.picker.why}`, s, c.picker.id);
              add(
                'pick-other',
                s,
                ids.find((x) => x !== c.picker!.id),
              );
            } else if (c.power) add(`power-${c.power.kind}`, s, c.power.id);
            else if (Object.keys(c.votes).length === 3) {
              add(c.mystery ? 'cards-mystery' : 'cards', s);
              if (f.asleep.length) add('cards-asleep', s, f.asleep[0]);
            }
          }
          if (s.phase === 'duel' && d) {
            const king = d.kind === 'king' ? 'king-' : '';
            const me = d.step === 'game' ? d.picker! : d.step === 'stakes' ? undefined : d.a;
            const out = ids.find((x) => x !== d.a && x !== d.b);
            add(`duel-${king}${d.step}`, s, me ?? out);
            if (d.step === 'intro') add(`duel-kind-${d.kind}`, s, out);
          }
          if (s.phase === 'playing' && d)
            add(
              'duel-watch',
              s,
              ids.find((x) => x !== d.a && x !== d.b),
            );
          if (s.phase === 'results' && f.news.length) add('results', s);
          if (s.phase === 'halftime') add('halftime', s);
          if (s.phase === 'finished') add('finished', s);
        },
      });
  }
  return [...found.values()];
}

/** A few snapshots of every game, from evenings of 12 players. */
function snapshots(): Shot[] {
  const ids = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
  const shots: Shot[] = [{ name: 'lobby', ids }];
  const games: GameId[] = [
    'poker',
    'blackjack',
    'roulette',
    'crash',
    'trivia',
    'clue',
    'triples',
    'grab',
    'liar',
    'yaniv',
    'queen',
    'cheat',
    'president',
    'snake',
    'shooter',
    'soccer',
    'brawl',
    'race',
    'memory',
    'impostor',
    'impostor_questions',
    'wavelength',
    'colour_cue',
    'sketch',
    'most_me',
    'perfect_stop',
    'cups',
    'hilo',
    'scratch',
    'pong',
    'capture_flag',
    'hexfall',
    'volleyball',
    'double',
    'town',
  ];
  games.forEach((game, gi) => {
    const { history } = playEvening(ids, 1, 101 + gi, {
      config: { chooser: 'host', gamePool: [game, 'dummy', 'crash'] },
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
  // Stage 6.5: the round tables with 3, 6 and 10 seats (centring and spacing).
  for (const count of [3, 6, 10]) {
    const few = ids.slice(0, count);
    (['blackjack', 'grab', 'liar', 'yaniv', 'queen', 'cheat', 'president'] as GameId[]).forEach(
      (game, gi) => {
        const playing = playEvening(few, 1, 401 + count * 10 + gi, {
          config: { chooser: 'host', gamePool: [game, 'dummy', 'crash'] },
          vote: () => game,
          bet: () => 50,
        }).history.filter((s) => s.phase === 'playing');
        const at = playing[Math.floor(playing.length * 0.5)];
        if (at) shots.push({ name: `${game}:p${count}`, evening: at, ids: few });
        // Cards under the statue: the count has to stay in sight.
        const last = playing[Math.floor(playing.length * 0.7)];
        if (game === 'grab' && last)
          shots.push({
            name: `grab:under-p${count}`,
            evening: {
              ...last,
              game: { ...last.game, middle: Array.from({ length: 14 }, (_, i) => i) },
            } as unknown as EveningState,
            ids: few,
          });
      },
    );
  }
  // הכי אני with a full room: up to eleven answers, some as long as they may be.
  for (const count of [4, 9, 12]) {
    const few = ids.slice(0, count);
    const { history } = playEvening(few, 1, 700 + count, {
      config: { chooser: 'host', gamePool: ['most_me', 'dummy'] },
      vote: () => 'most_me',
    });
    for (const stage of ['write', 'pick', 'reveal']) {
      const at = history.filter((s) => {
        const g = s.game as unknown as Record<string, unknown> | null;
        const about = g?.kind === 'most_me' && (g.order as string[])[g.turn as number];
        if (!g || g.stage !== stage || s.phase !== 'playing') return false;
        return stage === 'reveal' ? !!g.named : stage === 'pick' ? about === 'p1' : true;
      })[0];
      if (at) shots.push({ name: `mostme:${stage}-p${count}`, evening: at, ids: few });
    }
  }
  // Stage 11: everyone goes all-in pre-flop, so the all-in bar shows 4, 7 and 10 hands.
  registerBot('poker', (game) => {
    const g = game as PokerState;
    if (g.step !== 'betting' || g.toAct === null) return [];
    const seat = g.seats[g.toAct];
    const legal = legalActions(g, g.toAct);
    return [
      {
        playerId: seat.id,
        action: legal.canRaise || !legal.canCheck ? { type: 'allin' } : { type: 'check' },
      },
    ];
  });
  for (const count of [4, 7, 10]) {
    const few = ids.slice(0, count);
    const playing = playEvening(few, 1, 909 + count, {
      config: { chooser: 'host', gamePool: ['poker', 'dummy', 'crash'] },
      vote: () => 'poker',
      buyIn: () => 200,
    }).history.filter((s) => s.phase === 'playing');
    const at = playing.find((s) => (s.game as PokerState | undefined)?.step === 'runout');
    if (at) shots.push({ name: `poker:allin${count}`, evening: at, ids: few });
  }
  registerBot('poker', (game, rng) => {
    const move = pokerBotMove(game as PokerState, rng);
    return move ? [move] : [];
  });
  // Stage 7, "שקרן!": the cups open (a reveal) and a last-die round, with 6 players.
  const liar = playEvening(ids.slice(0, 6), 1, 707, {
    config: { chooser: 'host', gamePool: ['liar', 'dummy', 'crash'] },
    vote: () => 'liar',
  }).history.filter((s) => s.phase === 'playing');
  const liarAt = (test: (g: { stage?: string; palifico?: unknown }) => boolean) =>
    liar.find((s) => test((s.game ?? {}) as { stage?: string; palifico?: unknown }));
  const reveal = liarAt((g) => g.stage === 'reveal');
  if (reveal) shots.push({ name: 'liar:reveal', evening: reveal, ids: ids.slice(0, 6) });
  const pal = liarAt((g) => g.stage === 'bidding' && !!g.palifico);
  // The last two, one of them down to one die: no blind round, and the TV says so.
  const two = liarAt((g) => {
    const l = g as { stage?: string; dice?: Record<string, number[]> };
    const left = Object.values(l.dice ?? {}).filter((d) => d.length);
    return l.stage === 'bidding' && left.length === 2 && left.some((d) => d.length === 1);
  });
  if (two) shots.push({ name: 'liar:lasttwo', evening: two, ids: ids.slice(0, 6) });
  if (pal) shots.push({ name: 'liar:palifico', evening: pal, ids: ids.slice(0, 6) });
  // Stage 8, the card games' big moments: a יניב reveal, the black queen, a צ'יט call.
  const len = (list: unknown) => (list as unknown[]).length;
  const splitTo = (g: Record<string, unknown>, saved: boolean) => {
    const m = g.morning as { victim: string | null; saved: boolean; split: boolean } | null;
    return !!m?.victim && m.split && m.saved === saved;
  };
  const moment = (g: Record<string, unknown>) => (g.world as { moment?: string }).moment;
  const moments: Array<[GameId, string, (g: Record<string, unknown>) => boolean]> = [
    ['yaniv', 'yaniv:reveal', (g) => g.stage === 'reveal'],
    ['yaniv', 'yaniv:took', (g) => g.stage === 'turn' && !!g.last],
    ['yaniv', 'yaniv:reset', (g) => g.stage === 'reveal'],
    ['roulette', 'roulette:lands', (g) => g.stage === 'result'],
    ['triples', 'triples:setup', (g) => g.stage === 'setup'],
    ['triples', 'triples:play', (g) => g.stage === 'play'],
    ['queen', 'queen:take', (g) => g.stage === 'take'],
    ['queen', 'queen:over', (g) => g.stage === 'over'],
    ['cheat', 'cheat:call', (g) => g.stage === 'reveal'],
    // Stage 9, פרזידנט: the exchange, a cut, the standings, the final round's sign.
    ['president', 'president:exchange', (g) => g.stage === 'exchange'],
    [
      'president',
      'president:cut',
      (g) =>
        g.stage === 'turn' &&
        (g.cut as { how?: string } | null)?.how === 'two' &&
        (g.cut as { at?: number }).at === (g.last as { at?: number } | null)?.at,
    ],
    // Someone's last cards clear the pile (shown again below as four of a kind).
    [
      'president',
      'president:out',
      (g) => g.stage === 'turn' && (g.cut as { how?: string } | null)?.how === 'out',
    ],
    ['president', 'president:round', (g) => g.stage === 'roundEnd'],
    ['president', 'president:final', (g) => g.stage === 'threes' && g.round === g.rounds],
    ['president', 'president:over', (g) => g.stage === 'over'],
    // Stage 17, memory and the race: every kind of screen (p1's phone in and out of turn).
    ['memory', 'memory:setup', (g) => g.stage === 'setup'],
    ['memory', 'memory:mine', (g) => g.stage === 'turn' && g.turn === 'p1' && !!len(g.open)],
    ['memory', 'memory:turn', (g) => g.stage === 'turn' && g.turn === 'p3' && !!len(g.open)],
    ['memory', 'memory:match', (g) => (g.last as { match?: boolean } | null)?.match === true],
    ['memory', 'memory:miss', (g) => (g.last as { match?: boolean } | null)?.match === false],
    ['memory', 'memory:over', (g) => g.stage === 'over'],
    ['race', 'race:ready', (g) => g.phase === 'ready'],
    ['race', 'race:card', (g) => g.phase === 'countdown'],
    ['race', 'race:grid', (g) => g.phase === 'play' && moment(g) === 'grid'],
    ['race', 'race:drive', (g) => g.phase === 'play' && moment(g) === 'race'],
    ['race', 'race:table', (g) => g.phase === 'play' && moment(g) === 'table'],
    ['race', 'race:over', (g) => g.phase === 'over'],
    // Stage 13, the detective games: every kind of screen.
    ['impostor', 'impostor:setup', (g) => g.stage === 'setup'],
    ['impostor', 'impostor:look', (g) => g.stage === 'dealing' && !!g.dealt],
    ['impostor', 'impostor:turn', (g) => g.stage === 'turn' && g.index === 3],
    ['impostor', 'impostor:vote', (g) => g.stage === 'voting'],
    ['impostor', 'impostor:lines', (g) => g.stage === 'reveal'],
    ['impostor', 'impostor:flip', (g) => (g.closed as { step?: number } | null)?.step === 2],
    ['impostor', 'impostor:over', (g) => g.stage === 'over'],
    ['impostor_questions', 'questions:setup', (g) => g.stage === 'setup'],
    ['impostor_questions', 'questions:write', (g) => g.stage === 'answering'],
    ['impostor_questions', 'questions:talk', (g) => g.stage === 'talk'],
    ['impostor_questions', 'questions:vote', (g) => g.stage === 'voting'],
    ['impostor_questions', 'questions:lines', (g) => g.stage === 'reveal'],
    [
      'impostor_questions',
      'questions:both',
      (g) => (g.closed as { step?: number } | null)?.step === 2,
    ],
    ['impostor_questions', 'questions:over', (g) => g.stage === 'over'],
    // Stage 18: p1 is the phone of the phone check.
    ['perfect_stop', 'stop:run', (g) => g.stage === 'lead'],
    ['perfect_stop', 'stop:wait', (g) => g.stage === 'wait'],
    ['perfect_stop', 'stop:reveal', (g) => g.stage === 'reveal'],
    ['perfect_stop', 'stop:over', (g) => g.stage === 'over'],
    ['hilo', 'hilo:buyin', (g) => g.stage === 'buyin' && len(Object.keys(g.seats as object)) > 2],
    ['hilo', 'hilo:guess', (g) => g.stage === 'guess' && g.open === 1],
    ['hilo', 'hilo:lock', (g) => g.stage === 'lock' && g.open === 2],
    ['hilo', 'hilo:reveal', (g) => g.stage === 'reveal' && g.open === 4],
    ['hilo', 'hilo:over', (g) => g.stage === 'over'],
    ['scratch', 'scratch:shop', (g) => len(g.wins as unknown[]) === 0],
    ['scratch', 'scratch:busy', (g) => len(g.wins as unknown[]) > 5],
    ['cups', 'cups:show', (g) => g.stage === 'show' && g.round === 1],
    ['cups', 'cups:shuffle', (g) => g.stage === 'shuffle' && g.round === 2],
    ['cups', 'cups:pick', (g) => g.stage === 'pick' && len(Object.keys(g.picks as object)) > 3],
    ['cups', 'cups:reveal', (g) => g.stage === 'reveal' && g.round === 2],
    ['cups', 'cups:gold', (g) => g.stage === 'show' && g.round === 5],
    ['cups', 'cups:gold-reveal', (g) => g.stage === 'reveal' && g.round === 5],
    ['cups', 'cups:over', (g) => g.stage === 'over'],
    ['double', 'double:setup', (g) => g.stage === 'setup'],
    ['double', 'double:count', (g) => g.stage === 'count'],
    ['double', 'double:play', (g) => g.stage === 'play' && (g.round as number) > 3],
    [
      'double',
      'double:locked',
      (g) => g.stage === 'play' && !!(g.locked as Record<string, number>).p1,
    ],
    [
      'double',
      'double:taken',
      (g) => g.stage === 'taken' && (g.last as { by?: string } | null)?.by === 'p1',
    ],
    ['double', 'double:over', (g) => g.stage === 'over'],
    ['town', 'town:setup', (g) => g.stage === 'setup'],
    ['town', 'town:look', (g) => g.stage === 'dealing' && !!g.dealt],
    ['town', 'town:night', (g) => g.stage === 'night'],
    ['town', 'town:kill', (g) => g.stage === 'night' && (g.killers as string[]).includes('p1')],
    ['town', 'town:guard', (g) => g.stage === 'night' && g.cop === 'p1'],
    [
      'town',
      'town:mate',
      (g) =>
        g.stage === 'night' &&
        (g.killers as string[]).includes('p1') &&
        !!g.suggestion &&
        g.suggester !== 'p1' &&
        !('p1' in (g.picks as object)),
    ],
    ['town', 'town:out', (g) => g.stage === 'talk' && (g.out as string[]).includes('p1')],
    [
      'town',
      'town:quiet',
      (g) => g.stage === 'morning' && !(g.morning as { victim: unknown }).victim,
    ],
    ['town', 'town:dead', (g) => splitTo(g, false)],
    ['town', 'town:saved', (g) => splitTo(g, true)],
    ['town', 'town:talk', (g) => g.stage === 'talk'],
    [
      'town',
      'town:vote',
      (g) => g.stage === 'voting' && !!len(Object.keys((g.vote as { ballots: object }).ballots)),
    ],
    ['town', 'town:lines', (g) => g.stage === 'reveal'],
    ['town', 'town:flip', (g) => (g.closed as { step?: number } | null)?.step === 2],
    ['town', 'town:over', (g) => g.stage === 'over'],
    ['hexfall', 'hexfall:ready', (g) => g.phase === 'ready'],
    [
      'hexfall',
      'hexfall:play',
      (g) =>
        g.phase === 'play' &&
        moment(g) === 'fight' &&
        (g.world as { layers: number[] }).layers.filter((l) => l < 1).length > 6,
    ],
    ['hexfall', 'hexfall:table', (g) => g.phase === 'play' && moment(g) === 'table'],
    ['hexfall', 'hexfall:over', (g) => g.phase === 'over'],
    ['volleyball', 'volleyball:ready', (g) => g.phase === 'ready'],
    ['volleyball', 'volleyball:serve', (g) => g.phase === 'play' && moment(g) === 'serve'],
    ['volleyball', 'volleyball:rally', (g) => g.phase === 'play' && moment(g) === 'rally'],
    ['volleyball', 'volleyball:point', (g) => g.phase === 'play' && moment(g) === 'point'],
    ['volleyball', 'volleyball:over', (g) => g.phase === 'over'],
    ['pong', 'pong:ready', (g) => g.phase === 'ready'],
    ['pong', 'pong:count', (g) => g.phase === 'countdown'],
    ['pong', 'pong:play', (g) => g.phase === 'play' && moment(g) === 'play'],
    ['pong', 'pong:final', (g) => g.phase === 'play' && moment(g) === 'final'],
    ['pong', 'pong:over', (g) => g.phase === 'over'],
    ['capture_flag', 'flag:ready', (g) => g.phase === 'ready'],
    ['capture_flag', 'flag:play', (g) => g.phase === 'play'],
    [
      'capture_flag',
      'flag:taken',
      (g) =>
        g.phase === 'play' &&
        Object.values((g.world as { flags: Record<string, { holder: unknown }> }).flags).some(
          (f) => f.holder,
        ),
    ],
    ['capture_flag', 'flag:over', (g) => g.phase === 'over'],
    ...(() => {
      const drawer = (g: Record<string, unknown>) =>
        (g.order as string[])[(g.turn as number) % (g.order as string[]).length];
      const many = (g: Record<string, unknown>) =>
        (g.board as { strokes: unknown[] }).strokes.length > 5;
      return [
        ['sketch', 'sketch:setup', (g) => g.stage === 'setup'],
        ['sketch', 'sketch:word', (g) => g.stage === 'word' && drawer(g) !== 'p1'],
        ['sketch', 'sketch:mine', (g) => g.stage === 'word' && drawer(g) === 'p1'],
        ['sketch', 'sketch:drawing', (g) => g.stage === 'draw' && drawer(g) === 'p1' && many(g)],
        [
          'sketch',
          'sketch:guess',
          (g) =>
            g.stage === 'draw' &&
            many(g) &&
            drawer(g) !== 'p1' &&
            !(g.got as Array<{ id: string }>).some((x) => x.id === 'p1'),
        ],
        ['sketch', 'sketch:reveal', (g) => g.stage === 'reveal'],
        ['sketch', 'sketch:over', (g) => g.stage === 'over'],
      ] as Array<[GameId, string, (g: Record<string, unknown>) => boolean]>;
    })(),
    ...(() => {
      const about = (g: Record<string, unknown>) =>
        (g.order as string[])[(g.turn as number) % (g.order as string[]).length] === 'p1';
      return [
        ['most_me', 'mostme:setup', (g) => g.stage === 'setup'],
        ['most_me', 'mostme:write', (g) => g.stage === 'write' && !about(g)],
        ['most_me', 'mostme:about', (g) => g.stage === 'write' && about(g)],
        ['most_me', 'mostme:show', (g) => g.stage === 'show' && g.shown === 3],
        ['most_me', 'mostme:pick', (g) => g.stage === 'pick' && about(g)],
        ['most_me', 'mostme:wait', (g) => g.stage === 'pick' && !about(g)],
        ['most_me', 'mostme:picked', (g) => g.stage === 'reveal' && !g.named],
        ['most_me', 'mostme:reveal', (g) => g.stage === 'reveal' && !!g.named],
        ['most_me', 'mostme:over', (g) => g.stage === 'over'],
      ] as Array<[GameId, string, (g: Record<string, unknown>) => boolean]>;
    })(),
    // Stage 15, the aim games: a screen per state.
    ...(['wavelength', 'colour_cue'] as GameId[]).flatMap((id) => {
      const step = (n: number) => (g: Record<string, unknown>) =>
        (g.closed as { step?: number } | null)?.step === n;
      const giver = (g: Record<string, unknown>) =>
        (g.order as string[])[(g.turn as number) % (g.order as string[]).length];
      return [
        [id, `${id}:setup`, (g) => g.stage === 'setup'],
        [id, `${id}:clue`, (g) => g.stage === 'clue' && giver(g) !== 'p1'],
        // p1 is the phone of the phone check: its turn to give the clue, and to guess.
        [id, `${id}:mine`, (g) => g.stage === 'clue' && giver(g) === 'p1'],
        [id, `${id}:sent`, (g) => g.stage === 'guess' && giver(g) === 'p1'],
        [
          id,
          `${id}:guess`,
          (g) => {
            const guesses = Object.keys(g.guesses ?? {});
            return guesses.length > 1 && giver(g) !== 'p1' && !guesses.includes('p1');
          },
        ],
        [id, `${id}:open`, step(1)],
        [id, `${id}:points`, step(2)],
        [id, `${id}:table`, (g) => g.stage === 'table'],
        [id, `${id}:over`, (g) => g.stage === 'over'],
      ] as Array<[GameId, string, (g: Record<string, unknown>) => boolean]>;
    }),
  ];
  moments.forEach(([game, name, test], i) => {
    // Two killers need more people.
    const some = ids.slice(0, name === 'town:mate' ? 8 : 6);
    let at: EveningState | undefined;
    // Stage 19: some moments need a certain role or luck, so a few games are tried.
    for (let k = 0; !at && k < (game === 'double' || game === 'town' ? 25 : 1); k++)
      at = playEvening(some, 1, 808 + i + k * 100, {
        config: { chooser: 'host', gamePool: [game, 'dummy', 'crash'] },
        vote: () => game,
      }).history.find(
        (s) => s.phase === 'playing' && test((s.game ?? {}) as Record<string, unknown>),
      );
    if (!at) return;
    // A short moment (a sign, a reveal) stays on screen for the shot.
    const g = at.game as { kind?: string; stageEndsAt?: number | null; endsAt?: number } | null;
    const key = g && 'endsAt' in g ? 'endsAt' : 'stageEndsAt';
    // The impostor games are shown as one round of several.
    const rounds = name.startsWith('impostor') || name.startsWith('questions') ? { rounds: 5 } : {};
    const hold =
      g && typeof g[key] === 'number'
        ? {
            ...at,
            game: { ...g, ...rounds, [key]: g[key]! + 120_000 } as unknown as typeof at.game,
          }
        : at;
    if (name === 'yaniv:reset') {
      // Exactly 50 for one of them, just when the big sign is up.
      const y = hold.game as unknown as { reveal: { at: number; caller: string } };
      const reveal = { ...y.reveal, at: y.reveal.at + 1500, resets: { p1: 'fifty' } };
      hold.game = { ...y, reveal } as unknown as typeof at.game;
    }
    shots.push({ name, evening: hold, ids: some });
    if (name === 'president:out') {
      const p = hold.game as unknown as { cut: object };
      const game = { ...p, cut: { ...p.cut, how: 'quad' } } as unknown as typeof at.game;
      shots.push({ name: 'president:quad', evening: { ...hold, game }, ids: ids.slice(0, 6) });
    }
  });
  // Every scratch card in p1's hand: half rubbed, and paid; and a big win on the TV.
  const shop = shots.find((s) => s.name === 'scratch:busy');
  if (shop?.evening) {
    const g = shop.evening.game as unknown as ScratchState;
    const put = (name: string, t: Ticket, more: Partial<ScratchState> = {}) =>
      shots.push({
        name,
        ids: shop.ids,
        evening: {
          ...shop.evening!,
          game: { ...g, ...more, left: [], tickets: { ...g.tickets, p1: t } },
        } as unknown as EveningState,
      });
    SCRATCH_CARDS.forEach((card, k) => {
      const whole = printTicket(card, 900 + k, seeded(31 + k));
      const some = card.id === 'climb' ? 1 : card.id === 'palace' ? 1 : 4;
      const seen = whole.tiles.map((_, i) => i).slice(0, some);
      if (card.id === 'climb') whole.tiles[0] = { k: 'ledge', v: 110 };
      const half = { ...whole, opened: seen, picked: card.choice ? seen : [] };
      put(`scratch:${card.id}`, half);
      const paid = finishTicket(card.id === 'climb' ? half : whole);
      put(`scratch:${card.id}-paid`, paid);
    });
    const win = { no: 999, id: 'p1', card: 'lucky' as const, price: 250, prize: 3000 };
    const now = Math.max(...g.wins.map((w) => w.at));
    put('scratch:big', finishTicket(printTicket(SCRATCH_CARDS[4], 999, seeded(5))), {
      wins: [...g.wins.slice(-3), { ...win, at: now + 60_000 }],
    });
  }
  // The rooftop (stage 23): every roof, choosing the fight, and the parts of a fight in teams.
  const eight = ids.slice(0, 8);
  const roofs = playEvening(eight, 1, 641, {
    config: { chooser: 'host', gamePool: ['shooter', 'dummy', 'crash'] },
    vote: () => 'shooter',
  }).history.filter((s) => s.phase === 'playing');
  type Roofed = { phase: string; world: ShooterWorld; lastStepAt: number; endsAt: number };
  const roofAt = (phase: string) =>
    roofs.find((s) => (s.game as unknown as Roofed).phase === phase);
  const waiting = roofAt('ready');
  const fighting = roofAt('play');
  if (waiting && fighting) {
    const put = (name: string, evening: EveningState, game: object) =>
      shots.push({
        name: `shooter:${name}`,
        evening: { ...evening, game: { ...evening.game, ...game } } as unknown as EveningState,
        ids: eight,
      });
    const ready = waiting.game as unknown as Roofed;
    const play = fighting.game as unknown as Roofed;
    const at = play.lastStepAt;
    const teams = setMode(ready.world, 'teams', at);
    put('pick', waiting, {});
    put('teams', waiting, { world: teams });
    for (const roof of SHOOTER_MAPS)
      put(roof, fighting, {
        world: startShooterWorld(setRoof(setMode(ready.world, 'solo', at), roof, at), at),
        endsAt: at + 120_000,
      });
    const fight = startShooterWorld(teams, at);
    const until = { endsAt: at + 900_000 };
    put('squads', fighting, { ...until, world: { ...fight, moment: 'fight', since: at } });
    const side = fight.players.p1.team;
    const score = side === 'red' ? { red: 2, blue: 1 } : { red: 1, blue: 2 };
    const down = { ...fight.players.p1, hp: 0, alive: false, respawnAt: null };
    put('out', fighting, {
      ...until,
      world: {
        ...fight,
        moment: 'fight',
        since: at,
        score,
        players: { ...fight.players, p1: down },
      },
    });
    put('table', fighting, {
      ...until,
      world: {
        ...fight,
        moment: 'table',
        momentUntil: at + 120_000,
        roundWon: side,
        round: 3,
        score,
      },
    });
    put('won', fighting, {
      phase: 'over',
      endsAt: at + 120_000,
      world: { ...fight, score: { ...score, [side!]: 3 }, round: 4, winner: side, done: true },
    });
  }
  // Soccer's parts: choosing the match, the break, and every step of a penalty.
  const pitch = playEvening(ids.slice(0, 6), 1, 612, {
    config: { chooser: 'host', gamePool: ['soccer', 'dummy', 'crash'] },
    vote: () => 'soccer',
  }).history.filter((s) => s.phase === 'playing');
  const soccerAt = (phase: string) =>
    pitch.find((s) => (s.game as unknown as { phase: string }).phase === phase);
  const setup = soccerAt('ready');
  if (setup) shots.push({ name: 'soccer:setup', evening: setup, ids: ids.slice(0, 6) });
  // The fullest waiting screen: ten players in two teams.
  const ten = playEvening(ids.slice(0, 10), 1, 612, {
    config: { chooser: 'host', gamePool: ['soccer', 'dummy', 'crash'] },
    vote: () => 'soccer',
  }).history.find(
    (s) =>
      s.phase === 'playing' && (s.game as unknown as { phase: string } | null)?.phase === 'ready',
  );
  if (ten) shots.push({ name: 'soccer:setup-10', evening: ten, ids: ids.slice(0, 10) });
  const running = soccerAt('play');
  if (running) {
    const g = running.game as unknown as { lastStepAt: number; endsAt: number; world: object };
    const at = g.lastStepAt;
    const teams = (red: boolean) => {
      const { players } = g.world as { players: Record<string, { team: string }> };
      return ids.slice(0, 6).filter((id) => (players[id].team === 'red') === red);
    };
    const mine = teams(true).includes('p1') ? 'red' : 'blue';
    const foe = teams(mine !== 'red')[0];
    const craft = (name: string, world: object) =>
      shots.push({
        name: `soccer:${name}`,
        evening: {
          ...running,
          game: { ...g, endsAt: at + 900_000, world: { ...g.world, ...world } },
        } as unknown as EveningState,
        ids: ids.slice(0, 6),
      });
    const hold = { momentUntil: at + 120_000, until: 0, mode: 'plus', picked: true };
    craft('break', { ...hold, moment: 'break', part: 'main' });
    craft('extra', { mode: 'plus', picked: true, part: 'extra', until: at + 55_000 });
    // The end: a match with many goals has to fit as well.
    for (const count of [5, 13, 30]) {
      const log = Array.from({ length: count }, (_, i) => {
        const side = i % 4 ? mine : mine === 'red' ? 'blue' : 'red';
        const own = i % 7 === 6;
        const who = teams((side === 'red') !== own);
        const scorer = who[(i >> 1) % who.length];
        const mate = who[((i >> 1) + 1) % who.length];
        return {
          t: (5 + i * 6) * 1000,
          team: side,
          scorer,
          assist: i % 3 && !own ? mate : null,
          own,
        };
      });
      const red = log.filter((x) => x.team === 'red').length;
      craft(`summary-${count}`, { log, score: { red, blue: count - red } });
      const last = shots[shots.length - 1]!.evening!;
      last.game = {
        ...last.game,
        phase: 'over',
        overUntil: at + 120_000,
      } as unknown as typeof last.game;
    }
    const kicks = ['goal', 'save', 'goal', 'goal', 'post', 'goal'].map((result, i) => ({
      side: i % 2 ? 'blue' : 'red',
      shooter: 'p2',
      keeper: 'p3',
      result,
    }));
    const pens = (name: string, more: object) =>
      craft(`pens-${name}`, {
        ...hold,
        moment: 'pens',
        part: 'pens',
        pens: {
          first: mine,
          order: { red: teams(true), blue: teams(false) },
          turn: 6,
          stageAt: at,
          until: at + 120_000,
          shooter: 'p1',
          keeper: foe,
          power: null,
          aim: null,
          dive: null,
          result: null,
          kicks,
          score: { red: 2, blue: 2 },
          winner: null,
          done: false,
          ...more,
        },
      });
    pens('ready', { stage: 'ready' });
    pens('power', { stage: 'power' });
    pens('aim', { stage: 'aim', power: 0.86 });
    const theirs = { first: mine === 'red' ? 'blue' : 'red' };
    pens('keeper', { ...theirs, stage: 'power', shooter: foe, keeper: 'p1' });
    pens('watch', {
      ...theirs,
      stage: 'aim',
      shooter: foe,
      keeper: teams(mine === 'red')[1],
      power: 0.4,
    });
    pens('result', {
      stage: 'result',
      power: 0.9,
      aim: { x: 2.6, y: 1.8 },
      dive: { x: -2, y: 0.8 },
      result: 'goal',
      kicks: [...kicks, { side: mine, shooter: 'p1', keeper: foe, result: 'goal' }],
      score: { red: 3, blue: 2 },
    });
  }
  // Poker with one player holding everything: the table waits for the others to buy in again.
  const table = playEvening(ids.slice(0, 4), 1, 404, {
    config: { chooser: 'host', gamePool: ['poker', 'dummy', 'crash'] },
    vote: () => 'poker',
  }).history.find((s) => s.phase === 'playing' && s.game?.kind === 'poker');
  if (table) {
    const g = table.game as unknown as { stepEndsAt: number; seats: Array<{ id: string }> };
    const until = g.stepEndsAt + 120_000;
    const waiting = {
      ...g,
      step: 'showdown',
      stepEndsAt: until,
      rebuyEndsAt: until,
      toAct: null,
      turnEndsAt: null,
      seats: g.seats.map((x) => ({
        ...x,
        bet: 0,
        total: 0,
        allIn: false,
        out: x.id !== 'p2',
        stack: x.id === 'p2' ? 900 : 0,
      })),
    };
    shots.push({
      name: 'poker:rebuy',
      evening: { ...table, game: waiting as unknown as typeof table.game },
      ids: ids.slice(0, 4),
    });
  }
  // Trivia pictures (stage 5.5): a flag and a country shape on screen, mid-question.
  const geo = playEvening(ids, 1, 303, {
    config: { chooser: 'host', gamePool: ['trivia_geography', 'dummy', 'crash'] },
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
  // A maths question that is typed in.
  const math = playEvening(ids, 1, 304, {
    config: { chooser: 'host', gamePool: ['trivia_math', 'dummy', 'crash'] },
    vote: () => 'trivia_math',
  }).history.find((s) => {
    const g = s.game as {
      stage?: string;
      index?: number;
      questions?: Array<{ type: string }>;
    } | null;
    return (
      s.phase === 'playing' &&
      g?.stage === 'question' &&
      g.questions?.[g.index ?? 0]?.type === 'keypad'
    );
  });
  if (math) shots.push({ name: 'trivia:keypad', evening: math, ids });
  // Stage 7.5: the rules screen of every game (before "start the game"), and a pause.
  const choosing = shots.find((x) => x.name === 'choosing')?.evening;
  if (choosing)
    for (const game of [...games, 'trivia_math' as GameId]) {
      const gated: EveningState = {
        ...choosing,
        config: { ...choosing.config, rulesGate: true },
        choice: { ...choosing.choice!, options: [game], disabled: {}, picked: null },
      };
      shots.push({ name: `rules:${game}`, evening: hostPickGame(gated, game, 0), ids });
    }
  // Stage 9: the picker itself (categories, then one category's games) beside the way in.
  if (choosing) {
    const open: EveningState = {
      ...choosing,
      phaseEndsAt: null,
      config: { ...choosing.config, chooser: 'host' },
      // Every game of the catalog, so the four categories show as in a real evening.
      choice: {
        ...choosing.choice!,
        options: getPlayableGames(),
        disabled: {},
        picked: null,
        pickedBy: null,
      },
    };
    shots.push({ name: 'picker', evening: open, ids });
  }
  const mid = shots.find((x) => x.name === 'poker:mid')?.evening;
  // Paused at the snapshot's own last moment, so `shiftTimes` moves it with the rest.
  const lastTs = (e: EveningState) => e.economy.ledger[e.economy.ledger.length - 1]?.ts ?? 0;
  if (mid) shots.push({ name: 'paused', evening: hostPause(mid, lastTs(mid)), ids });
  if (!ONLY.length || ONLY.some((o) => 'full:'.startsWith(o) || o.startsWith('full')))
    shots.push(...fullShots(ids));
  return shots;
}

let browser: Browser;
let page: Page;
let phone: Page | null = null;
/** Page errors and console errors since the last open() (stage 6.5). */
let errors: string[] = [];

/** Console noise that is not a bug of ours. */
const IGNORED = [/Download the React DevTools/, /favicon/, /WebSocket/, /supabase/i, /Hydration/];

beforeAll(async () => {
  browser = await chromium.launch({ channel: CHANNEL, headless: true });
  const listen = (p: Page) => {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (m) => {
      if (m.type() === 'error' && !IGNORED.some((r) => r.test(m.text())))
        errors.push(`console: ${m.text()}`);
    });
  };
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  // Restored rooms full of players would send thousands of messages through the real Supabase.
  await context.addInitScript((k) => localStorage.setItem(k, '1'), LOCAL_ONLY_KEY);
  page = await context.newPage();
  listen(page);
  if (PHONES) {
    // The same browser context as the TV: without Supabase they talk over BroadcastChannel.
    phone = await page.context().newPage();
    listen(phone);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

async function open(shot: Shot) {
  const now = Date.now();
  // A pile being cleared shows for a moment only: `president:out|quad` keep it fresh.
  const evening = shot.evening ? shiftTimes(shot.evening) : undefined;
  const cut = (evening?.game as { cut?: { at: number } } | null | undefined)?.cut;
  if (cut && /president:(out|quad)/.test(shot.name)) cut.at = now + 60_000;
  // Only the evening's times move (the room is made at "now" already, and would
  // otherwise make the shift zero).
  const record = {
    savedAt: now,
    room: room(shot.ids, now),
    evening,
  };
  await page.goto(`${BASE}/`);
  errors = [];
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
  await page.waitForSelector('[data-fitbox-inner]', { timeout: 25_000 });
  // The big sign of a win is up for a few seconds only: shot as soon as it is there.
  if (process.env.E2E_SHOTS && shot.evening?.phase === 'results') {
    const sign = page.locator('[data-tier]').first();
    if (
      await sign.waitFor({ timeout: 4000 }).then(
        () => true,
        () => false,
      )
    ) {
      await page.waitForTimeout(1000);
      const file = `${shot.name.replace(':', '-')}-sign.png`;
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/${file}` });
    }
  }
  await page.waitForTimeout(900);
}

async function measure() {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector('main');
    // Stage 7.5: during the evening the outer frame does not scale; the stage's middle does.
    const inner = main?.querySelector(
      '[data-fitbox-inner]:not([data-fitbox-fixed])',
    ) as HTMLElement | null;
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
      // The laid-out content (stage 7.5): flying chips and confetti are not content.
      const h = inner.offsetHeight;
      inner.style.minHeight = prevMin;
      inner.style.transform = prevT;
      cut = Math.max(0, h * scale - outer.clientHeight);
    }
    // The fixed frame: its header (the host buttons; stage 10: no footer) must stay on screen.
    const footer = main?.querySelector('footer') ?? main?.querySelector('header');
    if (main && footer)
      cut = Math.max(
        cut,
        footer.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom,
      );
    // Stage 20: a row or a button that sticks out at the sides is cut by the frame.
    const frame = inner?.getBoundingClientRect();
    const side = frame
      ? Math.max(
          0,
          ...[...inner!.querySelectorAll('li, button, h1, h2, h3')]
            // Rows still flying in are not in their place yet.
            .filter((e) => !e.getAnimations().some((x) => x.playState === 'running'))
            .map((e) => e.getBoundingClientRect())
            .filter((b) => b.width > 0)
            .map((b) => Math.max(frame.left - b.left, b.right - frame.right)),
        )
      : 0;
    // The one bar on top: nothing of it may leave the screen or cover its neighbour.
    const bar = [...(main?.querySelectorAll('header button, header a, header [data-bar]') ?? [])]
      .map((e) => e.getBoundingClientRect())
      .filter((b) => b.width > 0)
      .sort((a, b) => a.left - b.left);
    const barCut = Math.max(
      0,
      ...bar.map((b, i) =>
        Math.max(-b.left, b.right - doc.clientWidth, i ? bar[i - 1].right - b.left : 0),
      ),
    );
    // Something drawn in the game area: a canvas with a size, or a good amount of text.
    const stage = inner;
    const canvases = [...(stage?.querySelectorAll('canvas') ?? [])].filter(
      (c) => c.clientWidth > 50 && c.clientHeight > 50,
    ).length;
    const textLen = (stage?.innerText ?? '').trim().length;
    return {
      hasStage: !!inner,
      drawn: canvases > 0 || textLen > 40,
      phase: document.querySelector('[data-phase]')?.getAttribute('data-phase') ?? '',
      docScroll: doc.scrollHeight - doc.clientHeight,
      mainScroll: main ? main.scrollHeight - main.clientHeight : 0,
      scale,
      cut,
      side: Math.max(side, barCut),
    };
  });
}

/** Puts the phone in the restored room as one of its players (as if it reconnected). */
async function openPhone(shot: Shot) {
  const p = phone!;
  await p.bringToFront();
  const game = shot.evening?.game as { toAct?: number; seats?: Array<{ id: string }> } | null;
  const turn = game?.seats?.[game.toAct ?? -1]?.id;
  // Its own origin would be a second phone; here it shares the TV's storage under its own key.
  const id = shot.me ?? turn ?? shot.evening?.gamePlayers?.[0] ?? shot.ids[0];
  const me = room(shot.ids, Date.now()).players.find((x) => x.id === id)!;
  await p.setViewportSize({ width: 375, height: 812 });
  await p.goto(`${BASE}/`);
  await p.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [
      PLAYER_SESSION_KEY,
      JSON.stringify({
        code: ROOM_CODE,
        name: me.name,
        playerId: me.id,
        secret: me.secret,
        avatar: me.avatar,
        color: me.color,
        updatedAt: Date.now(),
      }),
    ],
  );
  await p.goto(`${BASE}/play`);
  await p.waitForSelector(shot.evening ? '[data-evening]' : '[data-screen="lobby"]', {
    timeout: 25_000,
  });
  await p.waitForTimeout(1600);
  errors = [];
}

describe.runIf(PHONES)('phone screens never scroll', () => {
  const all = PHONES ? snapshots() : [];
  const shots = ONLY.length ? all.filter((s) => ONLY.some((o) => s.name.includes(o))) : all;
  for (const shot of shots) {
    it(
      shot.name,
      async () => {
        await open(shot);
        await openPhone(shot);
        for (const [width, height] of PHONE_SIZES) {
          await phone!.setViewportSize({ width, height });
          await phone!.waitForTimeout(700);
          const where = `${shot.name} @ phone ${width}×${height}`;
          if (process.env.E2E_SHOTS)
            await phone!.screenshot({
              path: `${process.env.E2E_SHOTS}/phone-${shot.name.replace(':', '-')}-${width}.png`,
            });
          const r = await phone!.evaluate(() => {
            const doc = document.documentElement;
            const inner = document.querySelector('[data-fitbox-inner]') as HTMLElement | null;
            const box = inner?.getBoundingClientRect();
            return {
              scroll: doc.scrollHeight - doc.clientHeight,
              wide: doc.scrollWidth - doc.clientWidth,
              below: box ? box.bottom - window.innerHeight : 0,
            };
          });
          expect(errors, `errors: ${where}`).toEqual([]);
          expect(r.scroll, `page scrolls: ${where}`).toBeLessThanOrEqual(1);
          expect(r.wide, `page scrolls sideways: ${where}`).toBeLessThanOrEqual(1);
          expect(r.below, `content below the screen: ${where}`).toBeLessThanOrEqual(2);
        }
      },
      90_000,
    );
  }
});

describe.runIf(!PHONES)('TV screens never scroll (stage 5.5)', () => {
  const all = PHONES ? [] : snapshots();
  const shots = ONLY.length ? all.filter((s) => ONLY.some((o) => s.name.includes(o))) : all;
  for (const shot of shots) {
    it(
      shot.name,
      async () => {
        await open(shot);
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(700);
          let r = await measure();
          // Headless software WebGL at 4K is slow: give the FitBox time to settle after
          // a big jump in size before calling it cut (a real TV does not resize all the time).
          for (let t = 0; r.cut > 2 && t < 4000; t += 300) {
            await page.waitForTimeout(300);
            r = await measure();
          }
          const where = `${shot.name} @ ${width}×${height} (scale ${r.scale.toFixed(2)})`;
          if (process.env.E2E_VERBOSE) console.log(where, r.cut.toFixed(0));
          if (process.env.E2E_SHOTS)
            await page.screenshot({
              path: `${process.env.E2E_SHOTS}/${shot.name.replace(':', '-')}-${width}.png`,
            });
          expect(r.hasStage, `no stage: ${where}`).toBe(true);
          expect(errors, `errors: ${where}`).toEqual([]);
          if (shot.evening) expect(r.drawn, `blank game screen: ${where}`).toBe(true);
          expect(r.docScroll, `page scrolls: ${where}`).toBeLessThanOrEqual(1);
          expect(r.mainScroll, `stage overflows: ${where}`).toBeLessThanOrEqual(1);
          expect(r.cut, `content cut below the floor: ${where}`).toBeLessThanOrEqual(2);
          if (shot.name.startsWith('full:'))
            expect(r.side, `cut at the side: ${where}`).toBeLessThanOrEqual(6);
        }
      },
      60_000,
    );
  }
});
