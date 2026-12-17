import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, clamp, cos, dot, exp, float, fract, instancedBufferAttribute,
  length, max, min, mix, modelViewMatrix, mx_fractal_noise_float, positionWorld,
  pow, select, sin, smoothstep, sqrt, uniform, uv, varying, vec2, vec3, vec4,
  type ShaderNodeObject,
} from 'three/tsl';
import type { SoundEngineAPI } from '../../contracts';
import type { QualityPreset } from '../../types';

type Expr = ShaderNodeObject<THREE.Node>;
type UniformNode<T> = ReturnType<typeof uniform<T>>;

export interface MeteorShowerControls {
  time: UniformNode<number>;
  wideSpan: UniformNode<number>;
  worldPerPixel: UniformNode<number>;
  flash: UniformNode<number>;
  shock: UniformNode<number>;
  transition: UniformNode<number>;
  shimmer: UniformNode<number>;
  pointer: UniformNode<THREE.Vector3>;
  bass: UniformNode<number>;
  energy: UniformNode<number>;
  star: UniformNode<THREE.Color>;
  ribbonA: UniformNode<THREE.Color>;
  ribbonB: UniformNode<THREE.Color>;
  uMetFlashPos: Array<UniformNode<THREE.Vector3>>;
  uMetFlashColor: Array<UniformNode<THREE.Color>>;
  wishes: Array<UniformNode<THREE.Vector4>>;
}

export interface MeteorShowerController {
  stop: () => void;
  opening: () => void;
  action: () => void;
  tap: (p: THREE.Vector3) => void;
  update: (dt: number, level: number) => void;
}

const TAU = Math.PI * 2;
const WATER_Y = -5.85;
const DECK_Y = WATER_Y + 0.86;
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

const GOLD = vec3(1.0, 0.48, 0.10);
const HONEY = vec3(1.0, 0.66, 0.18);
const ICE_CYAN = vec3(0.30, 0.88, 1.0);
const NEON_MAGENTA = vec3(0.80, 0.30, 1.0);

const pulse = (phase: Expr) => sin(phase).mul(0.5).add(0.5);
const gaussian = (x: Expr) => exp(x.mul(x).negate());
const polar = (a: Expr, r: Expr, y: Expr) => vec3(cos(a).mul(r), y, sin(a).mul(r));
const data = (array: THREE.TypedArray, size: number) =>
  instancedBufferAttribute(new THREE.InstancedBufferAttribute(array, size));

function seeds(count: number) {
  const values = new Float32Array(count * 4);
  for (let i = 0; i < values.length; i++) values[i] = Math.random();
  return data(values, 4);
}

// Keep default StaticDrawUsage so r174 only uploads when needsUpdate increments version.
function stream(count: number) {
  const buffer = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  return { buffer, node: instancedBufferAttribute(buffer) };
}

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

// Keep the stellar ridges and the reflected sky on the same curved latitude.
function galacticLatitude(x: Expr) {
  return float(0.20).add(x.mul(0.30)).sub(x.mul(x).mul(0.18));
}

function milkyWayRadiance(dir: Expr, u: MeteorShowerControls) {
  const x = dir.x.div(u.wideSpan.mul(0.32).add(0.68));
  const latitude = dir.y.sub(galacticLatitude(x));
  const clouds = mx_fractal_noise_float(dir.mul(10.4).add(u.time.mul(0.002)), 5, 2.14, 0.54);
  const dust = mx_fractal_noise_float(dir.mul(42), 3, 2.2, 0.55);
  const offset = latitude.add(clouds.mul(0.078));
  const band = gaussian(offset.mul(9.6)).mul(clamp(clouds.add(0.42), 0, 1).mul(1.6).add(0.10));
  const rift = offset.add(dust.mul(0.028));
  const fork = rift.sub(pulse(x.mul(17).add(clouds.mul(3))).mul(0.058));
  const lane = gaussian(rift.mul(35)).mul(0.94).oneMinus()
    .mul(gaussian(fork.mul(68)).mul(0.64).oneMinus());
  const rim = gaussian(rift.add(0.041).mul(48)).mul(smoothstep(-0.28, 0.44, dust));
  const warmCore = gaussian(x.add(0.26).mul(3.6)).mul(gaussian(latitude.mul(8.0)));
  const magentaKnot = gaussian(x.sub(0.38).mul(4.2)).mul(gaussian(latitude.mul(8.4)));
  const haze = gaussian(dir.y.mul(6.4));
  const nebula = mix(vec3(0.038, 0.082, 0.26), vec3(0.22, 0.068, 0.26), pulse(x.mul(5.8).add(clouds.mul(3.2))));
  return vec3(0.001, 0.0025, 0.012)
    .add(vec3(0.014, 0.026, 0.070).mul(haze))
    .add(nebula.mul(gaussian(latitude.mul(5.2))).mul(lane.mul(0.09).add(0.035)))
    .add(vec3(0.24, 0.44, 0.84).mul(rim).mul(band).mul(0.095))
    .add(
      nebula
        .add(vec3(0.72, 0.38, 0.16).mul(warmCore))
        .add(vec3(0.50, 0.12, 0.38).mul(magentaKnot.mul(0.50)))
        .mul(band)
        .mul(lane)
        .mul(clamp(dust.mul(0.60).add(0.50), 0, 1))
        .mul(0.42),
    );
}

const STATIC_LANTERNS = [
  { x: -10.2, z: 3.4, scale: 1.32 },
  { x: 10.2, z: 3.4, scale: 1.32 },
  { x: -13.4, z: -4.2, scale: 0.92 },
  { x: 12.8, z: -2.4, scale: 0.98 },
  { x: -6.8, z: -6.4, scale: 0.78 },
  { x: 7.4, z: -7.2, scale: 0.76 },
  { x: -17.2, z: -10.6, scale: 0.62 },
  { x: 16.8, z: -10.4, scale: 0.62 },
  { x: -10.6, z: -13.6, scale: 0.54 },
  { x: 11.4, z: -13.8, scale: 0.54 },
] as const;

const PIER_LANTERN_ZS = [9.2, 2.8, -3.2, -8.2, -11.4] as const;

// ---------------------------------------------------------------------------
// Layer 1: Deep Obsidian-Sapphire Diagonal Milky Way Dome + Color-Temperature Starfield
// ---------------------------------------------------------------------------
function celestialSky(group: THREE.Group, preset: QualityPreset, u: MeteorShowerControls) {
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = positionWorld.sub(cameraPosition).normalize();
  dome.colorNode = milkyWayRadiance(dir, u);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(176, 48, 24), dome);
  sky.name = 'Perseid Milky Way Dome';
  sky.renderOrder = -100;
  group.add(sky);

  const count = Math.round(preset.starfieldCount * 2.5);
  const s = seeds(count);
  const azimuth = s.x.sub(0.5).mul(3.15);
  const dx = sin(azimuth);
  const dz = cos(azimuth).negate();
  const xSpan = dx.div(u.wideSpan.mul(0.32).add(0.68));
  const ridge = smoothstep(0.52, 0.54, s.z);
  const bank = pow(fract(s.z.mul(43)), 2).mul(0.086).add(0.036);
  const bankOffset = mix(bank.negate(), bank, smoothstep(0.47, 0.49, s.y)).add(sin(s.y.mul(30)).mul(0.012));
  const y = mix(s.y.sub(0.08), galacticLatitude(xSpan).add(bankOffset), ridge);
  const pos = cameraPosition.add(vec3(dx, y, dz).normalize().mul(122));
  const bright = pow(s.w, 11);
  const twinkle = pulse(u.shimmer.mul(s.z.add(0.35)).add(s.x.mul(800))).mul(0.62).add(0.38);
  const kelvin = mix(vec3(0.46, 0.72, 1.0), vec3(1.0, 0.72, 0.40), fract(s.z.mul(37)));
  const size = bright.mul(0.56).add(0.18).max(u.worldPerPixel.mul(210));
  const stars = sprites(
    'Milky Way Starfield',
    count,
    pos,
    size,
    kelvin.mul(twinkle).mul(bright.mul(2.6).add(0.42)).mul(ridge.mul(0.38).add(1)),
    starlight(varying(bright)),
  );
  stars.renderOrder = -95;
  group.add(stars);
}

// ---------------------------------------------------------------------------
// Layer 2: 100% Pure Starlight-Particle Mirror-of-the-Sky Realm (~115k–205k Ultra-Fine Particles!)
// ZERO rigid low-poly boxes, cups or mountain planes — pure Christmas-Tree-grade silk starlight!
// ---------------------------------------------------------------------------
interface MeteorRealmBuffers {
  pos: Float32Array;
  info: Float32Array; // rnd, size, role (0=body, 1=warmCore, 2=goldOutline, 3=diamond, 4=willowSway, 5=mirrorRefl), phase
  tint: Float32Array; // r, g, b, heightNorm
}

const meteorRealmCache = new Map<number, MeteorRealmBuffers>();

