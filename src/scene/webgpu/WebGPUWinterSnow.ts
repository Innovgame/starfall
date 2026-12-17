import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, clamp, cos, dot, exp, float, fract, instancedBufferAttribute,
  length, max, min, mix, modelViewMatrix, mx_fractal_noise_float, positionWorld,
  pow, sin, smoothstep, sqrt, uniform, uv, varying, vec2, vec3, vec4,
  type ShaderNodeObject,
} from 'three/tsl';
import type { SoundEngineAPI } from '../../contracts';
import type { QualityPreset } from '../../types';

type Expr = ShaderNodeObject<THREE.Node>;
type UniformNode<T> = ReturnType<typeof uniform<T>>;

export interface WinterSnowControls {
  time: UniformNode<number>;
  intro: UniformNode<number>;
  surge: UniformNode<number>;
  wideSpan: UniformNode<number>;
  worldPerPixel: UniformNode<number>;
  flash: UniformNode<number>;
  shock: UniformNode<number>;
  shimmer: UniformNode<number>;
  pointer: UniformNode<THREE.Vector3>;
  bass: UniformNode<number>;
  beat: UniformNode<number>;
  energy: UniformNode<number>;
  primary: UniformNode<THREE.Color>;
  secondary: UniformNode<THREE.Color>;
  accent: UniformNode<THREE.Color>;
  star: UniformNode<THREE.Color>;
  ribbonA: UniformNode<THREE.Color>;
  ribbonB: UniformNode<THREE.Color>;
  auroraA: UniformNode<THREE.Color>;
  auroraB: UniformNode<THREE.Color>;
}

export interface WinterSnowController {
  opening: () => void;
  stop: () => void;
  action: () => void;
  tap: (p: THREE.Vector3) => void;
  update: (dt: number, level: number) => void;
}

const TAU = Math.PI * 2;
const GROUND_Y = -5.28;
const STREAM_Y = -5.42;
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

const GOLD = vec3(1.0, 0.50, 0.12);
const HONEY = vec3(1.0, 0.68, 0.22);
const ICE_CYAN = vec3(0.42, 0.88, 1.0);
const AURORA_EMERALD = vec3(0.06, 0.96, 0.60);
const AURORA_VIOLET = vec3(0.70, 0.26, 1.0);

const CHALET_X = -0.35;
const CHALET_Z = -5.6;
const CHALET_YAW = 0.44;

const pulse = (phase: Expr) => sin(phase).mul(0.5).add(0.5);
const gaussian = (x: Expr) => exp(x.mul(x).negate());
const turn = (p: Expr, a: Expr) => vec3(
  p.x.mul(cos(a)).sub(p.z.mul(sin(a))),
  p.y,
  p.x.mul(sin(a)).add(p.z.mul(cos(a))),
);
const polar = (a: Expr, r: Expr, y: Expr) => vec3(cos(a).mul(r), y, sin(a).mul(r));
const data = (array: THREE.TypedArray, size: number) =>
  instancedBufferAttribute(new THREE.InstancedBufferAttribute(array, size));

function seeds(count: number) {
  const values = new Float32Array(count * 4);
  for (let i = 0; i < values.length; i++) values[i] = Math.random();
  return data(values, 4);
}

// Each batch clones its quad so r174 release() frees node attributes cleanly without double-disposal.
function sprites(name: string, count: number, position: Expr, size: Expr, color: Expr, shape: Expr) {
  const material = new THREE.SpriteNodeMaterial(ADDITIVE);
  material.positionNode = position;
  material.scaleNode = size;
  material.colorNode = varying(color).mul(shape);
  const sprite = Object.assign(new THREE.Sprite(material), { count, material });
  sprite.geometry = sprite.geometry.clone();
  sprite.name = name;
  sprite.frustumCulled = false;
  return sprite;
}

// Identical optical-bokeh starlight kernel used in the Christmas Tree scene!
function starlight(diamond: Expr = float(0), blur: Expr = float(0)) {
  const p = abs(uv().mul(2).sub(1));
  const r2 = dot(p, p);
  const halo = exp(r2.mul(-5.2)).mul(0.22).add(exp(r2.mul(-22.0)).mul(0.96));
  const raysMain = exp(min(p.x, p.y).mul(-38.0)).mul(pow(max(p.x, p.y).oneMinus().max(0), 2));
  const d1 = abs(p.x.sub(p.y)).mul(0.7071);
  const d2 = p.x.add(p.y).mul(0.7071);
  const raysDiag = exp(d1.mul(-42.0)).mul(pow(d2.oneMinus().max(0), 2.4)).mul(0.36);
  const core = smoothstep(0.035, 0.25, p.x.add(p.y)).oneMinus();
  const star = mix(halo, halo.mul(0.34).add(core).add(raysMain.mul(0.86)).add(raysDiag), diamond);
  const disc = smoothstep(0.56, 0.96, r2).oneMinus().mul(0.78).add(gaussian(r2.sub(0.80).mul(11)).mul(0.62));
  return mix(star, disc.mul(0.16), blur);
}

function streamCenterZ(x: number): number {
  return 1.65 - 0.52 * x + 0.85 * Math.sin(x * 0.25 + 0.35);
}

function streamHalfWidth(x: number): number {
  return 1.75 + 0.32 * Math.cos(x * 0.22 - 0.5);
}

function boardwalkX(z: number): number {
  const t = THREE.MathUtils.clamp((8.4 - z) / 10.6, 0, 1);
  return THREE.MathUtils.lerp(3.45, CHALET_X + 2.25, t) + 1.05 * Math.sin(t * Math.PI * 1.04);
}

function valleySnowY(x: number, z: number): number {
  const sZ = streamCenterZ(x);
  const sW = streamHalfWidth(x);
  const bankFactor = THREE.MathUtils.smoothstep(Math.abs(z - sZ), sW * 0.65, sW * 1.55);
  const flatChalet = THREE.MathUtils.smoothstep(Math.hypot(x - CHALET_X, z - CHALET_Z), 3.8, 8.8);
  const mounds =
    0.34 * Math.sin(x * 0.24 + Math.cos(z * 0.22)) +
    0.20 * Math.cos(x * 0.44 - z * 0.35) +
    0.09 * Math.sin(x * 0.88 + z * 0.72);
  const sideRise = Math.max(0, Math.abs(x) - 10.5) * 0.05;
  const backRise = Math.max(0, -(z + 11.5)) * 0.04;
  return THREE.MathUtils.lerp(STREAM_Y, GROUND_Y + (mounds * flatChalet + sideRise + backRise), bankFactor);
}

