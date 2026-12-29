import { isState, StateOut, type Stamped } from '@/lib/net/delta';
import { MINI_LINK_SILENT_MS, MINI_PING_MS, WEAK_NET } from '@/lib/economy/config';
import { hasRelay, readyRelay, rtcConfig } from '@/lib/net/relay';
import { debugLog } from '@/lib/debug/log';
import type { InputAction } from '../core';

/**
 * Stage 11: the mini games' input link. The free Supabase plan carries about 100
 * messages a second for the whole room, and 8 phones × 20 joystick messages a second
 * is more than that, so the joystick goes over a WebRTC data channel straight to the
 * TV: unordered and without retransmits (a lost joystick message is replaced 50 ms
 * later anyway). The first line of a phone is opened through its private channel (one offer,
 * one answer, and a second message only for addresses that were found late), with public STUN,
 * and a relay (TURN, `lib/net/relay.ts`) for networks that allow no direct way. Every other link is opened over that line. A phone that cannot open the line
 * does not get into the room: nothing of a game ever goes through the server.
 *
 * Messages on the link are short JSON arrays:
 *   phone → TV  [seq, x, y, b, ax, ay, f, u]   the joystick (x, y, ax, ay ×100)
 *   TV → phone  ["p", t, rtt]                     ping (TV clock), and the last round trip
 *   phone → TV  ["q", t]                          pong
 *   phone → TV  ["d", turn, key, n, ops]          a bundle of the drawing (stage 18), on a
 *                                                reliable, ordered channel of its own
 *   phone → TV  ["a", message]                    a tap, on the line every phone keeps open
 *                                                all evening (`use: 'talk'`, reliable)
 *   phone → TV  ["A", [message...]]               every tap still without an answer, oldest
 *                                                first, on the line's quick channel
 *   TV → phone  ["k", n, ok, code]                the answer to it
 *   TV → phone  ["s", message]                    a state (EVENING_STATE, WALLET_STATE...)
 *   phone → TV  ["r", op, ...]                    the manager's remote (lib/protocol/remote.ts),
 *                                                on a connection of its own
 *
 * The evening's line has two channels on one connection. "draw" is reliable and in order, and
 * so one lost packet holds back everything behind it for up to half a second. "quick" is
 * neither: what must be fast goes on both, and whichever copy comes first counts.
 *
 * A link can die without closing (the phone changed networks, the TV was refreshed):
 * the channel still says "open" and swallows every message. So the TV pings all the
 * time, and a phone that hears nothing for `MINI_LINK_SILENT_MS` treats the link as
 * dead (`alive()`) and opens a new one. Several tries may be on their way together, on both
 * sides; the old link stays until one of them is open, so a short hiccup costs nothing.
 */

/** Waiting for this side's addresses before sending the description, at most. */
const GATHER_MS = 1200;
/** Once the address on the internet is known, a moment more for the others (IPv6). */
const GATHER_MORE_MS = 250;
/** With a relay, a little longer: its address then leaves in the same message. */
const GATHER_RELAY_MS = 600;
/** Addresses found after that leave together. */
const LATE_MS = 250;
/** A try that is not open by then is given up. Newer ones run beside it meanwhile. */
export const LINK_OPEN_TIMEOUT_MS = 20_000;
/** Tries that may be on their way together. */
export const LINK_TRIES = 3;
/** More addresses than any device has. */
const MAX_LATE = 30;

export const rtcSupported = (): boolean =>
  typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function';

/**
 * Waits for this side's addresses. The ones a slow network finds only later go to `onLate`
 * (`stop` ends that). Call it before `setLocalDescription`.
 */
export function gather(
  pc: RTCPeerConnection,
  onLate: (more: RTCIceCandidateInit[]) => void,
): { ready: Promise<void>; stop: () => void } {
  let sent = false;
  let late: RTCIceCandidateInit[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let soon: ReturnType<typeof setTimeout> | null = null;
  let done: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    done = () => {
      sent = true;
      clearTimeout(limit);
      if (soon) clearTimeout(soon);
      resolve();
    };
  });
  const limit = setTimeout(() => done(), GATHER_MS);
  const flush = () => {
    timer = null;
    const more = late;
    late = [];
    if (more.length) onLate(more);
  };
  pc.onicecandidate = (e) => {
    if (!e.candidate) {
      if (!sent) done();
      return;
    }
    if (!e.candidate.candidate) return;
    if (sent) {
      late.push(e.candidate.toJSON());
      timer ??= setTimeout(flush, LATE_MS);
    } else if (/ typ srflx /.test(e.candidate.candidate)) {
      soon ??= setTimeout(done, hasRelay() ? GATHER_RELAY_MS : GATHER_MORE_MS);
    }
  };
  pc.onicegatheringstatechange = () => {
    if (pc.iceGatheringState === 'complete' && !sent) done();
  };
  return {
    ready,
    stop: () => {
      pc.onicecandidate = null;
      if (timer) clearTimeout(timer);
      done();
    },
  };
}

