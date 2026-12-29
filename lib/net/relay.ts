import { RELAY_AGAIN_SECONDS, RELAY_RENEW_SHARE, RELAY_WAIT_MS } from '@/lib/economy/config';

/**
 * Where a connection looks for its way. First always directly (STUN tells each side its own
 * address), and only when two networks do not let that happen, through the relay (TURN): the
 * messages stay encrypted between the phone and the TV, and the relay only passes them on.
 * The pass to the relay comes from `/api/ice`, and lasts a day.
 */

/** Two providers: a network that blocks one, or a bad day of one, does not matter. */
const STUN: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let relay: RTCIceServer[] = [];
let goodUntil = 0;
let asking: Promise<void> | null = null;

/**
 * The relay's addresses worth trying: UDP, and the one that looks like any secure site (443),
 * for a network that lets nothing else out. Every other one only makes the search longer.
 */
export function pickRelay(list: unknown): RTCIceServer[] {
  if (!Array.isArray(list)) return [];
  const out: RTCIceServer[] = [];
  for (const s of list as Array<Partial<RTCIceServer> | null>) {
    if (!s?.urls || !s.username || !s.credential) continue;
    const all = [s.urls].flat().filter((u) => typeof u === 'string' && /^turns?:/.test(u));
    const best = all.filter((u) => /:3478\?transport=udp$/.test(u) || /^turns:.*:443\b/.test(u));
    const urls = best.length ? best : all;
    if (urls.length) out.push({ urls, username: s.username, credential: s.credential });
  }
  return out;
}

/** Only on the site itself: on a computer in development there is no `/api`. */
const hasApi = () =>
  typeof window !== 'undefined' &&
  !/^(localhost|127\.|\[?::1|0\.0\.0\.0)/.test(window.location.hostname);

async function ask(): Promise<void> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), RELAY_WAIT_MS * 3);
  let seconds = RELAY_AGAIN_SECONDS;
  try {
    const r = await fetch('/api/ice/', { signal: stop.signal, cache: 'no-store' });
    const body = r.ok ? await r.json() : null;
    const got = pickRelay(body?.iceServers);
    if (got.length) {
      relay = got;
      seconds = Math.max(60, (Number(body.ttl) || 3600) * RELAY_RENEW_SHARE);
    }
  } catch {
    // No answer: direct lines only, and asked again soon.
  }
  clearTimeout(timer);
  goodUntil = Date.now() + seconds * 1000;
  asking = null;
}

/** Asks for the pass if there is none (or it is old). Waits for it only a moment. */
export async function readyRelay(): Promise<void> {
  if (!hasApi() || Date.now() < goodUntil) return;
  asking ??= ask();
  // An old pass is still good for hours: nobody waits for the new one.
  if (relay.length) return;
  await Promise.race([asking, new Promise<void>((ok) => setTimeout(ok, RELAY_WAIT_MS))]);
}

export const hasRelay = () => relay.length > 0;

export const rtcConfig = (): RTCConfiguration => ({ iceServers: [...STUN, ...relay] });