// ---------------------------------------------------------------------------
// Layer 1: Deep Velvet Arctic Night Sky + Crisp Polar Stars + Delicate Aurora Curtains
// ---------------------------------------------------------------------------
function arcticSkyAndAurora(group: THREE.Group, preset: QualityPreset, u: WinterSnowControls, snowIntro: UniformNode<number>) {
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = positionWorld.sub(cameraPosition).normalize();
  const clouds = mx_fractal_noise_float(dir.mul(4.2).add(u.time.mul(0.007)), 4, 2.05, 0.53);
  const band = gaussian(dir.y.sub(0.06).add(clouds.mul(0.14)).mul(5.2));
  const nebula = pow(clouds.mul(0.62).add(0.46).max(0), 3).mul(band.mul(0.14).add(0.02));
  const horizon = exp(abs(dir.y.add(0.02)).mul(-7.5));
  dome.colorNode = mix(vec3(0.008, 0.024, 0.052), vec3(0.001, 0.0025, 0.012), smoothstep(-0.14, 0.55, abs(dir.y)))
    .add(mix(AURORA_EMERALD, AURORA_VIOLET, pulse(dir.x.mul(3.5).add(clouds))).mul(nebula).mul(0.42))
    .add(vec3(0.008, 0.026, 0.046).mul(horizon));

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(168, 48, 24), dome);
  skyMesh.name = 'Arctic Velvet Sky Dome';
  skyMesh.renderOrder = -100;
  group.add(skyMesh);

  // Crisp polar stars
  const starCount = Math.round(preset.starfieldCount * 1.15);
  const s = seeds(starCount);
  const az = s.x.sub(0.5).mul(3.4);
  const elev = pow(s.y, 1.18).mul(0.82).add(0.04);
  const cosE = sqrt(float(1).sub(elev.mul(elev)).max(0.01));
  const starPos = cameraPosition.add(vec3(sin(az).mul(cosE), elev, cos(az).negate().mul(cosE)).mul(132));
  const bright = pow(s.w, 10);
  const twinkle = pulse(u.shimmer.mul(s.z.add(0.4)).add(s.x.mul(740))).mul(0.62).add(0.38);
  const kelvin = mix(vec3(0.55, 0.80, 1.0), vec3(1.0, 0.90, 0.78), fract(s.z.mul(29)));
  const horizonFade = smoothstep(0.05, 0.22, elev);
  const starSize = bright.mul(0.38).add(0.14).max(u.worldPerPixel.mul(190));
  const stars = sprites(
    'Polar Stars',
    starCount,
    starPos,
    starSize,
    kelvin.mul(twinkle).mul(bright.mul(2.1).add(0.32)).mul(horizonFade),
    starlight(varying(bright)),
  );
  stars.renderOrder = -95;
  group.add(stars);

  // A narrow luminous hem below each veil, with the folds drifting at different rates.
  const auroraMat = new THREE.MeshBasicNodeMaterial({ ...ADDITIVE, side: THREE.BackSide });
  const aDir = positionWorld.sub(cameraPosition).normalize();
  const azA = atan(aDir.x, aDir.z.negate());
  const t = u.time.mul(0.20);
  const smokeWindow = smoothstep(0.06, 0.26, abs(aDir.x.add(0.04))).mul(0.68).add(0.32);
  let sum: Expr = vec3(0);
  for (let i = 0; i < 4; i++) {
    const a = azA.add(i * 0.72 - 0.14).add(aDir.y.mul(0.10 + i * 0.05));
    const fold = a.mul(6.4).add(sin(a.mul(4.1).add(t)).mul(1.92)).add(t.mul(0.34 + i * 0.14));
    const waviness = sin(fold).mul(0.062).add(sin(a.mul(14).sub(t.mul(1.1))).mul(0.020))
      .add(sin(fold.mul(2.8).sub(t)).mul(0.014));
    const h = aDir.y.sub(0.078 + i * 0.038).sub(waviness);
    const rays = a.mul(230).add(sin(fold).mul(26)).add(t.mul(6.0));
    const striae = pulse(rays).mul(pulse(rays.mul(0.43))).mul(0.58).add(0.42);
    const veil = smoothstep(-0.006, 0.024, h)
      .mul(exp(h.max(0).mul(-9.5)))
      .mul(pulse(fold.mul(0.58)).mul(0.84).add(0.16))
      .mul(striae);
    const lowerEdge = gaussian(h.sub(0.018).mul(112)).mul(0.92);
    const lower = mix(AURORA_EMERALD, vec3(0.08, 0.84, 1.0), smoothstep(0.015, 0.12, h));
    const upperCrown = mix(AURORA_VIOLET, vec3(0.88, 0.22, 0.56), smoothstep(0.16, 0.28, h));
    const spectrum = mix(lower, upperCrown, smoothstep(0.065, 0.19, h))
      .add(vec3(0.22, 1.0, 0.68).mul(lowerEdge));
    sum = sum.add(spectrum.mul(veil).mul(0.29 - 0.026 * i));
  }
  const frontMask = smoothstep(-0.35, 0.45, aDir.z.negate());
  auroraMat.colorNode = sum
    .mul(u.surge.mul(1.68).add(0.72))
    .mul(frontMask)
    .mul(smokeWindow)
    .mul(smoothstep(0.05, 0.35, snowIntro));
  const sheet = new THREE.Mesh(new THREE.SphereGeometry(126, 48, 24), auroraMat);
  sheet.name = 'Arctic Aurora Curtains';
  sheet.renderOrder = -40;
  group.add(sheet);
}

// ---------------------------------------------------------------------------
// Layer 2: 100% Pure Starlight-Particle Winter Sanctuary (~115k–195k Ultra-Fine Particles!)
// Exact Christmas-Tree DNA: ultra-fine 0.085–0.105 grain, controlled inner mass (zero whiteout!),
// organic drooping pine boughs, delicate lace-like snow chalet, gentle curving lantern path,
// contour-wave distant peaks & subtle frozen-stream reflections — ZERO rigid solid boxes/cylinders!
// ---------------------------------------------------------------------------
interface SnowRealmBuffers {
  pos: Float32Array;
  info: Float32Array; // rnd, size, role (0=body, 1=warmCore, 2=tinselOutline, 3=diamond, 4=chimneyEmber, 5=streamRefl), phase
  tint: Float32Array; // r, g, b, heightNorm
}

const snowRealmCache = new Map<number, SnowRealmBuffers>();

