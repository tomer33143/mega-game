/**
 * Stage 20, the simulator of full evenings: the real flow (cards, powers, duels, the king
 * duel, the wheel, halftime) with games that are only their result, so thousands of
 * evenings take seconds. Used by the tests and by the tuning report. Not in the app.
 */
import { checkBalance } from '@/lib/economy';
import { getGameModule } from '@/lib/games/registry';
import { Rng, shuffle } from '@/lib/random';
import {
  AnyGameState,
  canAudienceBet,
  createEvening,
  EveningState,
  finishWithOutcome,
  hostAdvance,
  hostStartGame,
  placeAudienceBet,
  readyNext,
  setBuyIn,
  spinWheel,
  tick,
  voteGame,
  withGame,
} from './evening';
import {
  awakeIn,
  canAgain,
  canJoker,
  FullAction,
  fullAction,
  startFullEvening,
  vetoOpen,
} from './full';
import { GAME_CATALOG } from './games';
import { minutesOf } from './plan';
import { refresh, seeded } from './simulate';
import { isCapped } from './tableWallet';

export interface FullSimOptions {
  players: number;
  minutes: number;
  seed: number;
  /** How much better the best player is than the worst (0 = all the same). */
  skill?: number;
  /** How often a player misses a vote, and how often a phone falls asleep in a duel. */
  sleepy?: number;
  /** The TV is refreshed (the state goes through JSON) after every step. */
  refresh?: boolean;
  onStep?: (s: EveningState, before: EveningState) => void;
}

export interface FullSimResult {
  final: EveningState;
  steps: number;
  /** Real minutes from the first card to the summary. */
  minutes: number;
  /** Rounds in which each thing happened. */
  seen: Record<string, number>;
}

const T0 = 1_700_000_000_000;

