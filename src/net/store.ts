// Zustand client store: connection, role-filtered view, op merging, prefs (only prefs persisted).
import { create } from 'zustand';
import type { Prefs } from '@shared/constants';
import type { ClientMsg, ClientView, CreateRoomResponse, ErrorCode, RoomInfoResponse, ServerMsg, Transport, TransportStatus } from '@shared/protocol';
import type { Gift, Mode, Operation, OperationDraft, Settings } from '@shared/types';
import { normalizeNickname, roomsUrl, serverBase } from './config';
import { LocalTransport } from './LocalTransport';
import { type BoxFitEvent, isBoxDraft, takeStampedBoxFits } from './boxFit';
import { dropProvisional, markRemoved, mergeOps, provisionalOps } from './merge';
import { clearSession, loadActiveRoom, loadPrefs, savePrefs } from './prefs';
import { WsTransport } from './WsTransport';

export type ConnStatus = TransportStatus | 'idle';

export interface Notice {
  code: ErrorCode | 'network' | 'no_server' | 'closed';
  message: string;
  at: number;
}

export interface NetState {
  transport: Transport | null;
  kind: 'local' | 'ws' | null;
  status: ConnStatus;
  playerId: string | null;
  roomCode: string | null;
  view: ClientView | null;
  /** serverNow - Date.now() at the last state message. */
  clockOffset: number;
  notice: Notice | null;
  closedReason: string | null;
  prefs: Prefs;
  /** Settings the host chose on the create form; applied once after welcome. */
  pendingSettings: Partial<Settings> | null;
  /** Latest authority-decided fit of one of my box ops; UI shows a toast + SFX. */
  boxFit: BoxFitEvent | null;

  startLocal(mode: 'single' | 'free', nickname?: string): void;
  createRoom(nickname: string, settings: Partial<Settings>): Promise<boolean>;
  joinRoom(code: string, nickname: string): Promise<boolean>;
  send(msg: ClientMsg): void;
  sendOps(giftId: string, drafts: OperationDraft[]): void;
  undo(giftId: string, opId: string): void;
  leave(): void;
  /** After a page reload: rejoin the room this tab was in (token from sessionStorage). Returns true if started. */
  resumeRoom(): boolean;
  retry(): void;
  clearNotice(): void;
  setPrefs(p: Partial<Prefs>): void;
  clearBoxFit(): void;
}

let provisionalCounter = 0;
/** Bulk gifts (ServerMsg 'gifts'), sent once per phase; later `state` views carry judging.gifts={} / gallery=null. */
let bulk: { judging: Record<number, Gift[]>; gallery: Record<number, Gift[]> } = { judging: {}, gallery: {} };

/** Fill bulk-delivered gifts into a view (pure w.r.t. inputs). */
export function withBulk(v: ClientView, b: typeof bulk): ClientView {
  let out = v;
  if (v.judging && Object.keys(v.judging.gifts).length === 0 && Object.keys(b.judging).length) {
    out = { ...out, judging: { ...v.judging, gifts: b.judging } };
  }
  if (v.phase === 'reveal' && !v.gallery && Object.keys(b.gallery).length) out = { ...out, gallery: b.gallery };
  return out;
}
let unsubs: (() => void)[] = [];
/** Ids of my box drafts sent but not yet stamped by the authority. */
const pendingBoxIds = new Set<string>();

function now() {
  return Date.now();
}

/** Server time estimate. */
export function serverNow(offset = useNet.getState().clockOffset): number {
  return Date.now() + offset;
}

function patchGift(view: ClientView, giftId: string, fn: (g: Gift) => Gift): ClientView {
  let changed = false;
  let myGift = view.myGift;
  if (myGift && myGift.id === giftId) {
    myGift = fn(myGift);
    changed = true;
  }
  let factory = view.factory;
  if (factory && factory.gifts[giftId]) {
    factory = { ...factory, gifts: { ...factory.gifts, [giftId]: fn(factory.gifts[giftId]) } };
    changed = true;
  }
  return changed ? { ...view, myGift, factory } : view;
}

