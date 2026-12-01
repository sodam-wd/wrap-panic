// Wire protocol + role-filtered client view.
// JSON over WebSocket. Every client message is validated by the authority for:
// session/room/role/phase/range/size, revision and duplicate ids.
import type { AutoCriterionId, JudgeCriterionId, ObjectType } from './objects';
import type {
  FactoryView,
  Gift,
  Operation,
  OperationDraft,
  PauseInfo,
  Phase,
  Player,
  Results,
  Role,
  Settings,
} from './types';

// ───────────────────────── Client → Server ─────────────────────────
export type ClientMsg =
  /** First message after connect. token present = reconnect. */
  | { t: 'join'; nickname: string; token?: string }
  /** Host only, lobby only. Partial update; any change resets everyone's ready. */
  | { t: 'settings'; settings: Partial<Settings> }
  /** Lobby: choose a seat. team required for role 'player' in versus. */
  | { t: 'seat'; role: Role; team?: number }
  | { t: 'ready'; ready: boolean }
  | { t: 'orientation'; landscape: boolean }
  /** Host only. Requires all ready + valid seats. */
  | { t: 'start' }
  /** Judge only, vote phase. Editable until deadline. */
  | { t: 'vote'; objectIds: ObjectType[]; criterionIds: AutoCriterionId[] }
  /** Player only, work phase, own current gift only. Batched. */
  | { t: 'action'; giftId: string; ops: OperationDraft[] }
  /** Undo own operation (author only) on own current gift. */
  | { t: 'undo'; giftId: string; opId: string }
  /** Judge only, judge phase. Full 3-criterion submission per team (0..100 ints). */
  | { t: 'judgeScore'; team: number; scores: Record<JudgeCriterionId, number> }
  /** Free mode: player finishes wrapping. */
  | { t: 'finish' }
  /** Host decision after a disconnect pause expired. */
  | { t: 'hostDecision'; decision: 'continue' | 'end' }
  /** Host: back to lobby from reveal. */
  | { t: 'backToLobby' }
  | { t: 'leave' };

// ───────────────────────── Server → Client ─────────────────────────
export type ServerMsg =
  | { t: 'welcome'; playerId: string; token: string; roomCode: string }
  /** Full role-filtered view. Sent on phase change / membership change / on demand. */
  | { t: 'state'; view: ClientView }
  /** Incremental operations for a gift the receiver may see (stamped ops; removed flags for undo). */
  | { t: 'ops'; giftId: string; ops: Operation[] }
  /**
   * Bulk gifts, sent ONCE per recipient on entering judge (scope 'judging', judges only) or reveal
   * (scope 'gallery', everyone), and again on (re)join during those phases. Later `state` messages carry
   * `judging.gifts = {}` / `gallery = null`; the client keeps the gifts from this message.
   */
  | { t: 'gifts'; scope: 'judging' | 'gallery'; team: number; gifts: Gift[] }
  | { t: 'error'; code: ErrorCode; message: string }
  /** Room closed (empty / ended / expired). */
  | { t: 'closed'; reason: string };

export type ErrorCode =
  | 'bad_message'
  | 'not_found' // room code does not exist
  | 'room_full'
  | 'in_progress' // cannot join as player mid-game
  | 'not_host'
  | 'bad_phase'
  | 'forbidden' // wrong role / not your gift / not your op
  | 'invalid' // range / size / duplicate
  | 'rate_limited'
  | 'not_ready'
  | 'server_error';

// ───────────────────────── Role-filtered view ─────────────────────────
/**
 * Built per recipient by the authority (`viewFor`). Secrecy rules:
 *  - player: only `myGift` (own station's current gift). No next/queued gifts, no secret criteria,
 *    no other stations' gifts (except when not active in sequential: then `factory`), no judge scores.
 *  - judge: vote candidates/tally and confirmed objects+criteria; final gifts in judge phase;
 *    NEVER auto scores before reveal.
 *  - spectator: factory (current station gifts only), no criteria.
 *  - `results` only in reveal phase.
 */
export interface ClientView {
  roomCode: string;
  serverNow: number; // server ms at send time (client computes clock offset)
  phase: Phase;
  settings: Settings;
  hostId: string;
  me: Player;
  players: Player[]; // includes judges/spectators (role field)
  /** Phase deadline in server ms; null = none (lobby, rotate, free work). */
  deadline: number | null;
  paused: PauseInfo | null;
  /** Conveyor progress. activeTeam: sequential = team currently working; else null (all). */
  round: { activeTeam: number | null; tick: number; totalTicks: number; draining: boolean };
  /** Who still needs to rotate (ids) during rotate phase. */
  notLandscape: string[];

  /** Player in work/transfer: own station's current gift (null = empty slot / transfer). */
  myGift: Gift | null;
  /** Spectators, judges during work, and the waiting team in sequential. */
  factory: FactoryView | null;

  /** Judges only, vote phase. */
  vote: {
    candidates: ObjectType[];
    criteriaCandidates: AutoCriterionId[];
    needObjects: number;
    needCriteria: number; // 3
    mine: { objectIds: ObjectType[]; criterionIds: AutoCriterionId[] } | null;
    objectTally: Partial<Record<ObjectType, number>>;
    criterionTally: Partial<Record<AutoCriterionId, number>>;
    votedCount: number;
    judgeCount: number;
  } | null;
  /** Non-judges see only progress during vote/confirm. */
  voteProgress: { votedCount: number; judgeCount: number } | null;

  /** Judges only (confirm and later, until reveal): selected objects and auto criteria. */
  confirmed: { objects: ObjectType[]; criteria: AutoCriterionId[] } | null;

  /** Judges only, judge phase: own submissions/progress. `gifts` is always {} on the wire — delivered via ServerMsg 'gifts' (scope 'judging'). */
  judging: {
    gifts: Record<number, Gift[]>;
    mine: Partial<Record<number, Record<JudgeCriterionId, number>>>;
    submittedCount: number;
    judgeCount: number;
  } | null;

  /** Reveal phase only. Null in free mode results. */
  results: Results | null;
  /** Always null on the wire — gallery gifts arrive via ServerMsg 'gifts' (scope 'gallery'); the client store fills this field. */
  gallery: Record<number, Gift[]> | null;
}

// ───────────────────────── Transport (client side) ─────────────────────────
/** Implemented by the WebSocket client (multiplayer) and the local engine transport (single/free). */
export interface Transport {
  send(msg: ClientMsg): void;
  onMessage(cb: (msg: ServerMsg) => void): () => void;
  onStatus(cb: (s: TransportStatus) => void): () => void;
  close(): void;
}
export type TransportStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'error';

// ───────────────────────── HTTP API (Worker) ─────────────────────────
/** POST {SERVER}/api/rooms  → { code } */
export interface CreateRoomResponse {
  code: string;
}
/** GET {SERVER}/api/rooms/:code → public info only */
export interface RoomInfoResponse {
  exists: boolean;
  phase: Phase | null;
  playerCount: number;
  mode: Settings['mode'] | null;
}
/** WebSocket: {SERVER→ws(s)}/ws/:code */
export const WS_PATH = '/ws/';
export const API_ROOMS = '/api/rooms';
