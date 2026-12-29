/**
 * What changed between two states, as plain data. The TV's state is a few thousand letters and
 * most of it stays the same from one message to the next, so the phones are sent only the rest.
 * (Everything here is JSON: what cannot be written in JSON is not in the state either.)
 */
export type Delta =
  | [0, unknown] // this instead
  | [1, Record<string, Delta>, string[]?] // an object: what changed in it, and what went
  | [2, Record<string, Delta>, number]; // a list: what changed in it, and how long it is now

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** `null`: nothing changed. */
export function diff(from: unknown, to: unknown): Delta | null {
  if (from === to) return null;
  if (!isObj(from) || !isObj(to) || Array.isArray(from) !== Array.isArray(to)) return [0, to];
  const changed: Record<string, Delta> = {};
  let any = false;
  for (const k of Object.keys(to)) {
    const d: Delta | null = has(from, k) ? diff(from[k], to[k]) : [0, to[k]];
    if (!d) continue;
    changed[k] = d;
    any = true;
  }
  if (Array.isArray(to)) {
    const same = !any && to.length === (from as unknown as unknown[]).length;
    return same ? null : [2, changed, to.length];
  }
  const gone = Object.keys(from).filter((k) => !has(to, k));
  if (gone.length) return [1, changed, gone];
  return any ? [1, changed] : null;
}

/** The new state. The old one is left as it was; what did not change is shared with it. */
export function patch(from: unknown, d: Delta | null): unknown {
  if (!d) return from;
  if (d[0] === 0) return d[1];
  if (d[0] === 2) {
    const list = (from as unknown[]).slice(0, d[2]);
    for (const k of Object.keys(d[1])) list[Number(k)] = patch(list[Number(k)], d[1][k]);
    return list;
  }
  const out: Obj = { ...(from as Obj) };
  for (const k of d[2] ?? []) delete out[k];
  for (const k of Object.keys(d[1])) out[k] = patch(out[k], d[1][k]);
  return out;
}

/** A state message: its kind, and the TV's stamp (always growing). */
export interface Stamped {
  type: string;
  at?: number;
}
type Full = Stamped & { at: number };

/** The kinds that are sent again and again with little new in them. */
const STATES = ['EVENING_STATE', 'WALLET_STATE', 'GAME_PRIVATE', 'PLAYER_LIST', 'HOST_STATE'];
export const isState = (m: Stamped): m is Full =>
  STATES.includes(m.type) && typeof m.at === 'number';

/** Each message once, however many phones it goes to. */
const plains = new WeakMap<object, { text: string; plain: Full }>();
const deltas = new WeakMap<Full, WeakMap<Full, string>>();

function plainOf(msg: Full) {
  let p = plains.get(msg);
  if (!p) {
    const text = JSON.stringify(msg);
    // A copy of its own: a mini game's world goes on changing under the old state.
    plains.set(msg, (p = { text, plain: JSON.parse(text) as Full }));
  }
  return p;
}

/** The TV's side of one line: what the phone at its end already has. */
export class StateOut {
  private has = new Map<string, Full>();

  /** The words to send, and what to call once they left. */
  pack(msg: Full): { text: string; sent: () => void } {
    const { text, plain } = plainOf(msg);
    const base = this.has.get(msg.type);
    const sent = () => void this.has.set(msg.type, plain);
    if (!base) return { text: `["s",${text}]`, sent };
    let per = deltas.get(plain);
    if (!per) deltas.set(plain, (per = new WeakMap()));
    let words = per.get(base);
    if (words === undefined) {
      words = JSON.stringify(['S', msg.type, base.at, msg.at, diff(base, plain)]);
      per.set(base, words);
    }
    return { text: words.length < text.length * 0.8 ? words : `["s",${text}]`, sent };
  }

  /** The phone may have missed something: whole states again. */
  forget() {
    this.has.clear();
  }
}

/** The phone's side. */
export class StateIn {
  private have = new Map<string, Full>();

  full(msg: Stamped) {
    if (!isState(msg)) return;
    const was = this.have.get(msg.type);
    // (A much older stamp is another TV's clock.)
    if (was && msg.at <= was.at && was.at - msg.at < 15_000) return;
    this.have.set(msg.type, msg);
  }

  /**
   * The whole message, or null when it does not follow the one we have: a copy of one already
   * heard, or a quick one that overtook the one before it (its sure copy comes in order).
   */
  change(m: unknown[]): Stamped | null {
    const [, type, from, , d] = m as [string, string, number, number, Delta | null];
    const base = this.have.get(type);
    if (!base || base.at !== from) return null;
    const next = patch(base, d) as Full;
    this.have.set(type, next);
    return next;
  }
}