function buildMeteorRealm(totalCount: number): MeteorRealmBuffers {
  const cached = meteorRealmCache.get(totalCount);
  if (cached) return cached;

  let seed = 20260815;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)) / 4294967296;
  const spread = () => rand() + rand() + rand() - 1.5;

  const pos = new Float32Array(totalCount * 3);
  const info = new Float32Array(totalCount * 4);
  const tint = new Float32Array(totalCount * 4);

  let writeIdx = 0;
  const reflCap = Math.floor(totalCount * 0.15);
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
    tint[p4 + 3] = THREE.MathUtils.clamp((y - WATER_Y) / 16.0, 0, 1);
    writeIdx++;

    if (mirrorChance > 0 && y > WATER_Y + 0.05 && rand() < mirrorChance) {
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

  // 1. Starlight walkway with twin edge inlays and pendant chains between lanterns.
  const emitStarlightWalkway = (budget: number) => {
    const zNear = 16.5;
    const zFar = -11.4;
    const halfW = 2.55;

    for (let i = 0; i < budget; i++) {
      const pick = rand();
      if (pick < 0.40) {
        // Light, airy horizontal golden-starlight planks & swirling stardust S-waves across the walkway!
        const t = Math.pow(rand(), 0.88);
        const z = THREE.MathUtils.lerp(zNear, zFar, t);
        const plankSnap = Math.round(z * 2.4) / 2.4;
        const pz = rand() < 0.84 ? plankSnap + (rand() - 0.5) * 0.045 : z;
        const lx = rand() < 0.18 ? (rand() < 0.5 ? -1 : 1) * (halfW - 0.16) : (rand() - 0.5) * 2 * halfW;
        const isEdge = Math.abs(lx) > halfW * 0.88;
        const swirlWave = Math.sin(pz * 0.55 + Math.sin(pz * 0.22) * 2.0) * (halfW * 0.64);
        const onSwirl = Math.abs(lx - swirlWave) < 0.22 || Math.abs(lx + swirlWave * 0.75) < 0.16;
        const isSpark = onSwirl && rand() < 0.24;
        pushParticle(
          lx + spread() * 0.025,
          DECK_Y + (onSwirl ? 0.04 : 0),
          pz,
          1.0,
          isSpark ? 0.80 : isEdge || onSwirl ? 0.62 : 0.44,
          isSpark ? 0.30 : isEdge || onSwirl ? 0.16 : 0.07,
          isSpark ? 3 : isEdge || onSwirl ? 2 : 0,
          isSpark ? 0.88 + rand() * 0.34 : 0.54 + rand() * 0.28,
          0.32,
        );
      } else if (pick < 0.84) {
        // Delicate golden starlight handrails, slender posts & 5 pairs of ethereal peaked lantern silhouettes!
        const sub = rand();
        if (sub < 0.16) {
          const span = Math.floor(rand() * (PIER_LANTERN_ZS.length - 1));
          const t = rand();
          const z = THREE.MathUtils.lerp(PIER_LANTERN_ZS[span], PIER_LANTERN_ZS[span + 1], t);
          const y = DECK_Y + 1.24 - 0.46 * Math.sin(t * Math.PI);
          const bead = Math.abs(t * 8 - Math.round(t * 8)) < 0.055;
          pushParticle((rand() < 0.5 ? -1 : 1) * (halfW + 0.06), y, z,
            1, bead ? 0.88 : 0.61, bead ? 0.52 : 0.20, bead ? 3 : 2, bead ? 1.06 : 0.68, 0.18);
        } else if (sub < 0.56) {
          const z = THREE.MathUtils.lerp(zNear, zFar, rand());
          const side = rand() < 0.5 ? -1 : 1;
          const isPost = rand() < 0.26;
          if (isPost) {
            const postZ = Math.round(z * 0.60) / 0.60;
            const py = WATER_Y + 0.08 + rand() * (DECK_Y + 1.24 - WATER_Y);
            pushParticle(side * (halfW + 0.06) + spread() * 0.02, py, postZ, 0.94, 0.56, 0.16, 2, 0.64 + rand() * 0.24, 0.28);
          } else {
            const topRail = rand() < 0.62;
            pushParticle(
              side * (halfW + 0.06) + spread() * 0.02,
              DECK_Y + (topRail ? 1.24 : 0.64),
              z,
              1.0,
              topRail ? 0.66 : 0.52,
              topRail ? 0.20 : 0.12,
              2,
              (topRail ? 0.72 : 0.54) + rand() * 0.22,
              0.36,
            );
          }
        } else {
          // 5 pairs of exquisite filigree peaked-roof lantern posts (zero-jitter golden metalwork edges!)
          const idx = Math.floor(rand() * PIER_LANTERN_ZS.length);
          const pz = PIER_LANTERN_ZS[idx];
          const sc = idx === 0 ? 1.18 : idx === 1 ? 1.02 : 0.88;
          const side = rand() < 0.5 ? -1 : 1;
          const px = side * (halfW + 0.12);
          const postH = 1.60 * sc;
          const lampW = 0.32 * sc;
          const lampH = 0.54 * sc;
          const part = rand();
          if (part < 0.28) {
            // Crisp vertical lantern post edges
            const py = WATER_Y + 0.08 + rand() * (DECK_Y + postH - WATER_Y);
            const corner = Math.floor(rand() * 4);
            const ox = (corner % 2 === 0 ? -1 : 1) * 0.10 * sc;
            const oz = (corner < 2 ? -1 : 1) * 0.10 * sc;
            pushParticle(px + ox, py, pz + oz, 0.96, 0.64, 0.20, 2, 0.52 + rand() * 0.20, 0.44);
          } else if (part < 0.56) {
            // Crisp 4-corner lantern cage frame + top/bottom square rims + warm molten flame core
            if (rand() < 0.55) {
              const e = Math.floor(rand() * 8);
              const u = rand();
              if (e < 4) {
                const ox = (e % 2 === 0 ? -1 : 1) * lampW;
                const oz = (e < 2 ? -1 : 1) * lampW;
                pushParticle(px + ox, DECK_Y + postH + u * lampH, pz + oz, 1.0, 0.76, 0.30, 2, 0.56 + rand() * 0.22, 0.72);
              } else {
                const isTop = e >= 6;
                const ry = DECK_Y + postH + (isTop ? lampH : 0);
                const face = e % 2;
                const s1 = (u * 2 - 1) * lampW;
                const s2 = (rand() < 0.5 ? -1 : 1) * lampW;
                pushParticle(px + (face === 0 ? s1 : s2), ry, pz + (face === 0 ? s2 : s1), 1.0, 0.78, 0.34, 2, 0.56 + rand() * 0.22, 0.72);
              }
            } else {
              const ly = DECK_Y + postH + (0.16 + rand() * 0.72) * lampH;
              const r = Math.sqrt(rand()) * lampW * 0.52;
              const a = rand() * TAU;
              pushParticle(px + Math.cos(a) * r, ly, pz + Math.sin(a) * r, 1.0, 0.54, 0.10, 1, 0.72 + rand() * 0.28, 0.85);
            }
          } else {
            // Razor-crisp 4-rib upturned pagoda pyramid roof + eave square + finial tip!
            const roofBaseY = DECK_Y + postH + lampH;
            const roofTopY = roofBaseY + 0.50 * sc;
            const eaveR = lampW * 1.52;
            const sub = rand();
            if (sub < 0.56) {
              // 4 diagonal curved roof ribs meeting at finial apex
              const rib = Math.floor(rand() * 4);
              const u = rand();
              const rx = (rib % 2 === 0 ? -1 : 1) * eaveR * (1 - u);
              const rz = (rib < 2 ? -1 : 1) * eaveR * (1 - u);
              const sag = -Math.sin(u * Math.PI) * 0.06 * sc;
              pushParticle(px + rx, roofBaseY + u * (roofTopY - roofBaseY) + sag, pz + rz, 1.0, u > 0.84 ? 0.88 : 0.70, u > 0.84 ? 0.46 : 0.24, u > 0.84 ? 3 : 2, 0.58 + rand() * 0.22, 0.60);
            } else {
              // Crisp square eave rim
              const u = (rand() * 2 - 1) * eaveR;
              const sideE = (rand() < 0.5 ? -1 : 1) * eaveR;
              const axis = rand() < 0.5;
              pushParticle(px + (axis ? u : sideE), roofBaseY, pz + (axis ? sideE : u), 1.0, 0.74, 0.28, 2, 0.56 + rand() * 0.20, 0.56);
            }
          }
        }
      } else {
        // Airy lakeside starlight terrace railing framing the gazebo & golden willow
        const tx = (rand() - 0.5) * 14.0;
        const tz = -11.4 - rand() * 4.6;
        const onPerimeter = Math.abs(tx) > 6.6 || (tz > -11.7 && Math.abs(tx) > halfW) || tz < -15.7;
        pushParticle(
          tx,
          DECK_Y + (onPerimeter ? (rand() < 0.55 ? 1.02 : rand() * 1.02) : 0),
          tz,
          1.0,
          onPerimeter ? 0.64 : 0.46,
          onPerimeter ? 0.18 : 0.10,
          onPerimeter ? 2 : 0,
          0.54 + rand() * 0.26,
          0.42,
        );
      }
    }
  };

  // 2. Arched gazebo with a petal tracery dome.
  const emitStarlightGazebo = (budget: number) => {
    const gx = 0.0;
    const gz = -14.2;
    const colR = 2.65;
    const colH = 3.45;
    const domeH = 2.65;
    const sides = 8;

    for (let i = 0; i < budget; i++) {
      const pick = rand();
      if (pick < 0.34) {
        const seg = Math.floor(rand() * sides);
        const a0 = (seg * TAU) / sides + Math.PI / sides;
        const a1 = ((seg + 1) * TAU) / sides + Math.PI / sides;
        if (rand() < 0.54) {
          const hT = rand();
          const cx = gx + Math.cos(a0) * colR;
          const cz = gz + Math.sin(a0) * colR;
          const isCap = hT > 0.88 || hT < 0.08;
          pushParticle(
            cx + spread() * 0.04,
            DECK_Y + hT * colH,
            cz + spread() * 0.04,
            1.0,
            isCap ? 0.82 : 0.62,
            isCap ? 0.38 : 0.18,
            isCap ? 3 : 2,
            isCap ? 0.84 + rand() * 0.34 : 0.60 + rand() * 0.28,
            0.70,
          );
        } else {
          const u = rand();
          const archX = THREE.MathUtils.lerp(Math.cos(a0), Math.cos(a1), u) * colR;
          const archZ = THREE.MathUtils.lerp(Math.sin(a0), Math.sin(a1), u) * colR;
          const archY = DECK_Y + colH - 0.85 + Math.sin(u * Math.PI) * 0.85;
          pushParticle(
            gx + archX + (rand() - 0.5) * 0.015,
            archY + (rand() - 0.5) * 0.015,
            gz + archZ + (rand() - 0.5) * 0.015,
            1.0,
            0.76,
            0.30,
            2,
            0.60 + rand() * 0.24,
            0.66,
          );
        }
      } else if (pick < 0.92) {
        const eaveY = DECK_Y + colH;
        const domeProfile = (u: number) => {
          const theta = u * Math.PI * 0.5;
          return { r: colR * 1.08 * Math.cos(theta), y: eaveY + Math.sin(theta) * domeH };
        };
        const sub = rand();
        if (sub < 0.40) {
          const ribIdx = Math.floor(rand() * sides);
          const a = (ribIdx * TAU) / sides + Math.PI / sides;
          const u = rand() * 0.93;
          const prof = domeProfile(u);
          const isCrown = u > 0.90;
          pushParticle(
            gx + Math.cos(a) * prof.r + (rand() - 0.5) * 0.015,
            prof.y + (rand() - 0.5) * 0.015,
            gz + Math.sin(a) * prof.r + (rand() - 0.5) * 0.015,
            1.0,
            isCrown ? 0.90 : 0.74 + u * 0.12,
            isCrown ? 0.50 : 0.28 + u * 0.20,
            isCrown ? 3 : 2,
            isCrown ? 0.80 : 0.68 + rand() * 0.20,
            0.66,
          );
        } else if (sub < 0.68) {
          const cornice = rand() < 0.58;
          const u = cornice ? 0.01 : rand() < 0.76 ? 0.42 : 0.93;
          const a = rand() * TAU;
          const prof = domeProfile(u);
          const scallop = cornice ? Math.abs(Math.cos(a * 4)) * 0.22 : 0;
          pushParticle(gx + Math.cos(a) * prof.r, prof.y - scallop, gz + Math.sin(a) * prof.r,
            1.0, 0.76, cornice ? 0.28 : 0.46, 2, 0.62 + rand() * 0.20, 0.42);
        } else {
          // Pairs of silver arcs meet the ribs at the waist of the dome.
          const u = rand() * 0.84;
          const dir = rand() < 0.5 ? 1 : -1;
          const rib = Math.floor(rand() * sides);
          const a = (rib * TAU) / sides + dir * Math.sin(u * Math.PI / 0.84) * (Math.PI / sides);
          const prof = domeProfile(u);
          pushParticle(gx + Math.cos(a) * prof.r, prof.y, gz + Math.sin(a) * prof.r, 0.52, 0.78, 1.0, 2, 0.64 + rand() * 0.20, 0.32);
        }
      } else {
        if (rand() < 0.32) {
          const u = rand();
          const sy = DECK_Y + colH + domeH + u * 1.06;
          const r = (1 - Math.abs(u * 2 - 1)) * 0.29;
          const a = Math.floor(rand() * 4) * Math.PI / 2;
          pushParticle(gx + Math.cos(a) * r, sy, gz + Math.sin(a) * r, 1.0, 0.84, 0.40, u > 0.95 ? 3 : 2, u > 0.95 ? 1.14 : 0.69, 0.32);
        } else {
          const a = rand() * TAU;
          const r = Math.sqrt(rand()) * 0.48;
          pushParticle(gx + Math.cos(a) * r, DECK_Y + colH - 0.65 + spread() * 0.22, gz + Math.sin(a) * r, 1.0, 0.64, 0.16, 1, 0.86 + rand() * 0.34, 0.88);
        }
      }
    }
  };

  // 3. Exquisite Sculpted Golden Weeping Willow (crisp S-curved trunk + 8 overarching boughs + 96 finely beaded weeping fronds!)
  const emitGoldenWillow = (budget: number) => {
    const wx = 5.1;
    const wz = -14.1;
    const baseY = DECK_Y;
    const crownY = baseY + 4.9;

    for (let i = 0; i < budget; i++) {
      if (rand() < 0.24) {
        const t = rand();
        if (t < 0.56) {
          const u = t / 0.56;
          const trunkX = 0.68 * Math.sin(u * Math.PI * 1.15) - 0.16 * u;
          const trunkY = u * 3.85;
          const rad = (1 - u * 0.58) * 0.22;
          const a = rand() * TAU;
          pushParticle(wx + trunkX + Math.cos(a) * rad, baseY + trunkY, wz + Math.sin(a) * rad, 1.0, 0.68, 0.22, 2, 0.56 + rand() * 0.22, 0.58);
        } else {
          // 8 crisp overarching crown boughs defining a graceful rounded dome!
          const bIdx = Math.floor(rand() * 8);
          const bAng = (bIdx * TAU) / 8 + 0.25;
          const u = rand();
          const rOut = u * 2.85;
          const archY = 3.65 + Math.sin(u * Math.PI * 0.82) * 2.25;
          const rad = (1 - u * 0.78) * 0.08;
          pushParticle(
            wx + 0.10 + Math.cos(bAng) * rOut + (rand() - 0.5) * rad,
            baseY + archY + (rand() - 0.5) * rad,
            wz + Math.sin(bAng) * rOut * 0.68 + (rand() - 0.5) * rad,
            1.0,
            0.74,
            0.28,
            2,
            0.54 + rand() * 0.22,
            0.55,
          );
        }
      } else {
        // 96 razor-fine cascading weeping willow strands tapering smoothly in a natural dome silhouette!
        const strandIdx = Math.floor(rand() * 96);
        const goldenAngle = strandIdx * 2.399963;
        const rFrac = Math.pow((strandIdx + 0.5) / 96, 0.54);
        const crownR = 3.25 * rFrac;
        const topX = wx + 0.10 + Math.cos(goldenAngle) * crownR;
        const topZ = wz + Math.sin(goldenAngle) * crownR * 0.66;
        const domeLift = 1.65 * Math.cos(rFrac * Math.PI * 0.5);
        const topY = crownY + domeLift;
        // Shorter strands near outer rim -> natural rounded tear-drop weeping willow silhouette!
        const dropLen = (1.6 + 3.2 * Math.cos(rFrac * Math.PI * 0.42)) * (0.82 + ((strandIdx * 0.37) % 0.36));
        const u = Math.pow(rand(), 0.86);
        const archOut = Math.sin(u * Math.PI * 0.55) * 0.42 * rFrac * Math.cos(goldenAngle);
        const py = Math.max(WATER_Y + 0.34, topY - u * dropLen);
        const isSpark = u > 0.68 && rand() < 0.20;
        pushParticle(
          topX + archOut + (rand() - 0.5) * 0.025,
          py,
          topZ + (rand() - 0.5) * 0.025,
          1.0,
          isSpark ? 0.86 : 0.64 - u * 0.14,
          isSpark ? 0.38 : 0.16 + (1 - u) * 0.10,
          isSpark ? 3 : 4,
          isSpark ? 0.82 + rand() * 0.30 : (0.54 - u * 0.12) + rand() * 0.20,
          0.66,
        );
      }
    }
  };

  // 4. Floating lanterns with gilded ribs and broken reflections along wave crests.
  const emitFloatingWaterLanterns = (budget: number) => {
    const weights = STATIC_LANTERNS.map(l => l.scale * l.scale);
    const totalW = weights.reduce((acc, w) => acc + w, 0);

    for (let idx = 0; idx < STATIC_LANTERNS.length; idx++) {
      const l = STATIC_LANTERNS[idx];
      const lBudget = Math.floor((budget * weights[idx]) / totalW);
      const bodyH = 1.26 * l.scale;
      const rProfile = (u: number) =>
        (0.30 + 0.28 * Math.sin(u * Math.PI * 0.86)) * (1 - 0.48 * Math.pow(Math.max(0, u - 0.72) / 0.28, 1.6)) * l.scale;

      for (let i = 0; i < lBudget; i++) {
        const pick = rand();
        if (pick < 0.32) {
          // Crisp zero-jitter lantern filigree: 8 curved vertical ribs + top & bottom circular rims!
          const sub = rand();
          if (sub < 0.56) {
            const ribIdx = Math.floor(rand() * 8);
            const a = (ribIdx * TAU) / 8;
            const u = rand();
            const r = rProfile(u);
            pushParticle(l.x + Math.cos(a) * r, WATER_Y + 0.16 + u * bodyH, l.z + Math.sin(a) * r, 1.0, 0.76, 0.28, 2, 0.56 + rand() * 0.20, 0.88);
          } else {
            const u = rand() < 0.55 ? 0.92 : 0.04;
            const a = rand() * TAU;
            const r = rProfile(u);
            pushParticle(l.x + Math.cos(a) * r, WATER_Y + 0.16 + u * bodyH, l.z + Math.sin(a) * r, 1.0, 0.80, 0.34, 2, 0.58 + rand() * 0.20, 0.88);
          }
        } else if (pick < 0.46) {
          // Warm translucent rice-paper body glow & candle heart inside the ribs
          const u = rand();
          const a = rand() * TAU;
          const r = rProfile(u);
          const isFlame = u < 0.44 && rand() < 0.34;
          const radUse = isFlame ? Math.sqrt(rand()) * r * 0.40 : r;
          pushParticle(
            l.x + Math.cos(a) * radUse,
            WATER_Y + 0.16 + u * bodyH,
            l.z + Math.sin(a) * radUse,
            1.0,
            isFlame ? 0.82 : 0.46 + (1 - u) * 0.20,
            isFlame ? 0.30 : 0.06 + (1 - u) * 0.08,
            isFlame ? 3 : 1,
            isFlame ? 0.88 + rand() * 0.30 : 0.58 + rand() * 0.24,
            0.88,
          );
        } else {
          // Vary the glints along each crest so the water shows through between arcs.
          const ringIdx = Math.floor(rand() * 5);
          const a = rand() * TAU;
          const phase = a * 3 + idx * 2.4 + ringIdx;
          const baseRingR = (0.76 + ringIdx * 0.53 + Math.sin(phase) * 0.045 + spread() * 0.045) * l.scale;
          const glint = 0.5 + 0.5 * Math.sin(phase + Math.sin(a * 7));
          const fade = (1.0 - ringIdx * 0.12) * (0.26 + glint * 0.94);
          const isSpark = rand() < 0.16 * fade;
          pushParticle(
            l.x + Math.cos(a) * baseRingR + (rand() - 0.5) * 0.015,
            WATER_Y + 0.05,
            l.z + Math.sin(a) * baseRingR + (rand() - 0.5) * 0.015,
            1.0,
            isSpark ? 0.84 : 0.62 * fade + 0.12,
            isSpark ? 0.34 : 0.14 * fade + 0.04,
            isSpark ? 3 : 2,
            isSpark ? 0.76 + rand() * 0.26 : (0.58 + rand() * 0.20) * fade,
            0,
          );
        }
      }
    }
  };

  // 5. Crisp Diamond-Snow Alpine Mountain Ridge Contours (clear jagged skyline framing gazebo & willow!)
  const emitSapphireMountains = (budget: number) => {
    const layers = [
      {
        z: -54.0,
        span: 146,
        weight: 0.32,
        ridgeCol: [0.48, 0.82, 1.0] as const,
        slopeCol: [0.08, 0.18, 0.42] as const,
        profile: (x: number) =>
          2.0 +
          10.5 * Math.exp(-(((x + 36) / 10.5) ** 2)) +
          7.3 * Math.exp(-(((x + 17) / 7.2) ** 2)) +
          2.8 * Math.exp(-(((x - 0) / 7.5) ** 2)) +
          7.9 * Math.exp(-(((x - 19) / 7.8) ** 2)) +
          10.8 * Math.exp(-(((x - 38) / 11.0) ** 2)),
      },
      {
        z: -35.0,
        span: 108,
        weight: 0.68,
        ridgeCol: [0.78, 0.95, 1.0] as const,
        slopeCol: [0.10, 0.24, 0.52] as const,
        profile: (x: number) => {
          const left =
            10.0 * Math.exp(-(((x + 25.5) / 6.4) ** 2)) +
            6.6 * Math.exp(-(((x + 15.8) / 4.8) ** 2)) +
            4.0 * Math.exp(-(((x + 34.5) / 6.2) ** 2));
          const right =
            10.2 * Math.exp(-(((x - 25.8) / 6.4) ** 2)) +
            6.8 * Math.exp(-(((x - 16.2) / 4.8) ** 2)) +
            4.3 * Math.exp(-(((x - 35.0) / 6.4) ** 2));
          const centerOpen = THREE.MathUtils.smoothstep(Math.abs(x), 7.2, 10.5);
          return centerOpen * (1.1 + left + right + 0.5 * Math.abs(Math.sin(x * 0.38)));
        },
      },
    ];
    for (const layer of layers) {
      const count = Math.floor(budget * layer.weight);
      for (let i = 0; i < count; i++) {
        const x = (rand() - 0.5) * layer.span;
        const hPeak = layer.profile(x);
        if (hPeak < 0.8) continue;
        if (rand() < 0.56) {
          // Razor-sharp main alpine crest + 2 clean topographic snow strata lines!
          const band = rand();
          const sub = band < 0.52 ? 1.0 : band < 0.78 ? 0.72 + 0.14 * Math.sin(x * 0.26) : 0.48 + 0.14 * Math.cos(x * 0.22);
          const py = WATER_Y + hPeak * sub + (sub > 0.98 ? 0 : spread() * 0.04);
          const isCrest = sub > 0.98;
          pushParticle(
            x,
            py,
            layer.z + (isCrest ? 0 : spread() * 0.20),
            isCrest ? 0.90 : layer.ridgeCol[0],
            isCrest ? 0.98 : layer.ridgeCol[1],
            1.0,
            2,
            isCrest ? 0.76 + rand() * 0.30 : 0.56 + rand() * 0.26,
            0.28,
          );
        } else {
          const u = Math.pow(rand(), 0.54);
          const py = WATER_Y + 0.40 + u * (hPeak - 0.40);
          const slopeSign = (layer.profile(x + 0.4) - layer.profile(x - 0.4)) * (x < 0 ? -1 : 1);
          const lit = THREE.MathUtils.clamp((slopeSign > 0 ? 0.74 : 0.18) * (0.5 + 0.5 * Math.sin(x * 1.9 + u * 5.2)), 0, 1);
          pushParticle(
            x,
            py,
            layer.z + (1 - u) * 1.5 + spread() * 0.38,
            layer.slopeCol[0] + (layer.ridgeCol[0] - layer.slopeCol[0]) * lit,
            layer.slopeCol[1] + (layer.ridgeCol[1] - layer.slopeCol[1]) * lit,
            layer.slopeCol[2] + (1.0 - layer.slopeCol[2]) * lit,
            lit > 0.58 ? 2 : 0,
            0.54 + rand() * 0.38,
            0.12,
          );
        }
      }
    }
  };

  // 6. Volumetric 3D Diagonal Milky Way Stardust Arch (6% budget)
  const emitVolumetricMilkyWay = (budget: number) => {
    for (let i = 0; i < budget; i++) {
      const s = (rand() - 0.5) * 2;
      const x = s * 46.0;
      const diagY = 10.5 + s * 6.8 - s * s * 3.8 + 1.1 * Math.sin(s * 3.5);
      const offset = spread() * (2.6 + (1 - Math.abs(s)) * 2.0);
      const y = WATER_Y + 6.8 + diagY + offset;
      const z = -42.0 - Math.abs(s) * 12.0 + spread() * 4.0;
      if (Math.abs(offset) < 0.48 && rand() < 0.65) continue;

      const isWarmCore = Math.exp(-(((s + 0.32) * 2.6) ** 2)) * Math.exp(-((offset * 0.65) ** 2));
      const isDiamond = rand() < 0.12 + isWarmCore * 0.12;
      const magMix = 0.5 + 0.5 * Math.sin(s * 4.2 + offset * 0.5);
      pushParticle(
        x,
        y,
        z,
        isWarmCore > 0.30 ? 0.96 : THREE.MathUtils.lerp(0.32, 0.76, magMix),
        isWarmCore > 0.30 ? 0.68 : THREE.MathUtils.lerp(0.74, 0.34, magMix),
        isWarmCore > 0.30 ? 0.36 : 1.0,
        isDiamond ? 3 : 0,
        isDiamond ? 0.80 + rand() * 0.42 : 0.58 + rand() * 0.50,
        0.14,
      );
    }
  };

  emitStarlightWalkway(Math.floor(totalCount * 0.23));
  emitStarlightGazebo(Math.floor(totalCount * 0.15));
  emitGoldenWillow(Math.floor(totalCount * 0.16));
  emitFloatingWaterLanterns(Math.floor(totalCount * 0.14));
  emitSapphireMountains(Math.floor(totalCount * 0.11));
  emitVolumetricMilkyWay(Math.floor(totalCount * 0.06));

  // Unbiased reservoir-sampled mirror lake reflections (~15%)
  let rCursor = 0;
  while (writeIdx < totalCount && reflCount > 0) {
    const k = rCursor < reflCount ? rCursor++ : Math.floor(rand() * reflCount);
    const dy = (reflY[k] - WATER_Y) * 0.86;
    pushParticle(reflX[k] + spread() * 0.05, WATER_Y - 0.05 - dy, reflZ[k] + spread() * 0.08, reflR[k], reflG[k] * 0.92, reflB[k] * 0.92, 5, reflS[k] * 1.12, 0);
  }

  const result: MeteorRealmBuffers = { pos, info, tint };
  meteorRealmCache.set(totalCount, result);
  return result;
}

