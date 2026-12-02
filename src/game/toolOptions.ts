// Tool option state shape used by the toolbar UI and the 3D workbench.
import type { BoxShape, PatternId, RibbonType, StickerId, TapeType } from '../../shared/constants';

export interface ToolOptions {
  /**
   * color = MATERIAL_COLORS index; size = patch footprint radius (0.15..1, object radius = 1).
   * mode 'box': boxShape + boxSize (1..5) — the box uses the same color/pattern as the paper.
   * rotDeg (all decoration tools): user rotation offset in degrees, multiple of ROTATE_STEP_DEG, -180..180,
   * added to the camera-derived rot (patch / tape tap / ribbon / sticker / pen text). 90 on a band ribbon = 가로.
   */
  paper: { color: number; pattern: PatternId; mode: 'full' | 'patch' | 'box'; size: number; boxShape: BoxShape; boxSize: number; rotDeg: number };
  tape: { type: TapeType; color: number; rotDeg: number };
  ribbon: { type: RibbonType; color: number; rotDeg: number };
  /** size = sticker width (0.2..1). */
  sticker: { id: StickerId; size: number; rotDeg: number };
  /** width = PEN_WIDTHS index (0..3); text max LIMITS.penTextMax. */
  pen: { color: number; width: number; mode: 'draw' | 'text'; text: string; rotDeg: number };
  /** size = cut radius (0.1..0.8). */
  scissors: { size: number };
}

export const DEFAULT_TOOL_OPTIONS: ToolOptions = {
  paper: { color: 0, pattern: 'stripe', mode: 'full', size: 0.45, boxShape: 'cube', boxSize: 3, rotDeg: 0 },
  tape: { type: 'clear', color: 10, rotDeg: 0 },
  ribbon: { type: 'butterfly', color: 0, rotDeg: 0 },
  sticker: { id: 'star', size: 0.4, rotDeg: 0 },
  pen: { color: 15, width: 1, mode: 'draw', text: '', rotDeg: 0 },
  scissors: { size: 0.3 },
};

/** Size ranges for UI sliders (clamped again when building operations). */
export const TOOL_SIZE_RANGES = {
  paper: { min: 0.15, max: 1 },
  sticker: { min: 0.2, max: 1 },
  scissors: { min: 0.1, max: 0.8 },
} as const;
