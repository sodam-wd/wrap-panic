// WRAP PANIC! authoritative game engine. Implements shared/engine/api.ts.
// Pure + deterministic given (seed, inputs, now): no timers, no I/O, no DOM/Node/Workers APIs.
// Runs inside the Cloudflare Durable Object (multiplayer) and in the browser LocalTransport (single/free).
// The host calls tick(now) at/after nextDeadline() and delivers the returned outputs.
//
// Only reconnect tokens use crypto.getRandomValues when available (unpredictable secrets; they never
// influence game logic). Everything else uses the seeded mulberry32 RNG stored in the state.
import {
  CONFIRM_SEC,
  COUNTDOWN_SEC,
  DEFAULT_SETTINGS,
  DISCONNECT_PAUSE_SEC,
  LIMITS,
  SETTINGS_OPTIONS,
  TRANSFER_SEC,
} from '../constants';
import {
  AUTO_CRITERIA,
  DIFFICULTY_WEIGHTS,
  JUDGE_CRITERIA,
  OBJECTS,
  OBJECT_IDS,
  type AutoCriterionId,
  type DifficultyLevel,
  type JudgeCriterionId,
  type ObjectType,
} from '../objects';
import { boxFitFor } from '../boxes';
import type { ClientMsg, ClientView, ErrorCode, ServerMsg } from '../protocol';
import { computeTeamAutoScores } from '../scoring';
import { SURFACE_SAMPLES } from '../surface';
import type {
  FactoryView,
  Gift,
  Mode,
  Operation,
  PauseInfo,
  Phase,
  Player,
  Results,
  Role,
  Score,
  Settings,
  StationView,
  TeamResult,
} from '../types';
import type { CreateEngineOptions, Engine, EngineOutput } from './api';
import { cleanNickname, isObj, rngNext, validateDraft } from './validate';

export type { CreateEngineOptions, Engine, EngineOutput } from './api';

// ───────────────────────── Internal state (serialized as JSON) ─────────────────────────
interface Member {
  id: string;
  token: string;
  nickname: string;
  role: Role;
  team: number | null;
  station: number | null;
  ready: boolean;
  landscape: boolean;
  connected: boolean;
  order: number;
  discAt: number | null;
}

interface TeamRun {
  team: number;
  /** playerId per station; null = empty seat (gift passes through). */
  stations: (string | null)[];
  /** Original players at start (for the 'together' criterion). */
  roster: string[];
  /** Gift ids in conveyor order. Never sent to players before they reach their station. */
  queue: string[];
}

type JudgeSubmission = Partial<Record<number, Record<JudgeCriterionId, number>>>;

interface State {
  v: 1;
  code: string;
  rng: number;
  createdAt: number;
  local: Mode | null;
  settings: Settings;
  phase: Phase;
  hostId: string;
  members: Member[];
  memberSeq: number;
  deadline: number | null;
  paused: (PauseInfo & { remaining: number | null }) | null;
  runs: TeamRun[];
  activeTeam: number | null;
  tick: number;
  totalTicks: number;
  gifts: Record<string, Gift>;
  criteria: AutoCriterionId[];
  criteriaCandidates: AutoCriterionId[];
  votes: Record<string, { objectIds: ObjectType[]; criterionIds: AutoCriterionId[] }>;
  judgeScores: Record<string, JudgeSubmission>;
  results: Results | null;
}

const JUDGE_IDS = JUDGE_CRITERIA.map((c) => c.id) as JudgeCriterionId[];
const AUTO_IDS = AUTO_CRITERIA.map((c) => c.id) as AutoCriterionId[];
/** Every surface sample index: cells of a closed (snug/loose) box. */
const ALL_CELLS: readonly number[] = Array.from({ length: SURFACE_SAMPLES }, (_, i) => i);
/** Phases during which a disconnected station player pauses the whole room. */
const PAUSE_PHASES: Phase[] = ['vote', 'confirm', 'rotate', 'countdown', 'work', 'transfer'];
const PLAY_PHASES: Phase[] = ['vote', 'confirm', 'rotate', 'countdown', 'work', 'transfer', 'judge'];

