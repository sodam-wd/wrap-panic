// WRAP PANIC! Worker entry. Cloudflare Workers + Durable Objects.
//   POST /api/rooms        → create room code (6 chars, ROOM_CODE_ALPHABET, collision-checked by the DO)
//   GET  /api/rooms/:code  → public room info only (exists / phase / playerCount / mode)
//   GET  /ws/:code         → WebSocket upgrade, forwarded to the room's Durable Object (idFromName(code))
// Free-plan notes: the Worker is stateless and cheap; all realtime work happens in one DO per room
// using the WebSocket Hibernation API, so idle rooms cost no duration. Single/free modes never call
// the server (browser-local engine).
import { LIMITS, ROOM_CODE_ALPHABET } from '../../shared/constants';
import { API_ROOMS, WS_PATH, type CreateRoomResponse, type RoomInfoResponse } from '../../shared/protocol';
import type { Env } from './env';

export { RoomDO } from './room';

const CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${LIMITS.roomCodeLength}}$`);

// ───────────── Best-effort per-IP rate limit (per isolate memory; resets on isolate recycle) ─────────────
const RATE = {
  create: { limit: 10, windowMs: 60_000 },
  join: { limit: 60, windowMs: 60_000 },
} as const;
const hits = new Map<string, { n: number; reset: number }>();

function rateLimited(kind: keyof typeof RATE, ip: string, now: number): boolean {
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    if (hits.size > 5000) hits.clear();
  }
  const key = `${kind}:${ip}`;
  const cfg = RATE[kind];
  const h = hits.get(key);
  if (!h || h.reset <= now) {
    hits.set(key, { n: 1, reset: now + cfg.windowMs });
    return false;
  }
  h.n += 1;
  return h.n > cfg.limit;
}

// ───────────── CORS ─────────────
function allowedOrigin(req: Request, env: Env): { ok: boolean; origin: string | null } {
  const origin = req.headers.get('Origin');
  if (!origin) return { ok: true, origin: null }; // non-browser client (no CORS context)
  const list = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return { ok: list.includes(origin), origin };
}

function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { Vary: 'Origin' };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(origin) },
  });
}

function randomCode(): string {
  const bytes = new Uint8Array(LIMITS.roomCodeLength);
  crypto.getRandomValues(bytes);
  // 256 % 31 bias is negligible for room codes
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

function roomStub(env: Env, code: string) {
  return env.ROOM.get(env.ROOM.idFromName(code));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const { ok, origin } = allowedOrigin(req, env);
    if (!ok) return new Response('forbidden origin', { status: 403, headers: { Vary: 'Origin' } });
    const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
    const now = Date.now();
    const path = url.pathname;

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    try {
      if (path === API_ROOMS && req.method === 'POST') {
        if (rateLimited('create', ip, now)) return json({ error: 'rate_limited' }, 429, origin);
        for (let attempt = 0; attempt < 6; attempt++) {
          const code = randomCode();
          if (await roomStub(env, code).init(code)) {
            const body: CreateRoomResponse = { code };
            return json(body, 201, origin);
          }
        }
        return json({ error: 'server_error' }, 503, origin);
      }

      if (path.startsWith(`${API_ROOMS}/`) && req.method === 'GET') {
        if (rateLimited('join', ip, now)) return json({ error: 'rate_limited' }, 429, origin);
        const code = path.slice(API_ROOMS.length + 1).toUpperCase();
        const empty: RoomInfoResponse = { exists: false, phase: null, playerCount: 0, mode: null };
        if (!CODE_RE.test(code)) return json(empty, 404, origin);
        const info = await roomStub(env, code).info();
        return json(info, info.exists ? 200 : 404, origin);
      }

      if (path.startsWith(WS_PATH) && req.method === 'GET') {
        if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
          return new Response('expected websocket', { status: 426, headers: corsHeaders(origin) });
        }
        if (rateLimited('join', ip, now)) return new Response('rate limited', { status: 429 });
        const code = path.slice(WS_PATH.length).toUpperCase();
        if (!CODE_RE.test(code)) return new Response('not found', { status: 404 });
        return roomStub(env, code).fetch(req);
      }

      if (path === '/' || path === '/health') return json({ ok: true }, 200, origin);
      return json({ error: 'not_found' }, 404, origin);
    } catch (err) {
      console.error('worker error', err);
      return json({ error: 'server_error' }, 500, origin);
    }
  },
} satisfies ExportedHandler<Env>;
