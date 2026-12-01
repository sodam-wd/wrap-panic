// Shared R3F pieces: light rig (matches the wrap shader lighting) and a gift node.
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { Gift, Operation } from '../../shared/types';
import { opsAsOf } from '../game/visibleOps';
import { GiftRenderer } from './GiftRenderer';
import { LIGHTS } from './wrapMaterial';

export function Lights({ shadows = false, mapSize = 1024, extent = 4 }: { shadows?: boolean; mapSize?: number; extent?: number }) {
  return (
    <>
      <hemisphereLight args={[LIGHTS.sky, LIGHTS.ground, LIGHTS.hemi]} />
      <directionalLight
        position={LIGHTS.dirPos}
        color={LIGHTS.dirColor}
        intensity={LIGHTS.dir}
        castShadow={shadows}
        shadow-mapSize-width={mapSize}
        shadow-mapSize-height={mapSize}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-bias={-0.0005}
      />
    </>
  );
}

/** Creates/disposes a GiftRenderer for a gift's object type and keeps its layers in sync. */
export function useGiftRenderer(
  gift: Gift | null,
  opts: { opCount?: number; removedIds?: string[]; extraOps?: Operation[]; castShadow?: boolean } = {},
): GiftRenderer | null {
  const invalidate = useThree((s) => s.invalidate);
  const type = gift?.objectType ?? null;
  const giftId = gift?.id ?? null;
  const renderer = useMemo(
    () => (type ? new GiftRenderer(type, opts.castShadow ?? false) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [type, giftId, opts.castShadow],
  );
  useEffect(() => () => renderer?.dispose(), [renderer]);
  useEffect(() => {
    if (!renderer || !gift) return;
    renderer.onChange = invalidate;
    const ops = opsAsOf(gift, opts.opCount, opts.removedIds);
    const extra = opts.extraOps ?? [];
    renderer.update(extra.length ? [...ops, ...extra] : ops);
    invalidate();
  }, [renderer, gift, opts.opCount, opts.removedIds, opts.extraOps, invalidate]);
  return renderer;
}
