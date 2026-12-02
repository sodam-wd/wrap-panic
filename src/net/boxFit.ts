// Box fit feedback: detect when the authority stamps one of my pending 'box' paper ops. Pure.
import type { BoxFit } from '@shared/constants';
import type { Operation, OperationDraft } from '@shared/types';
import { isProvisional } from './merge';

export interface BoxFitEvent {
  opId: string;
  fit: BoxFit;
  at: number;
}

export function isBoxDraft(d: Pick<OperationDraft, 'tool' | 'variant' | 'geometry'>): boolean {
  return d.tool === 'paper' && d.variant === 'box' && !!d.geometry.box;
}

/**
 * Ops in `ops` that are authority-stamped versions of ids in `pending` (my box drafts awaiting the authority).
 * Matched ids are removed from `pending` so each box triggers feedback once (also across reconnect full states).
 */
export function takeStampedBoxFits(pending: Set<string>, ops: readonly Operation[] | undefined, now: number): BoxFitEvent[] {
  if (!pending.size || !ops) return [];
  const out: BoxFitEvent[] = [];
  for (const op of ops) {
    if (!pending.has(op.id) || isProvisional(op)) continue;
    pending.delete(op.id);
    const fit = op.geometry.box?.fit;
    if (!op.removed && fit) out.push({ opId: op.id, fit, at: now });
  }
  return out;
}