function buildWinterSnowRealm(totalCount: number): SnowRealmBuffers {
  const cached = snowRealmCache.get(totalCount);
  if (cached) return cached;

  let seed = 20261227;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)) / 4294967296;
  const spread = () => rand() + rand() + rand() - 1.5;

  const pos = new Float32Array(totalCount * 3);
  const info = new Float32Array(totalCount * 4);
  const tint = new Float32Array(totalCount * 4);

  let writeIdx = 0;
  const reflCap = Math.floor(totalCount * 0.08);
  const reflX = new Float32Array(reflCap);
  const reflY = new Float32Array(reflCap);
  const reflZ = new Float32Array(reflCap);
  const reflR = new Float32Array(reflCap);
  const reflG = new Float32Array(reflCap);
  const reflB = new Float32Array(reflCap);
  const reflS = new Float32Array(reflCap);
  let reflCount = 0;
  let reflSeen = 0;

  const pushParticle = (
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    role: number,
    size: number,
    mirrorChance = 0,
  ) => {
    if (writeIdx >= totalCount) return;
    const p3 = writeIdx * 3;
    const p4 = writeIdx * 4;
    pos[p3] = x;
    pos[p3 + 1] = y;
    pos[p3 + 2] = z;
    info[p4] = rand();
    info[p4 + 1] = size;
    info[p4 + 2] = role;
    info[p4 + 3] = rand() * TAU;
    tint[p4] = r;
    tint[p4 + 1] = g;
    tint[p4 + 2] = b;
    tint[p4 + 3] = THREE.MathUtils.clamp((y - STREAM_Y) / 14.0, 0, 1);
    writeIdx++;

    if (mirrorChance > 0 && y > STREAM_Y + 0.08 && rand() < mirrorChance) {
      reflSeen++;
      const slot = reflCount < reflCap ? reflCount++ : Math.floor(rand() * reflSeen);
      if (slot < reflCap) {
        reflX[slot] = x;
        reflY[slot] = y;
        reflZ[slot] = z;
        reflR[slot] = r;
        reflG[slot] = g;
        reflB[slot] = b;
        reflS[slot] = size;
      }
    }
  };

  // 1. Chalet in local coordinates, with a continuous snow cap over both roof slopes.
  const emitStarlightChalet = (budget: number) => {
    const cx = CHALET_X;
    const cy = GROUND_Y + 0.08;
    const cz = CHALET_Z;
    const cosY = Math.cos(CHALET_YAW);
    const sinY = Math.sin(CHALET_YAW);

    const pushLocal = (
      lx: number,
      ly: number,
      lz: number,
      r: number,
      g: number,
      b: number,
      role: number,
      size: number,
      mirrorChance = 0.25,
    ) => {
      const wx = cx + lx * cosY + lz * sinY;
      const wz = cz - lx * sinY + lz * cosY;
      pushParticle(wx, cy + ly, wz, r, g, b, role, size, mirrorChance);
    };

    const halfW = 3.85;
    const ridgeH = 6.95;
    const halfD = 4.05;
    const eaveH = 1.38;

    const roofW = halfW + 0.42;
    const roofD = halfD + 0.32;
    const snowDepth = (slope: number, z: number) =>
      0.21 + 0.065 * Math.sin(z * 2.7 + slope * 5) + 0.035 * Math.cos(z * 5.3 - slope * 9)
      + 0.12 * slope ** 6;

    const emitLine = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      r: number, g: number, b: number,
      role = 2,
      sz = 0.62,
      mirror = 0.28,
    ) => {
      const t = rand();
      pushLocal(
        ax + (bx - ax) * t + (rand() - 0.5) * 0.018,
        ay + (by - ay) * t + (rand() - 0.5) * 0.018,
        az + (bz - az) * t + (rand() - 0.5) * 0.018,
        r, g, b, role, sz + rand() * 0.20, mirror,
      );
    };

    for (let i = 0; i < budget; i++) {
      const pick = rand();
      if (pick < 0.19) {
        const ePick = rand();
        const side = rand() < 0.5 ? -1 : 1;
        if (ePick < 0.58) {
          // A broken lip of powder on the rake, ridge and eaves, with a narrow shadow below it.
          const rake = ePick < 0.32;
          const slope = rake ? rand() : ePick < 0.44 ? 0 : 1;
          const z = rake ? roofD : (rand() * 2 - 1) * roofD;
          const depth = snowDepth(slope, z);
          const roll = rand();
          const edge = roll > 0.68;
          pushLocal(
            side * slope * roofW + spread() * 0.075,
            ridgeH - slope * (ridgeH - eaveH) + depth * roll,
            z + spread() * 0.09,
            edge ? 0.82 : 0.32, edge ? 0.95 : 0.61, 1,
            edge ? 2 : 0, 0.82 + rand() * 0.36, 0.18,
          );
        } else if (ePick < 0.78) {
          const zF = halfD;
          const m = rand();
          if (m < 0.22) emitLine(0, 2.70, zF, 0, ridgeH - 0.3, zF, 1, 0.65, 0.24, 2, 0.58);
          else if (m < 0.42) emitLine(-1.47, 4.55, zF, 1.47, 4.55, zF, 1, 0.69, 0.26, 2, 0.54);
          else if (m < 0.70) emitLine(-2.84, 2.70, zF, 2.84, 2.70, zF, 1, 0.72, 0.32, 2, 0.66);
          else emitLine(side * 1.18, 2.70, zF, side * 1.18, 4.96, zF, 1, 0.64, 0.22, 2, 0.54);
        } else {
          // Ground floor doorway frame, parlor window frames & lower-left log corner lines
          const g = rand();
          const zF = halfD + 0.02;
          if (g < 0.30) {
            // Central doorway arch frame
            const s = rand() < 0.5 ? -1 : 1;
            if (rand() < 0.7) emitLine(s * 0.62, 0.38, zF, s * 0.62, 2.38, zF, 1.0, 0.62, 0.16, 2, 0.54, 0.45);
            else emitLine(-0.62, 2.38, zF, 0.62, 2.38, zF, 1.0, 0.66, 0.18, 2, 0.56, 0.45);
          } else if (g < 0.78) {
            // Left & right parlor window outer frames + cross mullions
            const side = rand() < 0.5 ? -1 : 1;
            const x0 = side * 0.86;
            const x1 = side * 2.48;
            const xm = side * 1.67;
            const e = Math.floor(rand() * 6);
            if (e === 0) emitLine(x0, 0.68, zF, x1, 0.68, zF, 1.0, 0.68, 0.20, 2, 0.54, 0.50);
            else if (e === 1) emitLine(x0, 2.32, zF, x1, 2.32, zF, 1.0, 0.68, 0.20, 2, 0.54, 0.50);
            else if (e === 2) emitLine(x0, 0.68, zF, x0, 2.32, zF, 1.0, 0.68, 0.20, 2, 0.54, 0.50);
            else if (e === 3) emitLine(x1, 0.68, zF, x1, 2.32, zF, 1.0, 0.68, 0.20, 2, 0.54, 0.50);
            else if (e === 4) emitLine(xm, 0.68, zF, xm, 2.32, zF, 1.0, 0.62, 0.16, 2, 0.50, 0.45);
            else emitLine(x0, 1.50, zF, x1, 1.50, zF, 1.0, 0.62, 0.16, 2, 0.50, 0.45);
          } else {
            // Crisp horizontal log lines along lower-left timber wall
            const logRow = Math.floor(rand() * 5);
            const ly = 0.22 + logRow * 0.26;
            emitLine(-halfW + 0.12, ly, -halfD + 0.1, -halfW + 0.12, ly, halfD, 0.68, 0.48, 0.30, 0, 0.54, 0.18);
          }
        }
      } else if (pick < 0.46) {
        // Keep more powder on the camera-facing slope. Long, wind-scoured patches vary its density.
        const side = rand() < 0.85 ? -1 : 1;
        const slope = rand();
        const z = (rand() * 2 - 1) * roofD;
        const drift = 0.5 + 0.5 * Math.sin(z * 3.4 + slope * 3.2 + Math.sin(z * 1.7));
        const sparkle = rand() < 0.045;
        pushLocal(
          side * slope * roofW,
          ridgeH - slope * (ridgeH - eaveH) + snowDepth(slope, z) + spread() * 0.08,
          z,
          0.42 + drift * 0.30, 0.70 + drift * 0.22, 1,
          sparkle ? 3 : 0, 0.86 + 0.34 * drift + rand() * 0.22, 0.14,
        );
      } else if (pick < 0.485) {
        // Delicate dripping crystal icicles along left eave
        const vz = (rand() - 0.5) * (halfD * 2.02);
        const len = 0.14 + 0.51 * Math.pow(Math.sin(vz * 4.4) * 0.5 + 0.5, 1.6);
        const drop = Math.pow(rand(), 0.72) * len;
        const isTip = drop > len * 0.74;
        pushLocal(
          -(halfW + 0.42) + (rand() - 0.5) * 0.02,
          eaveH + 0.14 - drop,
          vz,
          isTip ? 0.92 : 0.60,
          isTip ? 0.98 : 0.90,
          1.0,
          isTip ? 3 : 2,
          isTip ? 0.76 + rand() * 0.24 : 0.50 + rand() * 0.22,
          0.22,
        );
      } else if (pick < 0.72) {
        // Warm molten-amber cathedral gable & twin parlor window glow particles
        const isUpper = rand() < 0.58;
        if (isUpper) {
          let r1 = rand();
          let r2 = rand();
          if (r1 + r2 > 1) {
            r1 = 1 - r1;
            r2 = 1 - r2;
          }
          const baseY = 2.70;
          const topY = ridgeH - 0.30;
          const wy = baseY + r1 * (topY - baseY);
          const maxSpan = (1 - r1) * (halfW * 0.72);
          const wx = ((r2 / Math.max(0.001, 1 - r1)) * 2 - 1) * maxSpan;
          // Leave negative space on both sides of the fine mullions, even in portrait.
          if (Math.abs(wx) < 0.14 || Math.abs(wy - 4.55) < 0.115 ||
            Math.abs(Math.abs(wx) - 1.18) < 0.11 || Math.abs(wy - 3.59) < 0.07) continue;
          const hearth = Math.exp(-(((wx * 0.48) ** 2) + (((wy - 3.55) * 0.38) ** 2)));
          const isSpark = rand() < 0.08;
          pushLocal(
            wx + spread() * 0.025,
            wy + spread() * 0.025,
            halfD - 0.025 - rand() * 0.035,
            1.0,
            isSpark ? 0.78 : 0.42 + hearth * 0.24,
            isSpark ? 0.26 : 0.05 + hearth * 0.09,
            isSpark ? 3 : 1,
            isSpark ? 0.88 + rand() * 0.32 : 0.84 + rand() * 0.34,
            0.72,
          );
        } else {
          const side = rand() < 0.5 ? -1 : 1;
          const wx = side * (0.90 + rand() * 1.54);
          const wy = 0.72 + rand() * 1.56;
          if (Math.abs(Math.abs(wx) - 1.67) < 0.12 || Math.abs(wy - 1.50) < 0.11) continue;
          const isSpark = rand() < 0.10;
          pushLocal(
            wx + spread() * 0.02,
            wy + spread() * 0.02,
            halfD - 0.05,
            1.0,
            isSpark ? 0.80 : 0.46,
            isSpark ? 0.28 : 0.06,
            isSpark ? 3 : 1,
            isSpark ? 0.90 + rand() * 0.32 : 0.88 + rand() * 0.32,
            0.72,
          );
        }
      } else if (pick < 0.785) {
        // Snow caught on the two sills and on the low banks at the foot of the porch.
        const side = rand() < 0.5 ? -1 : 1;
        const sill = rand() < 0.30;
        const x = side * (sill ? 0.77 + rand() * 1.8 : 1.05 + rand() * 2.75);
        const z = sill ? 0.15 + spread() * 0.12 : 1.1 + spread() * 0.86;
        const warmth = Math.exp(-(((Math.abs(x) - 1.67) / 0.88) ** 2 + z * z * 0.45));
        const y = sill ? 0.63 : 0.24 * Math.exp(-(((z - 1.06) / 0.65) ** 2)) + 0.055 * Math.sin(x * 5);
        pushLocal(x, y + spread() * 0.09, halfD + z,
          0.48 + 0.52 * warmth, 0.76, 1 - 0.68 * warmth, sill ? 2 : 0, 0.83 + rand() * 0.42, 0.2);
      } else if (pick < 0.865) {
        // Porch rails and steps
        const sub = rand();
        if (sub < 0.64) {
          const side = rand() < 0.5 ? -1 : 1;
          const x0 = side * 1.00;
          const x1 = side * 3.55;
          const zR = halfD + 1.10;
          const rPick = Math.floor(rand() * 6);
          if (rPick === 0) emitLine(x0, 1.18, zR, x1, 1.18, zR, 1.0, 0.72, 0.26, 2, 0.58, 0.48);
          else if (rPick === 1) emitLine(x0, 0.38, zR, x1, 0.38, zR, 1.0, 0.58, 0.16, 2, 0.54, 0.45);
          else if (rPick === 2) emitLine(x0, 0.38, zR, x1, 1.18, zR, 1.0, 0.64, 0.20, 2, 0.54, 0.45);
          else if (rPick === 3) emitLine(x0, 1.18, zR, x1, 0.38, zR, 1.0, 0.64, 0.20, 2, 0.54, 0.45);
          else if (rPick === 4) emitLine(x0, 0.20, zR, x0, 1.24, zR, 1.0, 0.68, 0.22, 2, 0.56, 0.45);
          else emitLine(x1, 0.20, zR, x1, 1.24, zR, 1.0, 0.68, 0.22, 2, 0.56, 0.45);
        } else {
          const stepIdx = Math.floor(rand() * 3);
          const yS = 0.32 - stepIdx * 0.10;
          const zS = halfD + 1.18 + stepIdx * 0.36;
          emitLine(-1.05, yS, zS, 1.05, yS, zS, 1.0, 0.72, 0.26, 2, 0.60, 0.55);
        }
      } else {
        // Crisp edged stone chimney on left roof slope + curling golden hearth embers!
        const chX = -1.65;
        const chZ = 0.30;
        if (rand() < 0.36) {
          const hw = 0.42;
          const yBot = 4.35;
          const yTop = 7.05;
          const side = rand() < 0.5 ? -1 : 1;
          const cap = rand() < 0.32;
          const x = (rand() * 2 - 1) * hw;
          const z = (rand() * 2 - 1) * hw;
          if (cap) {
            pushLocal(chX + x * 1.2, yTop + spread() * 0.12, chZ + z * 1.2, 0.78, 0.91, 1, 2, 0.83, 0.1);
          } else {
            const front = rand() < 0.62;
            const row = Math.floor(rand() * 10);
            const stone = 0.38 + 0.18 * rand();
            pushLocal(chX + (front ? x : side * hw), yBot + row * (yTop - yBot) / 10 + spread() * 0.16,
              chZ + (front ? hw : z), stone, stone + 0.1, stone + 0.2, 0, 0.89, 0.08);
          }
        } else {
          const hT = Math.pow(rand(), 0.86);
          const ribbon = Math.sin(hT * 7.6) * (0.32 + hT * 1.45) + hT * 0.90;
          const spreadR = 0.12 + hT * 0.76;
          const ang = rand() * TAU;
          const isBright = rand() < 0.28;
          pushLocal(
            chX + ribbon + Math.cos(ang) * spreadR * rand(),
            7.12 + hT * 6.8,
            chZ + Math.sin(ang) * spreadR * 0.52,
            1.0,
            isBright ? 0.80 : 0.48 + (1 - hT) * 0.20,
            isBright ? 0.28 : 0.07,
            isBright ? 3 : 4,
            isBright ? 0.90 + rand() * 0.36 : 0.60 + rand() * 0.34,
            0,
          );
        }
      }
    }
  };

  // 2. Curved Starlight-Laced Snow Path & Winding Frozen Stream Frost Rims (organic, light, ZERO stiff boards!)
  const emitCurvedPathAndStream = (budget: number) => {
    const pathBudget = Math.floor(budget * 0.68);
    const streamBudget = budget - pathBudget;

    for (let i = 0; i < pathBudget; i++) {
      const t = Math.pow(rand(), 0.92);
      const z = 8.4 - t * 10.6;
      const cx = boardwalkX(z);
      const sDist = Math.abs(z - streamCenterZ(cx));
      const archLift = 0.48 * Math.exp(-((sDist / 2.2) ** 2));
      const baseY = Math.max(valleySnowY(cx, z), STREAM_Y + 0.14) + 0.10 + archLift;
      const halfW = THREE.MathUtils.lerp(1.60, 1.05, t);
      if (rand() < 0.72) {
        const plankZ = Math.round(z * 2.5) / 2.5 + (rand() - 0.5) * 0.09;
        const lx = (rand() - 0.5) * 2 * halfW;
        const isEdge = Math.abs(lx) > halfW * 0.85;
        const isSpark = rand() < 0.12;
        pushParticle(
          cx + lx + spread() * 0.025,
          baseY + (isEdge ? 0.04 : 0),
          plankZ,
          1.0,
          isSpark ? 0.78 : isEdge ? 0.58 : 0.44,
          isSpark ? 0.26 : isEdge ? 0.14 : 0.07,
          isSpark ? 3 : isEdge ? 2 : 1,
          isSpark ? 0.86 + rand() * 0.34 : 0.56 + rand() * 0.28,
          sDist < 2.8 ? 0.45 : 0,
        );
      } else {
        const postIdx = Math.floor(rand() * 6);
        const pt = 0.06 + postIdx * 0.175;
        const pz = 8.4 - pt * 10.6;
        const px0 = boardwalkX(pz);
        const psDist = Math.abs(pz - streamCenterZ(px0));
        const py0 = Math.max(valleySnowY(px0, pz), STREAM_Y + 0.14) + 0.10 + 0.48 * Math.exp(-((psDist / 2.2) ** 2));
        const phw = THREE.MathUtils.lerp(1.60, 1.05, pt);
        const side = rand() < 0.5 ? -1 : 1;
        const px = px0 + side * (phw + 0.08);
        const ly = rand() * 0.88;
        const isLantern = ly > 0.72;
        pushParticle(
          px + spread() * 0.04,
          py0 + ly,
          pz + spread() * 0.04,
          1.0,
          isLantern ? 0.78 : 0.50,
          isLantern ? 0.28 : 0.12,
          isLantern ? 3 : 2,
          isLantern ? 0.94 + rand() * 0.36 : 0.54 + rand() * 0.24,
          0.65,
        );
      }
    }

    for (let i = 0; i < streamBudget; i++) {
      const x = -13.0 + rand() * 26.0;
      const cz = streamCenterZ(x);
      const hw = streamHalfWidth(x);
      const side = rand() < 0.5 ? -1 : 1;
      const drift = 0.46 + 0.21 * Math.sin(x * 1.6 + side) + 0.10 * Math.cos(x * 3.4);
      const offset = rand() ** 1.5;
      const bz = cz + side * (hw + drift * offset + spread() * 0.16);
      const by = valleySnowY(x, bz) + drift * Math.sin(offset * Math.PI) * 0.39 + spread() * 0.06;
      const isSpark = rand() < 0.09;
      pushParticle(x, by, bz, isSpark ? 0.90 : 0.54, isSpark ? 0.96 : 0.84, 1.0, isSpark ? 3 : 2, isSpark ? 0.86 + rand() * 0.36 : 0.76 + rand() * 0.42, 0.20);
    }
  };

  // 3. Authentic Christmas-Tree-Grade Feathery Drooping Frosted Pine Sanctuary (35% budget — pure organic boughs!)
  const emitFrostedPine = (
    tx: number,
    tz: number,
    height: number,
    baseRadius: number,
    budget: number,
    mistFade: number,
    isHero: boolean,
    mirrorChance: number,
  ) => {
    const baseY = valleySnowY(tx, tz) - 0.06;
    const tiers = Math.max(6, Math.round(height * 1.28));
    for (let i = 0; i < budget; i++) {
      const tierIdx = Math.floor(Math.pow(rand(), 0.78) * tiers);
      const tierT = tierIdx / Math.max(1, tiers - 1);
      const boughCount = Math.max(5, Math.round(11 - tierT * 5));
      const boughIdx = Math.floor(rand() * boughCount);
      const baseAngle = (boughIdx * TAU) / boughCount + tierIdx * 1.18 + tx * 0.37;
      const radial = Math.pow(rand(), 0.55);
      const fan = (rand() - 0.5) * (0.32 + (1 - radial) * 0.38);
      const ang = baseAngle + fan;
      const branch = Math.sin(baseAngle * 3 + tierIdx * 1.7);
      const isSnowTip = radial > 0.34 && Math.abs(fan) < 0.15 && rand() < 0.78;

      const tierMaxR = baseRadius * (1.0 - tierT * 0.87) * (0.86 + 0.14 * Math.sin(tierIdx * 2.1));
      const r = radial * tierMaxR * (1 + branch * 0.15);
      const droop = -Math.pow(radial, 1.55) * (0.64 * (1 - tierT * 0.42)) * (height / 6.5);
      const tipLift = radial ** 5 * (0.21 + branch * 0.10);
      const mantle = isSnowTip ? 0.11 + spread() * 0.10 : spread() * 0.20;
      const y = baseY + 0.62 + tierT * (height - 0.72) + droop + tipLift + branch * 0.10 + mantle;

      // Inner deep spruce-teal core -> silver-cyan frost mid-bough -> diamond tips & warm fairy ornaments!
      const isOrnament = isHero && radial > 0.74 && rand() < 0.08;
      const isWarmOrn = isOrnament && rand() < 0.48;
      const isDiamond = !isOrnament && radial > 0.78 && rand() < 0.10 * (1 - mistFade);

      let cr: number;
      let cg: number;
      let cb: number;
      let role: number;
      if (isOrnament) {
        cr = isWarmOrn ? 1.0 : 0.40;
        cg = isWarmOrn ? 0.62 : 0.94;
        cb = isWarmOrn ? 0.16 : 1.0;
        role = 3;
      } else if (isDiamond) {
        cr = 0.88;
        cg = 0.96;
        cb = 1.0;
        role = 3;
      } else if (isSnowTip) {
        cr = THREE.MathUtils.lerp(0.56, 0.84, 1 - mistFade);
        cg = THREE.MathUtils.lerp(0.82, 0.94, 1 - mistFade);
        cb = 1.0;
        role = 2;
      } else {
        cr = THREE.MathUtils.lerp(0.08, 0.18, mistFade);
        cg = THREE.MathUtils.lerp(0.34, 0.46, mistFade);
        cb = THREE.MathUtils.lerp(0.54, 0.74, mistFade);
        role = 0;
      }

      const visibility = 1 - mistFade * 0.74;
      const grain = isSnowTip ? 0.76 : 0.54;
      pushParticle(
        tx + Math.cos(ang) * r,
        y,
        tz + Math.sin(ang) * r,
        cr * visibility,
        cg * visibility,
        cb * visibility,
        role,
        isOrnament || isDiamond ? 0.94 + rand() * 0.40 : grain + rand() * 0.36,
        mirrorChance,
      );
    }
  };

  const emitPineForest = (budget: number) => {
    const pines = [
      { x: -11.4, z: -0.6, h: 11.4, r: 3.6, w: 0.22, mist: 0.0, hero: true, refl: 0.22 },
      { x: 11.6, z: -0.9, h: 10.8, r: 3.4, w: 0.22, mist: 0.0, hero: true, refl: 0.18 },
      { x: -15.4, z: -3.8, h: 9.8, r: 3.1, w: 0.08, mist: 0.15, hero: false, refl: 0.08 },
      { x: 15.6, z: -4.2, h: 9.6, r: 3.0, w: 0.08, mist: 0.15, hero: false, refl: 0.08 },
      { x: -8.6, z: -9.8, h: 7.4, r: 2.3, w: 0.075, mist: 0.24, hero: false, refl: 0.14 },
      { x: -11.8, z: -13.5, h: 6.4, r: 2.0, w: 0.055, mist: 0.36, hero: false, refl: 0.06 },
      { x: 7.8, z: -10.2, h: 7.2, r: 2.2, w: 0.075, mist: 0.24, hero: false, refl: 0.12 },
      { x: 11.2, z: -13.6, h: 6.2, r: 1.9, w: 0.055, mist: 0.36, hero: false, refl: 0.06 },
    ];
    let used = 0;
    for (const p of pines) {
      const b = Math.floor(budget * p.w);
      used += b;
      emitFrostedPine(p.x, p.z, p.h, p.r, b, p.mist, p.hero, p.refl);
    }
    const backCount = 12;
    const perBack = Math.max(40, Math.floor((budget - used) / backCount));
    for (let i = 0; i < backCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const frac = Math.floor(i / 2) / (backCount * 0.5);
      const x = side * (4.8 + frac * 22.0 + (rand() - 0.5) * 1.8);
      const z = -16.5 - rand() * 10.0;
      const h = 4.2 + rand() * 3.0;
      emitFrostedPine(x, z, h, h * 0.31, perBack, 0.65 + rand() * 0.18, false, 0.02);
    }
  };

  // 4. Ethereal Topographic Contour-Wave Aurora Mountains (fine silk-dotted alpine waves!)
  const emitContourMountains = (budget: number) => {
    const tiers = [
      {
        z: -36,
        span: 86,
        weight: 0.60,
        contours: 14,
        profile: (x: number) =>
          2.6 +
          9.4 * Math.exp(-(((x + 17.5) / 6.2) ** 2)) +
          6.6 * Math.exp(-(((x + 27.5) / 7.2) ** 2)) +
          4.0 * Math.exp(-(((x + 7.5) / 5.2) ** 2)) +
          4.2 * Math.exp(-(((x - 8.5) / 5.4) ** 2)) +
          9.6 * Math.exp(-(((x - 18.8) / 6.5) ** 2)) +
          7.0 * Math.exp(-(((x - 29.5) / 7.5) ** 2)),
      },
      {
        z: -50,
        span: 112,
        weight: 0.40,
        contours: 10,
        profile: (x: number) =>
          3.6 +
          11.0 * Math.exp(-(((x + 25) / 9.5) ** 2)) +
          7.2 * Math.exp(-(((x + 11) / 7.0) ** 2)) +
          5.0 * Math.exp(-(((x - 1) / 6.5) ** 2)) +
          8.0 * Math.exp(-(((x - 14) / 7.5) ** 2)) +
          11.4 * Math.exp(-(((x - 28) / 10.0) ** 2)),
      },
    ];
    for (const tier of tiers) {
      const count = Math.floor(budget * tier.weight);
      for (let i = 0; i < count; i++) {
        const x = (rand() - 0.5) * tier.span;
        const hPeak = tier.profile(x);
        const cIdx = Math.floor(Math.pow(rand(), 0.72) * tier.contours);
        const cFrac = 1.0 - cIdx / tier.contours;
        const waveMod = 0.86 + 0.14 * Math.sin(x * 0.24 + cIdx * 0.65);
        const py = GROUND_Y + 0.6 + hPeak * Math.pow(cFrac, 0.86) * waveMod + (cIdx < 2 ? 0 : spread() * 0.04);
        const pz = tier.z + (1 - cFrac) * 2.2 + (cIdx < 2 ? 0 : spread() * 0.08);
        const isCrest = cIdx < 2;
        const violetBand = 0.5 + 0.5 * Math.sin(cIdx * 0.95 + x * 0.14);
        pushParticle(
          x,
          py,
          pz,
          isCrest ? 0.80 : THREE.MathUtils.lerp(0.28, 0.68, violetBand),
          isCrest ? 0.96 : THREE.MathUtils.lerp(0.72, 0.38, violetBand),
          1.0,
          isCrest ? 2 : 0,
          isCrest ? 0.78 + rand() * 0.30 : 0.54 + rand() * 0.28,
          0.04,
        );
      }
    }
  };

  // 5. Gentle Rolling Snow-Contour Swirls on Valley Floor (poetic sweeping drift waves — NOT uniform static!)
  const emitSnowContourDrifts = (budget: number) => {
    for (let i = 0; i < budget; i++) {
      const ribbonIdx = Math.floor(rand() * 18);
      const rowZ = 9.6 - (ribbonIdx / 17) * 23.0;
      const halfSpan = 10.0 + (10 - rowZ) * 0.55;
      const x = (rand() * 2 - 1) * halfSpan;
      const z = rowZ + 0.65 * Math.sin(x * 0.48 + ribbonIdx * 0.6) + spread() * 0.54;
      if (Math.abs(z - streamCenterZ(x)) < streamHalfWidth(x) * 0.88) continue;
      const y = valleySnowY(x, z) + 0.05;
      const warm = Math.exp(-(((x - (CHALET_X + 1.8)) / 6.2) ** 2 + ((z - (CHALET_Z + 4.8)) / 5.5) ** 2));
      const isSpark = rand() < 0.14;
      pushParticle(
        x,
        y,
        z,
        THREE.MathUtils.lerp(0.42, 1.0, warm * 0.72),
        THREE.MathUtils.lerp(0.74, 0.62, warm * 0.45),
        THREE.MathUtils.lerp(0.98, 0.24, warm * 0.72),
        isSpark ? 3 : 0,
        isSpark ? 0.86 + rand() * 0.38 : 0.84 + rand() * 0.46,
        0,
      );
    }
  };

  emitStarlightChalet(Math.floor(totalCount * 0.28));
  emitCurvedPathAndStream(Math.floor(totalCount * 0.11));
  emitPineForest(Math.floor(totalCount * 0.35));
  emitContourMountains(Math.floor(totalCount * 0.085));
  emitSnowContourDrifts(Math.floor(totalCount * 0.095));

  // Unbiased reservoir-sampled frozen stream reflections (~8%)
  let rCursor = 0;
  while (writeIdx < totalCount && reflCount > 0) {
    const k = rCursor < reflCount ? rCursor++ : Math.floor(rand() * reflCount);
    const rx = reflX[k] + spread() * 0.07;
    const rz = reflZ[k] + spread() * 0.09;
    const dy = (reflY[k] - STREAM_Y) * 0.76;
    pushParticle(rx, STREAM_Y - 0.05 - dy, rz, reflR[k], reflG[k] * 0.90, reflB[k] * 0.88, 5, reflS[k] * 1.12, 0);
  }

  const result: SnowRealmBuffers = { pos, info, tint };
  snowRealmCache.set(totalCount, result);
  return result;
}

