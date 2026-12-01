// Tool option state shape used by the toolbar UI and the 3D workbench.
import type { PatternId, RibbonType, StickerId, TapeType } from '../../shared/constants';

export interface ToolOptions {
  /** color = MATERIAL_COLORS index; size = patch footprint radius (0.15..1, object radius = 1). */
  paper: { color: number; pattern: PatternId; mode: 'full' | 'patch'; size: number };
  tape: { type: TapeType; color: number };
  ribbon: { type: RibbonType; color: number };
  /** size = sticker width (0.2..1). */
  sticker: { id: StickerId; size: number };
  /** width = PEN_WIDTHS index (0..3); text max LIMITS.penTextMax. */
  pen: { color: number; width: number; mode: 'draw' | 'text'; text: string };
  /** size = cut radius (0.1..0.8). */
  scissors: { size: number };
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  paper: { color: 0, pattern: 'stripe', mode: 'full', size: 0.45 },
  tape: { type: 'clear', color: 10 },
  ribbon: { type: 'butterfly', color: 0 },
  sticker: { id: 'star', size: 0.4 },
  pen: { color: 15, width: 1, mode: 'draw', text: '' },
  scissors: { size: 0.3 },
};

/** Size ranges for UI sliders (clamped again when building operations). */
export const TOOL_SIZE_RANGES = {
  paper: { min: 0.15, max: 1 },
  sticker: { min: 0.2, max: 1 },
  scissors: { min: 0.1, max: 0.8 },
} as const;
