// Player workbench: centered 3D object on the station table, tool input → OperationDraft, rotate/zoom,
// conveyor arrive/leave animation. Only the current gift is ever rendered here.
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { TEAMS, UI_COLORS, type ToolId } from '../../shared/constants';
import type { Gift, Operation, OperationDraft, Vec3 } from '../../shared/types';
import { rotForDirection } from '../game/footprint';
import { buildAtPoint, buildPenStroke, buildTape, createOpIdGenerator, type BuildCtx, type SurfaceHit } from '../game/opBuilder';
import type { ToolOptions } from '../game/toolOptions';
import { Lights, useGiftRenderer } from './common';
import type { GiftRenderer } from './GiftRenderer';
import { getSurfaceSamples } from './objects/surface';
import { quality, type GraphicsLevel } from './quality';
import { tileTexture } from './textures';
import { lambert } from './wrapMaterial';

export interface WorkbenchCanvasProps {
  gift: Gift | null;
  myId: string;
  tool: ToolId;
  toolOptions: ToolOptions;
  interactive: boolean;
  graphics: GraphicsLevel;
  onDraft(draft: OperationDraft): void;
  onUndo?(): void;
}

const PIVOT_Y = 1.18;
const SLIDE_SEC = 0.9;
const PENDING_TTL_MS = 5000;
const TAP_SLOP_PX = 12;
const CAM_DIR = new THREE.Vector3(0, 0.62, 1).normalize();

export function WorkbenchCanvas(props: WorkbenchCanvasProps) {
  const [rotateMode, setRotateMode] = useState(false);
  const q = quality(props.graphics);
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', touchAction: 'none', userSelect: 'none' }}>
      <Canvas
        dpr={q.dpr}
        shadows={q.shadows}
        gl={{ antialias: q.antialias, alpha: true, powerPreference: 'high-performance' }}
        camera={{ fov: 36, position: [0, PIVOT_Y + CAM_DIR.y * 4.6, CAM_DIR.z * 4.6], near: 0.1, far: 60 }}
        style={{ touchAction: 'none' }}
      >
        <WorkbenchScene {...props} rotateMode={rotateMode || !props.interactive} />
      </Canvas>
      {props.interactive && (
        <button
          type="button"
          aria-pressed={rotateMode}
          aria-label={rotateMode ? '회전 모드 켜짐: 한 손가락으로 물건 돌리기' : '회전 모드 꺼짐: 한 손가락으로 도구 사용'}
          onClick={() => setRotateMode((v) => !v)}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            minWidth: 44,
            minHeight: 44,
            padding: '0 12px',
            borderRadius: 6,
            border: `1px solid ${rotateMode ? UI_COLORS.charcoal : 'rgba(81,77,72,0.25)'}`,
            background: rotateMode ? UI_COLORS.lavender : 'rgba(255,248,235,0.92)',
            color: UI_COLORS.charcoal,
            font: '600 14px Pretendard, system-ui, sans-serif',
            boxShadow: '0 1px 4px rgba(81,77,72,0.15)',
            cursor: 'pointer',
          }}
        >
          {rotateMode ? '회전 중' : '회전'}
        </button>
      )}
    </div>
  );
}

function toOp(d: OperationDraft, myId: string, seq: number): Operation {
  return { ...d, author: myId, station: -1, seq, t: 0, removed: false };
}

