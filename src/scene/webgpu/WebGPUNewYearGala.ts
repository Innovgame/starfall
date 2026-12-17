import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, clamp, cos, dot, exp, float, fract, instancedBufferAttribute,
  length, max, min, mix, modelViewMatrix, mx_fractal_noise_float, positionWorld,
  pow, sin, smoothstep, sqrt, uniform, uv, varying, vec2, vec3, vec4,
  type ShaderNodeObject,
} from 'three/tsl';
import type { ExperienceCallbacks, SoundEngineAPI } from '../../contracts';
import type { QualityPreset } from '../../types';

type Expr = ShaderNodeObject<THREE.Node>;
type UniformNode<T> = ReturnType<typeof uniform<T>>;

export interface GalaControls {
  time: UniformNode<number>;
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
  skyTop: UniformNode<THREE.Color>;
  skyBottom: UniformNode<THREE.Color>;
  auroraA: UniformNode<THREE.Color>;
  auroraB: UniformNode<THREE.Color>;
  flareTint: UniformNode<THREE.Color>;
  uNyFlashPos: Array<UniformNode<THREE.Vector3>>;
  uNyFlashColor: Array<UniformNode<THREE.Color>>;
}

export interface HarborGalaController {
  opening: () => void;
  launch: (x: number, y: number, z: number, kind?: HanabiPattern, audible?: boolean) => void;
  nextFormation: () => string;
  stopShow: () => void;
  isActive: () => boolean;
  startShow: (text: string) => void;
  update: (dt: number) => void;
}

const TAU = Math.PI * 2;
const WATER_Y = -5.85;
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

const GOLD = vec3(1.0, 0.58, 0.16);
const CHAMPAGNE = vec3(1.0, 0.88, 0.56);
const AMBER = vec3(1.0, 0.44, 0.08);
const MIST_BLUE = vec3(0.055, 0.105, 0.195);

const pulse = (phase: Expr) => sin(phase).mul(0.5).add(0.5);
const gaussian = (x: Expr) => exp(x.mul(x).negate());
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

function sprites(name: string, count: number, position: Expr, size: Expr, color: Expr, shape: Expr, geometry?: THREE.BufferGeometry) {
  const material = new THREE.SpriteNodeMaterial(ADDITIVE);
  material.positionNode = position;
  material.scaleNode = size;
  material.colorNode = varying(color).mul(shape);
  const sprite = Object.assign(new THREE.Sprite(material), { count, material });
  sprite.geometry = geometry ?? sprite.geometry.clone();
  sprite.name = name;
  sprite.frustumCulled = false;
  return sprite;
}

// Identical optical-bokeh starlight kernel used in the cinema Christmas Tree scene!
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

// ---------------------------------------------------------------------------
// Layer 1: Deep Velvet Oriental Night Sky + Misty Horizon + Firework Cloud Glow
// ---------------------------------------------------------------------------
function lanternNightSky(group: THREE.Group, preset: QualityPreset, u: GalaControls) {
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = positionWorld.sub(cameraPosition).normalize();
  const haze = exp(abs(dir.y.add(0.02)).mul(-5.8));
  const clouds = smoothstep(
    0.18,
    0.82,
    mx_fractal_noise_float(vec3(dir.x.mul(4.8).sub(u.time.mul(0.009)), dir.y.mul(9.2), dir.z.mul(4.8)), 4, 2.05, 0.52).add(0.45),
  );

  let skyCol: Expr = vec3(0.0022, 0.0052, 0.017)
    .add(vec3(0.024, 0.044, 0.088).mul(haze))
    .add(u.skyBottom.mul(0.13).mul(haze))
    .add(vec3(0.022, 0.028, 0.056).mul(clouds).mul(haze));

  const harborGlow = gaussian(dir.x.mul(2.0)).mul(exp(abs(dir.y.sub(0.02)).mul(-9.5)));
  skyCol = skyCol.add(vec3(0.048, 0.026, 0.012).mul(harborGlow));

  u.uNyFlashPos.forEach((pos, i) => {
    const fDir = pos.sub(cameraPosition).normalize();
    const d = dir.sub(fDir);
    const fall = float(1).div(float(1).add(dot(d, d).mul(52)));
    const mie = fall.mul(fall).mul(clouds.mul(0.22).add(0.035));
    skyCol = skyCol.add(u.uNyFlashColor[i].mul(mie));
  });

  dome.colorNode = skyCol;
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(156, 48, 24), dome);
  skyMesh.name = 'Starfall Oriental Night Sky';
  skyMesh.renderOrder = -100;
  group.add(skyMesh);

  const starCount = Math.round(preset.starfieldCount * 0.9);
  const s = seeds(starCount);
  const az = s.x.sub(0.5).mul(3.4);
  const elev = pow(s.y, 1.2).mul(0.76).add(0.06);
  const cosE = sqrt(float(1).sub(elev.mul(elev)).max(0.01));
  const starPos = cameraPosition.add(vec3(sin(az).mul(cosE), elev, cos(az).negate().mul(cosE)).mul(130));
  const bright = pow(s.w, 10);
  const twinkle = pulse(u.time.mul(s.z.mul(1.6).add(0.7)).add(s.x.mul(720))).mul(0.55).add(0.45);
  const kelvin = mix(vec3(0.60, 0.80, 1.0), CHAMPAGNE, fract(s.z.mul(31)));
  const horizonFade = smoothstep(0.07, 0.24, elev);
  const starSize = bright.mul(0.38).add(0.13).max(u.worldPerPixel.mul(180));
  const stars = sprites(
    'Deep Oriental Stars',
    starCount,
    starPos,
    starSize,
    kelvin.mul(twinkle).mul(bright.mul(2.1).add(0.32)).mul(horizonFade),
    starlight(varying(bright)),
  );
  stars.renderOrder = -96;
  group.add(stars);
}

// ---------------------------------------------------------------------------
// Layer 2: Particle-Painted Oriental Lantern Rite World (~82k–165k Optical-Bokeh Starlight Particles!)
// Sculpted Pagodas (飞檐翘角), Arched Bridges, Ink-Wash Karst Peaks (千里江山),
// 3D Floating Lotus Lanterns, Rising Embers, and Mirrored Lake Reflections — ZERO low-poly solids!
// ---------------------------------------------------------------------------
interface RealmBuffers {
  pos: Float32Array;
  info: Float32Array; // rnd, size, role (0=body, 1=warmCore, 2=goldOutline, 3=diamond, 4=risingDust, 5=waterRefl), phase
  tint: Float32Array; // r, g, b, heightNorm
}

const realmCache = new Map<number, RealmBuffers>();

