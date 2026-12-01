// Gift preview (judge / gallery): rotatable, zoomable, optional auto-rotate, snapshot slicing.
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { objectName, type ObjectType } from '../../shared/objects';
import type { Gift } from '../../shared/types';
import { Lights, useGiftRenderer } from './common';
import { objectThumbnailUrl } from './offscreen';
import { quality, type GraphicsLevel } from './quality';

export interface GiftPreviewCanvasProps {
  gift: Gift;
  opCount?: number;
  removedIds?: string[];
  autoRotate?: boolean;
  graphics: GraphicsLevel;
}

export function GiftPreviewCanvas(props: GiftPreviewCanvasProps) {
  const q = quality(props.graphics);
  return (
    <div style={{ width: '100%', height: '100%', touchAction: 'none' }}>
      <Canvas
        dpr={q.dpr}
        gl={{ antialias: q.antialias, alpha: true }}
        camera={{ fov: 32, position: [1.6, 1.3, 3.6], near: 0.1, far: 40 }}
        frameloop={props.autoRotate ? 'always' : 'demand'}
      >
        <PreviewScene {...props} />
      </Canvas>
    </div>
  );
}

function PreviewScene({ gift, opCount, removedIds, autoRotate }: GiftPreviewCanvasProps) {
  const r = useGiftRenderer(gift, { opCount, removedIds });
  return (
    <>
      <Lights />
      {r && <primitive object={r.group} />}
      <OrbitControls makeDefault enablePan={false} minDistance={2.2} maxDistance={8} autoRotate={!!autoRotate} autoRotateSpeed={1.6} enableDamping />
    </>
  );
}

export interface ObjectThumbnailProps {
  objectType: ObjectType;
  size?: number;
}

/** Static object image from the shared offscreen renderer (no WebGL context per thumbnail). */
export function ObjectThumbnail({ objectType, size = 96 }: ObjectThumbnailProps) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    objectThumbnailUrl(objectType, size)
      .then((u) => alive && setUrl(u))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [objectType, size]);
  const name = objectName(objectType);
  return url ? (
    <img src={url} width={size} height={size} alt={name} draggable={false} style={{ display: 'block', width: size, height: size }} />
  ) : (
    <span role="img" aria-label={name} style={{ display: 'block', width: size, height: size }} />
  );
}