export const useNet = create<NetState>((set, get) => {
  function attach(t: Transport, kind: 'local' | 'ws', code: string | null) {
    for (const u of unsubs) u();
    unsubs = [];
    get().transport?.close();
    bulk = { judging: {}, gallery: {} };
    pendingBoxIds.clear();
    set({ transport: t, kind, roomCode: code, status: 'connecting', view: null, playerId: null, closedReason: null, notice: null, boxFit: null });
    unsubs.push(t.onStatus((s) => set({ status: s })));
    unsubs.push(t.onMessage(onMsg));
  }

  function noteBoxFits(ops: readonly Operation[] | undefined) {
    const ev = takeStampedBoxFits(pendingBoxIds, ops, now());
    if (ev.length) set({ boxFit: ev[ev.length - 1] });
  }

  function onMsg(msg: ServerMsg) {
    switch (msg.t) {
      case 'welcome': {
        set({ playerId: msg.playerId, roomCode: msg.roomCode });
        const ps = get().pendingSettings;
        if (ps) {
          set({ pendingSettings: null });
          get().transport?.send({ t: 'settings', settings: ps });
        }
        break;
      }
      case 'state': {
        const v = msg.view;
        if (v.phase === 'lobby') bulk = { judging: {}, gallery: {} };
        set({ view: withBulk(v, bulk), clockOffset: v.serverNow - now(), playerId: v.me.id });
        noteBoxFits(v.myGift?.operations);
        break;
      }
      case 'gifts': {
        bulk = { ...bulk, [msg.scope]: { ...bulk[msg.scope], [msg.team]: msg.gifts } };
        const v = get().view;
        if (v) set({ view: withBulk(msg.scope === 'judging' && v.judging ? { ...v, judging: { ...v.judging, gifts: {} } } : msg.scope === 'gallery' ? { ...v, gallery: null } : v, bulk) });
        break;
      }
      case 'ops': {
        const v = get().view;
        if (!v) return;
        set({ view: patchGift(v, msg.giftId, (g) => mergeOps(g, msg.ops)) });
        noteBoxFits(msg.ops);
        break;
      }
      case 'error': {
        const v = get().view;
        if (v && (msg.code === 'invalid' || msg.code === 'forbidden' || msg.code === 'bad_phase' || msg.code === 'bad_message') && v.myGift) {
          set({ view: patchGift(v, v.myGift.id, dropProvisional) });
          pendingBoxIds.clear(); // rejected drafts are never stamped
        }
        set({ notice: { code: msg.code, message: msg.message, at: now() } });
        break;
      }
      case 'closed':
        set({ closedReason: msg.reason || '방이 닫혔어요.' });
        break;
    }
  }

  return {
    transport: null,
    kind: null,
    status: 'idle',
    playerId: null,
    roomCode: null,
    view: null,
    clockOffset: 0,
    notice: null,
    closedReason: null,
    prefs: loadPrefs(),
    pendingSettings: null,
    boxFit: null,

    startLocal(mode, nickname = '나') {
      const t = new LocalTransport(mode);
      attach(t, 'local', null);
      t.send({ t: 'join', nickname: normalizeNickname(nickname) || '나' });
    },

    async createRoom(nickname, settings) {
      const base = serverBase();
      if (!base) {
        set({ notice: { code: 'no_server', message: '멀티플레이 서버 주소가 설정되지 않았어요. 싱글/자유 모드는 바로 즐길 수 있어요.', at: now() } });
        return false;
      }
      try {
        const res = await fetch(roomsUrl(base), { method: 'POST' });
        if (res.status === 429) {
          set({ notice: { code: 'rate_limited', message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', at: now() } });
          return false;
        }
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as CreateRoomResponse;
        if (!body || typeof body.code !== 'string') throw new Error('bad body');
        set({ pendingSettings: settings });
        attach(new WsTransport(base, body.code, normalizeNickname(nickname)), 'ws', body.code);
        return true;
      } catch {
        set({ notice: { code: 'network', message: '서버에 연결할 수 없어요. 네트워크를 확인해 주세요.', at: now() } });
        return false;
      }
    },

    async joinRoom(code, nickname) {
      const base = serverBase();
      if (!base) {
        set({ notice: { code: 'no_server', message: '멀티플레이 서버 주소가 설정되지 않았어요.', at: now() } });
        return false;
      }
      try {
        const res = await fetch(roomsUrl(base, code));
        if (res.status === 429) {
          set({ notice: { code: 'rate_limited', message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', at: now() } });
          return false;
        }
        const info = res.ok ? ((await res.json()) as RoomInfoResponse) : null;
        if (!info || !info.exists) {
          set({ notice: { code: 'not_found', message: '방 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.', at: now() } });
          return false;
        }
        set({ pendingSettings: null });
        attach(new WsTransport(base, code, normalizeNickname(nickname)), 'ws', code);
        return true;
      } catch {
        set({ notice: { code: 'network', message: '서버에 연결할 수 없어요. 네트워크를 확인해 주세요.', at: now() } });
        return false;
      }
    },

    send(msg) {
      get().transport?.send(msg);
    },

    sendOps(giftId, drafts) {
      if (!drafts.length) return;
      const { view, playerId, transport } = get();
      if (!transport || !view || !playerId) return;
      // Optimistic local display; replaced when the authority echoes stamped ops (same id).
      const station = view.me.station ?? 0;
      const prov: Operation[] = provisionalOps(drafts, playerId, station, provisionalCounter);
      provisionalCounter += drafts.length;
      for (const d of drafts) if (isBoxDraft(d)) pendingBoxIds.add(d.id);
      set({ view: patchGift(view, giftId, (g) => mergeOps(g, prov)) });
      transport.send({ t: 'action', giftId, ops: drafts });
    },

    undo(giftId, opId) {
      const { view, transport } = get();
      if (!transport || !view) return;
      set({ view: patchGift(view, giftId, (g) => markRemoved(g, opId)) });
      transport.send({ t: 'undo', giftId, opId });
    },

    leave() {
      const t = get().transport;
      const code = get().roomCode;
      if (code && get().kind === 'ws') clearSession(code);
      for (const u of unsubs) u();
      unsubs = [];
      if (t) {
        t.send({ t: 'leave' });
        t.close();
      }
      pendingBoxIds.clear();
      set({ transport: null, kind: null, status: 'idle', view: null, playerId: null, roomCode: null, closedReason: null, pendingSettings: null, boxFit: null });
    },

    resumeRoom() {
      if (get().transport) return false;
      const base = serverBase();
      const active = loadActiveRoom();
      if (!base || !active) return false;
      set({ pendingSettings: null });
      attach(new WsTransport(base, active.code, active.session.nickname), 'ws', active.code);
      return true;
    },

    retry() {
      const t = get().transport;
      if (t instanceof WsTransport) t.retry();
    },

    clearNotice() {
      set({ notice: null });
    },

    clearBoxFit() {
      set({ boxFit: null });
    },

    setPrefs(p) {
      const prefs = { ...get().prefs, ...p };
      savePrefs(prefs);
      set({ prefs });
    },
  };
});

export function isLocalMode(mode: Mode | undefined): boolean {
  return mode === 'single' || mode === 'free';
}
