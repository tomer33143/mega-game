import { MINI_LINK_SILENT_MS, MINI_PING_MS, WEAK_NET } from '@/lib/economy/config';
import type { InputAction } from '../core';

/**
 * Stage 11: the mini games' input link. The free Supabase plan carries about 100
 * messages a second for the whole room, and 8 phones × 20 joystick messages a second
 * is more than that, so the joystick goes over a WebRTC data channel straight to the
 * TV: unordered and without retransmits (a lost joystick message is replaced 50 ms
 * later anyway). The room channel carries only the handshake (one offer, one answer:
 * ICE gathering is awaited, no trickle), with public STUN and no TURN. A phone that
 * cannot open the link (strict NAT, an old browser) falls back to the room channel
 * at 8 Hz, and the TV marks it "slow connection".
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
 * dead (`alive()`): the joystick goes over the room channel and a new link is opened.
 */

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
};

/** Waiting for ICE candidates before sending the description, at most. */
const GATHER_MS = 1200;
/** A link that is not open by then is given up (the room channel takes over). */
export const LINK_OPEN_TIMEOUT_MS = 9000;

export const rtcSupported = (): boolean =>
  typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function';

function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(t);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const t = setTimeout(done, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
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
  close(): void;
}

export async function openPhoneLink(opts: {
  sendOffer: (linkId: string, sdp: string) => void;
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
  const pc = new RTCPeerConnection(RTC_CONFIG);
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
      pc.close();
    }
  }, LINK_OPEN_TIMEOUT_MS);
  dc.onopen = () => {
    clearTimeout(giveUp);
    heardAt = Date.now();
    set('open');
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
    await gathered(pc);
    opts.sendOffer(linkId, pc.localDescription?.sdp ?? '');
  } catch {
    clearTimeout(giveUp);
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
        await pc.setRemoteDescription({ type: 'answer', sdp });
      } catch {
        set('failed');
      }
    },
    close() {
      clearTimeout(giveUp);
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
  mode: 'rtc' | 'room';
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
  dc: RTCDataChannel | null;
  quick: RTCDataChannel | null;
  heardAt: number;
  rtt: number;
}

/**
 * The TV's links, one per player. Inputs from a link go to `onInput`; the room
 * channel's inputs are counted here too (`noteRoomInput`), so the TV knows who is
 * on the slow path.
 */
export class HostLinks {
  private links = new Map<string, HostLink>();
  readonly info = new Map<string, HostLinkInfo>();
  private counts = new Map<string, number[]>();
  private rtcAt = new Map<string, number>();
  private pinger: ReturnType<typeof setInterval> | null = null;

  constructor(
    private onInput: (playerId: string, a: InputAction) => void,
    /** The drawing's bundles and the remote's ops. */
    private onOther?: (playerId: string, m: unknown[]) => void,
  ) {}

  private note(playerId: string, mode: 'rtc' | 'room') {
    const now = Date.now();
    const times = (this.counts.get(playerId) ?? []).filter((t) => now - t < 1000);
    times.push(now);
    this.counts.set(playerId, times);
    const prev = this.info.get(playerId);
    if (mode === 'rtc') this.rtcAt.set(playerId, now);
    // A link that still says "open" but brings nothing is not a link.
    const fresh = now - (this.rtcAt.get(playerId) ?? 0) < MINI_LINK_SILENT_MS;
    this.info.set(playerId, {
      mode: fresh ? 'rtc' : mode,
      rttMs: prev?.rttMs ?? null,
      lastInputAt: now,
      rate: times.length,
    });
  }

  noteRoomInput(playerId: string) {
    this.note(playerId, 'room');
  }

  isOpen(playerId: string): boolean {
    return this.links.get(playerId)?.dc?.readyState === 'open';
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

  /** A phone's offer: answer it (the caller sends the answer on the private channel). */
  async accept(playerId: string, linkId: string, sdp: string): Promise<string | null> {
    if (typeof RTCPeerConnection !== 'function') return null;
    this.drop(playerId);
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const link: HostLink = { linkId, pc, dc: null, quick: null, heardAt: 0, rtt: 0 };
    this.links.set(playerId, link);
    pc.ondatachannel = (e) => {
      const dc = e.channel;
      if (dc.label === 'quick') link.quick = dc;
      else link.dc = dc;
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
        this.note(playerId, 'rtc');
        this.onInput(playerId, a);
      };
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      this.ensurePinger();
      return pc.localDescription?.sdp ?? null;
    } catch {
      this.drop(playerId);
      return null;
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
    const l = this.links.get(playerId);
    if (!l) return;
    this.links.delete(playerId);
    try {
      l.dc?.close();
      l.pc.close();
    } catch {
      // Already closed.
    }
  }

  closeAll() {
    for (const id of [...this.links.keys()]) this.drop(id);
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
  }
}