function particleSnowRealm(
  group: THREE.Group,
  preset: QualityPreset,
  u: WinterSnowControls,
  snowIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  const count = { low: 115000, medium: 145000, high: 175000, ultra: 205000 }[preset.id];
  const realm = buildWinterSnowRealm(count);

  const basePos = data(realm.pos, 3);
  const packed = data(realm.info, 4);
  const tintAttr = data(realm.tint, 4);

  const rnd = packed.x;
  const size = packed.y;
  const role = packed.z;
  const phase = packed.w;
  const h = tintAttr.w;

  const mask = (id: number) => abs(role.sub(id)).oneMinus().max(0);
  const warmCore = mask(1);
  const outline = mask(2);
  const diamond = mask(3);
  const chimneyEmber = mask(4);
  const refl = mask(5);

  const { time, bass, shock, surge } = u;
  const wave = time.mul(0.92).add(phase);
  const emberLife = fract(rnd.add(time.mul(size.mul(0.065).add(0.11))));

  const scaledBase = vec3(basePos.x.mul(archSpan), basePos.y, basePos.z);
  const windSway = sin(wave.mul(0.78).add(scaledBase.z.mul(0.18))).mul(0.025).mul(h).mul(refl.oneMinus());
  const emberDriftX = sin(emberLife.mul(6.5).add(phase)).mul(0.34).mul(chimneyEmber);
  const emberLiftY = emberLife.mul(1.85).sub(0.55).mul(chimneyEmber);
  const reflRipple = sin(scaledBase.y.mul(8.6).sub(time.mul(2.1)).add(phase)).mul(0.14).mul(refl);
  const bob = sin(wave.mul(1.15)).mul(0.018).mul(refl.oneMinus());

  const rested = vec3(
    scaledBase.x.add(windSway).add(emberDriftX).add(reflRipple),
    scaledBase.y.add(emberLiftY).add(bob),
    scaledBase.z,
  );

  // Christmas-Tree-style stardust assembly intro!
  const rising = smoothstep(0.0, 0.18, snowIntro);
  const flight = smoothstep(0.0, 0.34, snowIntro.sub(h.mul(0.46)).sub(rnd.mul(0.06)));
  const ignition = gaussian(snowIntro.sub(h.mul(0.46)).sub(0.24).mul(16.0)).mul(refl.oneMinus());
  const swirlA = flight.oneMinus().mul(h.mul(3.0).add(time.mul(1.3)).add(rnd.mul(2.0)));
  const originX = scaledBase.x.mul(0.76).add(cos(phase).mul(rnd.mul(3.0).add(0.7)));
  const originZ = scaledBase.z.add(sin(phase).mul(rnd.mul(2.2)));
  const originY = float(STREAM_Y + 0.10).add(rising.mul(size).mul(0.16));
  const assembled = mix(vec3(originX, originY, originZ), rested, flight)
    .add(vec3(sin(swirlA).mul(1.2), float(0), cos(swirlA).mul(0.95)).mul(flight.mul(flight.oneMinus()).mul(2.8)));

  // Depth-normalized pointer-ray frost starlight shimmer
  const hasHover = smoothstep(100, 500, length(u.pointer)).oneMinus();
  const rayDir = u.pointer.sub(cameraPosition).normalize();
  const relCam = assembled.sub(cameraPosition);
  const rayAlong = dot(relCam, rayDir);
  const rayPerp = relCam.sub(rayDir.mul(rayAlong));
  const rayNorm = rayPerp.div(rayAlong.max(4.0));
  const attraction = exp(dot(rayNorm, rayNorm).mul(-120.0)).mul(smoothstep(0.0, 4.0, rayAlong)).mul(hasHover);
  const pos = assembled
    .add(rayPerp.negate().mul(attraction.mul(0.08)))
    .mul(shock.mul(rnd.mul(0.015).add(0.005)).add(1));

  // Strictly mask mirrored reflection particles to the winding foreground stream surface!
  const tStream = float(STREAM_Y).sub(cameraPosition.y).div(pos.y.sub(cameraPosition.y).min(-0.001));
  const hitX = cameraPosition.x.add(pos.x.sub(cameraPosition.x).mul(tStream));
  const hitZ = cameraPosition.z.add(pos.z.sub(cameraPosition.z).mul(tStream));
  const hitXUn = hitX.div(archSpan.max(0.4));
  const sCenterRefl = float(1.65).sub(hitXUn.mul(0.52)).add(sin(hitXUn.mul(0.25).add(0.35)).mul(0.85));
  const sWidthRefl = float(1.75).add(cos(hitXUn.mul(0.22).sub(0.5)).mul(0.32));
  const streamMask = smoothstep(sWidthRefl.mul(0.68), sWidthRefl.mul(1.22), abs(hitZ.sub(sCenterRefl))).oneMinus();
  const reflVisible = mix(float(1), streamMask.mul(smoothstep(18, 34, abs(hitX)).oneMinus()), refl);

  const d = modelViewMatrix.mul(vec4(pos, 1)).z.negate().max(0.2);
  const focusDist = length(cameraPosition.sub(vec3(CHALET_X, GROUND_Y + 3.0, CHALET_Z)));
  const dofBlur = smoothstep(8.5, 32.0, abs(d.sub(focusDist)));
  const blur = clamp(dofBlur.add(refl.mul(0.38)), 0, 1);

  const sparkle = pow(pulse(u.shimmer.mul(rnd.add(0.7)).add(phase)), 14);
  const aerial = smoothstep(32.0, 78.0, d);

  let col: Expr = mix(tintAttr.xyz, mix(tintAttr.xyz, ICE_CYAN, 0.18), outline.mul(0.32));
  col = mix(col, mix(tintAttr.xyz, u.star, 0.28), diamond);
  col = col.add(AURORA_EMERALD.mul(surge.mul(0.20)).mul(warmCore.oneMinus()));
  col = mix(col, vec3(0.20, 0.44, 0.78), aerial.mul(0.32).mul(diamond.oneMinus()));

  // Crisp architectural filigree outlines + restrained warm core -> jewel-sharp silhouettes with ZERO whiteout!
  let gain: Expr = rnd.mul(0.32).add(0.11).mul(bass.mul(0.25).add(1));
  gain = mix(gain, rnd.mul(0.26).add(0.46).mul(bass.mul(0.38).add(1)), warmCore);
  gain = mix(gain, sparkle.mul(0.86).add(0.42), outline);
  gain = mix(gain, sparkle.mul(pow(rnd, 2.6)).mul(3.5).add(0.24), diamond);
  gain = mix(gain, sparkle.mul(0.78).add(0.34).mul(sin(emberLife.mul(Math.PI))), chimneyEmber);
  gain = mix(gain, rnd.mul(0.16).add(0.10).mul(pulse(wave.mul(2.0)).mul(0.32).add(0.75)), refl);
  gain = gain.mul(aerial.mul(0.24).oneMinus());

  const hot = mix(col, vec3(1.0, 0.94, 0.82), smoothstep(1.15, 3.8, gain).mul(0.45));

  // Ultra-fine silk-delicate Christmas-Tree particle diameter!
  const diameter = float(0.098)
    .sub(warmCore.mul(0.012))
    .sub(outline.mul(0.016))
    .add(diamond.mul(sparkle.mul(pow(rnd, 4.2)).mul(0.22).add(0.010)))
    .add(refl.mul(0.032))
    .mul(size);

  const pixel = d.mul(u.worldPerPixel);
  const scale = clamp(diameter.mul(blur.mul(0.85).add(1)), pixel.mul(1.70), pixel.mul(56))
    .mul(smoothstep(0.0, 0.02, reflVisible));

  const densityNorm = 0.58 * Math.pow(130000 / count, 0.72);
  const glow = hot
    .mul(gain)
    .add(mix(ICE_CYAN, HONEY, warmCore).mul(ignition.mul(0.65)))
    .add(ICE_CYAN.mul(attraction.mul(0.38)))
    .mul(sin(wave.mul(1.3)).mul(0.14).add(1))
    .mul(densityNorm)
    .mul(rising)
    .mul(mix(0.05, 1.0, flight))
    .mul(reflVisible)
    .mul(smoothstep(0.6, 3.8, d))
    .mul(min(1, pow(diameter.div(pixel.mul(1.70)), 2)))
    .div(blur.mul(1.65).add(1));

  const realmSprites = sprites(
    'Particle-Painted Winter Sanctuary',
    count,
    pos,
    scale,
    glow,
    starlight(varying(diamond), varying(blur.mul(0.72))),
  );
  realmSprites.renderOrder = 1;
  group.add(realmSprites);
}