function randomToken(fallback: () => number): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(fallback() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function defaultSettings(mode: Mode): Settings {
  return { mode, versusType: 'sequential', ...DEFAULT_SETTINGS, freeObject: null };
}

class GameEngine implements Engine {
  private st: State;
  private out: EngineOutput[] = [];
  private stateDirty = false;

  constructor(st: State) {
    this.st = st;
  }

  get code(): string {
    return this.st.code;
  }

  // ───────────────────────── RNG helpers ─────────────────────────
  private rand(): number {
    const [v, s] = rngNext(this.st.rng);
    this.st.rng = s;
    return v;
  }
  private randInt(n: number): number {
    return Math.floor(this.rand() * n);
  }
  private shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.randInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ───────────────────────── Output helpers ─────────────────────────
  private begin(): void {
    this.out = [];
    this.stateDirty = false;
  }
  private finish(now: number): EngineOutput[] {
    if (this.stateDirty) {
      for (const m of this.st.members) {
        if (m.connected) this.out.push({ to: m.id, msg: { t: 'state', view: this.viewFor(m.id, now) } });
      }
    }
    const o = this.out;
    this.out = [];
    this.stateDirty = false;
    return o;
  }
  private send(to: string, msg: ServerMsg): void {
    this.out.push({ to, msg });
  }
  private error(to: string, code: ErrorCode, message: string): void {
    this.send(to, { t: 'error', code, message });
  }
  private dirty(): void {
    this.stateDirty = true;
  }

  // ───────────────────────── Member helpers ─────────────────────────
  private member(id: string): Member | undefined {
    return this.st.members.find((m) => m.id === id);
  }
  private get isSimultaneous(): boolean {
    return this.st.settings.mode === 'versus' && this.st.settings.versusType === 'simultaneous';
  }
  private get isSequential(): boolean {
    return this.st.settings.mode === 'versus' && this.st.settings.versusType === 'sequential';
  }
  private teamCapacity(team: number): number {
    const s = this.st.settings;
    if (s.mode === 'versus') return team === 0 || team === 1 ? s.teamSize : 0;
    if (s.mode === 'coop') return team === 0 ? s.coopSize : 0;
    return team === 0 ? 1 : 0; // single / free
  }
  private playersInTeam(team: number, exceptId?: string): number {
    return this.st.members.filter((m) => m.role === 'player' && m.team === team && m.id !== exceptId).length;
  }
  private judgeCount(exceptId?: string): number {
    return this.st.members.filter((m) => m.role === 'judge' && m.id !== exceptId).length;
  }
  /** Non-player seat: in simultaneous versus every non-player is a judge (up to maxJudges). */
  private nonPlayerRole(exceptId?: string): Role {
    return this.isSimultaneous && this.judgeCount(exceptId) < LIMITS.maxJudges ? 'judge' : 'spectator';
  }
  private seatAsNonPlayer(m: Member): void {
    m.role = this.nonPlayerRole(m.id);
    m.team = null;
    m.station = null;
  }
  private normalizeSeats(): void {
    const ordered = [...this.st.members].sort((a, b) => a.order - b.order);
    for (const m of ordered) {
      m.role = m.role === 'player' ? 'player' : 'spectator';
      if (m.role === 'player') {
        if (this.st.settings.mode !== 'versus') m.team = 0;
        if (m.team === null || this.playersInTeam(m.team, m.id) >= this.teamCapacity(m.team)) {
          // try the other team in versus before giving up the player seat
          const alt = this.st.settings.mode === 'versus' ? (m.team === 0 ? 1 : 0) : null;
          if (alt !== null && this.playersInTeam(alt, m.id) < this.teamCapacity(alt)) m.team = alt;
          else m.role = 'spectator';
        }
      }
      if (m.role !== 'player') {
        m.team = null;
        m.station = null;
      }
    }
    for (const m of ordered) if (m.role !== 'player') m.role = this.nonPlayerRole(m.id);
  }
  private defaultSeat(m: Member): void {
    if (this.st.phase !== 'lobby') {
      m.role = 'spectator';
      m.team = null;
      return;
    }
    const s = this.st.settings;
    const teams = s.mode === 'versus' ? [0, 1] : [0];
    let best: number | null = null;
    for (const t of teams) {
      const n = this.playersInTeam(t);
      if (n < this.teamCapacity(t) && (best === null || n < this.playersInTeam(best))) best = t;
    }
    if (best !== null) {
      m.role = 'player';
      m.team = best;
    } else this.seatAsNonPlayer(m);
  }
  private transferHost(): void {
    const host = this.member(this.st.hostId);
    if (host && host.connected) return;
    const next = [...this.st.members].sort((a, b) => a.order - b.order).find((m) => m.connected);
    if (next) this.st.hostId = next.id;
  }
  private toPlayer(m: Member): Player {
    return {
      id: m.id,
      nickname: m.nickname,
      role: m.role,
      team: m.team,
      station: m.station,
      ready: m.ready,
      landscape: m.landscape,
      connected: m.connected,
      isHost: m.id === this.st.hostId,
    };
  }
  private run(team: number): TeamRun | undefined {
    return this.st.runs.find((r) => r.team === team);
  }
  private activeRuns(): TeamRun[] {
    return this.st.activeTeam === null ? this.st.runs : this.st.runs.filter((r) => r.team === this.st.activeTeam);
  }
  private objectCount(): number {
    return this.st.runs[0]?.queue.length ?? 0;
  }
  /** Gift at (team, station) for the current tick. */
  private slotGift(r: TeamRun, station: number, tick = this.st.tick): Gift | null {
    const idx = tick - station;
    if (idx < 0 || idx >= r.queue.length) return null;
    const g = this.st.gifts[r.queue[idx]];
    return g && !g.shipped ? g : null;
  }
  private isRunActive(team: number): boolean {
    return this.st.activeTeam === null || this.st.activeTeam === team;
  }
  /** Members who watch the factory (spectators, judges, waiting team in sequential, seat-less players). */
  private seesFactory(m: Member): boolean {
    if (m.role === 'spectator' || m.role === 'judge') return true;
    if (m.station === null || m.team === null) return true;
    return !this.isRunActive(m.team);
  }

  // ───────────────────────── Engine API ─────────────────────────
  join(msg: Extract<ClientMsg, { t: 'join' }>, now: number): { playerId: string | null; out: EngineOutput[] } {
    this.begin();
    const token = typeof msg?.token === 'string' ? msg.token : undefined;
    const existing = token ? this.st.members.find((m) => m.token === token) : undefined;
    if (existing) {
      existing.connected = true;
      existing.discAt = null;
      this.send(existing.id, { t: 'welcome', playerId: existing.id, token: existing.token, roomCode: this.st.code });
      this.sendGiftsIfNeeded(existing);
      this.transferHost();
      if (this.st.paused && this.st.paused.playerId === existing.id) this.resume(now);
      else if (this.st.phase === 'rotate') this.checkRotate(now);
      this.dirty();
      return { playerId: existing.id, out: this.finish(now) };
    }
    if (this.st.members.length >= LIMITS.maxPlayersPerRoom) {
      return { playerId: null, out: [{ to: '', msg: { t: 'error', code: 'room_full', message: 'room is full' } }] };
    }
    if (this.st.local && this.st.members.length >= 1) {
      return { playerId: null, out: [{ to: '', msg: { t: 'error', code: 'room_full', message: 'local room' } }] };
    }
    this.st.memberSeq += 1;
    const id = `p${this.st.memberSeq}`;
    const nickname = cleanNickname(msg?.nickname) || `Player ${this.st.memberSeq}`;
    const m: Member = {
      id,
      token: randomToken(() => this.rand()),
      nickname,
      role: 'spectator',
      team: null,
      station: null,
      ready: false,
      landscape: false,
      connected: true,
      order: this.st.memberSeq,
      discAt: null,
    };
    this.defaultSeat(m);
    this.st.members.push(m);
    if (!this.member(this.st.hostId) || !this.member(this.st.hostId)!.connected) this.st.hostId = id;
    this.send(id, { t: 'welcome', playerId: id, token: m.token, roomCode: this.st.code });
    this.sendGiftsIfNeeded(m);
    this.dirty();
    return { playerId: id, out: this.finish(now) };
  }

  handle(playerId: string, msg: ClientMsg, now: number): EngineOutput[] {
    this.begin();
    const m = this.member(playerId);
    if (!m) {
      this.error(playerId, 'forbidden', 'unknown player');
      return this.finish(now);
    }
    if (!isObj(msg) || typeof msg.t !== 'string') {
      this.error(playerId, 'bad_message', 'bad message');
      return this.finish(now);
    }
    switch (msg.t) {
      case 'settings':
        this.onSettings(m, msg.settings, now);
        break;
      case 'seat':
        this.onSeat(m, msg.role, msg.team);
        break;
      case 'ready':
        if (this.st.phase !== 'lobby') this.error(m.id, 'bad_phase', 'lobby only');
        else {
          m.ready = msg.ready === true;
          this.dirty();
        }
        break;
      case 'orientation':
        m.landscape = msg.landscape === true;
        if (this.st.phase === 'rotate') this.checkRotate(now);
        if (this.st.phase === 'lobby' || this.st.phase === 'rotate') this.dirty();
        break;
      case 'start':
        this.onStart(m, now);
        break;
      case 'vote':
        this.onVote(m, msg.objectIds, msg.criterionIds);
        break;
      case 'action':
        this.onAction(m, msg.giftId, msg.ops, now);
        break;
      case 'undo':
        this.onUndo(m, msg.giftId, msg.opId);
        break;
      case 'judgeScore':
        this.onJudgeScore(m, msg.team, msg.scores, now);
        break;
      case 'finish':
        this.onFinish(m, now);
        break;
      case 'hostDecision':
        this.onHostDecision(m, msg.decision, now);
        break;
      case 'backToLobby':
        if (m.id !== this.st.hostId) this.error(m.id, 'not_host', 'host only');
        else if (this.st.phase !== 'reveal') this.error(m.id, 'bad_phase', 'reveal only');
        else this.resetToLobby();
        break;
      case 'leave':
        this.onLeave(m, now);
        break;
      default:
        this.error(m.id, 'bad_message', 'unknown message');
    }
    return this.finish(now);
  }

  disconnect(playerId: string, now: number): EngineOutput[] {
    this.begin();
    const m = this.member(playerId);
    if (!m || !m.connected) return this.finish(now);
    m.connected = false;
    m.discAt = now;
    if (this.st.phase === 'lobby') m.ready = false;
    this.transferHost();
    if (PAUSE_PHASES.includes(this.st.phase) && this.isStationPlayer(m)) this.pause(m.id, now);
    if (this.st.phase === 'judge' && m.role === 'judge') this.maybeFinishJudge(now);
    if (this.st.phase === 'rotate') this.checkRotate(now);
    this.dirty();
    return this.finish(now);
  }

  tick(now: number): EngineOutput[] {
    this.begin();
    for (let guard = 0; guard < 2000; guard++) {
      const p = this.st.paused;
      if (p) {
        if (!p.awaitingHost && now >= p.until) {
          p.awaitingHost = true;
          this.dirty();
        }
        break;
      }
      const d = this.st.deadline;
      if (d === null || now < d) break;
      this.onDeadline(d, now);
    }
    return this.finish(now);
  }

  nextDeadline(): number | null {
    const p = this.st.paused;
    if (p) return p.awaitingHost ? null : p.until;
    return this.st.deadline;
  }

  /** Current phase (cheap; used by the DO to decide persistence batching). */
  phase(): Phase {
    return this.st.phase;
  }

  isEmpty(): boolean {
    return !this.st.members.some((m) => m.connected);
  }

  serialize(): string {
    return JSON.stringify(this.st);
  }

  // ───────────────────────── Lobby handlers ─────────────────────────
  private onSettings(m: Member, raw: unknown, now: number): void {
    if (m.id !== this.st.hostId) return this.error(m.id, 'not_host', 'host only');
    if (this.st.phase !== 'lobby') return this.error(m.id, 'bad_phase', 'lobby only');
    if (!isObj(raw)) return this.error(m.id, 'invalid', 'settings');
    const next: Settings = { ...this.st.settings };
    const opts = SETTINGS_OPTIONS as Record<string, readonly number[]>;
    for (const [k, v] of Object.entries(raw)) {
      switch (k) {
        case 'mode':
          if (this.st.local) {
            if (v !== this.st.local) return this.error(m.id, 'invalid', 'mode is fixed');
          } else if (v !== 'coop' && v !== 'versus') return this.error(m.id, 'invalid', 'mode');
          next.mode = v as Mode;
          break;
        case 'versusType':
          if (v !== 'sequential' && v !== 'simultaneous') return this.error(m.id, 'invalid', 'versusType');
          next.versusType = v;
          break;
        case 'teamSize':
        case 'coopSize':
        case 'workSec':
        case 'objectCount':
        case 'voteSec':
        case 'judgeSec':
          if (typeof v !== 'number' || !opts[k].includes(v)) return this.error(m.id, 'invalid', k);
          next[k] = v;
          break;
        case 'freeObject':
          if (v !== null && !(OBJECT_IDS as readonly unknown[]).includes(v)) return this.error(m.id, 'invalid', k);
          next.freeObject = v as ObjectType | null;
          break;
        default:
          return this.error(m.id, 'invalid', `unknown setting ${k}`);
      }
    }
    this.st.settings = next;
    for (const x of this.st.members) x.ready = false;
    this.normalizeSeats();
    void now;
    this.dirty();
  }

  private onSeat(m: Member, role: unknown, team: unknown): void {
    if (this.st.phase !== 'lobby') return this.error(m.id, 'bad_phase', 'lobby only');
    if (role === 'player') {
      const t = this.st.settings.mode === 'versus' ? team : 0;
      if (t !== 0 && t !== 1) return this.error(m.id, 'invalid', 'team');
      if (this.playersInTeam(t, m.id) >= this.teamCapacity(t)) return this.error(m.id, 'room_full', 'team is full');
      m.role = 'player';
      m.team = t;
    } else if (role === 'judge' || role === 'spectator') {
      this.seatAsNonPlayer(m);
    } else return this.error(m.id, 'invalid', 'role');
    m.ready = false;
    this.dirty();
  }

  private onStart(m: Member, now: number): void {
    if (m.id !== this.st.hostId) return this.error(m.id, 'not_host', 'host only');
    if (this.st.phase !== 'lobby') return this.error(m.id, 'bad_phase', 'lobby only');
    const live = this.st.members.filter((x) => x.connected);
    if (live.some((x) => x.id !== this.st.hostId && !x.ready)) return this.error(m.id, 'not_ready', 'not everyone is ready');
    const s = this.st.settings;
    const cnt = (t: number) => live.filter((x) => x.role === 'player' && x.team === t).length;
    if (s.mode === 'versus') {
      if (cnt(0) !== s.teamSize || cnt(1) !== s.teamSize) return this.error(m.id, 'not_ready', 'team sizes');
      if (s.versusType === 'simultaneous' && !live.some((x) => x.role === 'judge')) {
        return this.error(m.id, 'not_ready', 'a judge is required');
      }
    } else if (s.mode === 'coop') {
      if (cnt(0) !== s.coopSize) return this.error(m.id, 'not_ready', 'team size');
    } else if (cnt(0) !== 1) return this.error(m.id, 'not_ready', 'player required');

    // Drop members who disconnected in the lobby (they can rejoin as spectators).
    this.st.members = live;
    this.startGame(now);
  }

  // ───────────────────────── Game setup ─────────────────────────
  private startGame(now: number): void {
    const s = this.st.settings;
    const teams = s.mode === 'versus' ? [0, 1] : [0];
    this.st.runs = teams.map((team) => {
      const roster = this.st.members
        .filter((x) => x.role === 'player' && x.team === team)
        .sort((a, b) => a.order - b.order);
      roster.forEach((x, i) => (x.station = i));
      return { team, stations: roster.map((x) => x.id), roster: roster.map((x) => x.id), queue: [] };
    });
    for (const x of this.st.members) {
      if (x.role !== 'player') x.station = null;
      x.ready = false;
    }
    this.st.gifts = {};
    this.st.votes = {};
    this.st.judgeScores = {};
    this.st.results = null;
    this.st.tick = 0;
    this.st.activeTeam = this.isSequential ? 0 : null;
    const singleTeam = this.st.runs.some((r) => r.roster.length === 1);
    this.st.criteriaCandidates = AUTO_IDS.filter((c) => !(singleTeam && c === 'together'));
    this.st.criteria = [];

    if (s.mode === 'free') {
      const obj = s.freeObject ?? OBJECT_IDS[this.randInt(OBJECT_IDS.length)];
      this.createGifts(0, [obj], null);
      this.setTotalTicks();
      this.enterRotate(now);
    } else if (this.isSimultaneous) {
      this.st.phase = 'vote';
      this.st.deadline = now + s.voteSec * 1000;
    } else {
      const levels = this.levelSequence(s.objectCount);
      if (this.isSequential) {
        const perLevel = this.levelPools();
        this.createGifts(0, this.dealObjects(levels, perLevel, 0), null);
        this.createGifts(1, this.dealObjects(levels, perLevel, 3), null);
      } else {
        this.createGifts(0, this.dealObjects(levels, this.levelPools(), 0), null);
      }
      this.st.criteria = this.pickRandom(this.st.criteriaCandidates, 3);
      this.setTotalTicks();
      this.enterRotate(now);
    }
    this.dirty();
  }

  /** Difficulty sequence with the exact 15/25/30/30 quota (largest remainder, random tie), shuffled. */
  private levelSequence(n: number): DifficultyLevel[] {
    const lv: DifficultyLevel[] = [1, 2, 3, 4];
    const raw = lv.map((l) => (n * DIFFICULTY_WEIGHTS[l]) / 100);
    const counts = raw.map(Math.floor);
    let rest = n - counts.reduce((a, b) => a + b, 0);
    const order = this.shuffle(lv.map((_, i) => i)).sort((a, b) => raw[b] - counts[b] - (raw[a] - counts[a]));
    for (const i of order) {
      if (rest <= 0) break;
      counts[i] += 1;
      rest -= 1;
    }
    const seq: DifficultyLevel[] = [];
    lv.forEach((l, i) => {
      for (let k = 0; k < counts[i]; k++) seq.push(l);
    });
    return this.shuffle(seq);
  }
  private levelPools(): Record<DifficultyLevel, ObjectType[]> {
    const pools = { 1: [], 2: [], 3: [], 4: [] } as Record<DifficultyLevel, ObjectType[]>;
    for (const o of OBJECTS) pools[o.level].push(o.id);
    for (const l of [1, 2, 3, 4] as DifficultyLevel[]) this.shuffle(pools[l]);
    return pools;
  }
  /** Deal objects per level round-robin; `offset` 3 makes team B differ from team A at every position. */
  private dealObjects(levels: DifficultyLevel[], pools: Record<DifficultyLevel, ObjectType[]>, offset: number): ObjectType[] {
    const used: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    return levels.map((l) => {
      const pool = pools[l];
      const o = pool[(used[l] + offset) % pool.length];
      used[l] += 1;
      return o;
    });
  }
  private pickRandom<T>(items: readonly T[], k: number): T[] {
    return this.shuffle([...items]).slice(0, k);
  }
  private createGifts(team: number, objects: ObjectType[], seeds: number[] | null): number[] {
    const r = this.run(team)!;
    const used: number[] = [];
    r.queue = objects.map((objectType, index) => {
      const seed = seeds ? seeds[index] : Math.floor(this.rand() * 2 ** 31);
      used.push(seed);
      const id = `g${team}-${index}`;
      this.st.gifts[id] = {
        id,
        objectType,
        seed,
        team,
        index,
        stage: 0,
        operations: [],
        snapshots: [],
        shipped: false,
      };
      return id;
    });
    return used;
  }
  private setTotalTicks(): void {
    const runs = this.activeRuns();
    this.st.totalTicks = Math.max(0, ...runs.map((r) => r.queue.length + r.stations.length - 1));
  }

  // ───────────────────────── Vote (simultaneous) ─────────────────────────
  private onVote(m: Member, objectIds: unknown, criterionIds: unknown): void {
    if (m.role !== 'judge') return this.error(m.id, 'forbidden', 'judges only');
    if (this.st.phase !== 'vote') return this.error(m.id, 'bad_phase', 'vote phase only');
    const need = this.st.settings.objectCount;
    const okList = (v: unknown, allowed: readonly string[], max: number): v is string[] =>
      Array.isArray(v) &&
      v.length <= max &&
      new Set(v).size === v.length &&
      v.every((x) => typeof x === 'string' && allowed.includes(x));
    if (!okList(objectIds, OBJECT_IDS, need)) return this.error(m.id, 'invalid', 'objects');
    if (!okList(criterionIds, this.st.criteriaCandidates, 3)) return this.error(m.id, 'invalid', 'criteria');
    this.st.votes[m.id] = { objectIds: objectIds as ObjectType[], criterionIds: criterionIds as AutoCriterionId[] };
    this.dirty();
  }
  /** Complete votes (exact counts) from current judges only. */
  private validVotes(): { objectIds: ObjectType[]; criterionIds: AutoCriterionId[] }[] {
    const need = this.st.settings.objectCount;
    return this.st.members
      .filter((x) => x.role === 'judge')
      .map((x) => this.st.votes[x.id])
      .filter((v) => v && v.objectIds.length === need && v.criterionIds.length === 3);
  }
  private tally<T extends string>(lists: T[][]): Partial<Record<T, number>> {
    const t: Partial<Record<T, number>> = {};
    for (const l of lists) for (const x of l) t[x] = (t[x] ?? 0) + 1;
    return t;
  }
  /** Top votes; ties random; shortfall filled randomly from the remaining candidates. */
  private selectTop<T extends string>(candidates: readonly T[], tally: Partial<Record<T, number>>, k: number): T[] {
    const voted = this.shuffle(candidates.filter((c) => (tally[c] ?? 0) > 0));
    voted.sort((a, b) => (tally[b] ?? 0) - (tally[a] ?? 0)); // stable → random among ties
    const picked = voted.slice(0, k);
    if (picked.length < k) {
      const rest = this.shuffle(candidates.filter((c) => !picked.includes(c)));
      picked.push(...rest.slice(0, k - picked.length));
    }
    return picked;
  }
  private finishVote(base: number): void {
    const votes = this.validVotes();
    const objects = this.selectTop(OBJECT_IDS, this.tally(votes.map((v) => v.objectIds)), this.st.settings.objectCount);
    this.shuffle(objects); // conveyor order (identical for both teams)
    this.st.criteria = this.selectTop(this.st.criteriaCandidates, this.tally(votes.map((v) => v.criterionIds)), 3);
    const seeds = this.createGifts(0, objects, null);
    this.createGifts(1, objects, seeds);
    this.setTotalTicks();
    this.st.phase = 'confirm';
    this.st.deadline = base + CONFIRM_SEC * 1000;
    this.dirty();
  }

  // ───────────────────────── Rotate / countdown / conveyor ─────────────────────────
  private enterRotate(now: number): void {
    this.st.phase = 'rotate';
    this.st.deadline = null;
    this.dirty();
    this.checkRotate(now);
  }
  private rotateRequired(): Member[] {
    return this.st.members.filter((x) => x.connected && ((x.role === 'player' && x.station !== null) || x.role === 'judge'));
  }
  private checkRotate(now: number): void {
    if (this.st.phase !== 'rotate' || this.st.paused) return;
    const req = this.rotateRequired();
    if (req.length === 0 || req.some((x) => !x.landscape)) return;
    if (this.st.settings.mode === 'free') this.startWork(now);
    else this.enterCountdown(now);
  }
  private enterCountdown(base: number): void {
    this.st.phase = 'countdown';
    this.st.tick = 0;
    this.st.deadline = base + COUNTDOWN_SEC * 1000;
    this.dirty();
  }
  private startWork(base: number): void {
    this.st.phase = 'work';
    this.st.deadline = this.st.settings.mode === 'free' ? null : base + this.st.settings.workSec * 1000;
    this.dirty();
  }
  /** Work timer ended: every gift leaves its station (snapshot), the last station ships. */
  private endWork(base: number): void {
    for (const r of this.activeRuns()) {
      for (let s = 0; s < r.stations.length; s++) {
        const g = this.slotGift(r, s);
        if (!g) continue;
        g.snapshots.push({
          giftId: g.id,
          station: s,
          opCount: g.operations.length,
          removedIds: g.operations.filter((o) => o.removed).map((o) => o.id),
          revision: g.snapshots.length + 1,
        });
        g.stage += 1;
        if (s === r.stations.length - 1) g.shipped = true;
      }
    }
    this.st.phase = 'transfer';
    this.st.deadline = base + TRANSFER_SEC * 1000;
    this.dirty();
  }
  private endTransfer(base: number): void {
    this.st.tick += 1;
    if (this.st.tick < this.st.totalTicks) return this.startWork(base);
    this.runFinished(base);
  }
  private runFinished(base: number): void {
    if (this.isSequential && this.st.activeTeam === 0) {
      this.st.activeTeam = 1;
      this.setTotalTicks();
      return this.enterCountdown(base);
    }
    // Judges still in the room (a temporary disconnect does not count as leaving; they can reconnect).
    if (this.isSimultaneous && this.st.members.some((x) => x.role === 'judge')) {
      this.st.phase = 'judge';
      this.st.deadline = base + this.st.settings.judgeSec * 1000;
      this.st.activeTeam = null;
      for (const x of this.st.members) if (x.connected) this.sendGiftsIfNeeded(x);
      this.dirty();
      return;
    }
    this.enterReveal(base);
  }
  private onDeadline(d: number, now: number): void {
    void now;
    switch (this.st.phase) {
      case 'vote':
        return this.finishVote(d);
      case 'confirm':
        return this.enterRotate(d);
      case 'countdown':
        return this.startWork(d);
      case 'work':
        return this.endWork(d);
      case 'transfer':
        return this.endTransfer(d);
      case 'judge':
        return this.enterReveal(d);
      default:
        this.st.deadline = null;
    }
  }

  // ───────────────────────── Actions ─────────────────────────
  private isStationPlayer(m: Member): boolean {
    return m.role === 'player' && m.station !== null && m.team !== null;
  }
  /** The member's current gift if they may edit it now. */
  private editableGift(m: Member, giftId: unknown): Gift | null {
    if (!this.isStationPlayer(m) || !this.isRunActive(m.team!)) return null;
    const r = this.run(m.team!);
    if (!r || r.stations[m.station!] !== m.id) return null;
    const g = this.slotGift(r, m.station!);
    return g && g.id === giftId ? g : null;
  }
  private opRecipients(g: Gift): string[] {
    const r = this.run(g.team);
    const station = this.st.tick - g.index;
    const holder = r && station >= 0 && station < r.stations.length ? r.stations[station] : null;
    const ids = new Set<string>();
    if (holder) ids.add(holder);
    for (const x of this.st.members) if (x.connected && this.seesFactory(x)) ids.add(x.id);
    return [...ids].filter((id) => this.member(id)?.connected);
  }
  private checkWork(m: Member): boolean {
    if (m.role !== 'player') {
      this.error(m.id, 'forbidden', 'players only');
      return false;
    }
    if (this.st.phase !== 'work' || this.st.paused) {
      this.error(m.id, 'bad_phase', 'work phase only');
      return false;
    }
    return true;
  }
  private onAction(m: Member, giftId: unknown, ops: unknown, now: number): void {
    if (!this.checkWork(m)) return;
    const g = this.editableGift(m, giftId);
    if (!g) return this.error(m.id, 'forbidden', 'not your current gift');
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > LIMITS.maxOpsPerMessage) {
      return this.error(m.id, 'invalid', 'ops size');
    }
    const drafts = [];
    for (const raw of ops) {
      const d = validateDraft(raw, g.id);
      if (!d) return this.error(m.id, 'invalid', 'operation');
      drafts.push(d);
    }
    const seen = new Set(g.operations.map((o) => o.id));
    const fresh = drafts.filter((d) => {
      if (seen.has(d.id)) return false; // duplicate op id → ignored
      seen.add(d.id);
      return true;
    });
    if (fresh.length === 0) return;
    if (g.operations.length + fresh.length > LIMITS.maxOpsPerGift) return this.error(m.id, 'invalid', 'gift is full');
    const stamped: Operation[] = fresh.map((d) => ({
      ...d,
      author: m.id,
      station: m.station!,
      removed: false,
      seq: g.operations.length,
      t: now,
    }));
    // seq must be increasing within the gift
    stamped.forEach((o, i) => (o.seq = g.operations.length + i));
    // Paper 'box': the authority decides fit from the gift's earlier live boxes (including earlier
    // ops of this same message). Fit is fixed at placement: undoing an inner box later does not recompute it.
    // Closed boxes (snug/loose) cover the whole surface; open/torn keep the client's (validated) cells.
    stamped.forEach((o, i) => {
      if (o.tool !== 'paper' || o.variant !== 'box' || !o.geometry.box) return;
      const before = g.operations.concat(stamped.slice(0, i));
      const fit = boxFitFor(g.objectType, o.geometry.box.shape, o.geometry.box.size, before);
      o.geometry = { ...o.geometry, box: { ...o.geometry.box, fit } };
      if (fit === 'snug' || fit === 'loose') o.geometry.cells = ALL_CELLS.slice();
    });
    g.operations.push(...stamped);
    for (const to of this.opRecipients(g)) this.send(to, { t: 'ops', giftId: g.id, ops: stamped });
  }
  private onUndo(m: Member, giftId: unknown, opId: unknown): void {
    if (!this.checkWork(m)) return;
    const g = this.editableGift(m, giftId);
    if (!g) return this.error(m.id, 'forbidden', 'not your current gift');
    const op = g.operations.find((o) => o.id === opId);
    if (!op) return this.error(m.id, 'invalid', 'unknown operation');
    if (op.author !== m.id) return this.error(m.id, 'forbidden', 'not your operation');
    if (op.removed) return;
    op.removed = true;
    for (const to of this.opRecipients(g)) this.send(to, { t: 'ops', giftId: g.id, ops: [op] });
  }
  private onFinish(m: Member, now: number): void {
    if (this.st.settings.mode !== 'free') return this.error(m.id, 'bad_phase', 'free mode only');
    if (!this.checkWork(m)) return;
    if (!this.isStationPlayer(m)) return this.error(m.id, 'forbidden', 'players only');
    this.endWork(now);
    this.enterReveal(now);
  }

  // ───────────────────────── Judge ─────────────────────────
  private onJudgeScore(m: Member, team: unknown, scores: unknown, now: number): void {
    if (m.role !== 'judge') return this.error(m.id, 'forbidden', 'judges only');
    if (this.st.phase !== 'judge') return this.error(m.id, 'bad_phase', 'judge phase only');
    if (typeof team !== 'number' || !this.run(team)) return this.error(m.id, 'invalid', 'team');
    if (!isObj(scores) || Object.keys(scores).length !== JUDGE_IDS.length) return this.error(m.id, 'invalid', 'scores');
    const clean = {} as Record<JudgeCriterionId, number>;
    for (const c of JUDGE_IDS) {
      const v = scores[c];
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 100) return this.error(m.id, 'invalid', c);
      clean[c] = v as number;
    }
    (this.st.judgeScores[m.id] ??= {})[team] = clean;
    this.dirty();
    this.maybeFinishJudge(now);
  }
  private judgeComplete(id: string): boolean {
    const s = this.st.judgeScores[id];
    return !!s && this.st.runs.every((r) => !!s[r.team]);
  }
  /**
   * Early end of the judge phase: every judge has left (auto scores only), or every connected judge has
   * submitted both teams (at least one connected). If all judges are only disconnected, wait for them
   * until the deadline instead of ending (temporary network drops must not skip judging).
   */
  private maybeFinishJudge(now: number): void {
    if (this.st.phase !== 'judge') return;
    const judges = this.st.members.filter((x) => x.role === 'judge');
    if (judges.length === 0) return this.enterReveal(now);
    const live = judges.filter((x) => x.connected);
    if (live.length > 0 && live.every((x) => this.judgeComplete(x.id))) this.enterReveal(now);
  }

  // ───────────────────────── Reveal / results ─────────────────────────
  private enterReveal(base: number): void {
    this.st.phase = 'reveal';
    this.st.deadline = null;
    this.st.activeTeam = null;
    this.st.results = this.st.settings.mode === 'free' ? null : this.computeResults(base);
    for (const x of this.st.members) if (x.connected) this.sendGiftsIfNeeded(x);
    this.dirty();
  }
  private teamGifts(team: number): Gift[] {
    const r = this.run(team);
    return r ? r.queue.map((id) => this.st.gifts[id]) : [];
  }
  /**
   * Bulk gifts (ServerMsg 'gifts', one message per team): judges on entering judge, everyone on
   * entering reveal, and again to a member who (re)joins during those phases. `state` never carries them.
   */
  private sendGiftsIfNeeded(m: Member): void {
    const scope = this.st.phase === 'reveal' ? 'gallery' : this.st.phase === 'judge' && m.role === 'judge' ? 'judging' : null;
    if (!scope) return;
    for (const r of this.st.runs) this.send(m.id, { t: 'gifts', scope, team: r.team, gifts: this.teamGifts(r.team) });
  }
  private computeResults(now: number): Results {
    const criteria = this.st.criteria;
    // Judges still in the room with complete submissions (both teams).
    const judges = this.isSimultaneous
      ? this.st.members.filter((x) => x.role === 'judge' && this.judgeComplete(x.id)).map((x) => x.id)
      : [];
    const teams: TeamResult[] = this.st.runs.map((r) => {
      const scored = computeTeamAutoScores(this.teamGifts(r.team), criteria, r.roster);
      const auto: Score[] = criteria.map((c) => ({
        team: r.team,
        criterion: c,
        value: scored.find((x) => x.criterion === c)?.value ?? 0,
      }));
      const judge: Score[] =
        judges.length === 0
          ? []
          : JUDGE_IDS.map((c) => ({
              team: r.team,
              criterion: c,
              value: Math.round(judges.reduce((sum, j) => sum + this.st.judgeScores[j][r.team]![c], 0) / judges.length),
            }));
      const total = [...auto, ...judge].reduce((s, x) => s + x.value, 0);
      return { team: r.team, auto, judge, total };
    });
    const best = Math.max(...teams.map((t) => t.total));
    const withJudge = judges.length > 0;
    return {
      criteria: [...criteria],
      teams,
      winners: teams.filter((t) => t.total === best).map((t) => t.team),
      maxTotal: withJudge ? 600 : 300,
      revealStartedAt: now,
      rows: [
        ...criteria.map((criterion) => ({ kind: 'auto' as const, criterion })),
        ...(withJudge ? JUDGE_IDS.map((criterion) => ({ kind: 'judge' as const, criterion })) : []),
      ],
    };
  }
  private resetToLobby(): void {
    const st = this.st;
    st.phase = 'lobby';
    st.deadline = null;
    st.paused = null;
    st.runs = [];
    st.activeTeam = null;
    st.tick = 0;
    st.totalTicks = 0;
    st.gifts = {};
    st.criteria = [];
    st.votes = {};
    st.judgeScores = {};
    st.results = null;
    st.members = st.members.filter((x) => x.connected);
    for (const x of st.members) {
      x.ready = false;
      x.station = null;
    }
    this.transferHost();
    this.normalizeSeats();
    this.dirty();
  }

  // ───────────────────────── Disconnect / pause / leave ─────────────────────────
  private pause(playerId: string, now: number): void {
    if (this.st.paused) return;
    const until = now + DISCONNECT_PAUSE_SEC * 1000;
    this.st.paused = {
      reason: 'disconnect',
      playerId,
      until,
      awaitingHost: false,
      remaining: this.st.deadline === null ? null : Math.max(0, this.st.deadline - now),
    };
    this.st.deadline = null;
    this.dirty();
  }
  private resume(now: number): void {
    const p = this.st.paused;
    if (!p) return;
    this.st.paused = null;
    this.st.deadline = p.remaining === null ? null : now + p.remaining;
    this.dirty();
    // Another station player still offline → pause again (remaining window from their own disconnect).
    const other = this.st.members.find((x) => !x.connected && this.isStationPlayer(x));
    if (other && PAUSE_PHASES.includes(this.st.phase)) {
      const until = Math.max(now, (other.discAt ?? now) + DISCONNECT_PAUSE_SEC * 1000);
      this.st.paused = {
        reason: 'disconnect',
        playerId: other.id,
        until,
        awaitingHost: false,
        remaining: this.st.deadline === null ? null : Math.max(0, this.st.deadline - now),
      };
      this.st.deadline = null;
      return;
    }
    if (this.st.phase === 'rotate') this.checkRotate(now);
  }
  /** Seat becomes empty: gifts pass through that station. */
  private vacate(m: Member): void {
    if (this.isStationPlayer(m)) {
      const r = this.run(m.team!);
      if (r && r.stations[m.station!] === m.id) r.stations[m.station!] = null;
    }
    m.role = 'spectator';
    m.team = null;
    m.station = null;
  }
  private onHostDecision(m: Member, decision: unknown, now: number): void {
    if (m.id !== this.st.hostId) return this.error(m.id, 'not_host', 'host only');
    if (!this.st.paused || !this.st.paused.awaitingHost) return this.error(m.id, 'bad_phase', 'no pending decision');
    if (decision === 'continue') {
      for (const x of this.st.members) if (!x.connected && this.isStationPlayer(x)) this.vacate(x);
      this.resume(now);
    } else if (decision === 'end') {
      this.resetToLobby();
    } else this.error(m.id, 'invalid', 'decision');
  }
  private onLeave(m: Member, now: number): void {
    const wasStation = this.isStationPlayer(m);
    if (PLAY_PHASES.includes(this.st.phase) || this.st.phase === 'reveal') this.vacate(m);
    this.st.members = this.st.members.filter((x) => x.id !== m.id);
    delete this.st.votes[m.id];
    if (this.st.phase !== 'reveal') delete this.st.judgeScores[m.id];
    this.send(m.id, { t: 'closed', reason: 'left' });
    this.transferHost();
    if (this.st.paused && this.st.paused.playerId === m.id) this.resume(now);
    else if (wasStation && this.st.phase === 'rotate') this.checkRotate(now);
    if (this.st.phase === 'judge') this.maybeFinishJudge(now);
    if (this.st.phase === 'rotate') this.checkRotate(now);
    this.dirty();
  }

  // ───────────────────────── Role-filtered view ─────────────────────────
  viewFor(playerId: string, now: number): ClientView {
    const st = this.st;
    const m = this.member(playerId);
    const me: Player = m
      ? this.toPlayer(m)
      : { id: playerId, nickname: '', role: 'spectator', team: null, station: null, ready: false, landscape: false, connected: false, isHost: false };
    const role = me.role;
    const phase = st.phase;
    const conveyor = phase === 'countdown' || phase === 'work' || phase === 'transfer';

    let myGift: Gift | null = null;
    if (m && phase === 'work' && this.isStationPlayer(m) && this.isRunActive(m.team!)) {
      const r = this.run(m.team!);
      if (r && r.stations[m.station!] === m.id) myGift = this.slotGift(r, m.station!);
    }

    let factory: FactoryView | null = null;
    if (m && conveyor && this.seesFactory(m)) factory = this.factoryView();

    const judgeIds = st.members.filter((x) => x.role === 'judge');
    const votedCount = this.validVotes().length;
    let vote: ClientView['vote'] = null;
    if (role === 'judge' && phase === 'vote') {
      const valid = this.validVotes();
      const mine = st.votes[playerId];
      vote = {
        candidates: [...OBJECT_IDS],
        criteriaCandidates: [...st.criteriaCandidates],
        needObjects: st.settings.objectCount,
        needCriteria: 3,
        mine: mine ? { objectIds: [...mine.objectIds], criterionIds: [...mine.criterionIds] } : null,
        objectTally: this.tally(valid.map((v) => v.objectIds)),
        criterionTally: this.tally(valid.map((v) => v.criterionIds)),
        votedCount,
        judgeCount: judgeIds.length,
      };
    }
    const voteProgress =
      role !== 'judge' && (phase === 'vote' || phase === 'confirm') && this.isSimultaneous
        ? { votedCount, judgeCount: judgeIds.length }
        : null;

    const confirmed =
      role === 'judge' && this.isSimultaneous && ['confirm', 'rotate', 'countdown', 'work', 'transfer', 'judge'].includes(phase)
        ? { objects: this.teamGifts(0).map((g) => g.objectType), criteria: [...st.criteria] }
        : null;

    let judging: ClientView['judging'] = null;
    if (role === 'judge' && phase === 'judge') {
      judging = {
        gifts: {}, // delivered via ServerMsg 'gifts' (scope 'judging')
        mine: { ...(st.judgeScores[playerId] ?? {}) },
        submittedCount: judgeIds.filter((x) => this.judgeComplete(x.id)).length,
        judgeCount: judgeIds.length,
      };
    }

    const pausedView: PauseInfo | null = st.paused
      ? { reason: st.paused.reason, playerId: st.paused.playerId, until: st.paused.until, awaitingHost: st.paused.awaitingHost }
      : null;

    return {
      roomCode: st.code,
      serverNow: now,
      phase,
      settings: { ...st.settings },
      hostId: st.hostId,
      me,
      players: [...st.members].sort((a, b) => a.order - b.order).map((x) => this.toPlayer(x)),
      deadline: st.paused ? null : st.deadline,
      paused: pausedView,
      round: {
        activeTeam: st.activeTeam,
        tick: st.tick,
        totalTicks: st.totalTicks,
        draining: st.runs.length > 0 && st.tick >= this.objectCount(),
      },
      notLandscape: phase === 'rotate' ? this.rotateRequired().filter((x) => !x.landscape).map((x) => x.id) : [],
      myGift,
      factory,
      vote,
      voteProgress,
      confirmed,
      judging,
      results: phase === 'reveal' ? st.results : null,
      gallery: null, // delivered via ServerMsg 'gifts' (scope 'gallery')
    };
  }

  private factoryView(): FactoryView {
    const stations: StationView[] = [];
    const gifts: Record<string, Gift> = {};
    const shippedCount: Record<number, number> = {};
    const totalCount: Record<number, number> = {};
    // During transfer, gifts are shown at the station they are moving to (tick + 1).
    const tick = this.st.phase === 'transfer' ? this.st.tick + 1 : this.st.tick;
    for (const r of this.st.runs) {
      const active = this.isRunActive(r.team) && this.st.phase !== 'countdown';
      for (let s = 0; s < r.stations.length; s++) {
        const g = active ? this.slotGift(r, s, tick) : null;
        if (g) gifts[g.id] = g;
        stations.push({ team: r.team, station: s, playerId: r.stations[s], giftId: g ? g.id : null });
      }
      shippedCount[r.team] = r.queue.filter((id) => this.st.gifts[id].shipped).length;
      totalCount[r.team] = r.queue.length;
    }
    return { stations, gifts, shippedCount, totalCount };
  }
}