function WorkbenchScene(props: WorkbenchCanvasProps & { rotateMode: boolean }) {
  const { gift, myId, graphics } = props;
  const q = quality(graphics);
  const { gl, camera } = useThree();
  const propsRef = useRef(props);
  propsRef.current = props;

  // ── optimistic pending drafts + live previews ──
  const [pending, setPending] = useState<{ op: Operation; at: number }[]>([]);
  const [preview, setPreview] = useState<Operation | null>(null);
  const pendingSeq = useRef(1e9);
  useEffect(() => {
    if (!gift) {
      setPending([]);
      return;
    }
    const have = new Set(gift.operations.map((o) => o.id));
    setPending((p) => {
      const next = p.filter((x) => x.op.giftId === gift.id && !have.has(x.op.id));
      return next.length === p.length ? p : next;
    });
  }, [gift]);
  useEffect(() => {
    if (!pending.length) return;
    const t = setTimeout(() => setPending((p) => p.filter((x) => Date.now() - x.at < PENDING_TTL_MS)), PENDING_TTL_MS);
    return () => clearTimeout(t);
  }, [pending]);
  const extraOps = useMemo(() => {
    const ops = pending.filter((x) => x.op.giftId === gift?.id).map((x) => x.op);
    return preview && preview.giftId === gift?.id ? [...ops, preview] : ops;
  }, [pending, preview, gift?.id]);

  // ── current + leaving gifts (conveyor) ──
  const [leaving, setLeaving] = useState<Gift | null>(null);
  const lastGift = useRef<Gift | null>(null);
  const slide = useRef(1);
  const prevId = useRef<string | null>(gift?.id ?? null);
  useEffect(() => {
    const id = gift?.id ?? null;
    if (id !== prevId.current) {
      setLeaving(lastGift.current);
      slide.current = 0;
      prevId.current = id;
      setPreview(null);
    }
    lastGift.current = gift;
  }, [gift]);

  const current = useGiftRenderer(gift, { extraOps, castShadow: q.shadows });
  const leavingR = useGiftRenderer(leaving, { castShadow: q.shadows });
  const currentRef = useRef<GiftRenderer | null>(null);
  currentRef.current = current;

  const pivot = useRef<THREE.Group>(null);
  const leavePivot = useRef<THREE.Group>(null);
  const zoom = useRef(4.9);
  const teamRef = useRef(0);
  if (gift) teamRef.current = gift.team;

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1);
    if (slide.current < 1) {
      slide.current = Math.min(1, slide.current + dt / SLIDE_SEC);
      if (slide.current >= 1 && leaving) setLeaving(null);
    }
    const e = 1 - Math.pow(1 - slide.current, 3);
    if (pivot.current) pivot.current.position.x = (1 - e) * -4.5;
    if (leavePivot.current) leavePivot.current.position.x = e * 4.5;
    const target = new THREE.Vector3(0, PIVOT_Y, 0);
    camera.position.copy(target).addScaledVector(CAM_DIR, zoom.current);
    camera.lookAt(target);
  });

  // ── input ──
  const nextId = useMemo(() => createOpIdGenerator(myId), [myId]);
  const emit = useCallback(
    (d: OperationDraft | null) => {
      if (!d) return;
      propsRef.current.onDraft(d);
      setPending((p) => [...p, { op: toOp(d, propsRef.current.myId, pendingSeq.current++), at: Date.now() }]);
    },
    [],
  );

  useEffect(() => {
    const el = gl.domElement;
    const ray = new THREE.Raycaster();
    const pointers = new Map<number, { x: number; y: number }>();
    let mode: 'none' | 'rotate' | 'two' | 'tool' = 'none';
    let startXY = { x: 0, y: 0 };
    let maxMove = 0;
    let lastTwo = { mid: { x: 0, y: 0 }, dist: 1 };
    let st: { tapHit?: SurfaceHit; start?: SurfaceHit; end?: SurfaceHit | null; points?: SurfaceHit[]; lastCut?: Vec3 } = {};

    const ctx = (): BuildCtx | null => {
      const g = propsRef.current.gift;
      return g ? { giftId: g.id, samples: getSurfaceSamples(g.objectType), nextId } : null;
    };
    const pick = (cx: number, cy: number): SurfaceHit | null => {
      const R = currentRef.current;
      if (!R || slide.current < 1) return null;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
      const hits = ray.intersectObjects(R.pickables, false);
      const h = hits[0];
      if (!h) return null;
      R.group.updateWorldMatrix(true, false);
      const inv = R.group.getWorldQuaternion(new THREE.Quaternion()).invert();
      const p = R.group.worldToLocal(h.point.clone());
      const n = (h.face?.normal.clone() ?? p.clone()).normalize();
      if (n.dot(ray.ray.direction.clone().applyQuaternion(inv)) > 0) n.negate();
      return { p: [p.x, p.y, p.z], n: [n.x, n.y, n.z] };
    };
    const screenUpRot = (n: Vec3): number => {
      const R = currentRef.current;
      if (!R) return 0;
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      up.applyQuaternion(R.group.getWorldQuaternion(new THREE.Quaternion()).invert());
      return rotForDirection(n, [up.x, up.y, up.z]);
    };
    const rotateBy = (dx: number, dy: number) => {
      const R = currentRef.current;
      if (!R) return;
      const k = 0.008;
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * k);
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * k);
      R.group.quaternion.premultiply(qy).premultiply(qx).normalize();
    };
    const zoomBy = (f: number) => {
      zoom.current = Math.min(7.5, Math.max(2.6, zoom.current * f));
    };
    const toolActive = () => {
      const p = propsRef.current;
      return p.interactive && !p.rotateMode && !!p.gift;
    };
    const cancelTool = () => {
      st = {};
      setPreview(null);
    };
    const tempOp = (d: OperationDraft | null) => (d ? toOp({ ...d, id: '__preview__' }, propsRef.current.myId, 2e9) : null);

    const onDown = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2) {
        if (mode === 'tool') cancelTool();
        mode = 'two';
        const [a, b] = [...pointers.values()];
        lastTwo = { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
        return;
      }
      startXY = { x: e.clientX, y: e.clientY };
      maxMove = 0;
      if (e.button !== 0 || !toolActive()) {
        mode = 'rotate';
        return;
      }
      const hit = pick(e.clientX, e.clientY);
      if (!hit) {
        mode = 'rotate';
        return;
      }
      mode = 'tool';
      const p = propsRef.current;
      st = {};
      switch (p.tool) {
        case 'scissors': {
          const c = ctx();
          if (c) emit(buildAtPoint(c, 'scissors', p.toolOptions, hit, 0));
          st.lastCut = hit.p;
          break;
        }
        case 'tape':
          st.start = hit;
          st.end = null;
          break;
        case 'pen':
          if (p.toolOptions.pen.mode === 'draw') st.points = [hit];
          else st.tapHit = hit;
          break;
        default:
          st.tapHit = hit;
      }
    };

    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      maxMove = Math.max(maxMove, Math.hypot(e.clientX - startXY.x, e.clientY - startXY.y));
      if (mode === 'two' && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        rotateBy(mid.x - lastTwo.mid.x, mid.y - lastTwo.mid.y);
        zoomBy(lastTwo.dist / dist);
        lastTwo = { mid, dist };
        return;
      }
      if (mode === 'rotate') {
        rotateBy(e.clientX - prev.x, e.clientY - prev.y);
        return;
      }
      if (mode !== 'tool') return;
      const p = propsRef.current;
      const c = ctx();
      if (!c) return;
      if (p.tool === 'scissors') {
        const h = pick(e.clientX, e.clientY);
        if (h && st.lastCut) {
          const d = Math.hypot(h.p[0] - st.lastCut[0], h.p[1] - st.lastCut[1], h.p[2] - st.lastCut[2]);
          if (d >= p.toolOptions.scissors.size * 0.9) {
            emit(buildAtPoint(c, 'scissors', p.toolOptions, h, 0));
            st.lastCut = h.p;
          }
        }
      } else if (p.tool === 'pen' && st.points) {
        const h = pick(e.clientX, e.clientY);
        if (h) {
          st.points.push(h);
          setPreview(tempOp(buildPenStroke(c, p.toolOptions.pen, st.points)));
        }
      } else if (p.tool === 'tape' && st.start) {
        const h = pick(e.clientX, e.clientY);
        if (h) {
          st.end = h;
          setPreview(tempOp(buildTape(c, p.toolOptions.tape, st.start, h, screenUpRot(st.start.n))));
        }
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (mode === 'two') {
        if (pointers.size === 0) mode = 'none';
        return;
      }
      if (mode === 'tool' && e.type === 'pointerup') {
        const p = propsRef.current;
        const c = ctx();
        if (c) {
          if (p.tool === 'pen' && st.points) emit(buildPenStroke(c, p.toolOptions.pen, st.points));
          else if (p.tool === 'tape' && st.start) emit(buildTape(c, p.toolOptions.tape, st.start, st.end ?? null, screenUpRot(st.start.n)));
          else if (st.tapHit && maxMove <= TAP_SLOP_PX && p.tool !== 'scissors' && p.tool !== 'tape')
            emit(buildAtPoint(c, p.tool, p.toolOptions, st.tapHit, screenUpRot(st.tapHit.n)));
        }
      }
      cancelTool();
      if (pointers.size === 0) mode = 'none';
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(e.deltaY * 0.0012));
    };
    const onContext = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && propsRef.current.interactive) {
        e.preventDefault();
        propsRef.current.onUndo?.();
      }
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKey);
    el.style.touchAction = 'none';
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKey);
    };
  }, [gl, camera, nextId, emit]);

  const teamColor = TEAMS[teamRef.current]?.color ?? TEAMS[0].color;
  return (
    <>
      <Lights shadows={q.shadows} mapSize={q.shadowMapSize} extent={3} />
      <StationSet teamColor={teamColor} shadows={q.shadows} />
      <group ref={pivot} position={[0, PIVOT_Y, 0]}>
        {current && <primitive object={current.group} />}
      </group>
      <group ref={leavePivot} position={[0, PIVOT_Y, 0]}>
        {leavingR && <primitive object={leavingR.group} />}
      </group>
    </>
  );
}