function buildParticleRealm(totalCount: number): RealmBuffers {
  const cached = realmCache.get(totalCount);
  if (cached) return cached;

  let seed = 20270815;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0)) / 4294967296;
  const spread = () => rand() + rand() + rand() - 1.5;

  const pos = new Float32Array(totalCount * 3);
  const info = new Float32Array(totalCount * 4);
  const tint = new Float32Array(totalCount * 4);

  let writeIdx = 0;
  // Reservoir-sampled mirror buffer so pagodas, bridges, mountains & lotuses ALL reflect proportionately!
  const reflCap = Math.floor(totalCount * 0.16);
  const reflX = new Float32Array(reflCap);
  const reflY = new Float32Array(reflCap);
  const reflZ = new Float32Array(reflCap);
  const reflR = new Float32Array(reflCap);
  const reflG = new Float32Array(reflCap);
  const reflB = new Float32Array(reflCap);
  const reflS = new Float32Array(reflCap);
  const reflRole = new Uint8Array(reflCap);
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
    mirrorRole: 5 | 6 = 5,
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
    tint[p4 + 3] = THREE.MathUtils.clamp((y - WATER_Y) / 14.0, 0, 1);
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
        reflRole[slot] = mirrorRole;
      }
    }
  };

  // Helper: sample a particle-sculpted multi-tier Chinese Pagoda or Waterside Pavilion with upturned eaves!
  const emitPagoda = (cfg: {
    x: number;
    z: number;
    tiers: number;
    baseR: number;
    tierH: number;
    sides: number;
    budget: number;
    hasSpire: boolean;
    baseElev: number;
  }) => {
    const { x, z, tiers, baseR, tierH, sides, budget, hasSpire, baseElev } = cfg;
    const tierWeights: number[] = [];
    let weightSum = 0;
    for (let t = 0; t < tiers; t++) {
      const w = Math.pow(0.84, t);
      tierWeights.push(w);
      weightSum += w;
    }

    // Subtle glowing stone terrace rim at the waterline
    const pierPts = Math.floor(budget * 0.06);
    for (let i = 0; i < pierPts; i++) {
      const ang = rand() * TAU;
      const edge = rand() < 0.65;
      const rr = baseR * (edge ? 1.02 + rand() * 0.14 : Math.sqrt(rand()) * 1.04);
      const py = WATER_Y + (edge ? baseElev * (0.65 + 0.35 * rand()) : rand() * baseElev);
      pushParticle(
        x + Math.cos(ang) * rr,
        py,
        z + Math.sin(ang) * rr,
        0.52,
        0.62,
        0.84,
        edge ? 2 : 0,
        0.65 + rand() * 0.45,
        0.35,
      );
    }

    let yBase = WATER_Y + baseElev;
    const tierTotalBudget = budget - pierPts - (hasSpire ? Math.floor(budget * 0.03) : 0);

    for (let t = 0; t < tiers; t++) {
      const taper = tierWeights[t];
      const count = Math.floor((tierTotalBudget * taper) / weightSum);
      const wallR = baseR * 0.64 * taper;
      const roofR = baseR * 1.24 * taper;
      const h = tierH * (1 - t * 0.04);
      const roofH = h * 0.72;
      const roofY0 = yBase + h * 0.56;

      for (let i = 0; i < count; i++) {
        const pick = rand();
        if (pick < 0.34) {
          // 1. Crisp upturned-eave hip ridges & curved outer eave perimeter (飞檐翘角 — gold starlight lines!)
          const onRim = rand() < 0.45;
          const rib = Math.floor(rand() * sides);
          const ribA = (rib * TAU) / sides + Math.PI / sides;
          const nextA = ((rib + 1) * TAU) / sides + Math.PI / sides;
          let ang: number;
          let v: number;
          if (onRim) {
            const frac = rand();
            ang = ribA + frac * (nextA - ribA);
            v = 0.94 + rand() * 0.06;
          } else {
            ang = ribA + spread() * 0.018;
            v = Math.pow(rand(), 0.75);
          }
          const swoop = Math.pow(v, 1.3);
          const cornerFlare = onRim
            ? 0.96 + 0.18 * Math.pow(Math.abs(Math.cos(((ang - ribA) / (TAU / sides) - 0.5) * Math.PI)), 2.2)
            : 1.14;
          const rr = (wallR * 0.42 + (roofR - wallR * 0.42) * swoop) * cornerFlare;
          const curl = Math.pow(Math.max(0, v - 0.52) / 0.48, 2.0) * roofH * 0.42 * (onRim ? cornerFlare : 1.15);
          const py = roofY0 + roofH * (1 - Math.pow(v, 0.86)) - roofH * 0.12 * Math.sin(v * Math.PI) + curl;
          const isTipSpark = v > 0.92 && !onRim && rand() < 0.35;
          pushParticle(
            x + Math.cos(ang) * rr,
            py,
            z + Math.sin(ang) * rr,
            1.0,
            isTipSpark ? 0.92 : 0.76,
            isTipSpark ? 0.62 : 0.32,
            isTipSpark ? 3 : 2,
            isTipSpark ? 1.15 + rand() * 0.65 : 0.72 + rand() * 0.48,
            0.34,
          );
        } else if (pick < 0.60) {
          // 2. Sweeping concave tiled roof slopes (luminous deep indigo-teal & warm bronze-gold dust)
          const v = Math.sqrt(rand());
          const ang = rand() * TAU;
          const swoop = Math.pow(v, 1.3);
          const rr = wallR * 0.42 + (roofR - wallR * 0.42) * swoop;
          const curl = Math.pow(Math.max(0, v - 0.55) / 0.45, 2.0) * roofH * 0.36;
          const py = roofY0 + roofH * (1 - Math.pow(v, 0.86)) - roofH * 0.12 * Math.sin(v * Math.PI) + curl;
          const warmLip = v > 0.72 ? (v - 0.72) / 0.28 : 0;
          pushParticle(
            x + Math.cos(ang) * rr + spread() * 0.04,
            py + spread() * 0.03,
            z + Math.sin(ang) * rr + spread() * 0.04,
            0.22 + warmLip * 0.68,
            0.38 + warmLip * 0.26,
            0.78 - warmLip * 0.44,
            0,
            0.62 + rand() * 0.55,
            0.18,
          );
        } else if (pick < 0.86) {
          // 3. Warm glowing shoji/lattice paper chamber interior & crimson corner pillars!
          const ang = rand() * TAU;
          const u = rand();
          const py = yBase + u * h * 0.86;
          const isPillar = rand() < 0.22;
          if (isPillar) {
            const pAng = (Math.floor(rand() * sides) * TAU) / sides + Math.PI / sides;
            pushParticle(
              x + Math.cos(pAng) * wallR * 1.02,
              py,
              z + Math.sin(pAng) * wallR * 1.02,
              0.96,
              0.24,
              0.16,
              0,
              0.68 + rand() * 0.42,
              0.24,
            );
          } else {
            // Subtle lattice modulation so glowing warm amber windows read architecturally!
            const lattice = Math.abs(Math.sin(ang * sides * 2)) * Math.abs(Math.sin(u * Math.PI * 3));
            const rr = wallR * (0.86 + 0.12 * rand());
            const brightCore = lattice > 0.14;
            pushParticle(
              x + Math.cos(ang) * rr,
              py,
              z + Math.sin(ang) * rr,
              brightCore ? 1.0 : 0.75,
              brightCore ? 0.68 + rand() * 0.2 : 0.26,
              brightCore ? 0.24 + rand() * 0.18 : 0.12,
              brightCore ? 1 : 0,
              0.78 + rand() * 0.58,
              0.38,
            );
          }
        } else if (pick < 0.94) {
          // 4. Hanging glowing crimson-gold lanterns dangling beneath front eave corners!
          const rib = Math.floor(rand() * sides);
          const ang = (rib * TAU) / sides + Math.PI / sides;
          const lx = x + Math.cos(ang) * roofR * 1.08;
          const lz = z + Math.sin(ang) * roofR * 1.08;
          const ly = roofY0 - 0.08 + spread() * 0.10;
          const isHeart = rand() < 0.35;
          pushParticle(
            lx + spread() * 0.09,
            ly,
            lz + spread() * 0.09,
            1.0,
            isHeart ? 0.84 : 0.26,
            isHeart ? 0.38 : 0.12,
            isHeart ? 3 : 2,
            isHeart ? 1.15 + rand() * 0.5 : 0.85 + rand() * 0.4,
            0.55,
          );
        } else {
          // 5. Gently rising golden stardust embers lifting off the pagoda eaves!
          const ang = rand() * TAU;
          const rr = roofR * (0.7 + rand() * 0.65);
          pushParticle(
            x + Math.cos(ang) * rr,
            yBase + rand() * h * 1.2,
            z + Math.sin(ang) * rr,
            1.0,
            0.72,
            0.28,
            4,
            0.72 + rand() * 0.65,
            0,
          );
        }
      }

      yBase += h * 1.04;
    }

    if (hasSpire) {
      const spirePts = Math.floor(budget * 0.03);
      for (let i = 0; i < spirePts; i++) {
        const u = rand();
        const ang = rand() * TAU;
        const rr = (1 - u) * 0.28 * (1 + 0.35 * Math.sin(u * Math.PI * 3));
        const isTip = u > 0.86;
        pushParticle(
          x + Math.cos(ang) * rr,
          yBase + u * 1.65,
          z + Math.sin(ang) * rr,
          1.0,
          isTip ? 0.94 : 0.72,
          isTip ? 0.64 : 0.26,
          isTip ? 3 : 2,
          isTip ? 1.25 + rand() * 0.6 : 0.68 + rand() * 0.4,
          0.3,
        );
      }
    }
  };

  // Helper: sample a particle-sculpted wide rectangular Chinese Hip-and-Gable Manor Hall (歇山顶重檐水阁!)
  const emitManorHall = (cfg: {
    x: number;
    z: number;
    width: number;
    depth: number;
    stories: number;
    storyH: number;
    budget: number;
    baseElev: number;
    mistTint?: number; // 0 = near warm crisp, 1 = far cool misty receding canal
  }) => {
    const { x, z, width, depth, stories, storyH, budget, baseElev, mistTint = 0 } = cfg;
    const coolMix = (r: number, g: number, b: number): [number, number, number] => [
      r + (0.28 - r) * mistTint * 0.55,
      g + (0.48 - g) * mistTint * 0.55,
      b + (0.72 - b) * mistTint * 0.55,
    ];

    // Timber pilings & waterside stilt platform
    const stiltPts = Math.floor(budget * 0.08);
    const cols = Math.max(4, Math.round(width * 1.1));
    for (let i = 0; i < stiltPts; i++) {
      if (rand() < 0.55) {
        const c = Math.floor(rand() * cols);
        const cx = x + (c / (cols - 1) - 0.5) * width * 0.96;
        const cz = z + (rand() < 0.7 ? 0.48 : -0.48) * depth;
        const [r, g, b] = coolMix(0.68, 0.34, 0.20);
        pushParticle(cx + spread() * 0.03, WATER_Y + rand() * baseElev, cz + spread() * 0.03, r, g, b, 0, 0.58 + rand() * 0.35, 0.3);
      } else {
        const [r, g, b] = coolMix(0.92, 0.64, 0.32);
        pushParticle(
          x + (rand() - 0.5) * width * 1.08,
          WATER_Y + baseElev + spread() * 0.03,
          z + depth * 0.54 + spread() * 0.04,
          r,
          g,
          b,
          2,
          0.62 + rand() * 0.35,
          0.35,
        );
      }
    }

    let yBase = WATER_Y + baseElev;
    const perStory = Math.floor((budget - stiltPts) / stories);

    for (let s = 0; s < stories; s++) {
      const shrink = 1 - s * 0.14;
      const w = width * shrink;
      const d = depth * shrink;
      const h = storyH * (1 - s * 0.06);
      const roofW = w * 1.32;
      const roofD = d * 1.38;
      const roofH = h * (s === stories - 1 ? 0.86 : 0.52);
      const roofY0 = yBase + h * 0.66;
      const ridgeHalfW = w * 0.46; // long horizontal main roof ridge (正脊)

      for (let i = 0; i < perStory; i++) {
        const pick = rand();
        if (pick < 0.30) {
          // 1. Crisp golden hip-and-gable roof outlines: main ridge (正脊), 4 flared corner hips (垂脊), and upturned eaves!
          const edgePick = rand();
          let px: number;
          let py: number;
          let pz: number;
          let isTip = false;
          if (edgePick < 0.24 && s === stories - 1) {
            // Horizontal main ridge (正脊) with upturned horn finials (鸱吻) at both ends
            const u = rand() * 2 - 1;
            px = x + u * ridgeHalfW;
            const hornLift = Math.pow(Math.max(0, Math.abs(u) - 0.78) / 0.22, 2.0) * 0.34;
            py = roofY0 + roofH + hornLift;
            pz = z + spread() * 0.03;
            isTip = Math.abs(u) > 0.92;
          } else if (edgePick < 0.64) {
            // Front & back sweeping upturned eave perimeter
            const u = rand() * 2 - 1;
            const front = rand() < 0.76 ? 1 : -1;
            px = x + u * (roofW * 0.5);
            const cornerLift = Math.pow(Math.max(0, Math.abs(u) - 0.58) / 0.42, 2.0) * roofH * 0.46;
            py = roofY0 + cornerLift;
            pz = z + front * (roofD * 0.5) * (1 + 0.08 * Math.pow(Math.abs(u), 2));
            isTip = Math.abs(u) > 0.92 && rand() < 0.4;
          } else {
            // Four sweeping concave corner hip ridges (飞檐斜脊)
            const sx = rand() < 0.5 ? -1 : 1;
            const sz = rand() < 0.7 ? 1 : -1;
            const v = rand(); // 0 at ridge end -> 1 at upturned outer corner
            px = x + sx * (ridgeHalfW + (roofW * 0.5 - ridgeHalfW) * Math.pow(v, 1.15));
            pz = z + sz * (roofD * 0.5) * Math.pow(v, 1.18);
            const curl = Math.pow(Math.max(0, v - 0.55) / 0.45, 2.0) * roofH * 0.48;
            py = roofY0 + roofH * (1 - Math.pow(v, 0.86)) - roofH * 0.12 * Math.sin(v * Math.PI) + curl;
            isTip = v > 0.92 && rand() < 0.45;
          }
          const [r, g, b] = coolMix(1.0, isTip ? 0.92 : 0.74, isTip ? 0.60 : 0.32);
          pushParticle(px, py, pz, r, g, b, isTip ? 3 : 2, isTip ? 1.12 + rand() * 0.48 : 0.64 + rand() * 0.38, 0.28);
        } else if (pick < 0.56) {
          // 2. Concave dark-slate tiled roof slope with crisp vertical tile ribs (瓦垄!)
          const u = rand() * 2 - 1;
          const v = Math.sqrt(rand()); // 0 top ridge -> 1 outer eave
          const front = rand() < 0.78 ? 1 : -1;
          const halfWAtV = ridgeHalfW + (roofW * 0.5 - ridgeHalfW) * Math.pow(v, 1.15);
          const px = x + u * halfWAtV;
          const pz = z + front * (roofD * 0.5) * Math.pow(v, 1.18);
          const cornerLift = Math.pow(Math.max(0, Math.abs(u) - 0.58) / 0.42, 2.0) * roofH * 0.42 * v;
          const py = roofY0 + roofH * (1 - Math.pow(v, 0.86)) - roofH * 0.12 * Math.sin(v * Math.PI) + cornerLift;
          const rib = Math.abs(Math.sin(u * halfWAtV * 6.5));
          const warmLip = v > 0.74 ? (v - 0.74) / 0.26 : 0;
          const [r, g, b] = coolMix(0.18 + warmLip * 0.64 + rib * 0.08, 0.30 + warmLip * 0.28 + rib * 0.08, 0.64 - warmLip * 0.34);
          pushParticle(px, py, pz, r, g, b, 0, 0.58 + rand() * 0.45, 0.14);
        } else if (pick < 0.88) {
          // 3. Long row of glowing golden wooden lattice windows separated by crisp dark mullions & vermilion columns!
          const u = rand(); // 0..1 across width
          const v = rand(); // 0..1 across wall height
          const py = yBase + v * h * 0.82;
          const onFront = rand() < 0.82;
          const px = onFront ? x + (u - 0.5) * w : x + (rand() < 0.5 ? -0.5 : 0.5) * w;
          const pz = onFront ? z + d * 0.5 : z + (u - 0.5) * d;
          const bays = Math.max(3, Math.round(w * 1.4));
          const bayFrac = (u * bays) % 1;
          const isColumn = bayFrac < 0.14 || bayFrac > 0.86;
          const inWindow = !isColumn && v > 0.22 && v < 0.86;
          if (inWindow) {
            // Crisp mullion negative space inside each window bay
            const mx = Math.abs(Math.sin(bayFrac * Math.PI * 3));
            const my = Math.abs(Math.sin(((v - 0.22) / 0.64) * Math.PI * 2));
            const lit = mx > 0.16 && my > 0.16;
            const [r, g, b] = coolMix(lit ? 1.0 : 0.52, lit ? 0.68 + rand() * 0.22 : 0.20, lit ? 0.22 + rand() * 0.20 : 0.10);
            pushParticle(px, py, pz, r, g, b, lit ? 1 : 0, lit ? 0.72 + rand() * 0.48 : 0.52, 0.44);
          } else {
            const [r, g, b] = coolMix(0.88, 0.22, 0.15);
            pushParticle(px, py, pz, r, g, b, 0, 0.58 + rand() * 0.35, 0.22);
          }
        } else {
          // 4. Warm hanging red-gold lanterns spaced evenly beneath the front eaves!
          const lCount = Math.max(3, Math.round(w * 1.05));
          const li = Math.floor(rand() * lCount);
          const lx = x + ((li + 0.5) / lCount - 0.5) * roofW * 0.88;
          const ly = roofY0 - 0.14 + spread() * 0.08;
          const lz = z + roofD * 0.50 + spread() * 0.06;
          const isHeart = rand() < 0.38;
          const [r, g, b] = coolMix(1.0, isHeart ? 0.86 : 0.24, isHeart ? 0.42 : 0.10);
          pushParticle(lx + spread() * 0.08, ly, lz, r, g, b, isHeart ? 3 : 2, isHeart ? 1.1 + rand() * 0.42 : 0.8 + rand() * 0.35, 0.6);
        }
      }
      yBase += h * 0.96;
    }
  };

  // Helper: Open-Air Waterside Octagonal Gazebo (临水八角凉亭 — open slender columns + hanging central lantern!)
  const emitOpenGazebo = (cfg: { x: number; z: number; radius: number; height: number; budget: number }) => {
    const { x, z, radius, height, budget } = cfg;
    const sides = 8;
    const deckY = WATER_Y + 0.58;
    const roofY0 = deckY + height * 0.72;
    const roofR = radius * 1.48;
    const roofH = height * 0.78;

    for (let i = 0; i < budget; i++) {
      const pick = rand();
      if (pick < 0.26) {
        // Slender vermilion open columns & low curved railing (keeping open air clearly visible between columns!)
        const col = Math.floor(rand() * sides);
        const ang = (col * TAU) / sides + Math.PI / sides;
        if (rand() < 0.62) {
          pushParticle(
            x + Math.cos(ang) * radius + spread() * 0.025,
            deckY + rand() * (height * 0.74),
            z + Math.sin(ang) * radius + spread() * 0.025,
            0.96,
            0.24,
            0.16,
            2,
            0.58 + rand() * 0.32,
            0.38,
          );
        } else {
          // Low waterside deck rim & railing
          const a = rand() * TAU;
          const isRail = rand() < 0.5;
          pushParticle(
            x + Math.cos(a) * radius * 1.08,
            deckY + (isRail ? 0.34 : 0) + spread() * 0.03,
            z + Math.sin(a) * radius * 1.08,
            0.95,
            0.66,
            0.32,
            2,
            0.58 + rand() * 0.34,
            0.4,
          );
        }
      } else if (pick < 0.62) {
        // Double-tier sweeping upturned octagonal roof (重檐翘角亭顶)
        const upper = rand() < 0.38;
        const rBase = upper ? roofR * 0.64 : roofR;
        const y0 = upper ? roofY0 + roofH * 0.58 : roofY0;
        const rh = upper ? roofH * 0.62 : roofH * 0.68;
        const onRib = rand() < 0.52;
        const rib = Math.floor(rand() * sides);
        const ribA = (rib * TAU) / sides + Math.PI / sides;
        const ang = onRib ? ribA + spread() * 0.018 : rand() * TAU;
        const v = Math.pow(rand(), onRib ? 0.75 : 0.55);
        const rr = rBase * Math.pow(v, 1.28) * (onRib ? 1.14 : 1.0);
        const curl = Math.pow(Math.max(0, v - 0.54) / 0.46, 2.0) * rh * 0.44;
        const py = y0 + rh * (1 - Math.pow(v, 0.86)) - rh * 0.12 * Math.sin(v * Math.PI) + curl;
        const isTip = onRib && v > 0.92 && rand() < 0.45;
        pushParticle(
          x + Math.cos(ang) * rr,
          py,
          z + Math.sin(ang) * rr,
          onRib ? 1.0 : 0.26 + v * 0.42,
          onRib ? (isTip ? 0.92 : 0.76) : 0.38 + v * 0.24,
          onRib ? (isTip ? 0.60 : 0.34) : 0.68 - v * 0.26,
          isTip ? 3 : onRib ? 2 : 0,
          isTip ? 1.15 + rand() * 0.45 : 0.62 + rand() * 0.42,
          0.32,
        );
      } else {
        // Warm glowing ceiling palace lantern visible inside the open-air gazebo + eave corner lanterns!
        if (rand() < 0.52) {
          const a = rand() * TAU;
          const rr = Math.sqrt(rand()) * 0.34;
          const isCore = rand() < 0.45;
          pushParticle(
            x + Math.cos(a) * rr,
            roofY0 - 0.34 + spread() * 0.14,
            z + Math.sin(a) * rr,
            1.0,
            isCore ? 0.90 : 0.56,
            isCore ? 0.48 : 0.16,
            isCore ? 3 : 1,
            isCore ? 1.25 + rand() * 0.48 : 0.86 + rand() * 0.4,
            0.7,
          );
        } else {
          const rib = Math.floor(rand() * sides);
          const ang = (rib * TAU) / sides + Math.PI / sides;
          pushParticle(
            x + Math.cos(ang) * roofR * 1.02 + spread() * 0.08,
            roofY0 - 0.12 + spread() * 0.08,
            z + Math.sin(ang) * roofR * 1.02 + spread() * 0.08,
            1.0,
            0.34,
            0.14,
            2,
            0.88 + rand() * 0.36,
            0.55,
          );
        }
      }
    }
  };

  // Helper: Foreground Shoreline Rocks & Sculpted Chinese Pine Trees (临水礁石与苍松 — bottom corners of image!)
  const emitPineAndRocks = (cfg: { x: number; z: number; side: number; budget: number }) => {
    const { x, z, side, budget } = cfg;
    for (let i = 0; i < budget; i++) {
      const pick = rand();
      if (pick < 0.34) {
        // Dark rocky misty shoreline boulders hugging the waterline
        const rx = x + (rand() - 0.5) * 6.5;
        const rz = z + (rand() - 0.5) * 4.5;
        const mound = Math.exp(-(((rx - x) / 3.4) ** 2)) * 1.45;
        const py = WATER_Y + 0.05 + rand() * mound;
        const rim = py > WATER_Y + mound * 0.72;
        pushParticle(
          rx,
          py,
          rz,
          rim ? 0.24 : 0.10,
          rim ? 0.42 : 0.18,
          rim ? 0.62 : 0.34,
          rim ? 2 : 0,
          0.65 + rand() * 0.52,
          0.18,
        );
      } else if (pick < 0.46) {
        // Gnarled leaning pine trunk reaching gracefully over the lake
        const u = rand();
        const tx = x - side * u * 1.45 + Math.sin(u * 4.2) * 0.22;
        const ty = WATER_Y + 0.45 + u * 3.8;
        const tz = z + Math.cos(u * 3.1) * 0.25;
        pushParticle(tx + spread() * 0.09, ty, tz + spread() * 0.09, 0.24, 0.18, 0.22, 0, 0.62 + rand() * 0.35, 0.15);
      } else {
        // Layered horizontal cloud-pad pine foliage (松针云片!) in deep emerald-teal with warm lantern rim!
        const pads = 5;
        const pIdx = Math.floor(rand() * pads);
        const pf = pIdx / (pads - 1);
        const padCx = x - side * (0.4 + pf * 1.8) + Math.sin(pIdx * 2.1) * 0.85;
        const padCy = WATER_Y + 2.3 + pf * 2.35;
        const padCz = z + Math.cos(pIdx * 1.7) * 0.75;
        const rad = (1.55 - pf * 0.35) * Math.sqrt(rand());
        const a = rand() * TAU;
        const px = padCx + Math.cos(a) * rad;
        const pz = padCz + Math.sin(a) * rad * 0.72;
        const py = padCy + (1 - (rad / 1.65) ** 2) * 0.42 + spread() * 0.12;
        const warmRim = (px - padCx) * (-side) > 0.35 && rand() < 0.35;
        pushParticle(
          px,
          py,
          pz,
          warmRim ? 0.56 : 0.08 + rand() * 0.08,
          warmRim ? 0.62 : 0.36 + rand() * 0.22,
          warmRim ? 0.44 : 0.34 + rand() * 0.22,
          warmRim ? 2 : 0,
          0.62 + rand() * 0.55,
          0.16,
        );
      }
    }
  };

  // Helper: sample a particle-sculpted graceful arched stone bridge + timber dock pilings + DOUBLE glowing lantern garlands!
  const emitBridge = (cfg: {
    x: number;
    z: number;
    span: number;
    archH: number;
    depth: number;
    lanterns: number;
    budget: number;
    hasDock?: boolean;
    mistTint?: number;
  }) => {
    const { x, z, span, archH, depth, lanterns, budget, hasDock = false, mistTint = 0 } = cfg;
    for (let i = 0; i < budget; i++) {
      const pick = rand();
      const t = rand();
      const bx = x + (t - 0.5) * span;
      const para = 1 - Math.pow(t * 2 - 1, 2);
      const topY = WATER_Y + para * archH + 0.28;
      // High crisp stone arch opening leaving clean empty dark void beneath the center arch!
      const botY = WATER_Y + para * (archH * 0.88);

      if (hasDock && pick < 0.12) {
        // Slender wooden pier pilings stepping into the water beside the bridge (matches left dock in image.png!)
        const postIdx = Math.floor(rand() * 7);
        const px = x - span * 0.62 + postIdx * 0.52;
        const isRail = rand() < 0.38;
        const py = isRail ? WATER_Y + 0.58 + spread() * 0.04 : WATER_Y + rand() * 0.72;
        pushParticle(px + spread() * 0.03, py, z + 0.65 + spread() * 0.05, 0.72, 0.42, 0.24, isRail ? 2 : 0, 0.58 + rand() * 0.32, 0.42);
      } else if (pick < 0.42) {
        // Crisp glowing parabolic arch soffit, stone rim, & balustrade posts
        const isTop = rand() < 0.56;
        const sideZ = (rand() < 0.55 ? 1 : -1) * depth * 0.5;
        const py = isTop ? topY + (rand() < 0.42 ? 0.34 : 0) : botY;
        const r = 1.0 * (1 - mistTint * 0.45) + 0.35 * mistTint;
        const g = 0.76 * (1 - mistTint * 0.25) + 0.55 * mistTint;
        const b = 0.38 * (1 - mistTint * 0.3) + 0.78 * mistTint;
        pushParticle(bx, py + spread() * 0.025, z + sideZ + spread() * 0.035, r, g, b, 2, 0.62 + rand() * 0.38, 0.54, 6);
      } else if (pick < 0.64) {
        // Stone spandrel masonry between arch curve & deck (zero fill inside the open arch void!)
        const py = botY + rand() * (topY - botY);
        const pz = z + (rand() - 0.5) * depth;
        pushParticle(bx, py, pz, 0.32 + mistTint * 0.1, 0.44 + mistTint * 0.14, 0.68 + mistTint * 0.14, 0, 0.58 + rand() * 0.42, 0.22);
      } else {
        // Dense DOUBLE-ROW glowing warm honey-amber & vermilion lantern festoon arching across the bridge!
        const lIdx = Math.floor(rand() * lanterns);
        const lt = lanterns > 1 ? lIdx / (lanterns - 1) : 0.5;
        const lx = x + (lt - 0.5) * (span * 0.96);
        const lPara = 1 - Math.pow(lt * 2 - 1, 2);
        const upperRow = rand() < 0.42 && mistTint < 0.5;
        const ly = WATER_Y + lPara * archH + (upperRow ? 1.18 - 0.18 * lPara : 0.68);
        const isHeart = rand() < 0.44;
        pushParticle(
          lx + spread() * 0.09,
          ly + spread() * 0.10,
          z + depth * 0.54 + spread() * 0.07,
          1.0,
          isHeart ? 0.76 : 0.19,
          isHeart ? 0.30 : 0.045,
          isHeart ? 3 : 2,
          isHeart ? 1.04 + rand() * 0.40 : 0.82 + rand() * 0.36,
          0.78, 6,
        );
      }
    }
  };

  // Helper: 3-Tier Painterly Chinese Karst Mountains with Sculpted Crag Striations (三层青绿山水 + 山崖皴法!)
  const emitMountains = (budget: number) => {
    const layers = [
      // Tier 3 (Farthest, z = -60): Ethereal misty cyan-indigo distant range bridging the center valley
      {
        z: -60,
        span: 145,
        weight: 0.24,
        ridgeCol: [0.22, 0.52, 0.76] as const,
        litCrag: [0.30, 0.64, 0.86] as const,
        slopeCol: [0.07, 0.16, 0.34] as const,
        cragStrength: 0.25,
        profile: (x: number) =>
          2.8 +
          8.6 * Math.exp(-(((x + 36) / 14) ** 2)) +
          6.8 * Math.exp(-(((x + 15) / 10) ** 2)) +
          5.8 * Math.exp(-(((x - 1) / 8.5) ** 2)) +
          7.2 * Math.exp(-(((x - 16) / 11) ** 2)) +
          9.4 * Math.exp(-(((x - 38) / 15) ** 2)) +
          0.95 * Math.sin(x * 0.18),
      },
      // Tier 2 (Mid-distance, z = -47): Conical Liyue/Guilin karst valley spires behind the twin pagodas!
      {
        z: -47,
        span: 128,
        weight: 0.36,
        ridgeCol: [0.28, 0.68, 0.86] as const,
        litCrag: [0.46, 0.78, 0.90] as const,
        slopeCol: [0.09, 0.22, 0.44] as const,
        cragStrength: 0.55,
        profile: (x: number) =>
          1.8 +
          12.4 * Math.exp(-(((x + 31) / 10.5) ** 2)) +
          8.8 * Math.exp(-(((x + 13.5) / 6.2) ** 2)) +
          5.4 * Math.exp(-(((x + 4.8) / 5.2) ** 2)) +
          5.2 * Math.exp(-(((x - 6.2) / 5.4) ** 2)) +
          9.6 * Math.exp(-(((x - 16.5) / 6.8) ** 2)) +
          12.8 * Math.exp(-(((x - 32) / 11.2) ** 2)) +
          0.85 * Math.sin(x * 0.24 + 0.6) +
          0.42 * Math.cos(x * 0.52),
      },
      // Tier 1 (Near Flanking Craggy Cliffs, z = -34.5): Steep dramatic rocky crags framing far-left & far-right!
      {
        z: -34.5,
        span: 106,
        weight: 0.40,
        ridgeCol: [0.36, 0.76, 0.88] as const,
        litCrag: [0.68, 0.78, 0.76] as const, // catches subtle warm golden harbor bounce on inner cliff faces!
        slopeCol: [0.08, 0.20, 0.38] as const,
        cragStrength: 0.92,
        profile: (x: number) => {
          const leftCrag =
            14.8 * Math.exp(-(((x + 28.5) / 6.4) ** 2)) +
            9.2 * Math.exp(-(((x + 21.5) / 4.2) ** 2)) +
            4.2 * Math.exp(-(((x + 15.8) / 3.4) ** 2));
          const rightCrag =
            14.2 * Math.exp(-(((x - 28.2) / 6.2) ** 2)) +
            8.8 * Math.exp(-(((x - 21.2) / 4.0) ** 2)) +
            3.8 * Math.exp(-(((x - 15.5) / 3.2) ** 2));
          const centerClear = Math.abs(x) < 12 ? 0 : 1;
          return centerClear * (0.9 + leftCrag + rightCrag + 0.45 * Math.sin(x * 0.45));
        },
      },
    ];

    for (const layer of layers) {
      const count = Math.floor(budget * layer.weight);
      const isFlankOnly = layer.z > -40;
      for (let i = 0; i < count; i++) {
        const x = isFlankOnly
          ? (rand() < 0.5 ? -1 : 1) * (12.2 + rand() * (layer.span * 0.5 - 12.2))
          : (rand() - 0.5) * layer.span;
        const hPeak = layer.profile(x);
        if (hPeak < 0.85) continue;

        const pick = rand();
        if (pick < 0.36) {
          // Razor-sharp ink-wash mountain ridge contour & secondary strata lines (千里江山勾线)
          const subContour = rand() < 0.34 ? 0.56 + 0.24 * Math.sin(x * 0.26) : 1.0;
          const py = WATER_Y + hPeak * subContour + spread() * 0.11;
          const goldRim = subContour > 0.95 && rand() < 0.24;
          pushParticle(
            x,
            py,
            layer.z + spread() * 0.55,
            goldRim ? 0.92 : layer.ridgeCol[0],
            goldRim ? 0.78 : layer.ridgeCol[1],
            goldRim ? 0.48 : layer.ridgeCol[2],
            goldRim ? 3 : 2,
            0.64 + rand() * 0.52,
            0.10,
          );
        } else if (pick < 0.68) {
          // Sculpted vertical rock-face striations (山崖皴法 — sunlit/harbor-lit cliff ribs vs shadow clefts!)
          const u = Math.pow(rand(), 0.52);
          const py = WATER_Y + 0.55 + u * (hPeak - 0.55);
          // Numerical slope sign: inner cliff faces angled toward the glowing center harbor (x = 0) catch brighter rim light!
          const slopeSign = (layer.profile(x + 0.35) - layer.profile(x - 0.35)) * (x < 0 ? -1 : 1);
          const ribWave = 0.5 + 0.5 * Math.sin(x * 1.9 + u * 5.2);
          const litFactor = THREE.MathUtils.clamp((slopeSign > 0 ? 0.65 : 0.18) * ribWave * layer.cragStrength, 0, 1);
          const r = layer.slopeCol[0] + (layer.litCrag[0] - layer.slopeCol[0]) * litFactor;
          const g = layer.slopeCol[1] + (layer.litCrag[1] - layer.slopeCol[1]) * litFactor;
          const b = layer.slopeCol[2] + (layer.litCrag[2] - layer.slopeCol[2]) * litFactor;
          pushParticle(
            x,
            py,
            layer.z + (1 - u) * 1.8 + spread() * 0.65,
            r,
            g,
            b,
            litFactor > 0.52 ? 2 : 0,
            0.66 + rand() * 0.64,
            0.04,
          );
        } else {
          // Soft misty mountain base & cascading ink-wash gradient dissolving into valley fog
          const u = Math.pow(rand(), 0.75);
          const py = WATER_Y + 0.35 + u * (hPeak * 0.78);
          const r = layer.slopeCol[0] + (layer.ridgeCol[0] - layer.slopeCol[0]) * u * 0.42;
          const g = layer.slopeCol[1] + (layer.ridgeCol[1] - layer.slopeCol[1]) * u * 0.42;
          const b = layer.slopeCol[2] + (layer.ridgeCol[2] - layer.slopeCol[2]) * u * 0.42;
          pushParticle(
            x,
            py,
            layer.z + (1 - u) * 2.6 + spread() * 0.9,
            r,
            g,
            b,
            0,
            0.78 + rand() * 0.75,
            0,
          );
        }
      }
    }
  };

  // Helper: 36 Particle-Sculpted 3D Floating Pink-Peach Lotus Water Lanterns (粒子莲花河灯!)
  const emitLotusLanterns = (budget: number) => {
    const lotusCount = 34;
    const perLotus = Math.max(40, Math.floor(budget / lotusCount));
    for (let l = 0; l < lotusCount; l++) {
      // Depth-aware frustum X spread so foreground lotuses stay cleanly visible on both 16:9 & 9:16!
      const lane = (l + 0.5) / lotusCount;
      const side = l % 2 === 0 ? -1 : 1;
      const lz = -17.2 + Math.pow(lane, 0.92) * 21.2;
      const frustumHalfW = Math.max(4.5, (22.8 - lz) * 0.44);
      const lx = side * (1.8 + Math.pow(rand(), 0.78) * Math.min(18.0, frustumHalfW));
      const scale = 0.62 + 0.42 * THREE.MathUtils.smoothstep(lz, -17.2, 4.2);

      for (let i = 0; i < perLotus; i++) {
        const pick = rand();
        if (pick < 0.16) {
          // Sparse, broken arcs at the waterline, drawn from the petal budget.
          const a = rand() * TAU;
          const r = (i % 2 ? 1.08 : 1.44) * scale + spread() * 0.07;
          pushParticle(lx + Math.cos(a) * r, WATER_Y + 0.02, lz + Math.sin(a) * r,
            1, 0.46, 0.12, 7, 0.85 + rand() * 0.48);
        } else if (pick < 0.79) {
          // Two tiers of curved 3D cupped lotus petals (8 petals per tier!)
          const inner = rand() < 0.4;
          const petals = 8;
          const petalIdx = Math.floor(rand() * petals);
          const baseAng = (petalIdx * TAU) / petals + (inner ? Math.PI / petals : 0);
          const u = Math.pow(rand(), 0.65); // 0 at base -> 1 at petal tip
          const widthSpread = Math.sin(u * Math.PI) * (inner ? 0.28 : 0.34);
          const ang = baseAng + (rand() * 2 - 1) * widthSpread;
          const r = (inner ? 0.52 : 0.92) * u * scale;
          const cupY = Math.pow(u, 1.45) * (inner ? 0.56 : 0.42) * scale;
          const isEdge = u > 0.78;
          pushParticle(
            lx + Math.cos(ang) * r,
            WATER_Y + 0.08 + cupY,
            lz + Math.sin(ang) * r,
            1.0,
            isEdge ? 0.58 : 0.12 + u * 0.2,
            isEdge ? 0.32 : 0.09 + u * 0.14,
            isEdge ? 2 : 0,
            0.68 + rand() * 0.42,
            0.48, 6,
          );
        } else {
          // Warm golden candle heart glowing inside the lotus blossom!
          const a = rand() * TAU;
          const rr = Math.sqrt(rand()) * 0.22 * scale;
          const isSpark = rand() < 0.38;
          pushParticle(
            lx + Math.cos(a) * rr,
            WATER_Y + 0.18 + (0.22 + rand() * 0.4) * scale,
            lz + Math.sin(a) * rr,
            1.0,
            isSpark ? 0.85 : 0.46,
            isSpark ? 0.38 : 0.085,
            isSpark ? 3 : 1,
            isSpark ? 0.95 + rand() * 0.45 : 0.72 + rand() * 0.38,
            0.82, 6,
          );
        }
      }
    }
  };

  // --- 5-Layer V-Shaped Harbor Budget Allocation (sums to 86%, leaving 14% for mirror reflections!) ---
  const pagodaBudget = Math.floor(totalCount * 0.17);
  const manorBudget = Math.floor(totalCount * 0.23);
  const bridgeBudget = Math.floor(totalCount * 0.12);
  const foliageBudget = Math.floor(totalCount * 0.05);
  const mountainBudget = Math.floor(totalCount * 0.21);
  const lotusBudget = Math.floor(totalCount * 0.06);
  const dustBudget = Math.floor(totalCount * 0.02);

  // Plane 1: Foreground Shoreline Framing — Rocky Banks, Sculpted Pines & Grand 2-Story Waterside Manors
  emitPineAndRocks({ x: -26.2, z: -14.8, side: -1, budget: Math.floor(foliageBudget * 0.50) });
  emitPineAndRocks({ x: 26.5, z: -14.8, side: 1, budget: Math.floor(foliageBudget * 0.50) });
  emitManorHall({ x: -22.2, z: -16.8, width: 5.4, depth: 3.0, stories: 2, storyH: 1.55, budget: Math.floor(manorBudget * 0.18), baseElev: 0.78, mistTint: 0.0 });
  emitManorHall({ x: 23.0, z: -16.8, width: 5.2, depth: 3.0, stories: 2, storyH: 1.52, budget: Math.floor(manorBudget * 0.18), baseElev: 0.76, mistTint: 0.0 });

  // Plane 2: Mid-Foreground Stone Arch Bridges, Timber Docks, Lantern Garlands & Open Waterside Gazebo
  emitBridge({ x: -12.6, z: -18.2, span: 7.8, archH: 1.62, depth: 1.0, lanterns: 15, budget: Math.floor(bridgeBudget * 0.38), hasDock: true, mistTint: 0.0 });
  emitBridge({ x: 16.4, z: -18.6, span: 7.4, archH: 1.52, depth: 1.0, lanterns: 14, budget: Math.floor(bridgeBudget * 0.36), hasDock: false, mistTint: 0.0 });
  emitOpenGazebo({ x: 10.2, z: -18.8, radius: 1.75, height: 2.35, budget: Math.floor(manorBudget * 0.13) });

  // Plane 3: Hero Twin Pagodas + V-Shaped Receding Harbor Canal Village stepping toward center vanishing point!
  emitPagoda({ x: -14.0, z: -23.5, tiers: 5, baseR: 2.32, tierH: 1.46, sides: 8, budget: Math.floor(pagodaBudget * 0.54), hasSpire: true, baseElev: 0.68 });
  emitPagoda({ x: 13.2, z: -24.2, tiers: 4, baseR: 2.12, tierH: 1.40, sides: 8, budget: Math.floor(pagodaBudget * 0.46), hasSpire: true, baseElev: 0.64 });

  // Left & Right receding canal courtyard halls (sub-weights sum cleanly to 1.00!)
  emitManorHall({ x: -17.8, z: -22.6, width: 4.0, depth: 2.4, stories: 2, storyH: 1.28, budget: Math.floor(manorBudget * 0.09), baseElev: 0.62, mistTint: 0.18 });
  emitManorHall({ x: -8.2, z: -22.2, width: 4.4, depth: 2.5, stories: 2, storyH: 1.30, budget: Math.floor(manorBudget * 0.10), baseElev: 0.56, mistTint: 0.22 });
  emitManorHall({ x: -5.4, z: -26.4, width: 3.4, depth: 2.0, stories: 2, storyH: 1.08, budget: Math.floor(manorBudget * 0.05), baseElev: 0.48, mistTint: 0.48 });
  emitManorHall({ x: -3.5, z: -30.2, width: 2.6, depth: 1.6, stories: 1, storyH: 0.96, budget: Math.floor(manorBudget * 0.03), baseElev: 0.42, mistTint: 0.72 });

  emitManorHall({ x: 6.8, z: -22.6, width: 4.0, depth: 2.4, stories: 2, storyH: 1.24, budget: Math.floor(manorBudget * 0.08), baseElev: 0.54, mistTint: 0.24 });
  emitManorHall({ x: 18.6, z: -22.8, width: 4.0, depth: 2.4, stories: 2, storyH: 1.26, budget: Math.floor(manorBudget * 0.08), baseElev: 0.60, mistTint: 0.20 });
  emitManorHall({ x: 4.8, z: -26.8, width: 3.2, depth: 1.9, stories: 2, storyH: 1.04, budget: Math.floor(manorBudget * 0.05), baseElev: 0.46, mistTint: 0.50 });
  emitManorHall({ x: 3.4, z: -30.4, width: 2.5, depth: 1.6, stories: 1, storyH: 0.94, budget: Math.floor(manorBudget * 0.03), baseElev: 0.40, mistTint: 0.74 });

  // Distant Misty Center Harbor Arch Bridge at the canal vanishing point!
  emitBridge({ x: 0.0, z: -32.2, span: 7.4, archH: 1.24, depth: 0.78, lanterns: 13, budget: Math.floor(bridgeBudget * 0.26), hasDock: false, mistTint: 0.62 });

  // Plane 4: 3-Tier Painterly Ink-Wash Karst Mountains with Sculpted Crags (三层青绿山水)
  emitMountains(mountainBudget);

  // Plane 5: 3D Particle-Sculpted Floating Pink-Peach Lotus Water Lanterns
  emitLotusLanterns(lotusBudget);

  // Rising Ambient Golden Stardust Embers
  for (let i = 0; i < dustBudget; i++) {
    const x = (rand() - 0.5) * 48;
    const y = WATER_Y + 0.5 + rand() * 14.5;
    const z = -30 + rand() * 32;
    const warm = rand() < 0.78;
    pushParticle(
      x,
      y,
      z,
      warm ? 1.0 : 0.48,
      warm ? 0.72 + rand() * 0.22 : 0.82,
      warm ? 0.28 + rand() * 0.2 : 1.0,
      4,
      0.65 + rand() * 0.75,
      0,
    );
  }

  // Mirrored Shimmering Lake Reflections (remaining budget ~12–16% via reservoir sampling!)
  let rCursor = 0;
  while (writeIdx < totalCount && reflCount > 0) {
    const k = rCursor++ % reflCount;
    const lantern = reflRole[k] === 6;
    const dy = (reflY[k] - WATER_Y) * (lantern ? 0.96 : 0.82);
    pushParticle(
      reflX[k] + spread() * 0.08,
      WATER_Y - 0.06 - dy,
      reflZ[k] + spread() * 0.12,
      reflR[k],
      reflG[k] * (lantern ? 0.72 : 0.92),
      reflB[k] * (lantern ? 0.38 : 0.85),
      reflRole[k],
      reflS[k] * 1.15,
      0,
    );
  }

  const result: RealmBuffers = { pos, info, tint };
  realmCache.set(totalCount, result);
  return result;
}