/** The other side's description, and the addresses that came after it (or before it). */
class Remote {
  private early: RTCIceCandidateInit[] = [];
  private known = false;
  constructor(private pc: RTCPeerConnection) {}
  async describe(d: RTCSessionDescriptionInit) {
    await this.pc.setRemoteDescription(d);
    this.known = true;
    this.more(this.early.splice(0));
  }
  more(list: readonly RTCIceCandidateInit[]) {
    for (const c of list.slice(0, MAX_LATE))
      if (this.known) this.pc.addIceCandidate(c).catch(() => undefined);
      else this.early.push(c);
  }
}

/** The joystick as the short array sent on the link. */
export function packInput(a: Omit<InputAction, 'type'>): string {
  const q = (v: number | undefined) => Math.round((v ?? 0) * 100);
  return JSON.stringify([a.seq, q(a.x), q(a.y), a.b ?? 0, q(a.ax), q(a.ay), a.f ?? 0, a.u ?? 0]);
}

export function unpackInput(raw: unknown): InputAction | null {
  if (!Array.isArray(raw) || raw.length < 4 || typeof raw[0] !== 'number') return null;
  const n = (i: number) => (typeof raw[i] === 'number' ? (raw[i] as number) : 0);
  return {
    type: 'input',
    seq: n(0),
    x: n(1) / 100,
    y: n(2) / 100,
    b: n(3),
    ax: n(4) / 100,
    ay: n(5) / 100,
    f: n(6),
    u: n(7),
  };
}

/** For `?debug=1`: is this line direct, or through the relay? */
async function logRoad(pc: RTCPeerConnection) {
  try {
    const all = new Map<string, Record<string, unknown>>();
    (await pc.getStats()).forEach((r) => all.set(r.id, r));
    const pair = [...all.values()].find((r) => r.type === 'candidate-pair' && r.nominated);
    const side = (id: unknown) => all.get(String(id))?.candidateType ?? '?';
    if (pair) debugLog(`line ${side(pair.localCandidateId)} - ${side(pair.remoteCandidateId)}`);
  } catch {
    // Only for looking.
  }
}

function sendOn(dc: RTCDataChannel | null, data: string): boolean {
  if (dc?.readyState !== 'open') return false;
  try {
    dc.send(data);
    return true;
  } catch {
    return false;
  }
}

/** A long message is many packets, and one lost packet loses it: not worth a second copy. */
const QUICK_MAX_CHARS = 14_000;

/** How good the way from the TV is, by its pings: one every `MINI_PING_MS`, stamped. */
export class LinkMeter {
  private since = 0;
  private rtt = 0;
  private heard: Array<{ t: number; at: number }> = [];

  /** A ping, by `t` on the TV's clock (a copy of one already heard says nothing new). */
  hear(t: number, at: number, rtt?: number) {
    if (!this.since) this.since = at;
    if (rtt !== undefined) this.rtt = rtt;
    if (this.heard.some((h) => h.t === t)) return;
    this.heard.push({ t, at });
    this.heard = this.heard.filter((h) => at - h.at < WEAK_NET.windowMs * 2);
  }

  weak(now: number): boolean {
    // A line that has just opened is not judged yet.
    if (!this.since || now - this.since < WEAK_NET.windowMs / 2) return false;
    const last = this.heard[this.heard.length - 1];
    if (!last || now - last.at > WEAK_NET.gapMs) return true;
    if (this.rtt > WEAK_NET.rttMs) return true;
    const span = Math.min(WEAK_NET.windowMs, now - this.since);
    const lately = this.heard.filter((h) => now - h.at < span);
    // The quickest one on record is the clock difference; what came much later was stuck.
    const quick = Math.min(...this.heard.map((h) => h.at - h.t));
    const good = lately.filter((h) => h.at - h.t - quick < WEAK_NET.lateMs).length;
    return good < Math.floor(span / MINI_PING_MS) * (1 - WEAK_NET.lostShare) - 1;
  }
}