/** Station table in team color, belt across it, opaque partitions, cream wall + tiles. */
function StationSet({ teamColor, shadows }: { teamColor: string; shadows: boolean }) {
  const tiles = useMemo(() => {
    const t = tileTexture()?.clone();
    if (t) {
      t.repeat.set(10, 10);
      t.needsUpdate = true;
    }
    return t ?? null;
  }, []);
  useEffect(() => () => tiles?.dispose(), [tiles]);
  return (
    <group>
      <mesh position={[0, -1.05, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[30, 30]} />
        <meshLambertMaterial color={UI_COLORS.beige} map={tiles} />
      </mesh>
      <mesh position={[0, 2, -3.2]}>
        <planeGeometry args={[30, 8]} />
        <meshBasicMaterial color="#F8EFDF" />
      </mesh>
      {/* table */}
      <mesh position={[0, -0.12, 0.2]} receiveShadow={shadows} material={lambert(teamColor)}>
        <boxGeometry args={[3.6, 0.24, 2.2]} />
      </mesh>
      <mesh position={[0, -0.62, 0.2]} material={lambert(teamColor)}>
        <boxGeometry args={[3.2, 0.8, 1.8]} />
      </mesh>
      {/* belt across the table */}
      <mesh position={[0, 0.03, 0]} receiveShadow={shadows}>
        <boxGeometry args={[12, 0.06, 1.1]} />
        <meshLambertMaterial color={UI_COLORS.belt} />
      </mesh>
      {[-5, -3, -1, 1, 3, 5].map((x) => (
        <mesh key={x} position={[x, 0.03, 0.58]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 0.05, 8]} />
          <meshLambertMaterial color="#8E9FAE" />
        </mesh>
      ))}
      {/* opaque partitions (behind the table, out of the way of the object) */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 2.9, 0.8, -1.4]} material={lambert('#F7F1E6')}>
          <boxGeometry args={[0.1, 1.9, 1.4]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`trim${s}`} position={[s * 2.9, 1.78, -1.4]} material={lambert(teamColor)}>
          <boxGeometry args={[0.14, 0.08, 1.44]} />
        </mesh>
      ))}
    </group>
  );
}
