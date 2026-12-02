// Core data model.
// Server (Cloudflare Durable Object) and the browser-local engine use the same shapes.
import type { BoxFit, BoxShape, PatternId, ToolId } from './constants';
import type { AutoCriterionId, JudgeCriterionId, ObjectType } from './objects';

export type Vec3 = [number, number, number];

export type Mode = 'single' | 'coop' | 'versus' | 'free';
export type VersusType = 'sequential' | 'simultaneous';
export type Role = 'player' | 'judge' | 'spectator';

/**
 * Phase machine:
 * lobby → vote(simultaneous only) → confirm → rotate → countdown → work ↔ transfer (… drain) → judge(simultaneous) → reveal → lobby
 * Sequential: rotate → countdown → work/transfer for team 0, then countdown → work/transfer for team 1, then reveal.
 * Gallery and share are client sub-screens of the reveal phase (data is in view.results / view.gallery).
 * Free mode: lobby → rotate → work(deadline null) → reveal(gallery only, no scores).
 */
export type Phase = 'lobby' | 'vote' | 'confirm' | 'rotate' | 'countdown' | 'work' | 'transfer' | 'judge' | 'reveal';

export interface Settings {
  mode: Mode;
  versusType: VersusType; // host chooses in the single 대결 menu
  teamSize: number; // versus 1..4
  coopSize: number; // coop 2..4
  workSec: number; // 15/20/30/45/60
  objectCount: number; // 5/10/15/20
  voteSec: number; // 15/30/45/60
  judgeSec: number; // 30/60/90/120
  freeObject: ObjectType | null; // free mode object selection
}

export interface Player {
  id: string;
  nickname: string;
  role: Role;
  team: number | null; // 0 | 1 for players (coop/single: 0), null for judge/spectator
  station: number | null; // index within team, assigned at start
  ready: boolean;
  landscape: boolean;
  connected: boolean;
  isHost: boolean;
}

/** Point on the object surface in object-local normalized space (object fits inside radius 1). */
export interface SurfaceAnchor {
  p: Vec3;
  n: Vec3;
}

/**
 * One wrapping action. Created by the client (id unique per client, e.g. `${playerId}:${counter}`),
 * validated and stamped (author, station, seq, t) by the authority (server DO or local engine).
 *
 * variant per tool:
 *  paper: 'full' | 'patch' | 'box'   tape: TapeType   ribbon: RibbonType   sticker: StickerId
 *  pen: 'draw' | 'text'      scissors: 'cut'
 */
export interface Operation {
  id: string;
  author: string;
  giftId: string;
  station: number;
  tool: ToolId;
  surfaceAnchor: SurfaceAnchor | null; // null for paper 'full'
  transform: { rot: number; scale: number }; // rot: radians around normal; scale: footprint size 0.02..1
  color: number | null; // index into MATERIAL_COLORS
  pattern: PatternId | null; // paper only
  variant: string;
  geometry: {
    /** Indices of surface samples covered (0..SURFACE_SAMPLES-1), see shared/surface.ts. */
    cells: number[];
    /** Pen stroke: flattened local xyz triplets as INTEGERS = round(coord*1000) (max LIMITS.maxStrokePoints points). */
    stroke?: number[];
    /** Pen text (escaped on render, max LIMITS.penTextMax). */
    text?: string;
    /** Pen width index into PEN_WIDTHS. */
    width?: number;
    /**
     * Paper 'box' only. shape/size from the client; fit is (re)computed by the authority with
     * shared/boxes.ts boxFitFor() from the gift's earlier live boxes — the client value is a prediction.
     */
    box?: { shape: BoxShape; size: number; fit: BoxFit };
  };
  removed: boolean; // undone by its author
  seq: number; // authority-assigned layer order within the gift
  t: number; // authority timestamp (ms)
}

/** Client-submitted operation before stamping. */
export type OperationDraft = Omit<Operation, 'author' | 'station' | 'seq' | 't' | 'removed'>;

export interface Snapshot {
  giftId: string;
  station: number; // station the gift just left
  opCount: number; // operations[0..opCount) belong to this snapshot (by seq order, removed flags as of then)
  removedIds: string[]; // ops undone as of this snapshot
  revision: number;
}

export interface Gift {
  id: string;
  objectType: ObjectType;
  seed: number;
  team: number;
  index: number; // position in that team's conveyor queue
  stage: number; // stations visited so far
  operations: Operation[];
  snapshots: Snapshot[];
  shipped: boolean;
}

export interface Vote {
  judgeId: string;
  objectIds: ObjectType[];
  criterionIds: AutoCriterionId[];
}

export interface Score {
  team: number;
  criterion: AutoCriterionId | JudgeCriterionId;
  value: number; // 0..100 integer
}

export interface TeamResult {
  team: number;
  auto: Score[]; // 3 auto criteria (team average over its gifts)
  judge: Score[]; // 3 fixed judge criteria (average of complete judge submissions); empty when not simultaneous or no judges
  total: number;
}

export interface Results {
  criteria: AutoCriterionId[]; // revealed now
  teams: TeamResult[];
  winners: number[]; // ties → joint winners
  maxTotal: number; // 300 sequential/single/coop, 600 simultaneous
  revealStartedAt: number; // server ms; clients reveal one row every REVEAL_STEP_SEC from the top
  rows: ({ kind: 'auto'; criterion: AutoCriterionId } | { kind: 'judge'; criterion: JudgeCriterionId })[];
}

export interface PauseInfo {
  reason: 'disconnect';
  playerId: string;
  until: number; // server ms; after this the host decides
  awaitingHost: boolean;
}

/** Per-station status as seen in the factory (spectators, judges, waiting team). */
export interface StationView {
  team: number;
  station: number;
  playerId: string | null; // null = empty seat, gift passes through
  giftId: string | null;
}

export interface FactoryView {
  stations: StationView[];
  /** Gifts currently at stations (never queued/next gifts). */
  gifts: Record<string, Gift>;
  shippedCount: Record<number, number>; // per team
  totalCount: Record<number, number>; // per team
}