// --- Phone side ---------------------------------------------------------------------------

export type LinkStatus = 'connecting' | 'open' | 'failed' | 'closed';

export interface PhoneLink {
  linkId: string;
  send(data: string): boolean;
  /** On the quick channel (`quick`): it may be lost, but never waits for a lost one. */
  sendQuick(data: string): boolean;
  /** Open, and the TV was heard on it a moment ago. */
  alive(): boolean;
  /** Open, but the wifi is poor. */
  weak(): boolean;
  /** The TV's answer arrived. */
  accept(sdp: string): Promise<void>;
  /** Gone for good (not only quiet for a moment). */
  dead(): boolean;
  /** Addresses of the TV that were found after its answer had left. */
  more(list: readonly RTCIceCandidateInit[]): void;
  close(): void;
}

/** The offer (or the answer), or, with an empty `sdp`, addresses that were found later. */
export type SendDescription = (linkId: string, sdp: string, more?: RTCIceCandidateInit[]) => void;

export async function openPhoneLink(opts: {
  sendOffer: SendDescription;
  onStatus: (s: LinkStatus) => void;
  /**
   * A hint from the TV on the link: soccer `['b', 1]`, the ball is mine; the roof and
   * brawl `['h', 1]`, I hit somebody, `['h', 2]`, somebody hit me; the race `['c', n]`,
   * boosts in store.
   */
  onHint?: (m: unknown[]) => void;
  /** Stage 18, the drawing: every message arrives, in order. */
  reliable?: boolean;
  /** The evening's line: a second channel that never waits for a lost packet. */
  quick?: boolean;
}): Promise<PhoneLink | null> {
  if (!rtcSupported()) {
    opts.onStatus('failed');
    return null;
  }
  const linkId = Math.random().toString(36).slice(2, 10);
  await readyRelay();
  let pc: RTCPeerConnection;
  try {
    pc = new RTCPeerConnection(rtcConfig());
  } catch {
    opts.onStatus('failed');
    return null;
  }
  const remote = new Remote(pc);
  const mine = gather(pc, (more) => {
    if (status === 'connecting') opts.sendOffer(linkId, '', more);
  });
  const dc = opts.reliable
    ? pc.createDataChannel('draw', { ordered: true })
    : pc.createDataChannel('input', { ordered: false, maxRetransmits: 0 });
  const quick = opts.quick
    ? pc.createDataChannel('quick', { ordered: false, maxRetransmits: 0 })
    : null;
  let status: LinkStatus = 'connecting';
  let heardAt = 0;
  const meter = new LinkMeter();
  const set = (s: LinkStatus) => {
    if (status === s || status === 'closed') return;
    status = s;
    opts.onStatus(s);
  };
  const giveUp = setTimeout(() => {
    if (status === 'connecting') {
      set('failed');
      mine.stop();
      pc.close();
    }
  }, LINK_OPEN_TIMEOUT_MS);
  dc.onopen = () => {
    clearTimeout(giveUp);
    heardAt = Date.now();
    set('open');
    if (opts.quick) void logRoad(pc);
  };
  dc.onclose = () => set('failed');
  const hearOn = (from: RTCDataChannel) => (e: MessageEvent) => {
    heardAt = Date.now();
    try {
      const m = JSON.parse(String(e.data));
      if (Array.isArray(m) && m[0] === 'p') meter.hear(Number(m[1]), heardAt, m[2]);
      if (Array.isArray(m) && m[0] === 'p' && from.readyState === 'open')
        from.send(JSON.stringify(['q', m[1]]));
      else if (Array.isArray(m) && m[0] !== 'p') opts.onHint?.(m);
    } catch {
      // Not ours.
    }
  };
  dc.onmessage = hearOn(dc);
  if (quick) quick.onmessage = hearOn(quick);
  pc.onconnectionstatechange = () => {
    // "disconnected" may come back by itself; `alive()` covers the time in between.
    if (pc.connectionState === 'failed') set('failed');
  };
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await mine.ready;
    opts.sendOffer(linkId, pc.localDescription?.sdp ?? '');
  } catch {
    clearTimeout(giveUp);
    mine.stop();
    set('failed');
    pc.close();
    return null;
  }
  return {
    linkId,
    send: (data) => sendOn(dc, data),
    sendQuick: (data) => sendOn(quick, data),
    alive: () => dc.readyState === 'open' && Date.now() - heardAt < MINI_LINK_SILENT_MS,
    weak: () => meter.weak(Date.now()),
    async accept(sdp) {
      try {
        await remote.describe({ type: 'answer', sdp });
      } catch {
        // The same answer twice, or one that came too late.
        if (pc.signalingState !== 'stable') set('failed');
      }
    },
    dead: () => dc.readyState !== 'open',
    more: (list) => remote.more(list),
    close() {
      clearTimeout(giveUp);
      mine.stop();
      status = 'closed';
      try {
        dc.close();
        pc.close();
      } catch {
        // Already closed.
      }
    },
  };
}

