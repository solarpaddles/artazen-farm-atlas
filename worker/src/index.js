/**
 * Artazen Farm Atlas — Global Persistent Farm World Worker
 *
 * Routes each farm seed (`WILLOW-07`, `MAPLE-31`, or any user-generated seed) to its own
 * authoritative SQLite Durable Object (`FarmWorldDO`) with WebSocket live sync + always-alive catch-up.
 */

export { FarmWorldDO } from './farmWorldDO.js';

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = String(env?.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    origin === '*' || allowed.length === 0 || allowed.includes(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')
      ? origin
      : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

function sanitizeSeed(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 48);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health' || url.pathname === '/') {
      return Response.json(
        {
          ok: true,
          service: 'artazen-farm-world',
          nowMs: Date.now(),
        },
        { headers: cors }
      );
    }

    const match = url.pathname.match(/^\/api\/farm\/([^/]+)\/(ws|state|sync)$/);
    if (!match) {
      return Response.json({ ok: false, error: 'Not found' }, { status: 404, headers: cors });
    }

    const seed = sanitizeSeed(decodeURIComponent(match[1]));
    const action = match[2];
    if (!seed) {
      return Response.json({ ok: false, error: 'Invalid farm seed' }, { status: 400, headers: cors });
    }

    const id = env.FARM_WORLD.idFromName(seed);
    const stub = env.FARM_WORLD.get(id);

    const doUrl = new URL(request.url);
    doUrl.pathname = `/${action}`;
    doUrl.searchParams.set('seed', seed);

    const doReq = new Request(doUrl.toString(), request);
    const resp = await stub.fetch(doReq);

    // WebSocket upgrade responses (101) cannot have headers mutated via new Response
    if (resp.status === 101) return resp;

    const out = new Response(resp.body, resp);
    for (const [k, v] of Object.entries(cors)) {
      out.headers.set(k, v);
    }
    return out;
  },
};
