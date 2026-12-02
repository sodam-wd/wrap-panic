// 24 procedural low-poly toy objects (3D 물건 24종). Geometry only, no image assets.
// Each builder returns parts (geometry + color) in arbitrary units; surface.ts normalizes to radius 1.
// Segment counts are fixed: surface samples must be identical on every device and run.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ObjectType } from '../../../shared/objects';

export interface Part {
  geo: THREE.BufferGeometry;
  color: string;
}

type G = THREE.BufferGeometry;
const P = (geo: G, color: string): Part => ({ geo, color });
const at = (g: G, x: number, y: number, z: number) => g.translate(x, y, z);

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const rbox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
const cyl = (rt: number, rb: number, h: number, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);
const sph = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const caps = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 10);
const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
const lathe = (pts: [number, number][], seg = 24) => new THREE.LatheGeometry(v2(pts), seg);
const v3 = (pts: [number, number, number][]) => pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
function tube(pts: [number, number, number][], r: number, seg = 20, radial = 8, taper?: (t: number) => number): G {
  const path = new THREE.CatmullRomCurve3(v3(pts));
  const g = new THREE.TubeGeometry(path, seg, r, radial, false);
  if (taper) {
    const pos = g.attributes.position;
    const c = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      path.getPointAt(t, c);
      const f = taper(t);
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(f).add(c);
        pos.setXYZ(k, p.x, p.y, p.z);
      }
    }
    g.computeVertexNormals();
  }
  return g;
}
/** Closed tube: tube plus end caps (spheres) so the surface has no holes. */
function tubeCapped(pts: [number, number, number][], r: number, color: string, seg = 20): Part[] {
  const a = pts[0];
  const b = pts[pts.length - 1];
  return [P(tube(pts, r, seg), color), P(at(sph(r, 10, 8), ...a), color), P(at(sph(r, 10, 8), ...b), color)];
}

const C = {
  cream: '#FFF8EB',
  beige: '#F0E9DD',
  charcoal: '#514D48',
  pink: '#F38B9D',
  lightPink: '#F5BACD',
  coral: '#EF8B7D',
  peach: '#F4B084',
  yellow: '#F5D36D',
  butter: '#F8E7AA',
  green: '#91C99D',
  darkGreen: '#5E9E6E',
  mint: '#A8DCCB',
  teal: '#6AB9BC',
  sky: '#91BCEB',
  blue: '#668DD3',
  lavender: '#B4A1E0',
  lilac: '#D9B9E6',
  brown: '#B89A7C',
  choco: '#7A5240',
  screen: '#3A3633',
};

