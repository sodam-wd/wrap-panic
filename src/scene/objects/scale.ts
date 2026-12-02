// Real-world size of the 24 objects. Pure data (no three.js) so the op builder / tests can use it.
// Geometry, surface samples, cells and scoring stay in the normalized local space (object radius 1);
// renderers scale the whole gift by OBJECT_SCALE so objects show their (compressed) real size order.
import type { ObjectType } from '../../../shared/objects';

/** Largest real dimension in cm. */
export const OBJECT_REAL_CM: Record<ObjectType, number> = {
  dice: 2,
  smartphone: 15,
  chocolate: 15,
  broccoli: 18,
  giftbox: 20,
  cookietin: 20,
  banana: 20,
  mug: 12,
  soccerball: 22,
  book: 24,
  bottle: 25,
  kettle: 25,
  sneaker: 28,
  watermelon: 30,
  cactus: 30,
  teddybear: 35,
  fryingpan: 45,
  octopus: 60,
  umbrella: 80,
  chair: 90,
  toilet: 75,
  guitar: 100,
  flamingo: 100,
  fridge: 180,
};

/** Compression of the ~90x real range: sqrt(cm / 180), at least 0.18 (order is preserved). */
export const SCALE_EXPONENT = 0.5;
export const SCALE_MIN = 0.18;

/** World radius of each object (local radius 1 → world OBJECT_SCALE). Fridge = 1. */
export const OBJECT_SCALE: Record<ObjectType, number> = Object.fromEntries(
  Object.entries(OBJECT_REAL_CM).map(([id, cm]) => [id, Math.round(Math.max(SCALE_MIN, Math.pow(cm / 180, SCALE_EXPONENT)) * 1000) / 1000]),
) as Record<ObjectType, number>;
