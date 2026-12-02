// Box fit contract. BOX_FIT_LEVEL values are generated from the real geometry
// and locked by a test so server and client agree without Three.js.
import { BOX_SIZES, type BoxFit, type BoxShape } from './constants';
import type { ObjectType } from './objects';
import type { Operation } from './types';

/**
 * Smallest box size level (1..5) of each shape that fully contains the normalized object (radius ≤ 1).
 * All shapes share the same outer size per level (same ratio; only the shape differs), so narrow shapes
 * hold less. 6 = does not fit even at level 5 (best result 'open'). Every object fits some shape at ≤ 5.
 * GENERATED from the real geometry (src/game/boxGeom.ts solids × src/scene/objects models);
 * src/game/boxGeom.test.ts recomputes it and fails if this table and the geometry ever drift apart.
 */
export const BOX_FIT_LEVEL: Record<ObjectType, Record<BoxShape, number>> = {
  giftbox: { cube: 1, cylinder: 2, cone: 4, triPrism: 4, hexPrism: 2, pyramid: 3 },
  book: { cube: 2, cylinder: 3, cone: 3, triPrism: 5, hexPrism: 3, pyramid: 3 },
  chocolate: { cube: 2, cylinder: 2, cone: 2, triPrism: 5, hexPrism: 2, pyramid: 2 },
  cookietin: { cube: 2, cylinder: 2, cone: 3, triPrism: 5, hexPrism: 3, pyramid: 3 },
  smartphone: { cube: 2, cylinder: 2, cone: 3, triPrism: 2, hexPrism: 2, pyramid: 3 },
  dice: { cube: 1, cylinder: 1, cone: 2, triPrism: 2, hexPrism: 1, pyramid: 1 },
  mug: { cube: 1, cylinder: 1, cone: 3, triPrism: 3, hexPrism: 1, pyramid: 3 },
  bottle: { cube: 3, cylinder: 3, cone: 3, triPrism: 3, hexPrism: 3, pyramid: 3 },
  watermelon: { cube: 3, cylinder: 3, cone: 5, triPrism: 6, hexPrism: 4, pyramid: 5 },
  soccerball: { cube: 3, cylinder: 3, cone: 4, triPrism: 5, hexPrism: 3, pyramid: 4 },
  teddybear: { cube: 3, cylinder: 3, cone: 4, triPrism: 5, hexPrism: 3, pyramid: 4 },
  umbrella: { cube: 5, cylinder: 5, cone: 5, triPrism: 5, hexPrism: 5, pyramid: 5 },
  cactus: { cube: 3, cylinder: 3, cone: 4, triPrism: 4, hexPrism: 3, pyramid: 4 },
  broccoli: { cube: 2, cylinder: 2, cone: 3, triPrism: 4, hexPrism: 2, pyramid: 3 },
  guitar: { cube: 5, cylinder: 5, cone: 5, triPrism: 5, hexPrism: 5, pyramid: 5 },
  sneaker: { cube: 3, cylinder: 3, cone: 4, triPrism: 5, hexPrism: 3, pyramid: 4 },
  kettle: { cube: 2, cylinder: 2, cone: 4, triPrism: 5, hexPrism: 3, pyramid: 4 },
  chair: { cube: 4, cylinder: 4, cone: 6, triPrism: 6, hexPrism: 4, pyramid: 6 },
  toilet: { cube: 4, cylinder: 4, cone: 6, triPrism: 6, hexPrism: 4, pyramid: 6 },
  flamingo: { cube: 4, cylinder: 5, cone: 6, triPrism: 6, hexPrism: 5, pyramid: 6 },
  octopus: { cube: 4, cylinder: 4, cone: 4, triPrism: 6, hexPrism: 4, pyramid: 4 },
  fridge: { cube: 5, cylinder: 5, cone: 6, triPrism: 6, hexPrism: 5, pyramid: 6 },
  banana: { cube: 2, cylinder: 2, cone: 3, triPrism: 4, hexPrism: 2, pyramid: 3 },
  fryingpan: { cube: 4, cylinder: 4, cone: 4, triPrism: 6, hexPrism: 4, pyramid: 4 },
};

export const MAX_BOX_SIZE = BOX_SIZES[BOX_SIZES.length - 1];

