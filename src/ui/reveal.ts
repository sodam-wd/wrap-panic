// Pure reveal-timeline math for the result screen (rows revealed top→bottom every REVEAL_STEP_SEC).
import { REVEAL_STEP_SEC } from '@shared/constants';
import type { Results } from '@shared/types';

export function rowValue(results: Results, rowIndex: number, team: number): number {
  const row = results.rows[rowIndex];
  const t = results.teams.find((x) => x.team === team);
  if (!row || !t) return 0;
  const list = row.kind === 'auto' ? t.auto : t.judge;
  return list.find((s) => s.criterion === row.criterion)?.value ?? 0;
}

/** Number of rows visible at server time `now` (first row after one step). */
export function shownRows(results: Results, now: number): number {
  const k = Math.floor((now - results.revealStartedAt) / (REVEAL_STEP_SEC * 1000));
  return Math.max(0, Math.min(results.rows.length, k));
}

export function runningTotals(results: Results, shown: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (const t of results.teams) {
    let sum = 0;
    for (let i = 0; i < shown; i++) sum += rowValue(results, i, t.team);
    out[t.team] = sum;
  }
  return out;
}

/** Unique leader team after `shown` rows, or null for a tie / no rows. */
export function leaderAfter(results: Results, shown: number): number | null {
  if (shown <= 0 || results.teams.length < 2) return null;
  const totals = runningTotals(results, shown);
  const entries = Object.entries(totals).map(([k, v]) => [Number(k), v] as const);
  const max = Math.max(...entries.map((e) => e[1]));
  const top = entries.filter((e) => e[1] === max);
  return top.length === 1 ? top[0][0] : null;
}

/** True if revealing row `shown-1` flipped a unique leader to a different unique leader (역전). */
export function isReversalAt(results: Results, shown: number): boolean {
  if (shown < 2) return false;
  const before = leaderAfter(results, shown - 1);
  const after = leaderAfter(results, shown);
  return before !== null && after !== null && before !== after;
}

/** Ms until the next row reveal, or null when all rows are shown. */
export function msToNextRow(results: Results, now: number): number | null {
  const shown = shownRows(results, now);
  if (shown >= results.rows.length) return null;
  return results.revealStartedAt + (shown + 1) * REVEAL_STEP_SEC * 1000 - now;
}
