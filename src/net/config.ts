// Server endpoint helpers (pure). VITE_SERVER_URL is a public build-time value (no secrets).
import { API_ROOMS, WS_PATH } from '@shared/protocol';
import { ROOM_CODE_ALPHABET, LIMITS } from '@shared/constants';

export function serverBase(
  raw: string | undefined = import.meta.env.VITE_SERVER_URL as string | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed || null;
}

/** http → ws, https → wss (a ws(s) base is kept as is). */
export function wsUrl(base: string, code: string): string {
  const b = base.replace(/^http(s?):\/\//i, (_m, s: string) => (s ? 'wss://' : 'ws://'));
  return `${b}${WS_PATH}${encodeURIComponent(code)}`;
}

export function roomsUrl(base: string, code?: string): string {
  const b = base.replace(/^ws(s?):\/\//i, (_m, s: string) => (s ? 'https://' : 'http://'));
  return code ? `${b}${API_ROOMS}/${encodeURIComponent(code)}` : `${b}${API_ROOMS}`;
}

/** Normalize user input to a room code; returns null if it can never be valid. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== LIMITS.roomCodeLength) return null;
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export function normalizeNickname(input: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = input.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  return Array.from(cleaned).slice(0, LIMITS.nicknameMax).join('');
}

/** Exponential backoff with jitter: 500ms, 1s, 2s, 4s, 8s cap. `rand` in [0,1). */
export function backoffDelay(attempt: number, rand = Math.random()): number {
  const base = Math.min(8000, 500 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.75 + rand * 0.5));
}
export const MAX_RECONNECT_ATTEMPTS = 12;
