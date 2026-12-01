// Engine contract. Implemented in shared/engine/index.ts.
// Pure, deterministic given (seed, inputs, now). No timers, no I/O: the host (Durable Object or
// browser LocalTransport) calls tick() at/after nextDeadline() and delivers outputs.
import type { ClientMsg, ServerMsg } from '../protocol';
import type { Mode } from '../types';

export interface EngineOutput {
  to: string; // playerId
  msg: ServerMsg;
}

export interface Engine {
  readonly code: string;
  /** Handle a `join` (new or reconnect via token). Returns assigned playerId (null if rejected) and outputs. */
  join(msg: Extract<ClientMsg, { t: 'join' }>, now: number): { playerId: string | null; out: EngineOutput[] };
  handle(playerId: string, msg: ClientMsg, now: number): EngineOutput[];
  disconnect(playerId: string, now: number): EngineOutput[];
  tick(now: number): EngineOutput[];
  nextDeadline(): number | null;
  /** True when no connected members remain (room may be deleted). */
  isEmpty(): boolean;
  serialize(): string;
}

export interface CreateEngineOptions {
  code: string;
  seed: number;
  now: number;
  /** Local single/free rooms: fixed mode, no lobby seating needed. */
  mode?: Mode;
}
