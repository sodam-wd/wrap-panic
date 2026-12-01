// Local-only preferences (the ONLY thing persisted in localStorage; never results). Storage is guarded.
import { DEFAULT_PREFS, type Prefs } from '@shared/constants';

const KEY = 'wrap-panic:prefs:v1';

export function sanitizePrefs(raw: unknown): Prefs {
  const p: Prefs = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  if (typeof r.bgm === 'boolean') p.bgm = r.bgm;
  if (typeof r.sfx === 'boolean') p.sfx = r.sfx;
  if (typeof r.vibration === 'boolean') p.vibration = r.vibration;
  if (typeof r.volume === 'number' && Number.isFinite(r.volume)) p.volume = Math.min(1, Math.max(0, r.volume));
  if (r.graphics === 'auto' || r.graphics === 'low' || r.graphics === 'mid' || r.graphics === 'high') {
    p.graphics = r.graphics;
  }
  return p;
}

export function loadPrefs(): Prefs {
  try {
    const s = globalThis.localStorage?.getItem(KEY);
    return sanitizePrefs(s ? JSON.parse(s) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: Prefs): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(sanitizePrefs(p)));
  } catch {
    /* private mode / blocked storage: settings simply won't persist */
  }
}

/** Room this tab is currently in (survives reload, e.g. mobile Safari discarding a background tab). */
const ACTIVE_KEY = 'wrap-panic:active-room';
export function loadActiveRoom(): { code: string; session: RoomSession } | null {
  try {
    const code = globalThis.sessionStorage?.getItem(ACTIVE_KEY);
    if (!code) return null;
    const session = loadSession(code);
    if (!session) {
      globalThis.sessionStorage?.removeItem(ACTIVE_KEY);
      return null;
    }
    return { code, session };
  } catch {
    return null;
  }
}

/** Reconnect token per room in sessionStorage (dies with the tab; not a game record). */
const SESSION_KEY = (code: string) => `wrap-panic:session:${code}`;
export interface RoomSession {
  token: string;
  nickname: string;
}
export function loadSession(code: string): RoomSession | null {
  try {
    const s = globalThis.sessionStorage?.getItem(SESSION_KEY(code));
    if (!s) return null;
    const v = JSON.parse(s) as RoomSession;
    return typeof v.token === 'string' && typeof v.nickname === 'string' ? v : null;
  } catch {
    return null;
  }
}
export function saveSession(code: string, s: RoomSession): void {
  try {
    globalThis.sessionStorage?.setItem(SESSION_KEY(code), JSON.stringify(s));
    globalThis.sessionStorage?.setItem(ACTIVE_KEY, code);
  } catch {
    /* ignore */
  }
}
export function clearSession(code: string): void {
  try {
    globalThis.sessionStorage?.removeItem(SESSION_KEY(code));
    if (globalThis.sessionStorage?.getItem(ACTIVE_KEY) === code) globalThis.sessionStorage?.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
}
