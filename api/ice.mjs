/**
 * The only thing of the game that runs on a server: hands out a short-lived pass to the relay
 * (TURN), for a phone and a TV whose networks do not let them talk directly.
 * The key itself never leaves this function. Without a key the answer is an empty list, and
 * the game works with direct lines only.
 *
 * Plain JavaScript (.mjs): the project's TypeScript settings make a module Vercel cannot load.
 *
 * Vercel → Settings → Environment Variables. The first two are free and work together:
 *   `EXPRESSTURN_USERNAME`, `EXPRESSTURN_PASSWORD` (and `EXPRESSTURN_SERVER`, if the dashboard
 *                  shows another one): 1,000GB a month, on port 3478 only.
 *   `METERED_URL`: the whole address from the Metered dashboard, 500MB a month, on port 443:
 *                  https://NAME.metered.live/api/v1/turn/credentials?apiKey=KEY
 *   `TURN_KEY_ID` and `TURN_KEY_API_TOKEN`: Cloudflare instead of both (asks for a card).
 */
const TTL_SECONDS = 24 * 3600;

/** The address may be pasted with the code around it. Only Metered's own site is ever asked. */
const METERED = /https:\/\/[a-z0-9-]+\.metered\.live\/api\/v1\/turn\/credentials\?apiKey=[\w-]+/i;

/** ExpressTURN: a fixed name and password from its dashboard. Only its own servers. */
function expressTurn() {
  const username = process.env.EXPRESSTURN_USERNAME?.trim();
  const credential = process.env.EXPRESSTURN_PASSWORD?.trim();
  if (!username || !credential) return [];
  const server = (process.env.EXPRESSTURN_SERVER ?? '').match(
    /([a-z0-9-]+\.expressturn\.com)(:\d+)?/i,
  );
  const at = `${server?.[1] ?? 'free.expressturn.com'}${server?.[2] ?? ':3478'}`;
  return [{ urls: [`turn:${at}`, `turn:${at}?transport=tcp`], username, credential }];
}

const isTcp = (s) => [s?.urls].flat().every((u) => /transport=tcp/.test(String(u)));

async function metered(pasted) {
  const url = pasted.match(METERED)?.[0];
  if (!url) return { list: [], problem: 'bad-address' };
  try {
    const r = await fetch(url);
    if (!r.ok) return { list: [], problem: `relay-${r.status}` };
    const list = await r.json();
    return { list: Array.isArray(list) ? list : [] };
  } catch {
    return { list: [], problem: 'relay-unreachable' };
  }
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
export default async function handler(req, res) {
  const answer = (status, iceServers, problem) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ iceServers, ttl: TTL_SECONDS, problem }));
  };
  // Not for other sites: the free gigabytes are the game's.
  const from = req.headers['sec-fetch-site'];
  if (from && from !== 'same-origin') return answer(403, [], 'other-site');
  const wide = expressTurn();
  const pasted = process.env.METERED_URL;
  if (wide.length || pasted) {
    const small = pasted ? await metered(pasted) : { list: [] };
    // The small allowance is only for networks that let nothing but a secure site out.
    const list = wide.length ? small.list.filter(isTcp) : small.list;
    return answer(200, [...wide, ...list], small.problem);
  }
  const id = process.env.TURN_KEY_ID?.trim();
  const token = process.env.TURN_KEY_API_TOKEN?.trim();
  if (!id || !token) return answer(200, [], 'no-key');
  try {
    const r = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: TTL_SECONDS }),
      },
    );
    if (!r.ok) return answer(200, [], `relay-${r.status}`);
    const body = await r.json();
    return answer(200, [body.iceServers ?? []].flat());
  } catch {
    return answer(200, [], 'relay-unreachable');
  }
}