function particleMeteorRealm(
  group: THREE.Group,
  preset: QualityPreset,
  u: MeteorShowerControls,
  meteorIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  const count = { low: 115000, medium: 145000, high: 175000, ultra: 205000 }[preset.id];
  const realm = buildMeteorRealm(count);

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
  const willow = mask(4);
  const refl = mask(5);

  const { time, bass, shock } = u;
  const wave = time.mul(0.88).add(phase);

  const scaledBase = vec3(basePos.x.mul(archSpan), basePos.y, basePos.z);

  const willowSwayX = sin(time.mul(1.15).add(scaledBase.y.mul(0.95)).add(phase.mul(0.4))).mul(0.24).mul(willow);
  const willowSwayZ = cos(time.mul(0.88).add(scaledBase.x.mul(0.7)).add(phase.mul(0.3))).mul(0.14).mul(willow);
  const reflRipple = sin(scaledBase.y.mul(9.0).sub(time.mul(2.1)).add(phase.mul(0.42)))
    .mul(0.22).mul(refl);
  const bob = sin(wave.mul(1.05)).mul(0.015).mul(refl.oneMinus());

  const rested = vec3(
    scaledBase.x.add(willowSwayX).add(reflRipple),
    scaledBase.y.add(bob),
    scaledBase.z.add(willowSwayZ),
  );

  const rising = smoothstep(0.0, 0.18, meteorIntro);
  const flight = smoothstep(0.0, 0.34, meteorIntro.sub(h.mul(0.48)).sub(rnd.mul(0.06)));
  const ignition = gaussian(meteorIntro.sub(h.mul(0.48)).sub(0.24).mul(16.0)).mul(refl.oneMinus());
  const swirlA = flight.oneMinus().mul(h.mul(3.1).add(time.mul(1.3)).add(rnd.mul(2.0)));
  const originX = scaledBase.x.mul(0.75).add(cos(phase).mul(rnd.mul(3.2).add(0.8)));
  const originZ = scaledBase.z.add(sin(phase).mul(rnd.mul(2.4)));
  const originY = float(WATER_Y + 0.08).add(rising.mul(size).mul(0.16));
  const assembled = mix(vec3(originX, originY, originZ), rested, flight)
    .add(vec3(sin(swirlA).mul(1.3), float(0), cos(swirlA).mul(1.0)).mul(flight.mul(flight.oneMinus()).mul(3.0)));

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

  const d = modelViewMatrix.mul(vec4(pos, 1)).z.negate().max(0.2);
  const focusDist = length(cameraPosition.sub(vec3(0, WATER_Y + 2.8, -10.5)));
  const dofBlur = smoothstep(13.0, 44.0, abs(d.sub(focusDist)));
  const blur = clamp(dofBlur.add(refl.mul(0.36)), 0, 1);

  const sparkle = pow(pulse(u.shimmer.mul(rnd.add(0.7)).add(phase)), 14);
  const aerial = smoothstep(46.0, 96.0, d);

  let col: Expr = mix(tintAttr.xyz, mix(tintAttr.xyz, HONEY, 0.18), outline.mul(0.30));
  col = mix(col, mix(tintAttr.xyz, u.star, 0.28), diamond);
  col = mix(col, vec3(0.22, 0.46, 0.82), aerial.mul(0.28).mul(diamond.oneMinus()));

  u.uMetFlashPos.forEach((fPos, i) => {
    const fd = pos.sub(fPos);
    const atten = float(1).div(float(1).add(dot(fd, fd).mul(0.0024)));
    col = col.add(u.uMetFlashColor[i].mul(atten).mul(refl.mul(0.24).add(0.14)));
  });

  // Crisp filigree outlines + restrained warm core -> jewelry-sharp silhouettes with ZERO whiteout!
  let gain: Expr = rnd.mul(0.32).add(0.10).mul(bass.mul(0.22).add(1));
  gain = mix(gain, rnd.mul(0.12).add(0.20).mul(bass.mul(0.32).add(1)), warmCore);
  gain = mix(gain, sparkle.mul(0.86).add(0.42), outline);
  gain = mix(gain, sparkle.mul(pow(rnd, 2.6)).mul(3.5).add(0.24), diamond);
  gain = mix(gain, sparkle.mul(0.76).add(0.34).mul(pulse(wave.mul(1.6)).mul(0.25).add(0.86)), willow);
  gain = mix(gain, rnd.mul(0.13).add(0.055).mul(pulse(wave.mul(1.9)).mul(0.30).add(0.76)), refl);
  gain = gain.mul(aerial.mul(0.20).oneMinus());

  const hot = mix(col, vec3(1.0, 0.94, 0.82), smoothstep(1.15, 3.8, gain).mul(0.42));

  const diameter = float(0.096)
    .sub(warmCore.mul(0.012))
    .sub(outline.mul(0.015))
    .add(diamond.mul(sparkle.mul(pow(rnd, 4.2)).mul(0.22).add(0.010)))
    .add(refl.mul(0.030))
    .mul(size);

  const pixel = d.mul(u.worldPerPixel);
  const scale = clamp(diameter.mul(blur.mul(0.85).add(1)), pixel.mul(1.70), pixel.mul(56));

  const densityNorm = 0.56 * Math.pow(130000 / count, 0.72);
  const glow = hot
    .mul(gain)
    .add(mix(ICE_CYAN, HONEY, warmCore).mul(ignition.mul(0.65)))
    .add(ICE_CYAN.mul(attraction.mul(0.38)))
    .mul(sin(wave.mul(1.25)).mul(0.14).add(1))
    .mul(densityNorm)
    .mul(rising)
    .mul(mix(0.05, 1.0, flight))
    .mul(smoothstep(0.6, 4.0, d))
    .mul(min(1, pow(diameter.div(pixel.mul(1.70)), 2)))
    .div(blur.mul(1.65).add(1));

  const realmSprites = sprites(
    'Particle-Painted Mirror Realm',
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
// Layer 3: Soft Volumetric Lantern Candle Plumes + Woven Cosmic Silk Ribbons + Mirror Salt Lake
// ---------------------------------------------------------------------------
function cosmicAtmosphereAndLake(
  group: THREE.Group,
  preset: QualityPreset,
  u: MeteorShowerControls,
  meteorIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  const { time } = u;
  const soft = exp(dot(uv().sub(0.5), uv().sub(0.5)).mul(-20));

  // 1. Boundaryless Warm Amber Candle Glow Plumes inside the 10 Floating Water Lanterns & Gazebo (zero hard cup meshes!)
  const plumeCount = STATIC_LANTERNS.length + 1; // 10 floating water lanterns + 1 gazebo heart
  const pPosArr = new Float32Array(plumeCount * 3);
  const pSizeArr = new Float32Array(plumeCount);
  for (let i = 0; i < STATIC_LANTERNS.length; i++) {
    const l = STATIC_LANTERNS[i];
    pPosArr[i * 3] = l.x;
    pPosArr[i * 3 + 1] = WATER_Y + 0.16 + 0.62 * l.scale;
    pPosArr[i * 3 + 2] = l.z;
    pSizeArr[i] = 2.55 * l.scale;
  }
  pPosArr[STATIC_LANTERNS.length * 3] = 0;
  pPosArr[STATIC_LANTERNS.length * 3 + 1] = DECK_Y + 2.75;
  pPosArr[STATIC_LANTERNS.length * 3 + 2] = -14.2;
  pSizeArr[STATIC_LANTERNS.length] = 5.4;

  const pPosAttr = data(pPosArr, 3);
  const pSizeAttr = data(pSizeArr, 1);
  const candlePlumes = sprites(
    'Lantern & Gazebo Warm Hearts',
    plumeCount,
    vec3(pPosAttr.x.mul(archSpan), pPosAttr.y, pPosAttr.z),
    pSizeAttr,
    vec3(1.0, 0.44, 0.06).mul(0.28).mul(smoothstep(0.1, 0.5, meteorIntro)),
    soft,
  );
  candlePlumes.renderOrder = -2;
  group.add(candlePlumes);

  // 2. Two Translucent 512-Segment Woven Cosmic Silk Ribbons (identical silk weave language to Christmas!)
  for (const side of [-1, 1]) {
    const tint = side > 0
      ? mix(ICE_CYAN, u.ribbonA, 0.25)
      : mix(NEON_MAGENTA, u.ribbonB, 0.28);

    const path = (h: Expr, spread: Expr) => {
      const s = h.sub(0.5).mul(2);
      const x = s.mul(29.0).mul(archSpan);
      const diagLift = s.mul(4.6).add(cos(s.mul(Math.PI * 0.5)).max(0).pow(1.15).mul(3.2));
      const sCurve = sin(h.mul(11.5).add(time.mul(side > 0 ? 0.34 : -0.28)).add(side * 1.4)).mul(2.25);
      const y = float(WATER_Y + 12.2).add(diagLift).add(sCurve).add(side > 0 ? 0.72 : -0.52);
      const z = float(-26.5).add(sin(s.mul(Math.PI * 1.5)).mul(3.8 * side)).add(cos(h.mul(6.8).sub(time.mul(0.24))).mul(2.0));
      const twist = sin(h.mul(14).add(time.mul(0.45))).mul(0.68);
      return vec3(x, y.add(spread.mul(cos(twist))), z.add(spread.mul(sin(twist))));
    };

    const reveal = (h: Expr) =>
      smoothstep(0.14, 0.46, meteorIntro.sub(abs(h.sub(0.5)).mul(0.42)))
        .mul(smoothstep(0.0, 0.12, h))
        .mul(smoothstep(0.88, 1.0, h).oneMinus());

    const h = uv().x;
    const w = uv().y.mul(2).sub(1);
    const s = h.mul(116).sub(time.mul(1.9 * side));
    const f = w.add(sin(s.add(w.mul(3))).mul(sin(s.mul(0.26))).mul(0.15));
    const threads = pow(pulse(f.mul(18).add(sin(s.mul(0.38)))), 8);
    const seam = exp(abs(abs(w).sub(0.86)).mul(-22));
    const flash = pow(pulse(s.mul(0.46).add(f.mul(2))), 10);
    const dualCol = mix(tint, side > 0 ? NEON_MAGENTA : ICE_CYAN, pulse(h.mul(5.0).add(w.mul(1.1))).mul(0.40));

    const silk = new THREE.MeshBasicNodeMaterial({ ...ADDITIVE, side: THREE.DoubleSide, forceSinglePass: true });
    silk.positionNode = path(h, w.mul(0.78).mul(pow(sin(h.mul(Math.PI)).max(0), 0.46)));
    silk.colorNode = mix(dualCol, u.star, flash.mul(0.42))
      .mul(threads.mul(0.20).add(seam.mul(0.88)).add(exp(abs(f).mul(-10.0)).mul(0.46)).add(0.07))
      .mul(flash.mul(0.52).add(0.68).add(u.energy.mul(0.28)));
    silk.opacityNode = reveal(h).mul(smoothstep(0.92, 1.0, abs(w)).oneMinus()).mul(side > 0 ? 0.44 : 0.36);

    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 512, 1), silk);
    band.name = side > 0 ? 'Milky Way Cyan Silk Ribbon' : 'Milky Way Magenta Silk Ribbon';
    band.frustumCulled = false;
    band.renderOrder = 2;

    const pCount = Math.floor(preset.ribbonParticles * 0.24);
    const seed = seeds(pCount);
    const lift = fract(seed.x.add(time.mul(seed.y.mul(0.011).add(0.014)).mul(side)));
    const ph = seed.y.mul(390).add(time);
    const off = vec3(sin(ph), cos(ph), sin(seed.x.mul(257))).mul(pow(seed.y, 2.5).mul(0.55).add(0.08));
    const dust = tint
      .mul(pow(pulse(ph.mul(2.0)), 8).mul(0.82).add(0.08))
      .mul(reveal(lift))
      .mul(3400 / Math.max(1, pCount));
    const ribbonDust = sprites(
      side > 0 ? 'Cosmic Cyan Dust' : 'Cosmic Magenta Dust',
      pCount,
      path(lift, float(0)).add(off),
      pow(seed.z, 2).mul(0.09).add(0.030),
      dust,
      starlight(float(0.62)),
    );
    ribbonDust.renderOrder = 2;
    group.add(band, ribbonDust);
  }

  // 3. Glassy Obsidian-Sapphire Mirror Salt Lake
  const water = new THREE.MeshBasicNodeMaterial(ADDITIVE);
  const p = positionWorld.xz;
  const chop = mx_fractal_noise_float(vec3(p.x.mul(0.68), p.y.mul(3.4), time.mul(0.30)), 3);
  const capillary = mx_fractal_noise_float(vec3(p.x.mul(2.1).add(time.mul(0.12)), p.y.mul(8.4), time.mul(0.22)), 2);
  const waves = chop.add(sin(p.y.mul(12).add(p.x).sub(time)).mul(0.14)).add(capillary.mul(0.22));
  const eye = cameraPosition.y.sub(WATER_Y);
  const depth = cameraPosition.z.sub(p.y).max(0.1);
  const ray = vec3(p.x.sub(cameraPosition.x).div(depth).add(waves.mul(0.011)), eye.div(depth).add(chop.mul(0.020)), -1);
  const imageAt = (z: Expr) => ray.xy.mul(cameraPosition.z.sub(z)).add(vec2(cameraPosition.x, eye.negate()));
  const flicker = clamp(waves.add(0.48), 0, 1);
  const viewDir = positionWorld.sub(cameraPosition).normalize();
  const mirrorFresnel = pow(clamp(abs(viewDir.y)).oneMinus(), 3.2).mul(0.68).add(0.32);

  const gazeboPool = gaussian(length(p.sub(vec2(0, -14.2)).mul(vec2(0.14, 0.14))));
  const willowPool = gaussian(length(p.sub(vec2(5.1, -14.1)).mul(vec2(0.18, 0.16))));
  const edgeFade = smoothstep(55, 118, abs(p.x)).oneMinus().mul(smoothstep(-58, -22, p.y));

  let light: Expr = milkyWayRadiance(ray.normalize(), u)
    .mul(mirrorFresnel.mul(0.52))
    .add(vec3(0.009, 0.019, 0.048).mul(flicker))
    .add(HONEY.mul(gazeboPool.mul(flicker.mul(0.75).add(0.25)).mul(0.16)))
    .add(GOLD.mul(willowPool.mul(flicker.mul(0.75).add(0.25)).mul(0.13)));

  for (const sLantern of STATIC_LANTERNS.slice(0, 4)) {
    const lx = float(sLantern.x).mul(archSpan);
    const lz = float(sLantern.z);
    const dL = imageAt(lz).sub(vec2(lx, float(0.65 * sLantern.scale)));
    const colStreak = gaussian(dL.x.add(capillary.mul(0.15)).mul(2.2 / sLantern.scale))
      .mul(gaussian(dL.y.mul(0.62 / sLantern.scale))).mul(flicker.mul(1.4).add(0.18));
    const rDist = length(vec2(p.x.sub(lx).div(archSpan), p.y.sub(lz))).div(sLantern.scale);
    const pulseRing = pow(pulse(rDist.mul(11.85).add(waves.mul(1.15)).sub(time.mul(2.1))), 5);
    const ringEnv = gaussian(rDist.mul(0.40)).mul(smoothstep(0.36, 0.80, rDist)).mul(flicker);
    light = light.add(GOLD.mul(colStreak.mul(0.42)).add(HONEY.mul(pulseRing.mul(ringEnv).mul(0.32))));
  }

  const crest = pow(clamp(waves.mul(0.85).add(0.48)), 3);
  u.uMetFlashPos.forEach((pos, i) => {
    const d = imageAt(pos.z).sub(vec2(pos.x, pos.y.sub(WATER_Y)));
    const glint = gaussian(d.x.add(capillary.mul(0.48)).mul(1.12)).mul(gaussian(d.y.mul(0.18)));
    light = light.add(u.uMetFlashColor[i].mul(glint).mul(crest.mul(1.12).add(0.085)).mul(mirrorFresnel));
  });

  for (const lamp of u.wishes) {
    const d = imageAt(lamp.z).sub(vec2(lamp.x, lamp.y.sub(WATER_Y)));
    const streak = gaussian(d.x.mul(2.0)).mul(gaussian(d.y.mul(0.54))).mul(flicker.mul(1.5).add(0.25));
    const age = time.sub(lamp.w).max(0);
    const ring = length(p.sub(lamp.xz)).sub(age.mul(1.65));
    const wave = gaussian(ring.mul(11))
      .add(gaussian(ring.add(0.44).mul(16)).mul(0.50))
      .add(gaussian(ring.add(0.88).mul(20)).mul(0.25))
      .mul(exp(age.mul(-0.95)));
    light = light.add(GOLD.mul(streak.add(wave.mul(1.40))).mul(smoothstep(10, 14, age).oneMinus()));
  }

  water.colorNode = light.mul(edgeFade);
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(250, 114), water);
  lake.name = 'Mirror of the Sky Salt Lake';
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(0, WATER_Y, -14);
  lake.renderOrder = -12;
  group.add(lake);

  // Soft horizon shoreline mist
  const ms = seeds(48);
  const driftX = fract(ms.x.add(time.mul(ms.w.mul(0.0030).add(0.0016)))).sub(0.5).mul(64).mul(archSpan);
  const mist = sprites(
    'Salt Lake Horizon Mist',
    48,
    vec3(driftX, float(WATER_Y + 1.05).add(ms.y.mul(1.4)), mix(float(-42.0), float(-22.0), ms.z)),
    vec2(ms.w.mul(9.0).add(7.0), ms.w.mul(1.8).add(1.3)),
    vec3(0.09, 0.17, 0.32).mul(0.13),
    soft,
  );
  mist.renderOrder = -6;
  group.add(mist);
}