function particleLanternRealm(
  group: THREE.Group,
  preset: QualityPreset,
  u: GalaControls,
  galaIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  const count = { low: 110000, medium: 145000, high: 185000, ultra: 225000 }[preset.id];
  const realm = buildParticleRealm(count);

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
  const dust = mask(4);
  // Roles 5–7 distinguish general reflections, warm reflected lights and lotus wakes.
  const lanternRefl = mask(6);
  const wake = mask(7);
  const refl = mask(5).add(lanternRefl);
  const waterLight = lanternRefl.add(wake);

  const { time, bass, shock } = u;
  const wave = time.mul(0.92).add(phase);
  const life = fract(rnd.add(time.mul(size.mul(0.028).add(0.045))));

  // Responsive horizontal scaling on portrait screens while keeping landscape 1:1
  const scaledBase = vec3(basePos.x.mul(archSpan), basePos.y, basePos.z);

  // Subtle organic breathing, rising dust drift, and horizontal wave shimmer on mirrored reflections!
  const breath = sin(wave.add(h.mul(8))).mul(0.005).add(bass.mul(0.014)).add(1);
  const dustLift = life.mul(1.85).sub(0.55).mul(dust);
  // Neighbouring glints ride the same wave, with smaller random capillary ripples.
  const ripplePhase = scaledBase.y.mul(8.5).add(scaledBase.z.mul(3.8)).add(scaledBase.x.mul(0.84)).sub(time.mul(2.3));
  const crest = pulse(ripplePhase.add(phase.mul(0.28)));
  const reflRipple = sin(ripplePhase).mul(0.14).add(sin(wave).mul(0.06)).mul(refl);
  const bob = sin(wave.mul(1.15)).mul(0.022).mul(refl.oneMinus());

  const rested = vec3(
    scaledBase.x.mul(breath).add(reflRipple),
    scaledBase.y.add(dustLift).add(bob),
    scaledBase.z,
  );

  // Breathtaking Christmas-Tree-style stardust assembly intro (rising & coalescing from the lake mist!)
  const rising = smoothstep(0.0, 0.18, galaIntro);
  const flight = smoothstep(0.0, 0.34, galaIntro.sub(h.mul(0.48)).sub(rnd.mul(0.06)));
  const ignition = gaussian(galaIntro.sub(h.mul(0.48)).sub(0.24).mul(16.0)).mul(refl.oneMinus());
  const swirlA = flight.oneMinus().mul(h.mul(3.2).add(time.mul(1.4)).add(rnd.mul(2.0)));
  const originX = scaledBase.x.mul(0.72).add(cos(phase).mul(rnd.mul(3.4).add(0.8)));
  const originZ = scaledBase.z.add(sin(phase).mul(rnd.mul(2.6)));
  const originY = float(WATER_Y + 0.08).add(rising.mul(size).mul(0.18));
  const assembled = mix(vec3(originX, originY, originZ), rested, flight)
    .add(vec3(sin(swirlA).mul(1.4), float(0), cos(swirlA).mul(1.1)).mul(flight.mul(flight.oneMinus()).mul(3.2)));

  // Depth-independent pointer-ray starlight shimmer & gentle repulsion (works on pagodas, mountains & lotuses!)
  const hasHover = smoothstep(100, 500, length(u.pointer)).oneMinus();
  const rayDir = u.pointer.sub(cameraPosition).normalize();
  const relCam = assembled.sub(cameraPosition);
  const rayAlong = dot(relCam, rayDir);
  const rayPerp = relCam.sub(rayDir.mul(rayAlong));
  const attraction = exp(dot(rayPerp, rayPerp).mul(-0.24)).mul(smoothstep(0.0, 4.0, rayAlong)).mul(hasHover);
  const pos = assembled
    .add(rayPerp.mul(attraction.mul(0.28)))
    .mul(shock.mul(rnd.mul(0.018).add(0.008)).add(1));

  // Camera-tracked optical depth-of-field bokeh (always keeps hero pagodas & Palace Lantern razor-sharp!)
  const d = modelViewMatrix.mul(vec4(pos, 1)).z.negate().max(0.2);
  const focusDist = length(cameraPosition.sub(vec3(0, 0, -21.0)));
  const dofBlur = smoothstep(9.0, 34.0, abs(d.sub(focusDist)));
  const blur = clamp(dofBlur.add(refl.mul(0.45)), 0, 1).mul(waterLight.mul(0.52).oneMinus());

  const sparkle = pow(pulse(u.shimmer.mul(rnd.add(0.7)).add(phase)), 14);

  // Per-particle painterly color with true aerial perspective (near warm & crisp -> far cool misty cyan-indigo!)
  const aerial = smoothstep(38.0, 82.0, d);
  let col: Expr = mix(tintAttr.xyz, mix(tintAttr.xyz, u.secondary, 0.22), outline.mul(0.45));
  col = mix(col, mix(tintAttr.xyz, u.star, 0.35), diamond);
  col = mix(col, vec3(0.22, 0.46, 0.72), aerial.mul(0.38).mul(diamond.oneMinus()));
  u.uNyFlashPos.forEach((fPos, i) => {
    const fd = pos.sub(fPos);
    const atten = float(1).div(float(1).add(dot(fd, fd).mul(0.0032)));
    col = col.add(u.uNyFlashColor[i].mul(atten).mul(refl.mul(0.22).add(0.14)));
  });

  // Multi-role luminance hierarchy (exact Starfall cinema balance!)
  let gain: Expr = rnd.mul(0.34).add(0.12).mul(bass.mul(0.28).add(1));
  gain = mix(gain, rnd.mul(0.16).add(0.22).mul(bass.mul(0.45).add(1)), warmCore);
  gain = mix(gain, sparkle.mul(0.88).add(0.36), outline);
  gain = mix(gain, sparkle.mul(pow(rnd, 2.6)).mul(3.4).add(0.26), diamond);
  gain = mix(gain, sparkle.mul(0.62).add(0.18).mul(sin(life.mul(Math.PI))), dust);
  gain = mix(gain, rnd.mul(0.18).add(0.12).mul(pulse(wave.mul(2.1)).mul(0.35).add(0.75)), refl);
  gain = mix(gain, crest.mul(crest).mul(0.34).add(0.045).mul(rnd.mul(0.55).add(0.62)), waterLight);
  gain = gain.mul(aerial.mul(0.32).oneMinus());

  const hot = mix(col, vec3(1.0, 0.96, 0.88), smoothstep(0.75, 3.0, gain).mul(0.58));

  const diameter = float(0.128)
    .sub(warmCore.mul(0.012))
    .sub(outline.mul(0.022))
    .add(diamond.mul(sparkle.mul(pow(rnd, 4)).mul(0.28).add(0.02)))
    .add(refl.mul(0.04))
    .mul(size);

  const pixel = d.mul(u.worldPerPixel);
  const scale = clamp(diameter.mul(blur.mul(0.85).add(1)), pixel.mul(1.85), pixel.mul(64));

  const densityNorm = 0.68 * Math.pow(145000 / count, 0.70);
  const glow = hot
    .mul(gain)
    .add(vec3(1.0, 0.62, 0.22).mul(ignition.mul(0.72)))
    .add(u.star.mul(attraction.mul(0.38)))
    .mul(sin(wave.mul(1.3)).mul(0.14).add(1))
    .mul(densityNorm)
    .mul(rising)
    .mul(mix(0.06, 1.0, flight))
    .mul(smoothstep(0.6, 4.5, d))
    .mul(min(1, pow(diameter.div(pixel.mul(1.85)), 2)))
    .div(blur.mul(1.65).add(1));

  const realmSprites = sprites(
    'Particle-Painted Oriental Realm',
    count,
    pos,
    vec2(waterLight.mul(crest.mul(1.45).add(0.85)).add(1), waterLight.mul(0.32).oneMinus()).mul(scale),
    glow,
    starlight(varying(diamond), varying(blur.mul(0.72))),
  );
  realmSprites.renderOrder = 1;
  group.add(realmSprites);
}