// --- TV side -------------------------------------------------------------------------------

export interface HostLinkInfo {
  /** Round trip on the link, ms (null until measured). */
  rttMs: number | null;
  /** Host time of the last input from this phone. */
  lastInputAt: number;
  /** Inputs in the last second. */
  rate: number;
}

interface HostLink {
  linkId: string;
  pc: RTCPeerConnection;
  remote: Remote;
  stop: () => void;
  dc: RTCDataChannel | null;
  quick: RTCDataChannel | null;
  heardAt: number;
  rtt: number;
  /** What the phone at its end has of the TV's states. */
  states: StateOut;
}

/**
 * The TV's links, one per player, and the tries that are still opening. Inputs from a link
 * go to `onInput`.
 */
export class HostLinks {
  private links = new Map<string, HostLink>();
  private tries = new Map<string, HostLink[]>();
  readonly info = new Map<string, HostLinkInfo>();
  private counts = new Map<string, number[]>();
  private pinger: ReturnType<typeof setInterval> | null = null;

  constructor(
    private onInput: (playerId: string, a: InputAction) => void,
    /** The drawing's bundles and the remote's ops. */
    private onOther?: (playerId: string, m: unknown[]) => void,
    /** A new link of this player is open (from now on it is the one). */
    private onOpen?: (playerId: string) => void,
  ) {}

  private note(playerId: string) {
    const now = Date.now();
    const times = (this.counts.get(playerId) ?? []).filter((t) => now - t < 1000);
    times.push(now);
    this.counts.set(playerId, times);
    const prev = this.info.get(playerId);
    this.info.set(playerId, {
      rttMs: prev?.rttMs ?? null,
      lastInputAt: now,
      rate: times.length,
    });
  }

  /** Open, and the phone was heard on it a moment ago. */
  alive(playerId: string): boolean {
    const l = this.links.get(playerId);
    return l?.dc?.readyState === 'open' && Date.now() - l.heardAt < MINI_LINK_SILENT_MS;
  }

  /** A small hint to one phone on its link (lost when the link is down: never vital). */
  sendTo(playerId: string, data: unknown[]): boolean {
    return sendOn(this.links.get(playerId)?.dc ?? null, JSON.stringify(data));
  }

  /** Surely and fast: on the reliable channel, and a copy on the quick one. */
  sendBoth(playerId: string, data: unknown[] | string): boolean {
    const l = this.links.get(playerId);
    if (!l) return false;
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    if (l.quick && text.length <= QUICK_MAX_CHARS && l.quick.bufferedAmount < 64_000)
      sendOn(l.quick, text);
    return sendOn(l.dc, text);
  }

  /** A state: whole the first time on this line, and then only what changed in it. */
  sendState(playerId: string, msg: Stamped): boolean {
    const l = this.links.get(playerId);
    if (!l || !isState(msg)) return false;
    const { text, sent } = l.states.pack(msg);
    if (!this.sendBoth(playerId, text)) return false;
    sent();
    return true;
  }

  /** The phone missed something: its next states are whole. */
  forgetStates(playerId: string) {
    this.links.get(playerId)?.states.forget();
  }

  private find(playerId: string, linkId: string): HostLink | undefined {
    const now = this.links.get(playerId);
    if (now?.linkId === linkId) return now;
    return this.tries.get(playerId)?.find((l) => l.linkId === linkId);
  }

  private close(l: HostLink) {
    l.stop();
    try {
      l.dc?.close();
      l.pc.close();
    } catch {
      // Already closed.
    }
  }