// ---------------------------------------------------------------------------
// Layer 4: Multi-Color Perseid Ion-Trail Meteors + Razor-Sharp Golden-Cyan Bolide + Wish Lanterns
// ---------------------------------------------------------------------------
export function createPerseidMeteorShower(
  group: THREE.Group,
  preset: QualityPreset,
  u: MeteorShowerControls,
  sound: SoundEngineAPI,
): MeteorShowerController {
  const computeTargetSpan = (wide: number) =>
    THREE.MathUtils.lerp(0.58, 1.0, THREE.MathUtils.smoothstep(wide, 0.46, 0.92));
  const easeIntro = (v: number) => 1 - Math.pow(1 - THREE.MathUtils.clamp(v, 0, 1), 3);
  const meteorIntro = uniform(1.0);
  const archSpan = uniform(computeTargetSpan(u.wideSpan.value));

  celestialSky(group, preset, u);
  particleMeteorRealm(group, preset, u, meteorIntro, archSpan);
  cosmicAtmosphereAndLake(group, preset, u, meteorIntro, archSpan);

  const t = u.time;
  const q = uv().sub(0.5).mul(2);
  const r2 = dot(q, q);

  const paper = max(abs(q.x).mul(5.0).sub(q.y.mul(0.42)), abs(q.y).mul(3.6));
  const flame = gaussian(q.x.mul(11)).mul(gaussian(q.y.add(0.13).mul(9)));
  const shade = vec3(1.0, 0.34, 0.04)
    .mul(exp(r2.mul(-5.6)).mul(0.55).add(smoothstep(0.88, 1.04, paper).oneMinus().mul(2.1)))
    .add(vec3(1.0, 0.74, 0.22).mul(flame.mul(4.5)));

  for (const lamp of u.wishes) {
    const age = t.sub(lamp.w);
    const life = smoothstep(0, 0.38, age).mul(smoothstep(10, 14, age).oneMinus());
    const lantern = sprites(
      'Golden Wish Lantern',
      1,
      lamp.xyz,
      life.mul(2.15),
      vec3(pulse(age.mul(8)).mul(0.16).add(0.90)),
      shade,
    );
    lantern.material.rotationNode = sin(age.mul(1.6)).mul(0.12);
    lantern.renderOrder = 5;
    group.add(lantern);
  }

  const capacity = 88;
  const start = stream(capacity);
  const end = stream(capacity);
  const a = start.node;
  const b = end.node;
  const age = t.sub(a.w);
  const flight = abs(b.w).max(0.01);
  const big = smoothstep(1.15, 1.35, flight);
  const wish = smoothstep(-0.5, -0.1, b.w).oneMinus();
  const head = mix(a.xyz, b.xyz, clamp(age.div(flight), 0, 1));
  const tail = mix(a.xyz, b.xyz, clamp(age.sub(flight.mul(0.80)).div(flight), 0, 1));
  const line = modelViewMatrix.mul(vec4(head.sub(tail), 0)).xy;
  const fade = smoothstep(0, 0.09, age).mul(smoothstep(flight, flight.mul(1.80), age).oneMinus());
  const width = big.mul(0.88).add(wish.mul(0.28)).add(0.38).mul(fade);
  const extent = length(line).add(width.mul(3.0));
  // Pack the per-trail values into two interpolators, including the wake phase.
  const dimensions = varying(vec3(extent, length(line), width));
  const along = uv().x.sub(0.5).mul(dimensions.x).add(dimensions.y.mul(0.5));
  const s = clamp(along.div(dimensions.y.max(0.001)), 0, 1);
  const cross = abs(q.y).mul(3.2).div(s.mul(0.54).add(0.46));
  const localX = along.sub(dimensions.y).div(dimensions.z.max(0.001).mul(1.6));
  const headUV = vec2(localX, q.y);
  const core = exp(dot(headUV, headUV).mul(-18)).mul(3.8).add(gaussian(localX.mul(48)).mul(gaussian(q.y.mul(2.4))).mul(0.65));
  const fire = smoothstep(0.91, 1.03, age.div(flight)).oneMinus();

  const hueHash = fract(sin(a.x.mul(12.9898).add(a.y.mul(78.233))).mul(43758.5453));
  const params = varying(vec4(hueHash, big, wish, fire));
  const stdPlasma = mix(
    mix(vec3(0.08, 1.0, 0.84), vec3(0.68, 0.22, 1.0), smoothstep(0.42, 0.65, params.x)),
    vec3(0.24, 0.90, 1.0),
    s,
  );
  // Authentic O[I] 557.7nm ionized oxygen emerald-cyan wake behind incandescent white-gold bolide core
  const bolidePlasma = mix(
    mix(vec3(0.12, 0.96, 0.72), vec3(0.24, 0.90, 1.0), smoothstep(0.18, 0.55, s)),
    vec3(1.0, 0.62, 0.14),
    smoothstep(0.62, 0.96, s),
  );
  const hue = mix(mix(stdPlasma, bolidePlasma, params.y), GOLD, params.z);
  // The ion wake lingers and drifts off the flight path while the incandescent tip stays sharp.
  const wakeAge = s.oneMinus();
  const eddy = sin(s.mul(16).add(params.x.mul(32)).sub(t.mul(3.2)));
  const wakeOffset = q.y.add(eddy.mul(wakeAge).mul(0.16));
  const wake = gaussian(wakeOffset.mul(5.4)).mul(wakeAge).mul(s).mul(params.y.mul(0.66).add(0.26));
  const strand = hue.mul(gaussian(cross.mul(2.4)).mul(0.72))
    .add(mix(hue, vec3(0.92, 0.98, 1.0), s).mul(gaussian(cross.mul(9.5)).mul(2.45)))
    .mul(s.mul(s)).add(hue.mul(wake));
  const headCol = mix(mix(vec3(0.52, 0.94, 1.0), vec3(1.0, 0.66, 0.16), params.y), GOLD, params.z);
  const glow = headCol.mul(core.mul(params.w));
  const trail = sprites(
    'Perseids Ion Trails',
    capacity,
    head.add(tail).mul(0.5),
    vec2(extent, width.mul(3.0)),
    vec3(fade.mul(big.mul(0.95).add(0.95))),
    strand.mul(smoothstep(-0.04, 0.02, localX).oneMinus()).add(glow),
  );
  trail.material.rotationNode = atan(line.y, line.x.add(0.00001));
  trail.renderOrder = 6;
  group.add(trail);

  const impact = uniform(new THREE.Vector4(0, 0, 0, -100));
  const incoming = uniform(new THREE.Vector3(1, 1, 0));
  const fragmentCount = 1400;
  const bSeed = seeds(fragmentCount);
  const elapsed = clamp(t.sub(impact.w), 0, 4.2);
  // Delayed embers peel off the incoming trail while faster fragments fan out ahead.
  const wakeMask = smoothstep(0.65, 0.76, bSeed.x);
  const lag = pow(bSeed.w, 3).mul(wakeMask.mul(0.30).add(0.13));
  const sparkAge = elapsed.sub(lag).max(0);
  const dragFactor = sparkAge.mul(0.86).add(1);
  const flightTime = sparkAge.div(dragFactor);
  const elevation = bSeed.z.mul(2).sub(1);
  const radius = sqrt(elevation.mul(elevation).oneMinus().max(0));
  const angle = bSeed.x.mul(TAU * 4);
  const speed = bSeed.y.mul(bSeed.y).mul(10).add(2.2).mul(wakeMask.mul(0.76).oneMinus());
  const transverse = vec3(incoming.y.negate(), incoming.x, 0);
  const scatter = polar(angle, radius, elevation);
  const debris = incoming.mul(scatter.x.mul(1.14).sub(0.38))
    .add(transverse.mul(scatter.y.mul(0.72))).add(vec3(0, 0, scatter.z)).mul(speed);
  const origin = impact.xyz.add(incoming.mul(wakeMask.mul(bSeed.y).mul(8.4)));
  const burst = origin.add(debris.mul(flightTime)).sub(vec3(0, sparkAge.mul(sparkAge).mul(0.72), 0));
  const life = bSeed.w.mul(1.86).add(0.68).add(wakeMask.mul(0.46));
  const burn = smoothstep(0, 0.065, sparkAge).mul(smoothstep(0.16, life, sparkAge).oneMinus());
  const spread = smoothstep(0, 0.46, sparkAge);
  const sparkSize = bSeed.w.mul(0.16).add(0.11).mul(spread.mul(0.52).add(0.48)).mul(burn);
  const streak = speed.mul(0.22).mul(smoothstep(0.12, 0.92, sparkAge).oneMinus()).add(1);
  const sparkTint = mix(HONEY, ICE_CYAN, smoothstep(0.40, 0.85, bSeed.y.add(wakeMask.mul(0.26))));
  const bolideSparks = sprites(
    'Super Bolide Fragmentation',
    fragmentCount,
    burst,
    vec2(sparkSize.mul(streak), sparkSize),
    sparkTint.mul(burn).mul(spread.mul(1.32).add(0.42)),
    starlight(float(0.68)),
  );
  // d(t / (1 + k*t))/dt = 1 / (1 + k*t)^2. Include the fall and perspective motion.
  const velocity = debris.div(dragFactor.mul(dragFactor)).sub(vec3(0, sparkAge.mul(1.44), 0));
  const viewPos = modelViewMatrix.mul(vec4(burst, 1));
  const viewVel = modelViewMatrix.mul(vec4(velocity, 0));
  const depth = viewPos.z.negate().max(1);
  const projected = viewVel.xy.add(viewPos.xy.mul(viewVel.z.div(depth)));
  const direction = select(dot(projected, projected).lessThan(1e-10), vec2(1, 0), projected);
  bolideSparks.material.rotationNode = atan(direction.y, direction.x);
  bolideSparks.renderOrder = 7;
  group.add(bolideSparks);

  const afterglowLife = smoothstep(0, 0.05, elapsed).mul(smoothstep(0.10, 1.62, elapsed).oneMinus());
  const axis = modelViewMatrix.mul(vec4(incoming, 0)).xy;
  const afterglow = sprites(
    'Bolide Ion Afterglow',
    1,
    impact.xyz.add(incoming.mul(elapsed.mul(1.45))),
    vec2(elapsed.mul(9).add(4), elapsed.mul(4).add(1.6)).mul(smoothstep(0, 0.01, afterglowLife)),
    mix(HONEY, ICE_CYAN, smoothstep(0, 0.92, elapsed)).mul(afterglowLife),
    exp(r2.mul(-6.5)).mul(0.28).add(gaussian(q.y.mul(12)).mul(gaussian(q.x.mul(2.6))).mul(0.26)),
  );
  afterglow.material.rotationNode = atan(axis.y, axis.x.add(0.00001));
  afterglow.renderOrder = 6;
  group.add(afterglow);

  const target = new THREE.Vector3();
  let cursor = 0;
  let lampCursor = 0;
  let next = 0;
  let waveUntil = 0;
  let pending = false;
  let bolideStartX = 20;
  let introProgress = 1.0;

  function shoot(x: number, y: number, z: number, ox: number, oy: number, duration: number, at: number) {
    start.buffer.setXYZW(cursor, ox, oy, z, at);
    end.buffer.setXYZW(cursor, x, y, z, duration);
    start.buffer.needsUpdate = end.buffer.needsUpdate = true;
    cursor = (cursor + 1) % capacity;
  }

  function perseid(at: number) {
    const span = Math.min(1.3, u.wideSpan.value);
    const endX = (Math.random() - 0.5) * 56 * span;
    const endY = Math.random() * 10.5 + 1.8;
    const len = 8.5 + Math.random() * 12.0;
    const ox = endX + len * 0.88;
    const oy = endY + len * 0.56;
    shoot(endX, endY, -24 - Math.random() * 13, ox, oy, 0.54 + Math.random() * 0.48, at);
  }

  function bolide(delay: number) {
    const at = t.value + delay;
    const span = Math.min(1.15, u.wideSpan.value);
    const impactX = 3.8 * span;
    const impactY = 4.6;
    bolideStartX = 24.0 * span;
    incoming.value.set(bolideStartX - impactX, 15.8 - impactY, 0).normalize();
    shoot(impactX, impactY, -17.5, bolideStartX, 15.8, 1.56, at);
    impact.value.set(impactX, impactY, -17.5, at + 1.56);
    pending = true;
    waveUntil = at + 4.0;
    next = t.value;
  }

  function stop() {
    pending = false;
    impact.value.w = -100;
    waveUntil = 0;
    end.buffer.array.fill(0);
    end.buffer.needsUpdate = true;
    for (const light of u.uMetFlashColor) light.value.setScalar(0);
  }

  return {
    stop,
    opening() {
      stop();
      introProgress = 0.0;
      meteorIntro.value = easeIntro(0.0);
      archSpan.value = computeTargetSpan(u.wideSpan.value);
      for (let i = 0; i < 11; i++) perseid(t.value - Math.random() * 0.80);
      bolide(0.95);
    },
    action() {
      bolide(0);
      sound.playFireworkLaunch();
    },
    tap(p: THREE.Vector3) {
      const lamp = u.wishes[lampCursor++ % u.wishes.length];
      const isWaterTap = p.y <= WATER_Y + 0.45;
      const lx = THREE.MathUtils.clamp(p.x, -24, 24);
      const lz = THREE.MathUtils.clamp(p.z, -38, 16);
      lamp.value.set(lx, WATER_Y + 0.16, lz, t.value);
      const targetX = THREE.MathUtils.clamp(p.x, -22, 22);
      const targetY = isWaterTap ? 3.5 + Math.random() * 5.0 : Math.max(1.8, p.y);
      const targetZ = isWaterTap ? -18 : -14;
      shoot(
        targetX,
        targetY,
        targetZ,
        targetX + 11.5,
        Math.max(7.6, targetY + 6.8),
        -0.98,
        t.value,
      );
    },
    update(dt: number, level: number) {
      if (introProgress < 1) {
        introProgress = Math.min(1, introProgress + dt * 0.25);
        meteorIntro.value = easeIntro(introProgress);
      }
      const targetSpan = computeTargetSpan(u.wideSpan.value);
      archSpan.value = THREE.MathUtils.damp(archSpan.value, targetSpan, 4.5, dt);

      const now = t.value;
      if (now >= next) {
        perseid(now);
        next = now + (0.56 + Math.random() * 0.72) * (now < waveUntil ? 0.068 : [0.58, 0.18, 0.056][level]);
      }
      for (const lamp of u.wishes) {
        lamp.value.y = WATER_Y + 0.16 + Math.min(14, Math.max(0, now - lamp.value.w)) * 0.96;
      }
      for (const light of u.uMetFlashColor) light.value.multiplyScalar(Math.exp(-dt * 3));

      const pendingAge = now - impact.value.w;
      if (pending && pendingAge >= -1.56) {
        const k = Math.min(1, 1 + pendingAge / 1.56);
        u.uMetFlashPos[0].value.set(THREE.MathUtils.lerp(bolideStartX, impact.value.x, k), 15.8 - 11.2 * k, -17.5);
        u.uMetFlashColor[0].value.setRGB(0.60, 1.25, 2.0);
        if (pendingAge >= 0) {
          pending = false;
          u.flash.value = u.shock.value = 1;
          u.uMetFlashColor[0].value.setRGB(4.0, 2.5, 1.3);
          sound.playFireworkBurst(1);
        }
      }

      for (let i = 1; i < u.uMetFlashPos.length; i++) {
        const j = (cursor + capacity - i) % capacity;
        const duration = end.buffer.getW(j);
        const mAge = now - start.buffer.getW(j);
        if (!duration || mAge < 0 || mAge > Math.abs(duration)) continue;
        u.uMetFlashPos[i].value
          .fromBufferAttribute(start.buffer, j)
          .lerp(target.fromBufferAttribute(end.buffer, j), mAge / Math.abs(duration));
        u.uMetFlashColor[i].value.setHex(duration < 0 ? 0xffba44 : 0x79dfff).multiplyScalar(0.64);
      }
    },
  };
}