// ---------------------------------------------------------------------------
// Layer 3: Sweeping Auspicious Celestial Silk Ribbons (祥云流光丝带 — inspired by Christmas ribbons!)
// ---------------------------------------------------------------------------
const FORMATION_Y = 5.35;
const FORMATION_Z = -15.2;

// Additive layers cannot occlude each other. Intersect the sightline with the
// drone plane so the opening follows the formation even when orbiting the lake.
function formationClearance(pos: Expr, lanternMix: UniformNode<number>) {
  const ray = pos.sub(cameraPosition);
  const plane = cameraPosition.xy.add(ray.xy.mul(cameraPosition.z.sub(FORMATION_Z).div(ray.z.negate().max(0.1))));
  const offset = abs(plane.sub(vec2(0, FORMATION_Y + 0.45)));
  const lantern = length(offset.div(vec2(3.65, 4.85)));
  const text = max(offset.x.div(6.65), offset.y.div(2.65));
  return smoothstep(0.98, 1.52, mix(text, lantern, lanternMix));
}

function auspiciousRibbons(
  group: THREE.Group,
  preset: QualityPreset,
  u: GalaControls,
  galaIntro: UniformNode<number>,
  archSpan: UniformNode<number>,
  lanternMix: UniformNode<number>,
) {
  const { time } = u;
  for (const side of [-1, 1]) {
    const tint = side > 0 ? mix(GOLD, u.ribbonA, 0.42) : mix(vec3(1.0, 0.36, 0.44), u.ribbonB, 0.42);
    // Graceful Dunhuang cloud-ribbon sweeping from Left Pagoda -> arching behind Palace Lantern -> Right Pagoda!
    const path = (h: Expr, spread: Expr) => {
      const s = h.sub(0.5).mul(2); // -1..1 across bay
      const x = s.mul(22.5).mul(archSpan);
      const arch = cos(s.mul(Math.PI * 0.5)).max(0).pow(1.25).mul(5.4);
      const undul = sin(h.mul(10.5).add(time.mul(side > 0 ? 0.42 : -0.36)).add(side)).mul(1.25);
      const y = float(WATER_Y + 3.2).add(arch).add(undul).add(side > 0 ? 1.0 : -0.45);
      const z = float(-21.0).add(sin(s.mul(Math.PI)).mul(3.4 * side)).add(cos(h.mul(7.0).sub(time.mul(0.32))).mul(1.6));
      const twist = sin(h.mul(14).add(time.mul(0.6))).mul(0.55);
      return vec3(x, y.add(spread.mul(cos(twist))), z.add(spread.mul(sin(twist))));
    };

    const reveal = (h: Expr) =>
      smoothstep(0.18, 0.48, galaIntro.sub(abs(h.sub(0.5)).mul(0.45)))
        .mul(smoothstep(0.0, 0.14, h))
        .mul(smoothstep(0.86, 1.0, h).oneMinus());

    const h = uv().x;
    const w = uv().y.mul(2).sub(1);
    const s = h.mul(96).sub(time.mul(2.1 * side));
    const f = w.add(sin(s.add(w.mul(3))).mul(sin(s.mul(0.25))).mul(0.14));
    const threads = pow(pulse(f.mul(16).add(sin(s.mul(0.38)))), 8);
    const seam = exp(abs(abs(w).sub(0.84)).mul(-20));
    const flash = pow(pulse(s.mul(0.45).add(f.mul(2))), 10);

    const silk = new THREE.MeshBasicNodeMaterial({ ...ADDITIVE, side: THREE.DoubleSide, forceSinglePass: true });
    const bandPos = path(h, w.mul(0.36).mul(pow(sin(h.mul(Math.PI)).max(0), 0.55)));
    silk.positionNode = bandPos;
    silk.colorNode = mix(tint, u.star, flash.mul(0.42))
      .mul(threads.mul(0.18).add(seam.mul(0.85)).add(exp(abs(f).mul(-9)).mul(0.44)).add(0.07))
      .mul(flash.mul(0.52).add(0.68).add(u.energy.mul(0.32)));
    silk.opacityNode = reveal(h).mul(varying(formationClearance(bandPos, lanternMix)))
      .mul(smoothstep(0.92, 1.0, abs(w)).oneMinus()).mul(side > 0 ? 0.46 : 0.34);

    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 256, 1), silk);
    band.name = side > 0 ? 'Auspicious Gold Silk Ribbon' : 'Auspicious Crimson Silk Ribbon';
    band.frustumCulled = false;
    band.renderOrder = 2;

    const pCount = Math.floor(preset.ribbonParticles * 0.22);
    const seed = seeds(pCount);
    const lift = fract(seed.x.add(time.mul(seed.y.mul(0.012).add(0.015)).mul(side)));
    const ph = seed.y.mul(410).add(time);
    const off = vec3(sin(ph), cos(ph), sin(seed.x.mul(271))).mul(pow(seed.y, 2.6).mul(0.48).add(0.08));
    const sparkPos = path(lift, float(0)).add(off);
    const dust = tint
      .mul(pow(pulse(ph.mul(2.0)), 8).mul(0.82).add(0.08))
      .mul(reveal(lift)).mul(formationClearance(sparkPos, lanternMix))
      .mul(3600 / Math.max(1, pCount));
    const ribbonSparks = sprites(
      side > 0 ? 'Gold Ribbon Stardust' : 'Crimson Ribbon Stardust',
      pCount,
      sparkPos,
      seed.z.mul(0.085).add(0.055),
      dust,
      starlight(float(0.35)),
    );
    ribbonSparks.renderOrder = 2;
    group.add(band, ribbonSparks);
  }
}