// ---------------------------------------------------------------------------
// Layer 3: Soft Volumetric Warm Hearth Plumes + Frozen Stream Mirror + Ethereal Aurora Silk Ribbons
// (Inspired directly by Christmas Tree's `Tree heart`, `Ground mist`, `frozenLake` & `ribbons`!)
// ---------------------------------------------------------------------------
function sanctuaryAtmosphereAndRibbons(
  group: THREE.Group,
  preset: QualityPreset,
  u: WinterSnowControls,
  snowIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  const { time, surge } = u;
  const soft = exp(dot(uv().sub(0.5), uv().sub(0.5)).mul(-20));

  // 1. Boundaryless Warm Amber Hearth Plumes glowing softly inside the chalet (replaces hard glass boxes!)
  const hearth = seeds(24);
  // Attach three light pools to the gable and parlor windows in the chalet's local frame.
  const upper = smoothstep(0.58, 0.59, hearth.w);
  const side = smoothstep(0.5, 0.51, hearth.x).mul(2).sub(1);
  const windowX = side.mul(1.67).mul(upper.oneMinus()).add(hearth.z.sub(0.5).mul(0.74));
  const hx = windowX.mul(Math.cos(CHALET_YAW)).add(CHALET_X + 3.9 * Math.sin(CHALET_YAW)).mul(archSpan);
  const hy = float(GROUND_Y + 1.58).add(upper.mul(2.32)).add(hearth.y.sub(0.5).mul(0.8));
  const hz = float(CHALET_Z + 3.9 * Math.cos(CHALET_YAW)).sub(windowX.mul(Math.sin(CHALET_YAW)));
  const firelight = sin(time.mul(3.6)).mul(0.055).add(sin(time.mul(7.7)).mul(0.032)).add(1);
  const hearthPlumes = sprites(
    'Chalet Hearth Heart',
    24,
    vec3(hx, hy, hz),
    vec2(upper.mul(1.4).add(2.7).mul(archSpan), upper.mul(1.2).add(2.7)),
    mix(vec3(1.0, 0.22, 0.025), vec3(1.0, 0.48, 0.08), hearth.z).mul(0.036).mul(firelight).mul(smoothstep(0.1, 0.5, snowIntro)),
    soft,
  );
  hearthPlumes.renderOrder = -2;
  group.add(hearthPlumes);

  // 2. Delicate Additive Frozen-Stream Mirror & Valley Ice Sheen (zero hard terrain edges!)
  const iceMat = new THREE.MeshBasicNodeMaterial(ADDITIVE);
  const p = positionWorld.xz;
  const xUn = p.x.div(archSpan.max(0.4));
  const sCenter = float(1.65).sub(xUn.mul(0.52)).add(sin(xUn.mul(0.25).add(0.35)).mul(0.85));
  const sWidth = float(1.75).add(cos(xUn.mul(0.22).sub(0.5)).mul(0.32));
  const inStream = smoothstep(sWidth.mul(0.60), sWidth.mul(1.25), abs(p.y.sub(sCenter))).oneMinus();

  const ripple = mx_fractal_noise_float(vec3(p.x.mul(0.68), p.y.mul(3.0), time.mul(0.22)), 3);
  const streaks = sin(p.y.mul(16.0).sub(time.mul(1.8)).add(ripple.mul(3.5))).mul(0.5).add(0.5);
  const sheen = clamp(ripple.add(0.48), 0, 1);

  // Project the reflected view ray back to the window plane. Break up its light along wave crests.
  const windowDepth = cameraPosition.z.sub(CHALET_Z + 3.9 * Math.cos(CHALET_YAW));
  const raySlope = p.x.sub(cameraPosition.x).div(cameraPosition.z.sub(p.y).max(0.1));
  const lightX = raySlope.mul(windowDepth).add(cameraPosition.x).div(archSpan.max(0.4))
    .sub(CHALET_X + 3.9 * Math.sin(CHALET_YAW)).add(ripple.mul(0.72));
  const goldenRefl = gaussian(lightX.mul(0.85)).add(gaussian(abs(lightX).sub(1.51).mul(1.65)).mul(0.66));
  const boardRefl = gaussian(length(vec2(xUn.sub(2.9), p.y.sub(1.2)).mul(vec2(0.84, 0.38))));
  const valleyFade = exp(length(p.mul(vec2(0.042, 0.055))).mul(-1.0));
  // Transform the valley floor back into chalet space so both pools follow the windows on resize.
  const dx = xUn.sub(CHALET_X);
  const dz = p.y.sub(CHALET_Z);
  const localX = dx.mul(Math.cos(CHALET_YAW)).sub(dz.mul(Math.sin(CHALET_YAW)));
  const localZ = dz.mul(Math.cos(CHALET_YAW)).add(dx.mul(Math.sin(CHALET_YAW)));
  const spill = gaussian(abs(localX).sub(1.67).mul(1.06)).mul(gaussian(localZ.sub(5.0).mul(0.67)))
    .mul(firelight).mul(smoothstep(0.15, 0.55, snowIntro));
  const bank = gaussian(abs(p.y.sub(sCenter)).sub(sWidth).sub(0.55).mul(1.35));
  const drift = pulse(p.y.mul(1.6).add(sin(xUn.mul(0.72).add(p.y.mul(0.53))).mul(1.9))
    .add(sin(p.y.mul(1.13).sub(xUn.mul(0.39))).mul(1.45)));

  const frostCrystal = mx_fractal_noise_float(vec3(p.x.mul(3.4), p.y.mul(6.2), time.mul(0.08)), 2);
  const iceSparkle = pow(clamp(frostCrystal.mul(0.90).add(0.42)), 13.0);
  const streamLight = mix(vec3(0.012, 0.075, 0.14), AURORA_EMERALD.mul(0.22), surge.mul(0.65).add(0.20))
    .mul(sheen.mul(0.54).add(0.18))
    .add(GOLD.mul(goldenRefl.mul(pow(streaks, 3).mul(sheen).mul(0.86).add(iceSparkle).add(0.055)).mul(firelight)))
    .add(HONEY.mul(boardRefl.mul(streaks.mul(0.48).add(0.14)).mul(0.30)))
    .mul(inStream);
  const frostFloor = vec3(0.032, 0.076, 0.15).mul(drift.mul(0.14).add(0.35).add(bank.mul(0.62)))
    .add(vec3(0.58, 0.84, 1.0).mul(iceSparkle.mul(0.10)))
    .mul(valleyFade).mul(inStream.oneMinus())
    .add(GOLD.mul(spill.mul(0.18)));
  iceMat.colorNode = frostFloor.add(streamLight).mul(smoothstep(24, 46, abs(p.x)).oneMinus());

  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(96, 48), iceMat);
  floorMesh.name = 'Frozen Valley & Mirror Stream';
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, STREAM_Y, -6);
  floorMesh.renderOrder = -10;
  group.add(floorMesh);

  // 3. Ethereal Ground Mist drifting softly around pine bases (exact Christmas `Ground mist` softness!)
  const mist = seeds(48);
  const driftX = fract(mist.x.add(time.mul(mist.w.mul(0.003).add(0.0015)))).sub(0.5).mul(46).mul(archSpan);
  const mistSprites = sprites(
    'Arctic Ground Mist',
    48,
    vec3(driftX, float(GROUND_Y + 0.85).add(mist.y.mul(1.4)), mix(float(-26.0), float(2.0), mist.z)),
    vec2(mist.w.mul(6.5).add(5.5), mist.w.mul(1.4).add(1.1)),
    mix(vec3(0.03, 0.09, 0.16), AURORA_EMERALD.mul(0.10), surge.mul(0.45)).mul(0.22),
    soft,
  );
  mistSprites.renderOrder = -5;
  group.add(mistSprites);

  // 4. A curling lower hem and a feathered upper veil on each wing.
  for (const wing of [-1, 1]) {
    const tintA = mix(AURORA_EMERALD, ICE_CYAN, 0.35);
    const tintB = mix(AURORA_VIOLET, u.auroraB, 0.35);

    const path = (h: Expr, spread: Expr) => {
      const s = h;
      const x = float(wing).mul(float(2.4).add(s.mul(20.5))).mul(archSpan);
      const lift = pow(s.max(0), 0.72).mul(6.8);
      const waveY = sin(s.mul(7.2).add(time.mul(wing > 0 ? 0.34 : -0.30))).mul(1.40);
      const y = float(GROUND_Y + 7.2).add(lift).add(waveY);
      const z = float(-14.5).sub(s.mul(7.5)).add(cos(s.mul(5.8).sub(time.mul(0.26))).mul(2.4));
      const twist = sin(s.mul(10).add(time.mul(0.46)).add(wing)).mul(1.08)
        .add(sin(s.mul(18).sub(time.mul(0.32))).mul(0.26));
      return vec3(x, y.add(spread.mul(cos(twist))), z.add(spread.mul(sin(twist))));
    };

    const reveal = (h: Expr) =>
      smoothstep(0.14, 0.45, snowIntro.sub(h.mul(0.42)))
        .mul(smoothstep(0.0, 0.14, h))
        .mul(smoothstep(0.86, 1.0, h).oneMinus());

    const h = uv().x;
    const w = uv().y.mul(2).sub(1);
    const s = h.mul(112).sub(time.mul(2.0 * wing));
    const f = w.add(sin(s.add(w.mul(3))).mul(sin(s.mul(0.26))).mul(0.15));
    const threads = pow(pulse(f.mul(18).add(sin(s.mul(0.38)))), 8);
    const seam = gaussian(f.add(0.60).mul(6.5));
    const flash = pow(pulse(s.mul(0.46).add(f.mul(2))), 10);
    const gradCol = mix(tintA, tintB, pulse(h.mul(4.2).add(w.mul(1.1)).add(time.mul(0.22))));

    const silk = new THREE.MeshBasicNodeMaterial({ ...ADDITIVE, side: THREE.DoubleSide, forceSinglePass: true });
    silk.positionNode = path(h, w.mul(1.10).mul(pow(sin(h.mul(Math.PI)).max(0), 0.46)));
    silk.colorNode = mix(gradCol, vec3(0.86, 0.98, 1.0), flash.mul(0.42))
      .mul(threads.mul(0.16).add(seam.mul(0.58)).add(gaussian(f.mul(1.8)).mul(0.17)).add(0.045))
      .mul(flash.mul(0.52).add(0.70).add(surge.mul(0.70)).add(u.energy.mul(0.28)));
    silk.opacityNode = reveal(h).mul(smoothstep(0.65, 1.0, abs(w)).oneMinus()).mul(0.48);

    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 512, 1), silk);
    band.name = wing > 0 ? 'Aurora Right Silk Ribbon' : 'Aurora Left Silk Ribbon';
    band.frustumCulled = false;
    band.renderOrder = 2;

    const pCount = Math.floor(preset.ribbonParticles * 0.24);
    const seed = seeds(pCount);
    const lift = fract(seed.x.add(time.mul(seed.y.mul(0.012).add(0.015)).mul(wing)));
    const ph = seed.y.mul(390).add(time);
    const off = vec3(sin(ph), cos(ph), sin(seed.x.mul(263))).mul(pow(seed.y, 2.5).mul(0.55).add(0.08));
    const dust = mix(tintA, tintB, seed.z)
      .mul(pow(pulse(ph.mul(2.0)), 8).mul(0.82).add(0.08))
      .mul(reveal(lift))
      .mul(surge.mul(0.7).add(1.0))
      .mul(3400 / Math.max(1, pCount));
    const ribbonDust = sprites(
      wing > 0 ? 'Aurora Right Dust' : 'Aurora Left Dust',
      pCount,
      path(lift, float(0)).add(off),
      pow(seed.z, 2).mul(0.09).add(0.032),
      dust,
      starlight(float(0.62)),
    );
    ribbonDust.renderOrder = 2;
    group.add(band, ribbonDust);
  }
}

