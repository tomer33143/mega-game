/**
 * The only thing of the game that runs on a server: hands out a short-lived pass to the relay
 * (Cloudflare TURN), for a phone and a TV whose networks do not let them talk directly.
 * The key itself never leaves this function. Without a key the answer is an empty list, and
 * the game works with direct lines only.
 *
 * Plain JavaScript (.mjs): the project's TypeScript settings make a module Vercel cannot load.
 *
 * Vercel → Settings → Environment Variables: `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`.
 */
const TTL_SECONDS = 24 * 3600;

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
