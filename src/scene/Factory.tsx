// Whole toy factory for spectators / judges / the waiting team. Shows only gifts currently at stations.
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ElementRef } from 'react';
import * as THREE from 'three';
import { TEAMS, UI_COLORS } from '../../shared/constants';
import type { FactoryView, Gift } from '../../shared/types';
import { Lights, useGiftRenderer } from './common';
import { quality, type GraphicsLevel } from './quality';
import { labelTexture, tileTexture } from './textures';
import { lambert } from './wrapMaterial';

export interface FactoryCanvasProps {
  factory: FactoryView;
  graphics: GraphicsLevel;
  focus?: { team: number; station: number } | null;
}

const SPACING = 2.6;
const LINE_GAP = 4.2;
const BELT_Y = 0.85;
/** World scale of gifts on the belt (objects already carry OBJECT_SCALE: fridge radius 1 → 0.85). */
const GIFT_SCALE = 0.85;
const STATION_NUMBER_COLOR = '#7B5FB8';

interface Layout {
  teams: number[];
  perTeam: Record<number, number>;
}

function stationPos(layout: Layout, team: number, station: number): THREE.Vector3 {
  const n = layout.perTeam[team] ?? 1;
  const li = layout.teams.indexOf(team);
  const z = layout.teams.length > 1 ? (li === 0 ? LINE_GAP / 2 : -LINE_GAP / 2) : 0;
  return new THREE.Vector3((station - (n - 1) / 2) * SPACING, BELT_Y, z);
}

export function FactoryCanvas(props: FactoryCanvasProps) {
  const q = quality(props.graphics);
  return (
    <div style={{ width: '100%', height: '100%', touchAction: 'none' }}>
      <Canvas
        dpr={q.dpr}
        shadows={q.shadows}
        gl={{ antialias: q.antialias, alpha: false, powerPreference: 'high-performance' }}
        camera={{ fov: 40, position: [0, 7, 10], near: 0.1, far: 120 }}
      >
        <color attach="background" args={[UI_COLORS.cream]} />
        <FactoryScene {...props} />
      </Canvas>
    </div>
  );
}