  /** One of the tries is open: it takes the place of the old link and of the other tries. */
  private promote(playerId: string, link: HostLink) {
    if (this.links.get(playerId) === link) return;
    const tries = this.tries.get(playerId) ?? [];
    if (!tries.includes(link)) return;
    const old = this.links.get(playerId);
    this.links.set(playerId, link);
    this.tries.delete(playerId);
    if (old) this.close(old);
    for (const l of tries) if (l !== link) this.close(l);
    link.heardAt = Date.now();
    this.onOpen?.(playerId);
  }

  /** Addresses of the phone that were found after its offer had left. */
  more(playerId: string, linkId: string, list: readonly RTCIceCandidateInit[]) {
    this.find(playerId, linkId)?.remote.more(list);
  }

  /** A phone's offer: answers it with `reply`. */
  async accept(
    playerId: string,
    linkId: string,
    sdp: string,
    reply: SendDescription,
  ): Promise<void> {
    // The same offer twice is answered once.
    if (typeof RTCPeerConnection !== 'function' || this.find(playerId, linkId)) return;
    const pc = new RTCPeerConnection(rtcConfig());
    const mine = gather(pc, (more) => {
      if (this.tries.get(playerId)?.includes(link)) reply(linkId, '', more);
    });
    const link: HostLink = {
      linkId,
      pc,
      remote: new Remote(pc),
      stop: mine.stop,
      dc: null,
      quick: null,
      heardAt: 0,
      rtt: 0,
      states: new StateOut(),
    };
    const tries = [...(this.tries.get(playerId) ?? []), link];
    while (tries.length > LINK_TRIES) this.close(tries.shift()!);
    this.tries.set(playerId, tries);
    const forget = () => {
      const left = (this.tries.get(playerId) ?? []).filter((l) => l !== link);
      if (left.length) this.tries.set(playerId, left);
      else this.tries.delete(playerId);
      this.close(link);
    };
    setTimeout(() => {
      if (this.tries.get(playerId)?.includes(link)) forget();
    }, LINK_OPEN_TIMEOUT_MS);
    pc.ondatachannel = (e) => {
      const dc = e.channel;
      if (dc.label === 'quick') link.quick = dc;
      else {
        link.dc = dc;
        if (dc.readyState === 'open') this.promote(playerId, link);
        else dc.onopen = () => this.promote(playerId, link);
      }
      dc.onmessage = (m) => {
        let raw: unknown;
        try {
          raw = JSON.parse(String(m.data));
        } catch {
          return;
        }
        link.heardAt = Date.now();
        if (Array.isArray(raw) && raw[0] === 'q') {
          const rtt = Date.now() - Number(raw[1]);
          if (rtt >= 0 && rtt < 5000) link.rtt = link.rtt ? link.rtt * 0.8 + rtt * 0.2 : rtt;
          const prev = this.info.get(playerId);
          if (prev && rtt >= 0 && rtt < 5000)
            this.info.set(playerId, {
              ...prev,
              rttMs: prev.rttMs === null ? rtt : Math.round(prev.rttMs * 0.7 + rtt * 0.3),
            });
          return;
        }
        if (Array.isArray(raw) && (raw[0] === 'd' || raw[0] === 'r' || raw[0] === 'a')) {
          this.onOther?.(playerId, raw);
          return;
        }
        if (Array.isArray(raw) && raw[0] === 'A') {
          if (Array.isArray(raw[1])) for (const m of raw[1]) this.onOther?.(playerId, ['a', m]);
          return;
        }
        const a = unpackInput(raw);
        if (!a) return;
        this.note(playerId);
        this.onInput(playerId, a);
      };
    };
    try {
      await link.remote.describe({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await mine.ready;
      this.ensurePinger();
      if (pc.localDescription) reply(linkId, pc.localDescription.sdp);
    } catch {
      forget();
    }
  }

  private ensurePinger() {
    if (this.pinger) return;
    this.pinger = setInterval(() => {
      const now = Date.now();
      for (const l of this.links.values())
        for (const dc of [l.dc, l.quick]) sendOn(dc, JSON.stringify(['p', now, Math.round(l.rtt)]));
    }, MINI_PING_MS);
  }

  drop(playerId: string) {
    const all = [this.links.get(playerId), ...(this.tries.get(playerId) ?? [])];
    this.links.delete(playerId);
    this.tries.delete(playerId);
    for (const l of all) if (l) this.close(l);
  }

  closeAll() {
    for (const id of [...this.links.keys(), ...this.tries.keys()]) this.drop(id);
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
  }
}