export function simulateFull(o: FullSimOptions): FullSimResult {
  const rng = seeded(o.seed);
  const ids = Array.from({ length: o.players }, (_, i) => `p${i + 1}`);
  const skill = Object.fromEntries(
    ids.map((id, i) => [id, 1 + ((o.skill ?? 0) * i) / Math.max(1, ids.length - 1)]),
  );
  const seen: Record<string, number> = {};
  const note = (k: string) => (seen[k] = (seen[k] ?? 0) + 1);
  const gone = new Set<string>();
  const online = (id: string) => !gone.has(id);
  let now = T0;
  let steps = 0;
  let s = startFullEvening(
    createEvening(),
    ids,
    now,
    rng,
    { minutes: o.minutes, bots: false },
    {
      waitForPlayers: true,
      rulesGate: true,
    },
  );
  const set = (next: EveningState) => {
    const before = s;
    s = o.refresh ? refresh(next) : next;
    const b = checkBalance(s.economy);
    if (!b.ok) throw new Error(`unbalanced in ${s.phase}: ${b.expected} vs ${b.actual}`);
    o.onStep?.(s, before);
  };
  const act = (id: string, a: FullAction) => set(fullAction(s, id, a, now, rng, online));
  const any = <T>(list: ReadonlyArray<T>): T => list[Math.floor(rng() * list.length)];
  const clock = () => {
    if (s.phaseEndsAt !== null) now = Math.max(now, s.phaseEndsAt);
    const next = tick(s, now, { rng, isConnected: online });
    if (next === s) throw new Error(`stuck in ${s.phase} ${s.full?.duel?.step ?? ''}`);
    set(next);
  };

  for (; steps < 5000 && s.phase !== 'finished'; steps++) {
    const full = s.full!;
    const awake = s.playerIds.filter(awakeIn(s, online));
    if (s.phase === 'choosing') {
      const c = s.choice!;
      if (full.redeal) clock();
      else if (c.picked) {
        if (!c.rules) clock();
        else {
          for (const id of awake) if (canJoker(s, id) && rng() < 0.12) act(id, { type: 'joker' });
          if (s.choice!.jokers?.length) note('joker');
          now += 45_000;
          if (c.mystery === c.picked) note('mystery');
          set(hostStartGame(s, now, rng, online));
        }
      } else if (c.picker) {
        note(c.picker.why);
        if (online(c.picker.id)) act(c.picker.id, { type: 'pick', game: any(c.options) });
        else set(hostAdvance(s, now, rng, online));
      } else if (vetoOpen(s)) {
        note('veto');
        act(c.power!.id, { type: 'veto', game: any(c.options) });
      } else {
        note(c.power?.kind === 'double' ? 'double' : 'vote');
        for (const id of full.asleep) if (rng() < 0.7) act(id, { type: 'here' });
        now += 15_000;
        const voters = shuffle(s.playerIds, rng);
        const late = voters.filter((_, i) => i >= 2 && rng() < (o.sleepy ?? 0));
        for (const id of voters) {
          if (late.includes(id) || s.full!.asleep.includes(id) || s.choice?.picked) continue;
          set(voteGame(s, id, any(s.choice!.options), now, rng, online));
        }
        if (s.phase === 'choosing' && !s.choice!.picked) {
          // The others woke up too late, or too few voted: the host goes on.
          const next = hostAdvance(s, now, rng, online);
          if (next === s) for (const id of s.full!.asleep) act(id, { type: 'here' });
          else set(next);
        }
      }
    } else if (s.phase === 'buyin') {
      const id = s.table!.seated.find((x) => online(x) && !(x in s.table!.confirmed));
      if (id) set(setBuyIn(s, id, s.table!.max[id], true, now, rng, online));
      else clock();
    } else if (s.phase === 'playing') {
      if (full.duel && rng() < (o.sleepy ?? 0) / 4) {
        // A phone dies in the middle of a duel.
        gone.add(any([full.duel.a, full.duel.b!]));
        set(tick(s, now, { rng, isConnected: online }));
        now += 16_000;
        set(tick(s, now, { rng, isConnected: online }));
        gone.clear();
        note('cancelled');
        continue;
      }
      fakeGame();
    } else if (s.phase === 'results' || s.phase === 'halftime') {
      now += 15_000;
      if (canAgain(s, now) && rng() < 0.05)
        for (const id of awake) if (canAgain(s, now)) act(id, { type: 'again' });
      if (s.full!.again.game) note('again');
      if (s.phase === 'halftime') note('halftime');
      const phase = s.phase;
      for (const id of awake)
        if (s.phase === phase && !(s.ready?.ids ?? []).includes(id))
          set(readyNext(s, id, now, rng, online));
      if (s.phase === phase && awake.length === 0) set(hostAdvance(s, now, rng, online));
    } else if (s.phase === 'wheel') {
      const cur = s.wheel.current;
      if (cur?.status === 'waiting') set(spinWheel(s, cur.playerId, now, rng, 0.8));
      else clock();
    } else if (s.phase === 'duel') {
      const d = full.duel!;
      if (d.step === 'opponent') act(d.a, { type: 'opponent', id: any(d.candidates) });
      else if (d.step === 'game')
        act(d.picker!, {
          type: 'duel_game',
          game: any(d.options.filter((g) => !d.games.includes(g))),
        });
      else {
        if (d.step === 'intro') note(d.kind);
        for (const id of s.playerIds)
          if (canAudienceBet(s, id, now) && rng() < 0.6)
            set(placeAudienceBet(s, id, any([d.a, d.b!]), 10, now));
        clock();
      }
    }
  }
  if (s.phase !== 'finished') throw new Error(`did not finish: ${s.phase}`);
  return { final: s, steps, minutes: (now - T0) / 60_000, seen };

  /** The running game in one step: a result by skill and luck, with the chips it moves. */
  function fakeGame() {
    const id = s.currentGame!;
    const inGame = s.gamePlayers ?? s.playerIds;
    const luck = (p: string) => Math.round(1000 * skill[p] * (0.35 + rng()));
    now += minutesOf(id, s.full!.duel ? {} : s.lengths) * 60_000 * (0.8 + 0.4 * rng());
    if (GAME_CATALOG[id].kind === 'house') {
      for (let round = 0; round < 5; round++) {
        for (const p of inGame) {
          const table = s.tables?.[p];
          if (!table || isCapped(table)) continue;
          const bet = Math.min(table.left, Math.max(10, Math.round(table.start * 0.4)));
          if (bet < 10) continue;
          const won = rng() < 0.48 ? bet * 2 : 0;
          const step = (op: 'bet' | 'settle', amount: number) =>
            set(
              withGame(
                s,
                {
                  ...s.game!,
                  effects: [{ op, round: `r${round}`, playerId: p, amount }],
                } as unknown as AnyGameState,
                now,
              ),
            );
          step('bet', bet);
          step('settle', won);
        }
      }
      set(finishWithOutcome(s, { kind: 'house' }, now));
      return;
    }
    if (GAME_CATALOG[id].kind === 'pure') {
      const stacks = { ...s.table!.buyIns };
      const seats = Object.keys(stacks);
      for (let i = 0; i < 6; i++) {
        const [a, b] = shuffle(seats, rng);
        const chips = Math.round(Math.min(stacks[a], stacks[b]) * rng());
        const winner = luck(a) >= luck(b) ? a : b;
        stacks[winner] += chips;
        stacks[winner === a ? b : a] -= chips;
      }
      set(finishWithOutcome(s, { kind: 'pure', stacks }, now));
      return;
    }
    const scores = Object.fromEntries(inGame.map((p) => [p, luck(p)]));
    set(
      finishWithOutcome(
        s,
        { kind: 'prize', scores, floorShare: getGameModule(id) ? undefined : 0 },
        now,
      ),
    );
  }
}
