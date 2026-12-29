import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CLOUDFLARE = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
  {
    urls: [
      'turn:turn.cloudflare.com:3478?transport=udp',
      'turn:turn.cloudflare.com:53?transport=udp',
      'turn:turn.cloudflare.com:3478?transport=tcp',
      'turns:turn.cloudflare.com:5349?transport=tcp',
      'turns:turn.cloudflare.com:443?transport=tcp',
    ],
    username: 'u',
    credential: 'c',
  },
];

describe('the relay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal('window', { location: { hostname: 'game.example' } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const answer = (body: unknown) => vi.fn(async () => ({ ok: true, json: async () => body }));

  it('keeps the quick way and the one that looks like a secure site', async () => {
    const { pickRelay } = await import('./relay');
    expect(pickRelay(CLOUDFLARE)).toEqual([
      {
        urls: [
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turns:turn.cloudflare.com:443?transport=tcp',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(pickRelay(null)).toEqual([]);
    expect(pickRelay([null, {}, { urls: 'turn:x' }])).toEqual([]);
  });

  it('is asked for once, and joins the direct ways', async () => {
    const get = answer({ iceServers: CLOUDFLARE, ttl: 86400 });
    vi.stubGlobal('fetch', get);
    const { readyRelay, rtcConfig, hasRelay } = await import('./relay');
    expect(rtcConfig().iceServers).toHaveLength(2);
    await Promise.all([readyRelay(), readyRelay()]);
    await readyRelay();
    expect(get).toHaveBeenCalledTimes(1);
    expect(hasRelay()).toBe(true);
    expect(rtcConfig().iceServers).toHaveLength(3);
    vi.setSystemTime(Date.now() + 7 * 3600_000);
    await readyRelay();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('never holds a phone back when there is none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    const { readyRelay, rtcConfig } = await import('./relay');
    let done = false;
    void readyRelay().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(2600);
    expect(done).toBe(true);
    expect(rtcConfig().iceServers).toHaveLength(2);
  });

  it('is not looked for on a computer in development', async () => {
    const get = answer({});
    vi.stubGlobal('fetch', get);
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });
    await (await import('./relay')).readyRelay();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('/api/ice', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.TURN_KEY_ID;
    delete process.env.TURN_KEY_API_TOKEN;
  });
  const call = async (headers: Record<string, string> = {}) => {
    const { default: handler } = await import('../../api/ice.mjs');
    let text = '';
    const res = { statusCode: 0, setHeader: () => undefined, end: (s: string) => (text = s) };
    await handler({ headers } as never, res as never);
    return { status: res.statusCode, body: JSON.parse(text), text };
  };

  it('says there is no key, and refuses other sites', async () => {
    expect(await call()).toMatchObject({ status: 200, body: { iceServers: [] } });
    expect((await call({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  });

  it('gives the pass and never the key', async () => {
    process.env.TURN_KEY_ID = 'id';
    process.env.TURN_KEY_API_TOKEN = 'very-secret';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ iceServers: CLOUDFLARE }) })),
    );
    const r = await call({ 'sec-fetch-site': 'same-origin' });
    expect(r.body.iceServers).toHaveLength(2);
    expect(r.text).not.toContain('very-secret');
  });
});