function giftbox(): Part[] {
  return [P(rbox(1.6, 1.3, 1.6, 0.08), C.mint), P(at(rbox(1.72, 0.32, 1.72, 0.06), 0, 0.72, 0), C.cream)];
}
function book(): Part[] {
  return [
    P(rbox(1.4, 0.34, 1.9, 0.03), C.sky),
    P(at(box(1.3, 0.26, 1.84), 0.08, 0, 0), C.cream),
    P(at(box(0.08, 0.36, 1.92), -0.68, 0, 0), C.blue),
  ];
}
function chocolate(): Part[] {
  const parts: Part[] = [P(box(2, 0.22, 1), C.choco)];
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++) parts.push(P(at(rbox(0.42, 0.12, 0.42, 0.03), -0.72 + i * 0.48, 0.14, -0.24 + j * 0.48), C.choco));
  parts.push(P(at(box(0.9, 0.36, 1.06), -0.58, 0.02, 0), C.lightPink));
  return parts;
}
function cookietin(): Part[] {
  return [P(cyl(1, 1, 0.6, 28), C.butter), P(at(cyl(1.05, 1.05, 0.18, 28), 0, 0.36, 0), C.sky)];
}
function smartphone(): Part[] {
  return [P(rbox(0.9, 1.8, 0.14, 0.06), C.lilac), P(at(box(0.78, 1.56, 0.02), 0, 0.04, 0.07), C.screen)];
}
function dice(): Part[] {
  const s = 0.7;
  const parts: Part[] = [P(rbox(1.4, 1.4, 1.4, 0.16), C.cream)];
  const pip = (pos: THREE.Vector3, n: THREE.Vector3) => {
    // Sunk so the top sits only 0.002 above the face (below the wrap shell offset): no poke-through.
    const g = cyl(0.11, 0.11, 0.03, 10);
    g.translate(0, -0.013, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    g.applyQuaternion(q);
    g.translate(pos.x, pos.y, pos.z);
    parts.push(P(g, C.charcoal));
  };
  const faces: [THREE.Vector3, THREE.Vector3, THREE.Vector3, [number, number][]][] = [
    [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), [[0, 0]]],
    [new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]]],
    [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), [[-1, -1], [1, 1]]],
    [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]],
    [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), [[-1, -1], [0, 0], [1, 1]]],
    [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), [[-1, -1], [1, -1], [-1, 1], [1, 1]]],
  ];
  for (const [n, u, v, pts] of faces)
    for (const [a, b] of pts) pip(n.clone().multiplyScalar(s).add(u.clone().multiplyScalar(a * 0.38)).add(v.clone().multiplyScalar(b * 0.38)), n);
  return parts;
}
function mug(): Part[] {
  const body = lathe([[0, 0], [0.6, 0], [0.63, 0.05], [0.64, 1.25], [0.56, 1.25], [0.54, 0.1], [0, 0.1]], 28);
  const handle = new THREE.TorusGeometry(0.32, 0.08, 8, 14, Math.PI);
  handle.rotateZ(-Math.PI / 2);
  handle.translate(0.62, 0.62, 0);
  return [P(body, C.coral), P(handle, C.coral)];
}
function bottle(): Part[] {
  const body = lathe([[0, 0], [0.44, 0], [0.48, 0.08], [0.48, 1.3], [0.32, 1.6], [0.2, 1.72], [0.2, 1.86], [0, 1.86]], 24);
  return [P(body, C.sky), P(at(cyl(0.24, 0.24, 0.28, 18), 0, 1.98, 0), C.teal)];
}
function watermelon(): Part[] {
  // One flush sphere split into longitude bands (1 dark + 3 light per period, 8 periods).
  // Stripes must not protrude above the base surface, otherwise they poke through full wrap shells.
  const parts: Part[] = [];
  const seg = (Math.PI * 2) / 32;
  for (let i = 0; i < 8; i++) {
    const start = i * 4 * seg;
    parts.push(P(new THREE.SphereGeometry(1, 1, 14, start, seg), C.darkGreen));
    parts.push(P(new THREE.SphereGeometry(1, 3, 14, start + seg, seg * 3), C.green));
  }
  return parts;
}
function soccerball(): Part[] {
  // Flush icosphere split by color: the 5 triangles around each of the 12 original icosahedron vertices form
  // the dark pentagons. Nothing protrudes above the base surface (would poke through full wrap shells).
  const ico = new THREE.IcosahedronGeometry(1, 2);
  const pos = ico.attributes.position;
  const phi = (1 + Math.sqrt(5)) / 2;
  const dirs = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
  const dark: number[] = [];
  const light: number[] = [];
  const v = new THREE.Vector3();
  for (let t = 0; t < pos.count / 3; t++) {
    let isDark = false;
    for (let k = 0; k < 3 && !isDark; k++) {
      v.fromBufferAttribute(pos, t * 3 + k).normalize();
      isDark = dirs.some((d) => d.dot(v) > 0.999);
    }
    const tri: number[] = [];
    for (let k = 0; k < 3; k++) tri.push(pos.getX(t * 3 + k), pos.getY(t * 3 + k), pos.getZ(t * 3 + k));
    (isDark ? dark : light).push(...tri);
  }
  const mk = (a: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(a.slice(), 3)); // unit sphere: normal = position
    return g;
  };
  return [P(mk(light), C.cream), P(mk(dark), C.charcoal)];
}
function teddybear(): Part[] {
  const bear = '#D9B48F';
  const light = C.butter;
  const body = sph(0.7, 16, 12);
  body.scale(1, 1.1, 0.95);
  body.translate(0, -0.45, 0);
  const arm = (side: number) => {
    const g = caps(0.17, 0.42);
    g.rotateZ(side * 0.9);
    g.translate(side * 0.68, -0.25, 0.05);
    return g;
  };
  const leg = (side: number) => {
    const g = caps(0.2, 0.3);
    g.rotateX(Math.PI / 2);
    g.translate(side * 0.36, -1.1, 0.25);
    return g;
  };
  const snout = sph(0.2, 12, 8);
  snout.scale(1, 0.8, 0.8);
  snout.translate(0, 0.55, 0.47);
  return [
    P(body, bear),
    P(at(sph(0.55), 0, 0.62, 0), bear),
    P(at(sph(0.2, 10, 8), -0.4, 1.05, 0), bear),
    P(at(sph(0.2, 10, 8), 0.4, 1.05, 0), bear),
    P(snout, light),
    P(at(sph(0.06, 8, 6), 0, 0.6, 0.63), C.charcoal),
    P(arm(1), bear),
    P(arm(-1), bear),
    P(leg(1), bear),
    P(leg(-1), bear),
  ];
}
function umbrella(): Part[] {
  const canopy = cyl(0.02, 0.36, 1.7, 8);
  canopy.translate(0, 0.45, 0);
  const handle = new THREE.TorusGeometry(0.24, 0.06, 8, 12, Math.PI);
  handle.rotateZ(Math.PI);
  handle.translate(0.24, -0.85, 0);
  return [
    P(canopy, C.lavender),
    P(at(cyl(0.035, 0.035, 0.5, 8), 0, -0.6, 0), C.charcoal),
    P(at(cyl(0.05, 0.05, 0.12, 8), 0, -0.4, 0), C.lilac),
    P(handle, C.brown),
    P(at(sph(0.06, 8, 6), 0.48, -0.85, 0), C.brown),
    P(at(cyl(0.02, 0.02, 0.2, 6), 0, 1.38, 0), C.charcoal),
  ];
}
function cactus(): Part[] {
  const g = C.green;
  const hArm = (x0: number, x1: number, y: number) => {
    const h = caps(0.16, Math.abs(x1 - x0));
    h.rotateZ(Math.PI / 2);
    h.translate((x0 + x1) / 2, y, 0);
    return h;
  };
  return [
    P(at(cyl(0.55, 0.42, 0.7, 18), 0, -0.85, 0), C.coral),
    P(at(cyl(0.6, 0.6, 0.12, 18), 0, -0.5, 0), C.coral),
    P(at(caps(0.32, 1.1), 0, 0.35, 0), g),
    P(hArm(0.2, 0.55, 0.1), g),
    P(at(caps(0.16, 0.4), 0.6, 0.38, 0), g),
    P(hArm(-0.2, -0.5, 0.35), g),
    P(at(caps(0.15, 0.3), -0.55, 0.58, 0), g),
  ];
}
function broccoli(): Part[] {
  const fl = '#6EA97A';
  const pts: [number, number, number, number][] = [
    [0, 0.55, 0, 0.42], [0.42, 0.35, 0.1, 0.32], [-0.4, 0.38, 0.12, 0.33], [0.1, 0.4, 0.42, 0.32],
    [-0.08, 0.35, -0.42, 0.33], [0.32, 0.2, -0.3, 0.28], [-0.3, 0.22, -0.28, 0.28], [0.25, 0.75, 0.2, 0.26], [-0.22, 0.78, -0.12, 0.26],
  ];
  return [P(at(cyl(0.22, 0.3, 1.0, 14), 0, -0.45, 0), C.mint), ...pts.map(([x, y, z, r]) => P(at(sph(r, 12, 9), x, y, z), fl))];
}
function guitar(): Part[] {
  const bodyA = cyl(0.62, 0.62, 0.3, 24);
  bodyA.rotateX(Math.PI / 2);
  bodyA.translate(0, -0.65, 0);
  const bodyB = cyl(0.46, 0.46, 0.3, 24);
  bodyB.rotateX(Math.PI / 2);
  bodyB.translate(0, 0.08, 0);
  const hole = cyl(0.17, 0.17, 0.02, 16);
  hole.rotateX(Math.PI / 2);
  hole.translate(0, -0.2, 0.16);
  const parts: Part[] = [
    P(bodyA, C.brown),
    P(bodyB, C.brown),
    P(hole, C.charcoal),
    P(at(box(0.2, 1.4, 0.12), 0, 1.1, 0), C.choco),
    P(at(rbox(0.3, 0.38, 0.12, 0.04), 0, 1.95, 0), C.choco),
    P(at(box(0.36, 0.08, 0.06), 0, -0.75, 0.17), C.choco),
  ];
  for (let i = 0; i < 4; i++) parts.push(P(at(box(0.012, 2.6, 0.012), -0.06 + i * 0.04, 0.6, 0.17), C.cream));
  return parts;
}
function sneaker(): Part[] {
  const upper = rbox(1.3, 0.6, 0.72, 0.2);
  upper.translate(-0.25, 0.4, 0);
  const toe = sph(0.36, 14, 10);
  toe.scale(1.4, 0.75, 1);
  toe.translate(0.5, 0.26, 0);
  const parts: Part[] = [
    P(at(rbox(1.95, 0.22, 0.78, 0.08), 0, 0, 0), C.cream),
    P(upper, C.lightPink),
    P(toe, C.lightPink),
    P(at(cyl(0.26, 0.26, 0.06, 14), -0.45, 0.72, 0), C.charcoal),
    P(at(rbox(0.22, 0.4, 0.5, 0.06), -0.88, 0.5, 0), C.lavender),
  ];
  for (let i = 0; i < 3; i++) parts.push(P(at(box(0.06, 0.04, 0.6), -0.05 + i * 0.18, 0.72 - i * 0.04, 0), C.cream));
  return parts;
}
function kettle(): Part[] {
  const body = sph(0.75, 18, 12);
  body.scale(1, 0.85, 1);
  const handle = new THREE.TorusGeometry(0.42, 0.06, 8, 14, Math.PI);
  handle.translate(0, 0.5, 0);
  return [
    P(body, C.peach),
    P(at(cyl(0.5, 0.5, 0.08, 18), 0, -0.6, 0), C.peach),
    ...tubeCapped([[0.55, -0.15, 0], [0.85, 0.05, 0], [1.05, 0.38, 0]], 0.1, C.peach, 12),
    P(handle, C.charcoal),
    P(at(cyl(0.3, 0.32, 0.08, 16), 0, 0.64, 0), C.butter),
    P(at(sph(0.08, 8, 6), 0, 0.72, 0), C.charcoal),
  ];
}
function chair(): Part[] {
  const w = C.brown;
  const parts: Part[] = [P(box(1.1, 0.14, 1.0), C.yellow), P(at(box(1.1, 1.0, 0.1), 0, 0.57, -0.45), w)];
  for (const [x, z] of [[-0.48, -0.42], [0.48, -0.42], [-0.48, 0.42], [0.48, 0.42]]) parts.push(P(at(cyl(0.06, 0.06, 1.0, 8), x, -0.55, z), w));
  return parts;
}
function toilet(): Part[] {
  const bowl = sph(0.55, 16, 10);
  bowl.scale(1, 0.62, 1.3);
  bowl.translate(0, -0.05, 0.25);
  const seat = new THREE.TorusGeometry(0.46, 0.08, 8, 20);
  seat.rotateX(Math.PI / 2);
  seat.scale(1, 1, 1.28);
  seat.translate(0, 0.28, 0.25);
  return [
    P(bowl, C.cream),
    P(seat, C.beige),
    P(at(cyl(0.3, 0.38, 0.55, 16), 0, -0.6, 0.2), C.cream),
    P(at(rbox(1.0, 0.85, 0.36, 0.06), 0, 0.6, -0.55), C.cream),
    P(at(cyl(0.08, 0.08, 0.05, 10), 0, 1.04, -0.55), C.sky),
  ];
}
function flamingo(): Part[] {
  const ring = new THREE.TorusGeometry(0.75, 0.3, 10, 22);
  ring.rotateX(Math.PI / 2);
  const beak = cyl(0.01, 0.07, 0.2, 8);
  beak.rotateZ(-Math.PI / 2);
  beak.translate(0.32, 1.24, -0.65);
  return [
    P(ring, C.pink),
    ...tubeCapped([[0, 0.1, -0.78], [0, 0.6, -0.95], [0, 1.0, -0.8], [0.08, 1.25, -0.65]], 0.1, C.pink, 16),
    P(at(sph(0.2, 12, 8), 0.12, 1.28, -0.65), C.pink),
    P(beak, C.charcoal),
    P(at(sph(0.04, 6, 5), 0.2, 1.36, -0.5), C.charcoal),
  ];
}
function octopus(): Part[] {
  const head = sph(0.62, 18, 12);
  head.scale(1, 1.15, 1);
  head.translate(0, 0.35, 0);
  const parts: Part[] = [P(head, C.lavender), P(at(sph(0.09, 8, 6), -0.22, 0.4, 0.55), C.charcoal), P(at(sph(0.09, 8, 6), 0.22, 0.4, 0.55), C.charcoal)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const pts: [number, number, number][] = [
      [c * 0.3, -0.05, s * 0.3],
      [c * 0.6, -0.4, s * 0.6],
      [c * 0.95, -0.55, s * 0.95],
      [c * 1.15, -0.35, s * 1.15],
    ];
    parts.push(P(tube(pts, 0.12, 14, 7, (t) => 1 - 0.65 * t), C.lavender));
    parts.push(P(at(sph(0.045, 6, 5), pts[3][0], pts[3][1], pts[3][2]), C.lavender));
  }
  return parts;
}
function fridge(): Part[] {
  return [
    P(rbox(1.0, 2.0, 0.9, 0.06), C.mint),
    P(at(box(1.0, 0.03, 0.02), 0, 0.42, 0.455), C.teal),
    P(at(rbox(0.07, 0.4, 0.09, 0.02), 0.38, 0.75, 0.5), C.cream),
    P(at(rbox(0.07, 0.7, 0.09, 0.02), 0.38, -0.05, 0.5), C.cream),
  ];
}
function banana(): Part[] {
  const pts: [number, number, number][] = [[-1.0, 0.45, 0], [-0.55, -0.05, 0], [0, -0.25, 0], [0.55, -0.05, 0], [0.95, 0.4, 0]];
  return [
    P(tube(pts, 0.28, 24, 7, (t) => 0.25 + 0.75 * Math.pow(Math.sin(Math.PI * t), 0.6)), C.yellow),
    P(at(cyl(0.05, 0.07, 0.22, 6), -1.05, 0.55, 0), C.choco),
    P(at(sph(0.06, 6, 5), 0.97, 0.42, 0), C.choco),
  ];
}
function fryingpan(): Part[] {
  const pan = lathe([[0, 0], [0.72, 0], [0.86, 0.26], [0.8, 0.27], [0.68, 0.06], [0, 0.06]], 26);
  const handle = cyl(0.07, 0.08, 1.2, 10);
  handle.rotateZ(Math.PI / 2);
  handle.translate(1.42, 0.2, 0);
  const joint = cyl(0.1, 0.1, 0.14, 8);
  joint.rotateZ(Math.PI / 2);
  joint.translate(0.85, 0.2, 0);
  return [P(pan, C.charcoal), P(handle, C.brown), P(joint, C.charcoal)];
}

export const MODEL_BUILDERS: Record<ObjectType, () => Part[]> = {
  giftbox, book, chocolate, cookietin, smartphone, dice,
  mug, bottle, watermelon, soccerball, teddybear, umbrella,
  cactus, broccoli, guitar, sneaker, kettle, chair,
  toilet, flamingo, octopus, fridge, banana, fryingpan,
};