// ---------------------------------------------------------------------------
// Layer 4: Optical-Bokeh Snowfall + Interactive Gilded Snow Whirlwind
// ---------------------------------------------------------------------------
export function createWinterSnowSanctuary(
  group: THREE.Group,
  preset: QualityPreset,
  u: WinterSnowControls,
  sound: SoundEngineAPI,
): WinterSnowController {
  const computeTargetSpan = (wide: number) =>
    THREE.MathUtils.lerp(0.60, 1.0, THREE.MathUtils.smoothstep(wide, 0.46, 0.92));
  const easeIntro = (t: number) => 1 - Math.pow(1 - THREE.MathUtils.clamp(t, 0, 1), 3);
  const snowIntro = uniform(1.0);
  const archSpan = uniform(computeTargetSpan(u.wideSpan.value));

  arcticSkyAndAurora(group, preset, u, snowIntro);
  particleSnowRealm(group, preset, u, snowIntro, archSpan);
  sanctuaryAtmosphereAndRibbons(group, preset, u, snowIntro, archSpan);

  const count = preset.snowParticles;
  const seed = seeds(count);
  const weather = uniform(0);
  const clock = uniform(0);
  const wind = uniform(0);
  const vortex = uniform(new THREE.Vector4(0, 0, 0, -100));

  const phase = clock.mul(seed.w.add(0.65)).add(seed.z.mul(97));
  const width = u.wideSpan.max(1).mul(44);
  const x = fract(seed.x.add(wind.mul(seed.w.add(0.63)).div(width))).sub(0.5).mul(width);
  const y = fract(seed.y.sub(clock.mul(seed.w.mul(0.048).add(0.030)))).mul(23).sub(6);
  const z = seed.z.mul(44).sub(18);
  const gust = sin(clock.mul(0.63).add(y.mul(0.37)).add(z.mul(0.18)));
  const flake = vec3(
    x.add(sin(phase).mul(0.48)).add(gust.mul(weather.mul(0.32).add(0.24))),
    y.add(sin(phase.mul(2)).mul(0.18)),
    z.add(cos(phase).mul(0.32)),
  );

  const age = clamp(u.time.sub(vortex.w), 0, 4.2);
  const lift = smoothstep(0, 0.36, age).mul(smoothstep(0.55, 3.4, age).oneMinus());
  const delta = flake.sub(vortex.xyz);
  const local = gaussian(length(delta).mul(0.17)).mul(lift);
  const pos = turn(delta, local.mul(age).mul(4.2)).add(vortex.xyz).add(vec3(0, local.mul(4.2), 0));

  const depth = modelViewMatrix.mul(vec4(pos, 1)).z.negate();
  const bokeh = smoothstep(2.0, 9.5, depth).oneMinus();
  const distant = smoothstep(18, 38, depth);
  const active = smoothstep(-0.05, 0.04, weather.mul(0.38).add(0.30).sub(fract(seed.w.mul(31))));
  const gain = active
    .mul(smoothstep(1.2, 4.5, depth))
    .mul(bokeh.mul(0.40).oneMinus()).mul(distant.mul(0.44).oneMinus())
    .mul(smoothstep(-5.5, -4.1, y))
    .mul(pulse(phase.mul(2)).mul(0.56).add(0.44))
    .add(local.mul(1.5));
  const size = seed.w.mul(0.09).add(0.063).mul(bokeh.mul(1.85).add(1)).min(depth.max(0.1).mul(0.048));

  const flakes = sprites(
    'Figure-Eight Bokeh Flurries',
    count,
    pos,
    vec2(size, size.mul(weather.mul(0.26).mul(bokeh.oneMinus()).add(1))),
    mix(vec3(0.74, 0.89, 1.0), HONEY, local.mul(0.55)).mul(gain),
    starlight(float(0.24), varying(bokeh)),
  );
  flakes.renderOrder = 4;
  group.add(flakes);

  const ember = seeds(850);
  const power = uniform(1);
  const radius = age.mul(ember.y.mul(1.7).add(0.45)).add(0.16).mul(power);
  const angle = ember.x.mul(TAU).add(age.mul(ember.w.mul(3.2).add(2.1)));
  const spiral = polar(angle, radius, age.mul(ember.z.mul(3.4).add(0.6)).mul(power).sub(0.35));
  const sparkCol = mix(mix(ICE_CYAN, AURORA_EMERALD, ember.z.mul(0.45)), GOLD, clamp(ember.y.add(power).sub(1), 0, 1));
  const whirlwind = sprites(
    'Gilded Snow Whirlwind',
    850,
    vortex.xyz.add(spiral),
    lift.mul(ember.w.mul(0.22).add(0.042)),
    sparkCol.mul(lift.mul(2.3)).mul(pulse(angle.mul(3)).add(0.14)),
    starlight(float(0.75)),
  );
  whirlwind.renderOrder = 5;
  group.add(whirlwind);

  let pulseAt = -100;
  let introProgress = 1.0;

  return {
    opening() {
      introProgress = 0.0;
      snowIntro.value = easeIntro(0.0);
      archSpan.value = computeTargetSpan(u.wideSpan.value);
      pulseAt = u.time.value + 1.5;
      vortex.value.w = -100;
    },
    stop() {
      pulseAt = vortex.value.w = -100;
      u.surge.value = 0;
    },
    action() {
      pulseAt = u.time.value + 0.82;
      vortex.value.set(CHALET_X + 1.4, GROUND_Y + 0.55, -0.8, u.time.value);
      power.value = 2.15;
      u.shock.value = Math.max(u.shock.value, 0.52);
      sound.playIntroSwell();
    },
    tap(p: THREE.Vector3) {
      vortex.value.set(
        THREE.MathUtils.clamp(p.x, -16, 16),
        Math.max(STREAM_Y + 0.35, Math.min(4.5, p.y)),
        THREE.MathUtils.clamp(p.z, -14, 7),
        u.time.value,
      );
      power.value = 1.05;
    },
    update(dt: number, level: number) {
      if (introProgress < 1) {
        introProgress = Math.min(1, introProgress + dt * 0.25);
        snowIntro.value = easeIntro(introProgress);
      }
      const targetSpan = computeTargetSpan(u.wideSpan.value);
      archSpan.value = THREE.MathUtils.damp(archSpan.value, targetSpan, 4.5, dt);

      weather.value = THREE.MathUtils.damp(weather.value, level, 2.6, dt);
      clock.value += dt * (1 + weather.value * 0.68);
      wind.value += dt * (0.18 + weather.value ** 3 * 0.94);

      const seconds = u.time.value - pulseAt;
      u.surge.value = Math.exp(-((seconds / (seconds < 0 ? 0.65 : 2.35)) ** 2));
    },
  };
}