/**
 * Geometric nesting (used by requiredBoxLevel): BOX_NEST_LEVEL[inner][outer][innerSize - 1] =
 * smallest level of the `outer` shape that holds a box of `inner` shape and size (same floor, strictly larger);
 * 6 = impossible. GENERATED from geometry (src/game/boxGeom.ts nestLevel), locked by src/game/boxGeom.test.ts.
 */
export const BOX_NEST_LEVEL: Record<BoxShape, Record<BoxShape, readonly number[]>> = {
  cube: { cube: [2, 3, 4, 5, 6], cylinder: [3, 4, 5, 6, 6], cone: [4, 5, 6, 6, 6], triPrism: [5, 6, 6, 6, 6], hexPrism: [3, 4, 5, 6, 6], pyramid: [4, 5, 6, 6, 6] },
  cylinder: { cube: [2, 3, 4, 5, 6], cylinder: [2, 3, 4, 5, 6], cone: [4, 5, 6, 6, 6], triPrism: [4, 5, 6, 6, 6], hexPrism: [2, 3, 4, 5, 6], pyramid: [4, 5, 6, 6, 6] },
  cone: { cube: [2, 3, 4, 5, 6], cylinder: [2, 3, 4, 5, 6], cone: [2, 3, 4, 5, 6], triPrism: [4, 5, 6, 6, 6], hexPrism: [2, 3, 4, 5, 6], pyramid: [2, 3, 4, 5, 6] },
  triPrism: { cube: [2, 3, 4, 5, 6], cylinder: [3, 4, 5, 6, 6], cone: [4, 5, 6, 6, 6], triPrism: [2, 3, 4, 5, 6], hexPrism: [3, 4, 5, 6, 6], pyramid: [4, 5, 6, 6, 6] },
  hexPrism: { cube: [2, 3, 4, 5, 6], cylinder: [2, 3, 4, 5, 6], cone: [4, 5, 6, 6, 6], triPrism: [4, 5, 6, 6, 6], hexPrism: [2, 3, 4, 5, 6], pyramid: [4, 5, 6, 6, 6] },
  pyramid: { cube: [2, 3, 4, 5, 6], cylinder: [3, 4, 5, 6, 6], cone: [3, 4, 5, 6, 6], triPrism: [5, 6, 6, 6, 6], hexPrism: [3, 4, 5, 6, 6], pyramid: [2, 3, 4, 5, 6] },
};

export interface BoxSpec {
  shape: BoxShape;
  size: number;
}

/**
 * Required level for a new box given the boxes already around the object (nesting allowed).
 * Each earlier live box needs the outer level from BOX_NEST_LEVEL (geometry-generated table; same shape = k+1).
 * May exceed MAX_BOX_SIZE (then no snug fit is possible: best result is 'open').
 */
export function requiredBoxLevel(objectType: ObjectType, shape: BoxShape, inner: readonly BoxSpec[]): number {
  let req = BOX_FIT_LEVEL[objectType]?.[shape] ?? 3;
  for (const b of inner) req = Math.max(req, BOX_NEST_LEVEL[b.shape]?.[shape]?.[b.size - 1] ?? b.size + (b.shape === shape ? 1 : 2));
  return req;
}

/** size < req-1 → torn, size = req-1 → open, size = req → snug, size > req → loose. */
export function fitForLevel(size: number, required: number): BoxFit {
  if (size >= required) return size === required ? 'snug' : 'loose';
  return size === required - 1 ? 'open' : 'torn';
}

/** Live (not undone) boxes in a gift's operations, in seq order. */
export function liveBoxes(ops: readonly Operation[]): BoxSpec[] {
  return ops
    .filter((o) => !o.removed && o.tool === 'paper' && o.variant === 'box' && o.geometry.box)
    .sort((a, b) => a.seq - b.seq)
    .map((o) => ({ shape: o.geometry.box!.shape, size: o.geometry.box!.size }));
}

/** Authoritative fit for a new box placed on top of `existing` operations of the gift. */
export function boxFitFor(objectType: ObjectType, shape: BoxShape, size: number, existing: readonly Operation[]): BoxFit {
  return fitForLevel(size, requiredBoxLevel(objectType, shape, liveBoxes(existing)));
}