// ---------------------------------------------------------------------------
// Layer 4: Glassy Mirror Lake Floor + Soft Atmospheric Glow Plumes + Rising Bokeh Kongming Lanterns
// ---------------------------------------------------------------------------
function starfallMirrorLake(
  group: THREE.Group,
  preset: QualityPreset,
  u: GalaControls,
  lanternSurge: UniformNode<number>,
  archSpan: UniformNode<number>,
) {
  // Subtle dark glassy water surface catching firework flashes, ripple caustics, and shockwave rings
  const floor = new THREE.MeshBasicNodeMaterial(ADDITIVE);
  const p = positionWorld.xz;
  const t = u.time;

  const waves = mx_fractal_noise_float(vec3(p.x.mul(0.55), p.y.mul(3.2), t.mul(0.24)), 3, 2.05, 0.5);
  const capRipple = mx_fractal_noise_float(vec3(p.x.mul(1.85).add(t.mul(0.14)), p.y.mul(7.6).sub(t.mul(0.36)), t.mul(0.26)), 2);
  const swell = sin(p.y.mul(6.4).add(p.x.mul(0.55)).sub(t.mul(1.0))).mul(0.20)
    .add(sin(p.y.mul(11.2).sub(p.x.mul(0.95)).add(t.mul(0.78))).mul(0.09))
    .add(waves)
    .add(capRipple.mul(0.28));
  const glint = pow(clamp(swell.mul(0.75).add(0.48)), 3.4);
  const crispGlint = pow(clamp(swell.mul(0.88).add(0.46)), 8.6);
  const microGlitter = pow(clamp(capRipple.mul(0.92).add(0.42)), 14.0);

  const viewDir = positionWorld.sub(cameraPosition).normalize();
  // Grazing Schlick Fresnel for glossy night-water reflections
  const fresnel = pow(clamp(abs(viewDir.y)).oneMinus(), 3.6).mul(0.78).add(0.22);

  const dz = cameraPosition.z.sub(p.y).max(0.05);
  const view = p.sub(cameraPosition.xz).div(dz);
  const slope = cameraPosition.y.sub(WATER_Y).div(dz);
  const rayX = view.x.add(swell.mul(0.025));

  // Subtle concentric water caustics & shockwave pulse ring (inspired by Christmas frozenLake!)
  const lakeR = length(vec2(p.x.div(u.wideSpan.max(0.5)), p.y.add(14.0)));
  const caustics = pow(pulse(lakeR.mul(1.65).add(waves.mul(2.2)).sub(t.mul(1.25))), 9);
  const shockWave = gaussian(lakeR.sub(u.shock.oneMinus().mul(18)).mul(0.85)).mul(u.shock);

  // Soft warm ambient glow pools beneath the particle pagodas & central Palace Lantern
  const townDepth = cameraPosition.z.sub(-22.0);
  const townX = rayX.mul(townDepth).add(cameraPosition.x);
  const townAtten = exp(p.y.add(22).max(0).mul(-0.075));
  const pagGlow = gaussian(townX.add(archSpan.mul(13.6)).mul(0.26))
    .add(gaussian(townX.sub(archSpan.mul(14.0)).mul(0.26)))
    .add(gaussian(townX.mul(0.28)).mul(0.62));
  const warmLake = mix(AMBER, CHAMPAGNE, crispGlint)
    .mul(pagGlow)
    .mul(townAtten)
    .mul(glint.mul(1.25).add(microGlitter.mul(1.4)).add(0.08))
    .mul(lanternSurge.mul(0.35).add(0.65));

  let col: Expr = vec3(0.008, 0.020, 0.048)
    .mul(caustics.mul(0.9).add(0.28))
    .mul(exp(lakeR.mul(-0.048)))
    .add(warmLake.mul(fresnel))
    .add(u.star.mul(shockWave.mul(0.32)));

  // All 6 Dynamic Firework Flash streaks mirrored smoothly across the rippling water!
  u.uNyFlashPos.forEach((pos, i) => {
    const depth = cameraPosition.z.sub(pos.z);
    const dx = rayX.mul(depth).add(cameraPosition.x).sub(pos.x);
    const dy = slope.mul(depth).sub(cameraPosition.y.sub(WATER_Y)).sub(pos.y.sub(WATER_Y));
    const streak = gaussian(dx.mul(0.32)).mul(gaussian(dy.mul(0.062))).mul(glint.mul(2.85).add(0.07));
    const column = gaussian(dx.mul(0.66)).mul(crispGlint.mul(0.85).add(0.04));
    col = col.add(u.uNyFlashColor[i].mul(streak.add(column)).mul(fresnel));
  });

  const fadeEdge = smoothstep(32, 68, length(vec2(p.x, p.y.add(12)))).oneMinus();
  floor.colorNode = col;
  floor.opacityNode = fadeEdge;

  const lake = new THREE.Mesh(new THREE.PlaneGeometry(165, 92), floor);
  lake.name = 'Starfall Mirror Lake Floor';
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(0, WATER_Y, 12);
  lake.renderOrder = -50;
  group.add(lake);

  // Multi-depth atmospheric mist separating shoreline bridges (-18), canal mouth (-31), and karst mountain valleys (-44)!
  const soft = exp(dot(uv().sub(0.5), uv().sub(0.5)).mul(-18));
  const mistCount = { low: 36, medium: 48, high: 60, ultra: 74 }[preset.id];
  const ms = seeds(mistCount);
  const mx = fract(ms.x.add(t.mul(0.0038).mul(ms.w.mul(0.5).add(0.5)))).sub(0.5).mul(82);
  // Stratified Z bands: waterfront mist -> receding canal mist -> valley mountain fog
  const mz = mix(float(-17.5), float(-45.5), ms.z);
  const my = float(WATER_Y + 0.85).add(ms.z.mul(1.95)).add(ms.y.mul(1.15));
  const isWarmShore = smoothstep(0.28, 0.45, ms.z).oneMinus().mul(smoothstep(0.52, 0.58, ms.w));
  const mistTint = mix(MIST_BLUE.mul(ms.z.mul(0.09).add(0.10)), vec3(0.15, 0.068, 0.022), isWarmShore);
  const waterSoftFade = smoothstep(0.05, 0.38, uv().y);
  const plumes = sprites(
    'Multi-Layer Valley & Harbor Mist',
    mistCount,
    vec3(mx, my, mz),
    vec2(ms.w.mul(8.5).add(8.5).mul(ms.z.mul(0.55).add(1.0)), ms.y.mul(1.6).add(2.0)),
    mistTint,
    soft.mul(waterSoftFade),
  );
  plumes.renderOrder = -20;
  group.add(plumes);
}

// Rising Bokeh Kongming Sky Lanterns (万千霄灯 — Optical Depth-of-Field Bokeh!)
function kongmingSkyLanterns(
  group: THREE.Group, preset: QualityPreset, u: GalaControls,
  lanternSurge: UniformNode<number>, lanternMix: UniformNode<number>,
) {
  // 1. Hero rising rice-paper Kongming lanterns across near/mid/far depth strata
  const count = { low: 120, medium: 165, high: 215, ultra: 265 }[preset.id];
  const s = seeds(count);

  const speed = s.z.mul(0.014).add(0.011);
  const cycle = fract(s.y.add(u.time.mul(speed)));

  const zDepth = mix(float(-34), float(5.5), pow(s.w, 1.8));
  const spreadX = mix(float(29), float(14), smoothstep(-34, 5.5, zDepth)).mul(u.wideSpan);
  const baseX = s.x.sub(0.5).mul(2).mul(spreadX);
  const breeze = sin(u.time.mul(0.52).add(s.x.mul(27)).add(s.z.mul(11))).mul(1.05).mul(cycle.mul(0.65).add(0.35));

  const lx = baseX.add(breeze);
  const ly = cycle.mul(20.5).add(WATER_Y + 0.85);
  const lPos = vec3(lx, ly, zDepth);

  // Foreground depth-of-field bokeh softening (just like Christmas bokeh snow!)
  const depth = modelViewMatrix.mul(vec4(lPos, 1)).z.negate().max(1.0);
  const nearBokeh = smoothstep(4.0, 14.0, depth).oneMinus();

  const lifeFade = smoothstep(0.0, 0.10, cycle).mul(smoothstep(0.80, 1.0, cycle).oneMinus());
  const flicker = pulse(u.time.mul(5.6).add(s.w.mul(61))).mul(0.18).add(0.88).add(lanternSurge.mul(0.32));
  const scale = mix(float(0.30), float(0.88), pow(s.w, 1.35))
    .mul(s.z.mul(0.34).add(0.82))
    .mul(nearBokeh.mul(0.55).add(1.0))
    .mul(lifeFade);

  const q = uv().sub(0.5).mul(2);
  const r2 = dot(q, q);
  // Rounded paper shoulders, tapered mouth and a hot wick just above the bottom hoop.
  const paperY = q.y.mul(2.22);
  const paperX = abs(q.x).mul(3.18).div(paperY.mul(0.18).add(0.92));
  const shoulder = vec2(paperX, abs(paperY)).sub(0.62).max(0);
  const paper = smoothstep(0.26, 0.46, length(shoulder)).oneMinus();
  const paperCol = mix(vec3(1, 0.41, 0.042), vec3(0.78, 0.075, 0.012), smoothstep(-0.6, 0.96, paperY));
  const fold = gaussian(paperX.sub(0.58).mul(9)).mul(0.22).oneMinus();
  const hoop = gaussian(paperY.add(0.78).mul(10)).mul(0.48).oneMinus();
  const flame = gaussian(q.x.mul(9)).mul(gaussian(q.y.add(0.19).mul(7)));
  const aura = exp(r2.mul(-4.6)).mul(0.23);
  const crispLantern = paperCol.mul(paper.mul(fold).mul(hoop).add(aura)).add(CHAMPAGNE.mul(flame.mul(2.4)));
  const softBokeh = mix(paperCol, CHAMPAGNE, 0.45).mul(exp(r2.mul(-2.8)).mul(0.65));
  const shade = mix(crispLantern, softBokeh, varying(nearBokeh.mul(0.7)));

  const lanterns = sprites(
    'Rising Bokeh Kongming Lanterns',
    count,
    lPos,
    scale,
    vec3(lifeFade.mul(flicker).mul(formationClearance(lPos, lanternMix)).div(nearBokeh.mul(0.85).add(1))),
    shade,
  );
  lanterns.material.rotationNode = sin(u.time.mul(1.05).add(s.x.mul(23))).mul(0.11);
  lanterns.renderOrder = 3;
  group.add(lanterns);

  // 2. Distant "Sea of Thousands of Lanterns" rising through the misty valley
  const farCount = { low: 280, medium: 380, high: 480, ultra: 600 }[preset.id];
  const fs = seeds(farCount);
  const fCycle = fract(fs.y.add(u.time.mul(fs.z.mul(0.008).add(0.007))));
  const fx = fs.x.sub(0.5).mul(74).mul(u.wideSpan.max(0.75))
    .add(sin(u.time.mul(0.35).add(fs.w.mul(31))).mul(1.2));
  const fy = fCycle.mul(22).add(WATER_Y + 1.4);
  const fz = fs.w.mul(-18).sub(30);
  const fFade = smoothstep(0.0, 0.14, fCycle).mul(smoothstep(0.76, 1.0, fCycle).oneMinus());
  const fTwinkle = pulse(u.time.mul(3.8).add(fs.x.mul(91))).mul(0.28).add(0.72).add(lanternSurge.mul(0.35));
  const farPos = vec3(fx, fy, fz);
  const fCol = mix(AMBER, CHAMPAGNE, fs.z).mul(fFade).mul(fTwinkle).mul(formationClearance(farPos, lanternMix));
  const farLanterns = sprites(
    'Distant Sea of Lanterns',
    farCount,
    farPos,
    fs.z.mul(0.18).add(0.16).mul(fFade),
    fCol,
    starlight(),
  );
  farLanterns.renderOrder = -25;
  group.add(farLanterns);
}