/** Engine plus the role-filtered view builder (used by hosts that need to resend state). */
export type GameEngineApi = Engine & { viewFor(playerId: string, now: number): ClientView; phase(): Phase };

export function createEngine(opts: CreateEngineOptions): GameEngineApi {
  const local = opts.mode === 'single' || opts.mode === 'free' ? opts.mode : null;
  const st: State = {
    v: 1,
    code: opts.code,
    rng: opts.seed >>> 0,
    createdAt: opts.now,
    local,
    settings: defaultSettings(opts.mode ?? 'coop'),
    phase: 'lobby',
    hostId: '',
    members: [],
    memberSeq: 0,
    deadline: null,
    paused: null,
    runs: [],
    activeTeam: null,
    tick: 0,
    totalTicks: 0,
    gifts: {},
    criteria: [],
    criteriaCandidates: [...AUTO_IDS],
    votes: {},
    judgeScores: {},
    results: null,
  };
  return new GameEngine(st);
}

export function restoreEngine(serialized: string): GameEngineApi {
  const st = JSON.parse(serialized) as State;
  if (!st || st.v !== 1 || typeof st.code !== 'string' || !Array.isArray(st.members)) {
    throw new Error('invalid engine state');
  }
  return new GameEngine(st);
}

/** Room creation time (ms) from a serialized state, for host-side expiry checks. */
export function serializedCreatedAt(serialized: string): number | null {
  try {
    const st = JSON.parse(serialized) as Partial<State>;
    return typeof st.createdAt === 'number' ? st.createdAt : null;
  } catch {
    return null;
  }
}
