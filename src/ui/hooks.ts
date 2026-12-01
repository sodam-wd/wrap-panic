// UI hooks: orientation, server clock, reduced motion, landscape lock helpers.
import { useEffect, useRef, useState } from 'react';
import { serverNow, useNet } from '../net/store';

function isLandscapeNow(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.matchMedia('(orientation: landscape)').matches;
  } catch {
    return window.innerWidth >= window.innerHeight;
  }
}

export function useIsLandscape(): boolean {
  const [land, setLand] = useState(isLandscapeNow);
  useEffect(() => {
    const update = () => setLand(isLandscapeNow());
    const mq = window.matchMedia?.('(orientation: landscape)');
    mq?.addEventListener?.('change', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      mq?.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return land;
}

/** Re-renders every `ms` and returns estimated server time. */
export function useServerNow(ms = 250): number {
  const offset = useNet((s) => s.clockOffset);
  const [now, setNow] = useState(() => serverNow(offset));
  useEffect(() => {
    setNow(serverNow(offset));
    const id = setInterval(() => setNow(serverNow(offset)), ms);
    return () => clearInterval(id);
  }, [offset, ms]);
  return now;
}

/** Seconds remaining until a server deadline (ceil), or null. */
export function useRemaining(deadline: number | null | undefined): number | null {
  const now = useServerNow(200);
  if (deadline == null) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function useReducedMotion(): boolean {
  const [rm, setRm] = useState(() => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const f = () => setRm(!!mq?.matches);
    mq?.addEventListener?.('change', f);
    return () => mq?.removeEventListener?.('change', f);
  }, []);
  return rm;
}

/** Try fullscreen then lock orientation to landscape. Must be called from a user gesture. Failures are fine:
 *  the rotate notice stays visible (회전 강제 API 실패 시 안내 유지). */
export async function requestLandscape(): Promise<boolean> {
  try {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    }
  } catch {
    /* fullscreen unsupported (e.g. iOS Safari) */
  }
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (o?.lock) {
      await o.lock('landscape');
      return true;
    }
  } catch {
    /* lock unsupported */
  }
  return false;
}

export function releaseLandscape(): void {
  try {
    (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
  } catch {
    /* ignore */
  }
  try {
    if (document.fullscreenElement) void document.exitFullscreen();
  } catch {
    /* ignore */
  }
}

/** Previous value of a variable (for transition effects). */
export function usePrevious<T>(v: T): T | undefined {
  const r = useRef<T>();
  useEffect(() => {
    r.current = v;
  }, [v]);
  return r.current;
}

let webglCache: boolean | null = null;
export function webglSupported(): boolean {
  if (webglCache !== null) return webglCache;
  try {
    const c = document.createElement('canvas');
    webglCache = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webglCache = false;
  }
  return webglCache;
}