// ---------------------------------------------------------------------------
// Layer 5: Dynamic Backlit Pyro Smoke + Detonation Flash & Acoustic Shockwave Rings
// ---------------------------------------------------------------------------
function pyroSmoke(group: THREE.Group, preset: QualityPreset, u: GalaControls) {
  const count = { low: 130, medium: 170, high: 210, ultra: 250 }[preset.id];
  const seed = seeds(count);
  const { node, buffer } = stream(count);
  buffer.array.fill(-100);
  let index = 0;

  const age = clamp(u.time.sub(node.w), 0, 7.2);
  const center = node.xyz.add(vec3(age.mul(0.36).add(seed.x.sub(0.5).mul(1.6)), age.mul(0.30), seed.y.sub(0.5).mul(1.4)));
  let tint: Expr = vec3(0.010, 0.014, 0.026);
  u.uNyFlashPos.forEach((pos, i) => {
    const d = center.sub(pos);
    tint = tint.add(u.uNyFlashColor[i].mul(exp(dot(d, d).mul(-0.042))).mul(0.055));
  });
  const r = length(uv().sub(0.5)).mul(2);
  const billow = mx_fractal_noise_float(vec3(uv().mul(3.6), varying(seed.z).mul(21).add(u.time.mul(0.15))), 3);
  const soft = smoothstep(0.12, 1.0, r).oneMinus().pow(1.5).mul(billow.add(0.54).max(0));
  const fade = smoothstep(0.0, 0.25, age).mul(smoothstep(1.2, 7.2, age).oneMinus());
  const smokeMesh = sprites(
    'Backlit pyro smoke',
    count,
    center,
    age.mul(0.68).add(2.6).mul(smoothstep(5.4, 7.2, age).oneMinus()),
    tint.mul(fade),
    soft,
  );
  smokeMesh.renderOrder = -15;
  group.add(smokeMesh);

  return {
    emit(x: number, y: number, z: number, birth: number, puffs = 9) {
      for (let i = 0; i < puffs; i++) {
        buffer.setXYZW(
          index,
          x + (Math.random() - 0.5) * 4.2,
          y + (Math.random() - 0.5) * 3.2,
          z + (Math.random() - 0.5) * 3.0,
          birth,
        );
        index = (index + 1) % count;
      }
      buffer.needsUpdate = true;
    },
    clear() {
      buffer.array.fill(-100);
      buffer.needsUpdate = true;
    },
  };
}

