// One shader for every surface-attached wrap layer (paper full/patch, tape, band ribbon, sticker, pen text).
// Footprint tests and scissors masks run per fragment in object-local space, matching src/game/footprint.ts.
import * as THREE from 'three';

export const MAX_CUTS = 32;

/** Scene light rig shared by R3F scenes and the wrap shader (so wraps match Lambert objects). */
export const LIGHTS = {
  sky: '#ffffff',
  ground: '#E6D9C8',
  hemi: 1.9,
  dirColor: '#FFF4E6',
  dir: 2.3,
  dirPos: [3, 6, 4] as [number, number, number],
};

export const WrapMode = { pattern: 0, decal: 1, tape: 2, band: 3 } as const;
export const WrapShape = { all: 0, circle: 1, rect: 2, band: 3 } as const;

const vertex = /* glsl */ `
attribute vec3 aOffset;
uniform float uOffset;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vWorldN;
void main() {
  vPos = position;
  vN = normalize(aOffset);
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vec3 p = position + aOffset * uOffset;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const fragment = /* glsl */ `
#define MAX_CUTS ${MAX_CUTS}
uniform int uMode;
uniform int uShape;
uniform sampler2D uMap;
uniform bool uHasMap;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uGhost;
uniform vec3 uP;
uniform vec3 uNa;
uniform vec3 uT;
uniform vec3 uB;
uniform float uR;
uniform vec2 uHalf;
uniform float uTexScale;
uniform vec4 uCuts[MAX_CUTS];
uniform vec3 uCutN[MAX_CUTS];
uniform int uCutCount;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uDirColor;
uniform vec3 uLightDir;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vWorldN;

void main() {
  vec3 d = vPos - uP;
  if (uShape == 1) {
    if (dot(d, d) > uR * uR || dot(vN, uNa) < -0.2) discard;
  } else if (uShape == 2) {
    if (abs(dot(d, uT)) > uHalf.x || abs(dot(d, uB)) > uHalf.y || abs(dot(d, uNa)) > max(uHalf.x, 0.3) || dot(vN, uNa) < -0.2) discard;
  } else if (uShape == 3) {
    if (abs(dot(d, uB)) > uHalf.y) discard;
  }
  for (int i = 0; i < MAX_CUTS; i++) {
    if (i >= uCutCount) break;
    vec3 cd = vPos - uCuts[i].xyz;
    if (dot(cd, cd) <= uCuts[i].w * uCuts[i].w && dot(vN, uCutN[i]) >= -0.2) discard;
  }

  vec4 base = vec4(uColor, uOpacity);
  if (uMode == 0) {
    vec3 w = pow(abs(vN), vec3(4.0));
    w /= max(w.x + w.y + w.z, 1e-4);
    vec3 c = vec3(1.0);
    if (uHasMap && uShape == 1) {
      // Patch: pattern in the patch frame so the user rotation turns it.
      c = texture2D(uMap, vec2(dot(d, uT), dot(d, uB)) * uTexScale).rgb;
    } else if (uHasMap) {
      c = texture2D(uMap, vPos.yz * uTexScale).rgb * w.x
        + texture2D(uMap, vPos.xz * uTexScale).rgb * w.y
        + texture2D(uMap, vPos.xy * uTexScale).rgb * w.z;
    }
    base = vec4(c * uColor, uOpacity);
  } else if (uMode == 1) {
    if (dot(vN, uNa) < 0.05) discard;
    vec2 uv = vec2(dot(d, -uB) / (2.0 * uHalf.x), dot(d, uT) / (2.0 * uHalf.y)) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || !uHasMap) discard;
    vec4 tex = texture2D(uMap, uv);
    if (tex.a < 0.35) discard;
    base = vec4(tex.rgb * uColor, 1.0);
  } else if (uMode == 2) {
    vec2 uv = vec2(dot(d, uT) * 1.2, dot(d, uB) / (2.0 * uHalf.y) + 0.5);
    vec3 c = uHasMap ? texture2D(uMap, uv).rgb : vec3(1.0);
    base = vec4(c * uColor, uOpacity);
  } else {
    float e = abs(dot(d, uB)) / max(uHalf.y, 1e-4);
    float shade = 1.0 - 0.18 * smoothstep(0.55, 1.0, e) + 0.08 * (1.0 - smoothstep(0.0, 0.35, e));
    base = vec4(uColor * shade, 1.0);
  }

  vec3 n = normalize(vWorldN);
  if (!gl_FrontFacing) n = -n;
  vec3 hemi = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 light = (hemi + uDirColor * max(dot(n, uLightDir), 0.0)) * 0.3183099;
  gl_FragColor = vec4(base.rgb * light, base.a * uGhost);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function lightUniforms() {
  const dir = new THREE.Vector3(...LIGHTS.dirPos).normalize();
  return {
    uSky: { value: new THREE.Color(LIGHTS.sky).multiplyScalar(LIGHTS.hemi) },
    uGround: { value: new THREE.Color(LIGHTS.ground).multiplyScalar(LIGHTS.hemi) },
    uDirColor: { value: new THREE.Color(LIGHTS.dirColor).multiplyScalar(LIGHTS.dir) },
    uLightDir: { value: dir },
  };
}

export type WrapUniforms = ReturnType<typeof createWrapUniforms>;

function createWrapUniforms() {
  return {
    uMode: { value: 0 as number },
    uShape: { value: 0 as number },
    uMap: { value: null as THREE.Texture | null },
    uHasMap: { value: false },
    uColor: { value: new THREE.Color(1, 1, 1) },
    uOpacity: { value: 1 },
    /** Alpha multiplier for the placement ghost (1 = normal). */
    uGhost: { value: 1 },
    uOffset: { value: 0.01 },
    uP: { value: new THREE.Vector3() },
    uNa: { value: new THREE.Vector3(0, 0, 1) },
    uT: { value: new THREE.Vector3(1, 0, 0) },
    uB: { value: new THREE.Vector3(0, 1, 0) },
    uR: { value: 0.3 },
    uHalf: { value: new THREE.Vector2(0.3, 0.3) },
    uTexScale: { value: 1.6 },
    uCuts: { value: Array.from({ length: MAX_CUTS }, () => new THREE.Vector4()) },
    uCutN: { value: Array.from({ length: MAX_CUTS }, () => new THREE.Vector3()) },
    uCutCount: { value: 0 },
    ...lightUniforms(),
  };
}

export function createWrapMaterial(transparent: boolean): THREE.ShaderMaterial & { uniforms: WrapUniforms } {
  const m = new THREE.ShaderMaterial({
    uniforms: createWrapUniforms(),
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent,
    depthWrite: !transparent,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.DoubleSide,
  });
  return m as THREE.ShaderMaterial & { uniforms: WrapUniforms };
}

// ── Shared Lambert materials for objects, bows, pen tubes ──
const lambertCache = new Map<string, THREE.MeshLambertMaterial>();
export function lambert(color: string, flat = true): THREE.MeshLambertMaterial {
  const key = `${color}|${flat}`;
  let m = lambertCache.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: flat });
    lambertCache.set(key, m);
  }
  return m;
}
