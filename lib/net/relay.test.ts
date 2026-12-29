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

const METERED = [
  { urls: 'stun:stun.relay.metered.ca:80' },
  ...[':80', ':80?transport=tcp', ':443', 's:443?transport=tcp'].map((u) => ({
    urls: u.startsWith('s')
      ? `turns:standard.relay.metered.ca${u.slice(1)}`
      : `turn:standard.relay.metered.ca${u}`,
    username: 'u',
    credential: 'c',
  })),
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
          'turn:turn.cloudflare.com:3478?transport=tcp',
          'turns:turn.cloudflare.com:443?transport=tcp',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(pickRelay(METERED).flatMap((s) => s.urls)).toEqual([
      'turn:standard.relay.metered.ca:80',
      'turn:standard.relay.metered.ca:80?transport=tcp',
      'turns:standard.relay.metered.ca:443?transport=tcp',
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
    delete process.env.METERED_URL;
    delete process.env.EXPRESSTURN_USERNAME;
    delete process.env.EXPRESSTURN_PASSWORD;
    delete process.env.EXPRESSTURN_SERVER;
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

  it('takes the address of the free relay as it was pasted, and asks nobody else', async () => {
    const url = 'https://my-game.metered.live/api/v1/turn/credentials?apiKey=abc123secret';
    const get = vi.fn(async () => ({ ok: true, json: async () => METERED }));
    vi.stubGlobal('fetch', get);
    process.env.METERED_URL = ` await fetch("${url}"); `;
    const r = await call();
    expect(get).toHaveBeenCalledWith(url);
    expect(r.body.iceServers).toHaveLength(5);
    expect(r.text).not.toContain('abc123secret');
    process.env.METERED_URL = 'https://evil.example/api/v1/turn/credentials?apiKey=abc';
    expect((await call()).body).toMatchObject({ iceServers: [], problem: 'bad-address' });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('sends nearly everything through the big relay, and keeps the small one for port 443', async () => {
    process.env.EXPRESSTURN_USERNAME = ' name ';
    process.env.EXPRESSTURN_PASSWORD = 'word';
    const alone = await call();
    expect(alone.body.iceServers).toEqual([
      {
        urls: ['turn:free.expressturn.com:3478', 'turn:free.expressturn.com:3478?transport=tcp'],
        username: 'name',
        credential: 'word',
      },
    ]);
    const { pickRelay } = await import('./relay');
    expect(pickRelay(alone.body.iceServers)).toEqual(alone.body.iceServers);

    process.env.EXPRESSTURN_SERVER = 'turn:relay1.expressturn.com:3480';
    process.env.METERED_URL = 'https://my-game.metered.live/api/v1/turn/credentials?apiKey=abc';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => METERED })),
    );
    const both = pickRelay((await call()).body.iceServers).flatMap((s) => s.urls);
    expect(both).toEqual([
      'turn:relay1.expressturn.com:3480',
      'turn:relay1.expressturn.com:3480?transport=tcp',
      'turn:standard.relay.metered.ca:80?transport=tcp',
      'turns:standard.relay.metered.ca:443?transport=tcp',
    ]);

    // The small one failing takes nothing away from the big one.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down'))),
    );
    expect((await call()).body.iceServers).toHaveLength(1);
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