function FactoryScene({ factory, graphics, focus }: FactoryCanvasProps) {
  const q = quality(graphics);
  const layout = useMemo<Layout>(() => {
    const perTeam: Record<number, number> = {};
    for (const s of factory.stations) perTeam[s.team] = Math.max(perTeam[s.team] ?? 0, s.station + 1);
    const teams = Object.keys(perTeam)
      .map(Number)
      .sort((a, b) => a - b);
    return { teams: teams.length ? teams : [0], perTeam: teams.length ? perTeam : { 0: 1 } };
    // re-layout only when the station structure changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factory.stations.map((s) => `${s.team}:${s.station}`).join(',')]);

  const maxN = Math.max(...layout.teams.map((t) => layout.perTeam[t] ?? 1));
  const width = maxN * SPACING + 6;
  const depth = layout.teams.length > 1 ? LINE_GAP + 6 : 6;

  const controls = useRef<ElementRef<typeof OrbitControls>>(null);
  const { camera } = useThree();
  const desired = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null);
  const snapped = useRef(false);
  useEffect(() => {
    if (focus) {
      const p = stationPos(layout, focus.team, focus.station);
      desired.current = { target: p.clone(), pos: p.clone().add(new THREE.Vector3(0, 3.0, 3.8)) };
    } else {
      const dist = Math.max(10, width * 0.85);
      desired.current = { target: new THREE.Vector3(0, BELT_Y, 0), pos: new THREE.Vector3(0, dist * 0.6, dist * 0.9) };
    }
    snapped.current = false;
  }, [focus?.team, focus?.station, layout, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true);
  useFrame((_, dt) => {
    const d = desired.current;
    const c = controls.current;
    if (!d || !c) return;
    if (first.current && !snapped.current) {
      // first placement: jump, later focus changes animate
      first.current = false;
      snapped.current = true;
      c.target.copy(d.target);
      camera.position.copy(d.pos);
      c.update();
      desired.current = null;
      return;
    }
    const k = 1 - Math.pow(0.02, Math.min(dt, 0.1));
    c.target.lerp(d.target, k);
    camera.position.lerp(d.pos, k);
    if (c.target.distanceTo(d.target) < 0.01 && camera.position.distanceTo(d.pos) < 0.01) desired.current = null;
    c.update();
  });

  return (
    <>
      <Lights shadows={q.shadows} mapSize={q.shadowMapSize} extent={Math.max(width, depth) / 2 + 2} />
      <pointLight position={[0, 6, 0]} intensity={8} distance={20} color="#F5BACD" />
      <Room width={width} depth={depth} decor={q.decor === 'full'} shadows={q.shadows} />
      {layout.teams.map((team) => (
        <Line key={team} team={team} layout={layout} shadows={q.shadows} factory={factory} />
      ))}
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan
        enableDamping
        maxPolarAngle={Math.PI * 0.47}
        minDistance={2.5}
        maxDistance={40}
        onStart={() => (desired.current = null)}
      />
    </>
  );
}

function Line({ team, layout, factory, shadows }: { team: number; layout: Layout; factory: FactoryView; shadows: boolean }) {
  const n = layout.perTeam[team] ?? 1;
  const first = stationPos(layout, team, 0);
  const last = stationPos(layout, team, n - 1);
  const len = last.x - first.x + SPACING * 2.4;
  const z = first.z;
  const color = TEAMS[team]?.color ?? TEAMS[0].color;
  const stations = factory.stations.filter((s) => s.team === team);
  return (
    <group>
      {/* belt */}
      <mesh position={[0, BELT_Y - 0.08, z]} receiveShadow={shadows}>
        <boxGeometry args={[len, 0.12, 1.2]} />
        <meshLambertMaterial color={UI_COLORS.belt} />
      </mesh>
      <mesh position={[0, BELT_Y - 0.5, z]}>
        <boxGeometry args={[len - 0.4, 0.7, 0.9]} />
        <meshLambertMaterial color="#8E9FAE" />
      </mesh>
      {/* intake (lavender) and outlet (mint) */}
      <group position={[first.x - SPACING * 1.25, 0, z]}>
        <mesh position={[0, 1.1, 0]} material={lambert(UI_COLORS.lavender)}>
          <boxGeometry args={[1.1, 2.2, 1.7]} />
        </mesh>
        <mesh position={[0.56, 1.0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <circleGeometry args={[0.55, 20, 0, Math.PI]} />
          <meshLambertMaterial color="#6F5F93" side={THREE.DoubleSide} />
        </mesh>
      </group>
      <group position={[last.x + SPACING * 1.25, 0, z]}>
        <mesh position={[0, 0.75, 0]} material={lambert(UI_COLORS.mint)}>
          <boxGeometry args={[1.1, 1.5, 1.7]} />
        </mesh>
        <mesh position={[0, 1.55, 0]} material={lambert('#91C9B0')}>
          <boxGeometry args={[1.2, 0.12, 1.8]} />
        </mesh>
      </group>
      {Array.from({ length: n }, (_, i) => {
        const p = stationPos(layout, team, i);
        const s = stations.find((x) => x.station === i);
        const g = s?.giftId ? factory.gifts[s.giftId] ?? null : null;
        return <Station key={i} pos={p} index={i} color={color} empty={!s?.playerId} gift={g} shadows={shadows} />;
      })}
      {/* opaque partitions between stations */}
      {Array.from({ length: n + 1 }, (_, i) => (
        <mesh key={`p${i}`} position={[first.x + (i - 0.5) * SPACING, 0.8, z + 1.2]} material={lambert("#F7F1E6")}>
          <boxGeometry args={[0.1, 1.6, 1.3]} />
        </mesh>
      ))}
    </group>
  );
}

function Station({ pos, index, color, empty, gift, shadows }: { pos: THREE.Vector3; index: number; color: string; empty: boolean; gift: Gift | null; shadows: boolean }) {
  const label = useMemo(() => labelTexture(String(index + 1), '#FFFFFF', STATION_NUMBER_COLOR), [index]);
  return (
    <group position={[pos.x, 0, pos.z]}>
      <mesh position={[0, 0.45, 1.2]} material={lambert(empty ? '#D8D2C8' : color)} receiveShadow={shadows}>
        <boxGeometry args={[1.9, 0.9, 1.0]} />
      </mesh>
      {label && (
        <mesh position={[0, 0.5, 1.71]}>
          <planeGeometry args={[0.5, 0.5]} />
          <meshBasicMaterial map={label} transparent toneMapped={false} />
        </mesh>
      )}
      {gift && <StationGift gift={gift} shadows={shadows} />}
    </group>
  );
}

function StationGift({ gift, shadows }: { gift: Gift; shadows: boolean }) {
  const r = useGiftRenderer(gift, { castShadow: shadows });
  const ref = useRef<THREE.Group>(null);
  const appear = useRef(0);
  useFrame((_, dt) => {
    if (!ref.current) return;
    appear.current = Math.min(1, appear.current + dt * 2.5);
    const e = 1 - Math.pow(1 - appear.current, 3);
    ref.current.position.x = (1 - e) * -1.2;
    ref.current.rotation.y += dt * 0.25;
    if (r) {
      // Boxed gifts can be larger than the object (radius > 1): shrink them to keep stations readable.
      const fit = GIFT_SCALE * Math.min(1, 1.25 / r.radius);
      ref.current.scale.setScalar(fit);
      ref.current.position.y = BELT_Y + fit * -r.minY + 0.02;
    }
  });
  if (!r) return null;
  return (
    <group ref={ref} position={[0, BELT_Y + GIFT_SCALE * -r.minY + 0.02, 0]} scale={GIFT_SCALE}>
      <primitive object={r.group} />
    </group>
  );
}

function gearShape(teeth: number, r: number, depth: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth * 2; i++) {
    const a0 = (i / (teeth * 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r - depth;
    if (i === 0) s.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
    else s.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
    s.lineTo(Math.cos(a1) * rr, Math.sin(a1) * rr);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, r * 0.3, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

function archShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
  s.lineTo(-w / 2, 0);
  return s;
}

function Gear({ position, r, speed }: { position: [number, number, number]; r: number; speed: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => new THREE.ExtrudeGeometry(gearShape(10, r, r * 0.18), { depth: 0.12, bevelEnabled: false }), [r]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.z += dt * speed;
  });
  return <mesh ref={ref} position={position} geometry={geo} material={lambert(UI_COLORS.lavender)} />;
}

function Room({ width, depth, decor, shadows }: { width: number; depth: number; decor: boolean; shadows: boolean }) {
  const W = Math.max(16, width + 4);
  const D = Math.max(12, depth + 4);
  const tiles = useMemo(() => {
    const t = tileTexture()?.clone();
    if (t) {
      t.repeat.set(W / 1.5, D / 1.5);
      t.needsUpdate = true;
    }
    return t ?? null;
  }, [W, D]);
  useEffect(() => () => tiles?.dispose(), [tiles]);
  const arch = useMemo(() => new THREE.ShapeGeometry(archShape(1.6, 2.6), 12), []);
  const glass = useMemo(() => new THREE.ShapeGeometry(archShape(1.3, 2.3), 12), []);
  const pipe = useMemo(
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-W / 2, 5.4, -D / 2 + 0.4),
          new THREE.Vector3(-W / 4, 5.6, -D / 2 + 0.4),
          new THREE.Vector3(0, 5.2, -D / 2 + 0.6),
          new THREE.Vector3(W / 4, 5.6, -D / 2 + 0.4),
          new THREE.Vector3(W / 2, 5.4, -D / 2 + 0.4),
        ]),
        40,
        0.16,
        8,
        false,
      ),
    [W, D],
  );
  useEffect(() => () => [arch, glass, pipe].forEach((g) => g.dispose()), [arch, glass, pipe]);
  const windows = Math.max(2, Math.floor(W / 4));
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[W, D]} />
        <meshLambertMaterial color="#ffffff" map={tiles} />
      </mesh>
      <mesh position={[0, 3.5, -D / 2]}>
        <planeGeometry args={[W, 7]} />
        <meshLambertMaterial color={UI_COLORS.cream} />
      </mesh>
      <mesh position={[-W / 2, 3.5, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[D, 7]} />
        <meshLambertMaterial color={UI_COLORS.cream} />
      </mesh>
      <mesh position={[W / 2, 3.5, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[D, 7]} />
        <meshLambertMaterial color={UI_COLORS.cream} />
      </mesh>
      {Array.from({ length: windows }, (_, i) => {
        const x = (i - (windows - 1) / 2) * (W / windows);
        return (
          <group key={i} position={[x, 2.2, -D / 2 + 0.02]}>
            <mesh geometry={arch} material={lambert(UI_COLORS.lavender)} />
            <mesh geometry={glass} position={[0, 0.15, 0.01]}>
              <meshBasicMaterial color="#DDEBF7" />
            </mesh>
          </group>
        );
      })}
      {decor && (
        <>
          <mesh geometry={pipe} material={lambert(UI_COLORS.lavender)} />
          <Gear position={[-W / 2 + 1.6, 5.2, -D / 2 + 0.1]} r={0.9} speed={0.4} />
          <Gear position={[-W / 2 + 2.9, 4.5, -D / 2 + 0.1]} r={0.6} speed={-0.6} />
          <Gear position={[W / 2 - 1.8, 5.0, -D / 2 + 0.1]} r={0.8} speed={-0.35} />
          {Array.from({ length: windows }, (_, i) => {
            const x = (i - (windows - 1) / 2) * (W / windows);
            return (
              <group key={`lamp${i}`} position={[x, 6.4, 0]}>
                <mesh position={[0, 0.5, 0]}>
                  <cylinderGeometry args={[0.02, 0.02, 1, 6]} />
                  <meshLambertMaterial color={UI_COLORS.charcoal} />
                </mesh>
                <mesh>
                  <coneGeometry args={[0.45, 0.4, 14, 1, true]} />
                  <meshLambertMaterial color="#F38B9D" side={THREE.DoubleSide} />
                </mesh>
                <mesh position={[0, -0.15, 0]}>
                  <sphereGeometry args={[0.16, 10, 8]} />
                  <meshBasicMaterial color="#FFD9E0" />
                </mesh>
              </group>
            );
          })}
        </>
      )}
    </group>
  );
}
