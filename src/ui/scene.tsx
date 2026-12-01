// Bridge to the public 3D API (src/scene/index.ts) + graphics preference resolution.
import { useMemo } from 'react';
import { autoGraphicsLevel, type GraphicsLevel } from '../scene';
import { useNet } from '../net/store';

export { FactoryCanvas, GiftPreviewCanvas, ObjectThumbnail, WorkbenchCanvas, renderGiftToCanvas } from '../scene';
export type { GraphicsLevel } from '../scene';

/** prefs.graphics 'auto' → device-based level. */
export function useGraphicsLevel(): GraphicsLevel {
  const g = useNet((s) => s.prefs.graphics);
  return useMemo(() => (g === 'auto' ? autoGraphicsLevel() : g), [g]);
}