function shockRings(group: THREE.Group, u: GalaControls) {
  const capacity = 28;
  const origin = stream(capacity);
  const info = stream(capacity);
  origin.buffer.array.fill(-100);
  let cursor = 0;

  const elapsed = u.time.sub(origin.node.w);
  const active = smoothstep(-0.001, 0.005, elapsed).mul(smoothstep(0.48, 0.52, elapsed).oneMinus());
  const age = clamp(elapsed, 0, 0.55);
  const norm = clamp(age.div(0.46), 0, 1);

  const p = uv().sub(0.5).mul(2);
  const r = length(p);
  const vNorm = varying(norm);
  const vCol = varying(info.node.xyz);

  const flashEnv = exp(vNorm.mul(-12.0));
  const coreFlash = exp(r.mul(r).mul(-26)).mul(1.95).add(exp(r.mul(r).mul(-6.8)).mul(0.42));
  const glare = exp(abs(p.y).mul(-28)).mul(exp(abs(p.x).mul(-5.0))).mul(0.62);
  const ignition = mix(vCol, vec3(1.0, 0.96, 0.88), 0.58).mul(coreFlash.add(glare)).mul(flashEnv);

  const ringR = pow(vNorm, 0.58).mul(0.92).add(0.06);
  const billow = sin(p.x.mul(14).add(vNorm.mul(3))).mul(cos(p.y.mul(19).sub(p.x.mul(6))));
  const ringBand = gaussian(r.sub(ringR).add(billow.mul(0.025)).mul(19));
  const ringEnv = smoothstep(0.02, 0.14, vNorm).mul(vNorm.oneMinus().pow(1.85));
  const shockWave = mix(vCol, CHAMPAGNE, 0.26).mul(ringBand).mul(ringEnv).mul(smoothstep(-0.48, 0.68, billow)).mul(0.18);

  const quadSize = info.node.w.mul(float(1.65)).mul(active);
  const mesh = sprites(
    'Detonation flash & shock rings',
    capacity,
    origin.node.xyz,
    quadSize,
    vec3(active),
    ignition.add(shockWave),
  );
  mesh.renderOrder = 9;
  group.add(mesh);

  return {
    emit(x: number, y: number, z: number, birth: number, tint: THREE.Color, radius: number) {
      origin.buffer.setXYZW(cursor, x, y, z, birth);
      info.buffer.setXYZW(cursor, tint.r, tint.g, tint.b, radius);
      cursor = (cursor + 1) % capacity;
      origin.buffer.needsUpdate = info.buffer.needsUpdate = true;
    },
    clear() {
      origin.buffer.array.fill(-100);
      origin.buffer.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Layer 6: Ornate 3D Golden Palace Lantern Centerpiece & Drone Show (星穹宫灯 / 2027 / 祝福 / HNY)
// ---------------------------------------------------------------------------
function palaceLanternDrones(group: THREE.Group, preset: QualityPreset, u: GalaControls, lanternMix: UniformNode<number>) {
  const count = { low: 3200, medium: 4000, high: 4800, ultra: 5600 }[preset.id];
  const seed = seeds(count);
  const start = stream(count);
  const end = stream(count);
  const progress = uniform(1);
  const waveStart = uniform(-10);

  const blend = smoothstep(0, 1, progress);
  const base = mix(start.node.xyz, end.node.xyz, blend);
  const phase = seed.x.mul(TAU).add(u.time.mul(1.25));
  const hover = sin(u.time.mul(0.75).add(base.x.mul(0.24))).mul(0.11);
  const arc = blend.mul(blend.oneMinus()).mul(4);

  const rotY = u.time.mul(0.16).mul(lanternMix);
  const rotBase = vec3(
    base.x.mul(cos(rotY)).sub(base.z.mul(sin(rotY))),
    base.y,
    base.x.mul(sin(rotY)).add(base.z.mul(cos(rotY))),
  );
  const drop = smoothstep(1.85, 4.25, base.y.negate()).mul(lanternMix);
  const sway = sin(u.time.mul(1.65).add(base.y.mul(0.7))).mul(drop).mul(0.23);
  const pos = rotBase
    .add(vec3(cos(phase), sin(phase), cos(phase.mul(2))).mul(arc.mul(1.35).add(0.018)))
    .add(vec3(sway, hover.add(FORMATION_Y), FORMATION_Z));

  const waveAge = u.time.sub(waveStart);
  const waveX = fract(waveAge.mul(0.42)).mul(24).sub(12);
  const waveActive = smoothstep(2.0, 2.6, waveAge).oneMinus().max(0.22);
  const sweep = gaussian(base.x.sub(waveX).mul(0.52)).mul(waveActive);

  // Reuse the morph channel for lacquered silk (0), gilding/text (1) and flame (2).
  const material = mix(start.node.w, end.node.w, blend);
  const silk = material.oneMinus().max(0).mul(lanternMix);
  const wick = material.sub(1).max(0).mul(lanternMix);
  const flicker = pulse(u.time.mul(5.2).add(base.y.mul(2))).mul(0.25).add(0.85);
  const gilding = mix(GOLD, CHAMPAGNE, clamp(base.y.mul(0.14).add(0.38)));
  const ember = gaussian(base.y.sub(0.3).mul(0.95)).mul(flicker);
  const vermilion = mix(vec3(0.82, 0.012, 0.004), vec3(1.0, 0.065, 0.008), ember);
  const bodyCol = mix(mix(gilding, vermilion, silk), mix(AMBER, CHAMPAGNE, seed.y), wick);
  const twinkle = pow(pulse(phase.mul(2.4).add(seed.y.mul(58))), 10);
  const glow = mix(bodyCol, vec3(1.0, 0.96, 0.80), sweep.mul(0.33).mul(silk.oneMinus()))
    .mul(twinkle.mul(0.55).add(1.12).add(sweep.mul(0.56)).add(u.beat.mul(0.46)).add(u.energy.mul(0.32)))
    .mul(mix(float(1), flicker, wick));

  const droneSprites = sprites(
    'Celestial Palace Lantern Drones',
    count,
    pos,
    mix(float(0.158), float(0.136), lanternMix).add(silk.mul(0.054)).add(wick.mul(0.028)).add(sweep.mul(0.026)).add(u.bass.mul(0.025)),
    glow,
    starlight(float(0.55)),
  );
  droneSprites.renderOrder = 6;
  group.add(droneSprites);

  // Reflect the current formation, including custom messages, with coherent wave distortion.
  const mirroredY = float(2 * WATER_Y).sub(pos.y);
  const fraction = cameraPosition.y.sub(WATER_Y).div(cameraPosition.y.sub(mirroredY).max(0.1));
  const hit = mix(cameraPosition.xz, pos.xz, fraction);
  const wavePhase = hit.y.mul(8.4).add(sin(hit.x.mul(1.7).add(u.time))).sub(u.time.mul(1.8));
  const ripple = sin(wavePhase).add(sin(wavePhase.mul(2.43).add(hit.x)).mul(0.35));
  // r174 releases instance attributes with their geometry. Both passes must share that owner.
  const reflection = sprites(
    'Palace formation reflection', count,
    vec3(pos.x.add(ripple.mul(0.46)), mirroredY.add(ripple.mul(0.24)), pos.z),
    vec2(0.62, 0.094), glow.mul(pulse(wavePhase).mul(0.12).add(0.035)),
    exp(dot(uv().sub(0.5), uv().sub(0.5)).mul(-22)),
    droneSprites.geometry,
  );
  group.add(reflection);

  const labels = ['星穹宫灯', '2027', '新年快乐', 'HAPPY NEW YEAR'];
  let current = 0;

  function sampleText(label: string) {
    if (typeof document === 'undefined') {
      sampleOrnatePalaceLantern();
      return;
    }
    const canvas = document.createElement('canvas');
    const w = (canvas.width = 1280);
    const h = (canvas.height = 256);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      sampleOrnatePalaceLantern();
      return;
    }
    ctx.font = '900 192px "PingFang SC", "Arial Black", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const measured = Math.max(1, ctx.measureText(label).width);
    const scale = Math.min(1, (w - 40) / measured);
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.fillText(label, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const hits: number[] = [];
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        if (pixels[(y * w + x) * 4 + 3] > 110) hits.push(y * w + x);
      }
    }
    if (!hits.length && label !== '2027') {
      sampleText('2027');
      return;
    }
    const unit = Math.min(12.2 / Math.max(1, measured * scale), 0.025);
    for (let i = 0; i < count; i++) {
      const k = hits[Math.floor(((i + Math.random()) * hits.length) / count)] ?? 0;
      const px = ((k % w) - w * 0.5) * unit;
      const py = (h * 0.5 - Math.floor(k / w)) * unit + 0.8;
      end.buffer.setXYZW(i, px, py, (Math.random() - 0.5) * 0.22 - px * px * 0.01, 1);
    }
  }

  function sampleOrnatePalaceLantern() {
    const ribs = 8;
    const place = (index: number, r: number, y: number, angle: number, role: 0 | 1 | 2) => {
      end.buffer.setXYZW(index, r * Math.cos(angle), y, r * Math.sin(angle) * 0.84, role);
    };
    for (let i = 0; i < count; i++) {
      const f = i / count;
      const a = Math.random() * TAU;
      const t = Math.random();
      const corner = (i % ribs) * TAU / ribs;

      if (f < 0.18) {
        // Eight swept ridges meet a scalloped, upturned eave.
        const rim = f > 0.12;
        const radius = rim ? 1 : t;
        const curl = Math.max(0, (radius - 0.62) / 0.38) ** 2;
        const tip = rim ? (1 + Math.cos(a * ribs)) * 0.5 : 1;
        place(i, radius * (2.84 + 0.72 * tip), 3.58 - 1.62 * radius + curl * (0.14 + 0.55 * tip), rim ? a : corner, 1);
      } else if (f < 0.63) {
        const rib = f < 0.28;
        const radius = 1.68 + 0.24 * t + 0.72 * Math.sin(t * Math.PI);
        const pleat = 0.95 + 0.025 * Math.cos(a * ribs * 2);
        place(i, radius * (rib ? 1 : pleat), -1.23 + t * 3.26, rib ? corner : a, rib ? 1 : 0);
      } else if (f < 0.76) {
        // Narrow twin collars and a tapered lotus seat.
        const tier = i % 4;
        const y = tier === 0 ? 2.04 : tier === 1 ? -1.24 : tier === 2 ? -1.46 : -1.76;
        const r = tier === 0 ? 2.24 : tier === 1 ? 1.82 : tier === 2 ? 1.55 : 1.12;
        place(i, r, y + (t - 0.5) * 0.055, a, tier === 2 ? 0 : 1);
      } else if (f < 0.82) {
        const radius = Math.sin(Math.PI * t) * (0.68 - 0.42 * t) * Math.sqrt(Math.random());
        place(i, radius, -0.62 + t * 2.05, a, 2);
      } else if (f < 0.94) {
        // A gold knot above separate silk strands with gilt tips.
        if (f < 0.85) place(i, 0.24 * Math.sin(t * Math.PI), -1.76 - t * 0.56, a, 1);
        else place(i, 0.10 + t * 0.35, -2.32 - t * (1.94 + 0.18 * Math.cos(corner * 3)), corner, t > 0.9 || i % 4 === 0 ? 1 : 0);
      } else {
        const r = (1 - t) * 0.42 * (1 + 0.35 * Math.sin(t * Math.PI * 3));
        place(i, r, 3.58 + t * 1.15, a, 1);
      }
    }
  }

  function select(index: number, reveal = false) {
    const fraction = THREE.MathUtils.smoothstep(progress.value, 0, 1);
    const from = start.buffer.array;
    const to = end.buffer.array;
    for (let i = 0; i < from.length; i++) from[i] += (to[i] - from[i]) * fraction;
    current = index;
    if (index === 0) sampleOrnatePalaceLantern();
    else sampleText(labels[index]);
    if (reveal) {
      for (let i = 0; i < count; i++) {
        const tx = end.buffer.getX(i);
        const ty = end.buffer.getY(i);
        const tz = end.buffer.getZ(i);
        start.buffer.setXYZW(i, tx + (Math.random() - 0.5) * 2.6, ty - 2.2 + (Math.random() - 0.5) * 1.5, tz - Math.random() * 2.2, end.buffer.getW(i));
      }
    }
    start.buffer.needsUpdate = end.buffer.needsUpdate = true;
    progress.value = reveal ? 0.82 : 0;
    waveStart.value = u.time.value;
    return labels[index];
  }

  let autoCycleTimer = 0;
  return {
    opening() {
      autoCycleTimer = 0;
      lanternMix.value = 1;
      return select(0, true);
    },
    next() {
      autoCycleTimer = 0;
      return select((current + 1) % 4);
    },
    blessing(text: string) {
      autoCycleTimer = 0;
      labels[2] = text.trim() || '新年快乐';
      select(2);
    },
    update(dt: number) {
      progress.value = Math.min(1, progress.value + dt * (progress.value >= 0.68 ? 0.24 : 0.62));
      lanternMix.value = THREE.MathUtils.damp(lanternMix.value, current === 0 ? 1 : 0, 3.0, dt);
      autoCycleTimer += dt;
      if (autoCycleTimer >= 22) {
        autoCycleTimer = 0;
        select((current + 1) % 4);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Layer 7: Master Traditional Hanabi Pyrotechnics (Velocity-Aligned Continuous Comet Streaks)
// ---------------------------------------------------------------------------
export const HANABI_PATTERNS = [
  'kamuro',
  'double-pistil',
  'willow',
  'brocade',
  'crossette',
  'crackle-palm',
  'saturn',
  'heart',
  'star',
] as const;
export type HanabiPattern = (typeof HANABI_PATTERNS)[number];

const ORIENTAL_JEWELS = [
  new THREE.Color(0xff3456), // Imperial crimson-rose
  new THREE.Color(0x2effa4), // Jade-barium emerald
  new THREE.Color(0xff9f38), // Molten imperial amber
  new THREE.Color(0xff649c), // Peony sakura pink
  new THREE.Color(0x46d8ff), // Moonlit turquoise-sapphire
  new THREE.Color(0xc276ff), // Royal orchid violet
];
const GOLD_COL = new THREE.Color(1.0, 0.64, 0.20);
const IVORY_COL = new THREE.Color(1.0, 0.91, 0.64);
const KAMURO_END = new THREE.Color(0.95, 0.34, 0.06);
const CRACKLE_WHITE = new THREE.Color(1.0, 0.96, 0.86);

interface PendingShell {
  x: number;
  y: number;
  z: number;
  kind: HanabiPattern;
  at: number;
  audible: boolean;
  power: number;
  primary: THREE.Color;
  secondary: THREE.Color;
}

export function createNewYearGala(
  group: THREE.Group,
  u: GalaControls,
  preset: QualityPreset,
  sound: SoundEngineAPI,
  onState?: ExperienceCallbacks['onFireworksStateChange'],
): HarborGalaController {
  const lanternSurge = uniform(0);
  const galaIntro = uniform(1);
  const archSpan = uniform(1);
  const lanternMix = uniform(1);

  // Build 100% unified Starfall particle-painted Oriental Lantern Rite world!
  lanternNightSky(group, preset, u);
  starfallMirrorLake(group, preset, u, lanternSurge, archSpan);
  particleLanternRealm(group, preset, u, galaIntro, archSpan);
  auspiciousRibbons(group, preset, u, galaIntro, archSpan, lanternMix);
  kongmingSkyLanterns(group, preset, u, lanternSurge, lanternMix);
  const smoke = pyroSmoke(group, preset, u);
  const rings = shockRings(group, u);
  const drones = palaceLanternDrones(group, preset, u, lanternMix);

  // Analytical Velocity-Aligned Comet Streak Ring Buffer (Zero dot-beading, exact head pivot!)
  const density = { low: 0.68, medium: 0.86, high: 1.0, ultra: 1.22 }[preset.id];
  const capacity = { low: 18000, medium: 24000, high: 30000, ultra: 36000 }[preset.id];

  const origin = stream(capacity);
  const motion = stream(capacity);
  const colorA = stream(capacity);
  const colorB = stream(capacity);
  const meta = stream(capacity);

  const elapsed = u.time.sub(origin.node.w);
  const life = motion.node.w.max(0.001);
  const alive = smoothstep(-0.001, 0.002, elapsed).mul(smoothstep(life, life.add(0.02), elapsed).oneMinus());
  const age = clamp(elapsed, 0, life);
  const tNorm = age.div(life);

  const drag = meta.node.x.max(0.15);
  const gravity = meta.node.y;
  const style = meta.node.z;
  const seed = meta.node.w;

  const decay = exp(age.mul(drag).negate());
  const travel = decay.oneMinus().div(drag);
  const breeze = smoothstep(2.0, 2.5, style).oneMinus().mul(age.mul(age)).mul(0.034);
  const pos = origin.node.xyz
    .add(motion.node.xyz.mul(travel))
    .sub(vec3(0, age.mul(age).mul(gravity).mul(0.5), 0))
    .add(vec3(sin(seed.mul(41).add(age.mul(2.4))).add(0.35), float(0), cos(seed.mul(33).add(age.mul(2.1)))).mul(breeze));

  const velWorld = motion.node.xyz.mul(decay).sub(vec3(0, age.mul(gravity), 0));
  const viewPos = modelViewMatrix.mul(vec4(pos, 1));
  const viewVel = modelViewMatrix.mul(vec4(velWorld, 0));
  const depth = viewPos.z.negate().max(1);
  // Include the radial component of perspective motion, especially on the sides of the frame.
  const vel2D = viewVel.xy.add(viewPos.xy.mul(viewVel.z.div(depth)));
  const speed2D = length(vel2D);

  const isRocket = smoothstep(2.5, 2.9, style);
  const isCrackle = smoothstep(1.5, 1.8, style).mul(isRocket.oneMinus());
  const isKamuro = smoothstep(0.5, 0.8, style).mul(smoothstep(1.2, 1.5, style).oneMinus());

  // Keep the head round. Limit the shutter interval at ignition and shorten cooling trails.
  const pixel = depth.mul(u.worldPerPixel);
  const cooling = smoothstep(0.35, 0.92, tNorm).mul(isRocket.oneMinus());
  const thickness = max(colorA.node.w.mul(cooling.mul(-0.32).add(1)), pixel.mul(2.55));
  const shutter = min(age, colorB.node.w).mul(cooling.mul(-0.66).add(1));
  const streakLen = clamp(speed2D.mul(shutter), thickness.mul(2.2), float(3.8));

  const waterClip = smoothstep(WATER_Y - 0.05, WATER_Y + 0.35, pos.y);
  const burstFade = smoothstep(0.58, 1.0, tNorm).oneMinus();
  const fade = mix(burstFade, float(1.0), isRocket).mul(alive).mul(waterClip);

  const shimmerWave = sin(age.mul(36).add(seed.mul(97)));
  const classicTwinkle = mix(float(1.0), shimmerWave.mul(0.28).add(0.84), smoothstep(0.32, 0.85, tNorm));
  const kamuroGlitter = mix(
    float(1.0),
    pow(shimmerWave.mul(0.5).add(0.5), 3.0).mul(1.25).add(0.32),
    smoothstep(0.24, 0.82, tNorm),
  );
  const cracklePulse = smoothstep(0.42, 0.56, sin(age.mul(58).add(seed.mul(131)))).mul(1.75).add(0.06);
  const crackleGlitter = mix(float(1.0), cracklePulse, smoothstep(0.14, 0.44, tNorm));

  let glitter: Expr = mix(classicTwinkle, kamuroGlitter, isKamuro);
  glitter = mix(glitter, crackleGlitter, isCrackle);
  glitter = mix(glitter, float(1.15), isRocket);

  const pigment = mix(colorA.node.xyz, colorB.node.xyz, smoothstep(0.24, 0.72, tNorm));
  const hotFlash = exp(age.mul(-9.5)).mul(0.52);
  const separation = smoothstep(0.04, 0.82, age);
  const intensity = mix(separation.mul(0.52).add(0.22), float(1), max(isRocket, isCrackle));
  const clearance = formationClearance(pos, lanternMix);
  const contrast = mix(mix(float(0.16), float(0.64), lanternMix), float(1), clearance);
  const finalCol = mix(pigment, vec3(1.0, 0.96, 0.88), hotFlash).mul(fade).mul(glitter).mul(intensity).mul(contrast);

  const vSeed = varying(seed);
  const vKamuro = varying(isKamuro);
  const qx = uv().x;
  const qy = uv().y.sub(0.5).mul(2);

  const headX = qx.sub(0.84).mul(varying(streakLen.div(thickness).mul(1.75).min(42)));
  const headR2 = headX.mul(headX).add(qy.mul(qy).mul(1.35));
  const headCore = exp(headR2.mul(-4.5)).mul(1.85).add(exp(headR2.mul(-1.4)).mul(0.46));
  const headGlare = exp(abs(qy).mul(-16)).mul(exp(abs(headX).mul(-3.2))).mul(0.38);

  const tailMask = smoothstep(0.74, 0.88, qx).oneMinus().mul(smoothstep(0.0, 0.14, qx));
  const taper = clamp(qx.div(0.84));
  const tailProfile = gaussian(qy.mul(taper.mul(-2.4).add(5.6))).mul(pow(taper, 1.65));
  const charcoalGrain = sin(qx.mul(52).add(vSeed.mul(113))).mul(0.24).add(0.84);
  const grainMix = mix(float(1.0), charcoalGrain, vKamuro.mul(0.85).add(0.22));
  const streakShape = headCore.add(headGlare).add(tailProfile.mul(tailMask).mul(grainMix).mul(0.78));

  const pyroMesh = sprites(
    'Lantern Rite • Master Hanabi Streaks',
    capacity,
    pos,
    vec2(streakLen, thickness).mul(alive),
    finalCol,
    streakShape,
  );
  pyroMesh.center.set(0.84, 0.5);
  pyroMesh.material.rotationNode = atan(vel2D.y, vel2D.x.add(0.00001));
  pyroMesh.renderOrder = 10;
  group.add(pyroMesh);

  let cursor = 0;
  let dirty = false;
  let flashSlot = 0;
  let sequence = 0;

  const portraitWeight = () => 1 - THREE.MathUtils.smoothstep(u.wideSpan.value, 0.52, 0.90);
  const choreoSpan = () => u.wideSpan.value * (1 - 0.12 * portraitWeight());

  function emitSpark(
    x: number,
    y: number,
    z: number,
    birth: number,
    vx: number,
    vy: number,
    vz: number,
    duration: number,
    cA: THREE.Color,
    cB: THREE.Color,
    power: number,
    thick: number,
    stretch: number,
    dragVal: number,
    gravVal: number,
    styleVal: number,
  ) {
    origin.buffer.setXYZW(cursor, x, y, z, birth);
    motion.buffer.setXYZW(cursor, vx, vy, vz, duration);
    colorA.buffer.setXYZW(cursor, cA.r * power, cA.g * power, cA.b * power, thick);
    colorB.buffer.setXYZW(cursor, cB.r * power, cB.g * power, cB.b * power, stretch);
    meta.buffer.setXYZW(cursor, dragVal, gravVal, styleVal, Math.random());
    cursor = (cursor + 1) % capacity;
    dirty = true;
  }

  function uploadSparks() {
    if (!dirty) return;
    origin.buffer.needsUpdate =
      motion.buffer.needsUpdate =
      colorA.buffer.needsUpdate =
      colorB.buffer.needsUpdate =
      meta.buffer.needsUpdate =
        true;
    dirty = false;
  }

  function pickOrientalPair(index: number): [THREE.Color, THREE.Color] {
    const mode = index % 5;
    if (mode === 0) return [ORIENTAL_JEWELS[0], GOLD_COL];
    if (mode === 1) return [ORIENTAL_JEWELS[1], IVORY_COL];
    if (mode === 2) return [u.primary.value.clone(), u.secondary.value.clone()];
    if (mode === 3) return [ORIENTAL_JEWELS[3], ORIENTAL_JEWELS[2]];
    return [ORIENTAL_JEWELS[4], ORIENTAL_JEWELS[0]];
  }

  function burst(
    x: number,
    y: number,
    z: number,
    kind: HanabiPattern,
    birth: number,
    power = 1.0,
    primary?: THREE.Color,
    secondary?: THREE.Color,
  ) {
    const [pairA, pairB] = pickOrientalPair(sequence++);
    const cA = primary ?? pairA;
    const cB = secondary ?? pairB;

    const isKamuro = kind === 'kamuro';
    const isWillow = kind === 'willow';
    const isBrocade = kind === 'brocade';
    const isDoublePistil = kind === 'double-pistil';
    const isCrossette = kind === 'crossette';
    const isCracklePalm = kind === 'crackle-palm';

    // Leave a clear central lane for the formation when both wings share a portrait frame.
    power *= 1 - 0.38 * portraitWeight();

    const flashCol = isKamuro || isWillow || isCracklePalm ? GOLD_COL : cA;
    u.uNyFlashPos[flashSlot].value.set(x, y, z);
    u.uNyFlashColor[flashSlot].value.copy(flashCol).multiplyScalar(1.32 * power);
    flashSlot = (flashSlot + 1) % u.uNyFlashPos.length;
    u.flash.value = Math.max(u.flash.value, Math.min(0.55, 0.34 * power));
    u.shock.value = Math.max(u.shock.value, Math.min(0.48, 0.28 * power));

    rings.emit(x, y, z, birth, flashCol, (isKamuro ? 7.2 : isDoublePistil ? 6.4 : 5.4) * power);
    smoke.emit(x, y, z, birth, isKamuro || isDoublePistil ? 11 : 7);

    const rot = (Math.random() - 0.5) * 0.7;
    const goldenAngle = 2.39996323;

    if (isCracklePalm) {
      const fronds = Math.round(14 * density);
      for (let i = 0; i < fronds; i++) {
        const yDir = 1 - (2 * (i + 0.5)) / fronds;
        const r = Math.sqrt(Math.max(0, 1 - yDir * yDir));
        const ang = i * goldenAngle + rot;
        const speed = (6.8 + Math.random() * 1.1) * power;
        const vx = Math.cos(ang) * r * speed;
        const vy = (yDir * 0.78 + 0.25) * speed;
        const vz = Math.sin(ang) * r * speed;
        const dragV = 1.22, gravV = 2.55, lifeV = 1.45 + Math.random() * 0.25;
        for (let seg = 0; seg < 3; seg++) {
          emitSpark(
            x, y, z, birth + seg * 0.075, vx, vy, vz, lifeV,
            seg === 0 ? IVORY_COL : GOLD_COL, KAMURO_END,
            seg === 0 ? 2.65 : 1.42 * (1 - seg * 0.24),
            seg === 0 ? 0.16 : 0.11, 0.28, dragV, gravV, 1,
          );
        }
        const tTip = lifeV * 0.78;
        const dTip = (1 - Math.exp(-dragV * tTip)) / dragV;
        const tx = x + vx * dTip;
        const ty = y + vy * dTip - 0.5 * gravV * tTip * tTip;
        const tz = z + vz * dTip;
        const eggs = Math.round(9 * density);
        for (let j = 0; j < eggs; j++) {
          const ea = Math.random() * TAU;
          const ez = Math.random() * 2 - 1;
          const er = Math.sqrt(1 - ez * ez);
          const es = 1.6 + Math.random() * 2.1;
          emitSpark(
            tx, ty, tz, birth + tTip + Math.random() * 0.12,
            Math.cos(ea) * er * es, Math.sin(ea) * er * es, ez * es,
            0.72 + Math.random() * 0.42, CRACKLE_WHITE, IVORY_COL,
            2.85, 0.11, 0.11, 1.85, 2.2, 2,
          );
        }
      }
      uploadSparks();
      return;
    }

    const baseSpokes = isCrossette
      ? 36
      : isKamuro
        ? 235
        : isDoublePistil
          ? 210
          : isBrocade
            ? 200
            : isWillow
              ? 165
              : 175;
    const spokes = Math.round(baseSpokes * density * Math.min(1.15, power));
    const segs = isKamuro ? 3 : 2;
    const dragVal = isKamuro ? 1.04 : isWillow ? 0.98 : isBrocade ? 1.48 : 1.28;
    const gravVal = isKamuro ? 2.55 : isWillow ? 2.45 : isBrocade ? 1.85 : 1.52;
    const stretch = isKamuro ? 0.34 : isWillow ? 0.32 : isBrocade ? 0.25 : 0.21;
    const styleVal = isKamuro || isWillow ? 1 : 0;

    for (let i = 0; i < spokes; i++) {
      const f = i / spokes;
      const yDir = 1 - (2 * (i + 0.5)) / spokes;
      const r = Math.sqrt(Math.max(0, 1 - yDir * yDir));
      const ang = i * goldenAngle;
      let dx = Math.cos(ang) * r;
      let dy = yDir;
      let dz = Math.sin(ang) * r;

      let speed = (isKamuro ? 8.8 : isWillow ? 6.9 : isBrocade ? 8.2 : 7.3) * power * (0.93 + Math.random() * 0.14);
      let lifeVal = (isKamuro ? 3.25 : isWillow ? 3.05 : isBrocade ? 2.35 : 1.95) + (Math.random() - 0.5) * 0.38;
      let sA = isKamuro || isWillow ? IVORY_COL : cA;
      let sB = isKamuro || isWillow ? KAMURO_END : isDoublePistil ? cB : cA;
      const sStyle = styleVal;

      if (kind === 'kamuro') {
        dy = dy * 0.86 + 0.18;
        if (i % 5 === 0) {
          speed *= 0.66;
          sA = GOLD_COL;
        }
      } else if (kind === 'willow') {
        dy = dy * 0.8 + 0.28;
      } else if (kind === 'brocade') {
        sA = i % 3 === 0 ? cA : GOLD_COL;
        sB = i % 3 === 0 ? cB : KAMURO_END;
        if (i % 3 === 0) speed *= 0.62;
      } else if (kind === 'saturn') {
        if (i % 2 === 0) {
          const a = TAU * f;
          const tilt = 0.38;
          dx = Math.cos(a) * Math.cos(rot) - Math.sin(a) * tilt * Math.sin(rot);
          dy = Math.cos(a) * Math.sin(rot) + Math.sin(a) * tilt * Math.cos(rot);
          dz = Math.sin(a) * Math.sqrt(1 - tilt * tilt);
          speed = 7.9 * power;
          sA = cA;
          sB = cB;
        } else {
          speed *= 0.46;
          sA = IVORY_COL;
          sB = GOLD_COL;
        }
      } else if (kind === 'heart') {
        const a = TAU * f;
        dx = Math.sin(a) ** 3;
        dy = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16;
        dz = (Math.random() - 0.5) * 0.08;
        speed = (i % 4 === 0 ? 4.4 : 6.1) * power;
        sA = i % 4 === 0 ? IVORY_COL : ORIENTAL_JEWELS[0];
        sB = ORIENTAL_JEWELS[3];
      } else if (kind === 'star') {
        const edge = f * 10;
        const k = Math.floor(edge);
        const frac = edge - k;
        const a0 = (k * TAU) / 10;
        const a1 = a0 + TAU / 10;
        const p0 = (1 - frac) * (k % 2 ? 0.44 : 1);
        const p1 = frac * (k % 2 ? 1 : 0.44);
        dx = Math.sin(a0) * p0 + Math.sin(a1) * p1;
        dy = Math.cos(a0) * p0 + Math.cos(a1) * p1;
        dz = (Math.random() - 0.5) * 0.07;
        speed = 7.4 * power;
        sA = IVORY_COL;
        sB = GOLD_COL;
      } else if (kind === 'crossette') {
        lifeVal = 0.66 + Math.random() * 0.16;
        sA = cA;
        sB = IVORY_COL;
      }

      const vx = dx * speed;
      const vy = dy * speed;
      const vz = dz * speed;

      for (let seg = 0; seg < segs; seg++) {
        const dtSeg = seg * (isKamuro ? 0.145 : isWillow ? 0.13 : 0.07);
        const segPow = seg === 0 ? (isKamuro ? 2.55 : 2.35) : 1.32 * (1 - seg * 0.28);
        const segThick = seg === 0 ? (isCrossette ? 0.16 : 0.125) : 0.088;
        emitSpark(
          x, y, z, birth + dtSeg, vx, vy, vz, lifeVal,
          sA, sB, segPow, segThick, stretch, dragVal, gravVal, sStyle,
        );
      }

      if (isCrossette) {
        const tSplit = lifeVal * 0.88;
        const dSplit = (1 - Math.exp(-dragVal * tSplit)) / dragVal;
        const sx = x + vx * dSplit;
        const sy = y + vy * dSplit - 0.5 * gravVal * tSplit * tSplit;
        const sz = z + vz * dSplit;
        for (let j = 0; j < 4; j++) {
          const sa = ang + (j * TAU) / 4;
          const sp = 2.65 * power;
          emitSpark(
            sx, sy, sz, birth + tSplit,
            vx * 0.25 + Math.cos(sa) * sp,
            vy * 0.25 + Math.sin(sa) * sp,
            vz * 0.25 + (Math.random() - 0.5) * 1.4,
            0.95 + Math.random() * 0.25,
            cB, IVORY_COL, 2.35, 0.105, 0.18, 1.55, 2.2, 2,
          );
        }
      }
    }

    if (isDoublePistil) {
      const pistilCount = Math.round(95 * density * power);
      for (let i = 0; i < pistilCount; i++) {
        const yDir = 1 - (2 * (i + 0.5)) / pistilCount;
        const r = Math.sqrt(Math.max(0, 1 - yDir * yDir));
        const ang = i * goldenAngle;
        const spd = 4.1 * power * (0.92 + Math.random() * 0.16);
        emitSpark(
          x, y, z, birth + 0.04,
          Math.cos(ang) * r * spd,
          yDir * spd,
          Math.sin(ang) * r * spd,
          1.52 + Math.random() * 0.24,
          cB, IVORY_COL, 2.45, 0.105, 0.16, 1.42, 1.45, 2,
        );
      }
    }

    uploadSparks();
  }

  const scheduled: PendingShell[] = [];
  const pending: PendingShell[] = [];

  function launch(
    rawX: number,
    rawY: number,
    rawZ: number,
    kind: HanabiPattern = HANABI_PATTERNS[sequence % HANABI_PATTERNS.length],
    audible = true,
    power = 1.0,
    primary?: THREE.Color,
    secondary?: THREE.Color,
    delay = 0,
  ) {
    const [pA, pB] = pickOrientalPair(sequence++);
    const shell = {
      x: THREE.MathUtils.clamp(rawX, -28, 28),
      y: THREE.MathUtils.clamp(rawY, 1.2, 12.2),
      z: THREE.MathUtils.clamp(rawZ, -24, -10),
      kind, audible, power, at: u.time.value + delay,
      primary: primary ?? pA,
      secondary: secondary ?? pB,
    };
    if (delay > 0) scheduled.push(shell);
    else ignite(shell);
  }

  function ignite(shell: PendingShell) {
    const { x, y, z, at: liftOff } = shell;
    const ox = x * 0.72 + (x < 0 ? -1.4 : 1.4);
    const oy = WATER_Y + 0.6;
    const oz = z - 4.2;

    const duration = THREE.MathUtils.clamp(0.76 + (y - WATER_Y) * 0.022, 0.68, 1.18);
    const dragV = 0.78;
    const gravV = 3.2;
    const factor = dragV / (1 - Math.exp(-dragV * duration));
    const vx = (x - ox) * factor;
    const vy = (y - oy + 0.5 * gravV * duration * duration) * factor;
    const vz = (z - oz) * factor;

    emitSpark(ox, oy, oz, liftOff, vx, vy, vz, duration, IVORY_COL, GOLD_COL, 3.2, 0.15, 0.34, dragV, gravV, 3);
    const tailEmbers = Math.round(28 * density);
    for (let i = 0; i < tailEmbers; i++) {
      const f = i / tailEmbers;
      const tE = f * duration;
      const dE = (1 - Math.exp(-dragV * tE)) / dragV;
      emitSpark(
        ox + vx * dE,
        oy + vy * dE - 0.5 * gravV * tE * tE,
        oz + vz * dE,
        liftOff + tE,
        (Math.random() - 0.5) * 0.72,
        (Math.random() - 0.5) * 0.72,
        (Math.random() - 0.5) * 0.48,
        0.34 + Math.random() * 0.32,
        GOLD_COL,
        KAMURO_END,
        1.45,
        0.07,
        0.12,
        1.45,
        2.8,
        1,
      );
    }
    uploadSparks();

    shell.at = liftOff + duration;
    pending.push(shell);
    if (shell.audible) sound.playFireworkLaunch();
  }

  let nextEvent = 0;
  let showEnd = 0;
  let salvoStep = 0;
  let ambientBeat = 0;
  let introClock = 0;
  const INTRO_DUR = 2.8;

  function fireSalvoWave() {
    const span = choreoSpan();
    const phase = salvoStep++ % 4;
    // Raise the wings on narrow screens so even the widest blessing has room.
    const lift = 3.0 * portraitWeight();
    if (phase === 0) {
      launch(-13.4 * span, 8.4 + lift, -16.2, 'kamuro', true, 1.08, GOLD_COL, KAMURO_END);
      launch(13.4 * span, 7.2 + lift, -17.8, 'double-pistil', false, 0.88, ORIENTAL_JEWELS[0], GOLD_COL, 0.32);
    } else if (phase === 1) {
      launch(14.2 * span, 8.8 + lift, -15.5, 'willow', true, 1.06);
      launch(-12.6 * span, 5.2 + lift, -18.5, 'crackle-palm', false, 0.78, GOLD_COL, IVORY_COL, 0.38);
    } else if (phase === 2) {
      launch(-12.4 * span, 8.6 + lift, -16.5, 'crossette', true, 0.94, ORIENTAL_JEWELS[3], IVORY_COL);
      launch(12.4 * span, 8.6 + lift, -16.5, 'crossette', false, 0.94, ORIENTAL_JEWELS[1], GOLD_COL);
    } else {
      launch(-14.2 * span, 8.4 + lift, -15.8, 'kamuro', true, 1.12, GOLD_COL, KAMURO_END);
      launch(14.2 * span, 8.4 + lift, -15.8, 'kamuro', false, 1.12, GOLD_COL, KAMURO_END);
      launch(-10.6 * span, 9.6 + lift, -17.2, 'star', false, 0.76, IVORY_COL, GOLD_COL, 0.48);
      launch(10.6 * span, 9.6 + lift, -17.2, 'heart', false, 0.80, ORIENTAL_JEWELS[0], ORIENTAL_JEWELS[3], 0.48);
    }
  }

  function stopShow() {
    scheduled.length = 0;
    if (showEnd) {
      showEnd = 0;
      onState?.(false);
    }
  }

  function opening() {
    stopShow();
    pending.length = 0;
    flashSlot = 0;
    for (const color of u.uNyFlashColor) color.value.setScalar(0);
    origin.buffer.array.fill(-100);
    motion.buffer.array.fill(0);
    colorA.buffer.array.fill(0);
    colorB.buffer.array.fill(0);
    dirty = true;
    smoke.clear();
    rings.clear();
    drones.opening();

    // Initialize assembly progress from the exact same easing curve used in update() (zero jump!)
    introClock = INTRO_DUR * 0.34;
    galaIntro.value = 1 - Math.pow(1 - introClock / INTRO_DUR, 2.4);

    const t = u.time.value;
    const span = choreoSpan();
    archSpan.value = 0.62 + 0.38 * THREE.MathUtils.smoothstep(u.wideSpan.value, 0.45, 0.96);

    const lift = 3.8 * portraitWeight();
    burst(-12.4 * span, 7.6 + lift, -16.2, 'kamuro', t - 0.72, 1.04, GOLD_COL, KAMURO_END);
    burst(12.8 * span, 8.2 + lift, -17.8, 'willow', t - 0.44, 0.94, IVORY_COL, KAMURO_END);
    burst(15.2 * span, 3.6, -16.8, 'double-pistil', t - 0.24, 0.67, ORIENTAL_JEWELS[0], GOLD_COL);
    uploadSparks();

    nextEvent = t + 1.55;
    ambientBeat = 0;
  }

  return {
    opening,
    launch,
    nextFormation: drones.next,
    stopShow,
    isActive: () => !!showEnd,
    startShow(text: string) {
      drones.blessing(text);
      const already = !!showEnd;
      const t = u.time.value;
      showEnd = t + 14.5;
      scheduled.length = 0;
      salvoStep = 0;
      fireSalvoWave();
      nextEvent = t + 1.65;
      if (!already) onState?.(true);
    },
    update(dt: number) {
      const t = u.time.value;
      const span = choreoSpan();
      archSpan.value = 0.62 + 0.38 * THREE.MathUtils.smoothstep(u.wideSpan.value, 0.45, 0.96);
      drones.update(dt);

      if (introClock < INTRO_DUR) {
        introClock = Math.min(INTRO_DUR, introClock + dt);
        const k = introClock / INTRO_DUR;
        galaIntro.value = 1 - Math.pow(1 - k, 2.4);
      } else {
        galaIntro.value = 1;
      }

      lanternSurge.value = THREE.MathUtils.damp(lanternSurge.value, showEnd ? 1.0 : 0.0, 2.2, dt);

      const flashDecay = Math.exp(-1.72 * dt);
      for (const color of u.uNyFlashColor) color.value.multiplyScalar(flashDecay);

      if (showEnd && t >= showEnd) stopShow();
      // Each wave's delayed launches precede the next wave, in cue order.
      while (scheduled.length && scheduled[0].at <= t) ignite(scheduled.shift()!);

      if (t >= nextEvent) {
        if (showEnd && showEnd - t > 1.4) {
          fireSalvoWave();
          nextEvent = t + (showEnd - t < 4.8 ? 1.15 : 1.78);
        } else if (!showEnd) {
          const step = ambientBeat++;
          if (step % 5 === 0) {
            const xOff = (11.6 + Math.random() * 2.8) * span;
            const yOff = 6.4 + Math.random() * 2.4 + 3.2 * portraitWeight();
            const kind: HanabiPattern = step % 10 === 0 ? 'kamuro' : 'double-pistil';
            launch(-xOff, yOff, -15.5 - Math.random() * 3.0, kind, true, 1.04);
            launch(xOff, yOff - 1.35, -18.2, 'brocade', false, 0.82, u.primary.value.clone(), GOLD_COL, 0.24);
            nextEvent = t + 1.65 + Math.random() * 0.65;
          } else {
            const side = step % 2 === 0 ? -1 : 1;
            launch(
              side * (10.6 + Math.random() * 5.2) * span,
              4.6 + Math.random() * 4.8 + 2.8 * portraitWeight(),
              -14.5 - Math.random() * 4.5,
              HANABI_PATTERNS[step % HANABI_PATTERNS.length],
              true,
              0.78 + Math.random() * 0.28,
            );
            nextEvent = t + 1.18 + Math.random() * 0.84;
          }
        }
      }

      let audible = false;
      for (let i = pending.length - 1; i >= 0; i--) {
        const shell = pending[i];
        if (shell.at > t) continue;
        pending.splice(i, 1);
        burst(shell.x, shell.y, shell.z, shell.kind, shell.at, shell.power, shell.primary, shell.secondary);
        audible = true;
      }
      if (audible) sound.playFireworkBurst(0.92);
    },
  };
}
