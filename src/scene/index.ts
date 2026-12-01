// Public API of the 3D layer. The UI imports only from here.
export { WorkbenchCanvas, type WorkbenchCanvasProps } from './Workbench';
export { FactoryCanvas, type FactoryCanvasProps } from './Factory';
export { GiftPreviewCanvas, ObjectThumbnail, type GiftPreviewCanvasProps, type ObjectThumbnailProps } from './Preview';
export { renderGiftToCanvas, objectThumbnailUrl, type RenderGiftOptions } from './offscreen';
export { getSurfaceSamples } from './objects/surface';
export { autoGraphicsLevel, type GraphicsLevel } from './quality';
export { DEFAULT_TOOL_OPTIONS, TOOL_SIZE_RANGES, type ToolOptions } from '../game/toolOptions';
