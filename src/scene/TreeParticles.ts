import * as THREE from 'three';
import type { AudioReactiveData, QualityPreset, ThemeColorSet } from '../types';

const tau = 2 * Math.PI;

// A shared bough profile keeps the crystals on the same tips as the needles.
export function bough(tier: number, arm: number, reach: number) {
  const count = 21 - tier;
  const angle = tier * 2.39996 + arm * tau / count + .37 * reach + .08 * Math.sin(arm * 13 + tier);
  const radius = 4.87 * (1 - tier / 9) ** .9 * reach * (.955 + .045 * Math.cos(arm * 8 + tier));
  const y = -5.76 + tier * 1.345 + 1.72 * (1 - reach) ** 1.35
    + .13 * Math.sin(arm * 4 + tier) + .16 * Math.sin(reach * 7);
  return { angle, radius, y };
}

export function buildTree(count: number, diskPlane: 'tilted' | 'flat' = 'tilted') {
  let seed = 42037;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const spread = () => rand() + rand() + rand() - 1.5;
  const tree = new Float32Array(count * 3);
  const galaxy = new Float32Array(count * 3);
  const random = new Float32Array(count);
  const size = new Float32Array(count);
  const role = new Float32Array(count);
  const phase = new Float32Array(count);
  const height = new Float32Array(count);
  // Fixed coordinates on each shape, packed so rotation never slides the color bands.
  const profile = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    const kind = (i * 37) % 100;
    const k = role[i] = kind < 48 ? 0 : kind < 68 ? 1 : kind < 82 ? 2 : kind < 92 ? 3 : 4;
    const tier = Math.min(8, Math.floor(9 * (1 - Math.sqrt(rand())) + rand() * .5));
    const arm = Math.floor(rand() * (21 - tier));
    let r: number, a: number, y: number;
    if (k === 0 || k === 3) {
      const reach = k === 3 ? .62 + .38 * rand() : .06 + .94 * Math.sqrt(rand());
      const branch = bough(tier, arm, reach);
      profile[i * 3] = Math.round(reach * 255);
      // Paired secondary shoots feather out, narrowing at the end of each frond.
      const feather = Math.sin(Math.floor(reach * 19) * 2.4) * .045 + spread() * .095;
      a = branch.angle + feather * (1.4 - reach * .8);
      r = branch.radius + spread() * .12;
      y = branch.y + .3 * spread() + Math.abs(feather) * 2.1;
    } else if (k === 1) {
      const h = rand();
      a = (i % 7) * tau / 7 + 16 * h + spread() * .25;
      y = -5.95 + h * 12.56;
      r = (.18 + 2.85 * (1 - h)) * (.2 + .8 * rand()) * (1 + .16 * Math.sin(h * 23));
    } else if (k === 2) {
      a = tau * rand();
      const swag = Math.cos(a * (7 - Math.floor(tier / 3)) + tier * 2.4);
      y = -5.23 + tier * 1.345 + .28 * swag + spread() * .105;
      r = 4.45 * (1 - tier / 9) ** .9 - .19 * swag + spread() * .15;
    } else {
      const h = rand();
      y = -5.9 + 12.6 * h;
      r = 4.75 * (1 - h) + .14 + 2.7 * rand() ** 2;
      a = tau * rand();
    }
    tree[i * 3] = r * Math.cos(a);
    tree[i * 3 + 1] = Math.max(-5.98, Math.min(6.61, y));
    tree[i * 3 + 2] = r * Math.sin(a);
    height[i] = THREE.MathUtils.clamp((y + 6) / 12.8, 0, 1);
    random[i] = rand();
    size[i] = .45 + .9 * rand() ** 2;
    phase[i] = rand() * tau;

    let x: number, z: number;
    if (rand() < .18) {
      const radius = 7 + 15 * rand();
      const cosTheta = 2 * rand() - 1;
      const ring = radius * Math.sqrt(1 - cosTheta ** 2);
      a = tau * rand();
      x = ring * Math.cos(a); z = ring * Math.sin(a); y = radius * cosTheta;
    } else {
      const distance = rand();
      r = 2 + 19 * distance ** 1.45;
      const arm = Math.floor(rand() * 4);
      const offset = spread();
      a = arm * tau / 4 + 2.55 * Math.log(r / 2) + offset * .36;
      profile[i * 3 + 1] = Math.round(255 * Math.exp(-offset * offset * 4));
      x = r * Math.cos(a); z = r * Math.sin(a);
      y = spread() * (1 + 2 * distance) + Math.sin(a * 2 + r * .28) * .44;
      if (rand() < .16) { x = spread() * 3.6; z = spread() * 1.6; y = spread() * 1.55; }
      // Tilt the disk so an orbit at eye level sees both the arms and their thickness.
      if (diskPlane === 'tilted') {
        const oldZ = z;
        z = .8 * z - .6 * y;
        y = .6 * oldZ + .8 * y;
      }
    }
    galaxy[i * 3] = x; galaxy[i * 3 + 1] = y; galaxy[i * 3 + 2] = z;
    profile[i * 3 + 2] = Math.round(255 * Math.min(1, Math.hypot(x, y, z) / 22));
  }
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(tree, 3);
  geometry.setAttribute('position', pos);
  geometry.setAttribute('aTreePos', pos);
  geometry.setAttribute('aNebulaPos', new THREE.BufferAttribute(galaxy, 3));
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(random, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geometry.setAttribute('aRole', new THREE.BufferAttribute(role, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geometry.setAttribute('aHeightNorm', new THREE.BufferAttribute(height, 1));
  geometry.setAttribute('aProfile', new THREE.BufferAttribute(profile, 3, true));
  return geometry;
}

const vertex = `
  attribute vec3 aTreePos, aNebulaPos, aProfile;
  attribute float aRandom, aSize, aRole, aPhase, aHeightNorm;
  uniform float time, intro, morph, shock, bass, shimmer, density, screenHeight;
  uniform vec3 primary, secondary, accent, star, pointer;
  varying vec3 glow;
  varying float diamond, blur;
  mat2 turn(float a) { float s=sin(a), c=cos(a); return mat2(c,s,-s,c); }
  void main() {
    float h = aHeightNorm;
    float wave = time * .95 + aPhase;
    vec3 p = aTreePos;
    p.xz *= 1. + .008 * sin(wave + h * 9.) + .018 * bass;
    p.y += .025 * sin(wave * 1.27);
    if (aRole > 3.5) {
      float life = fract(aRandom + time * (.055 + .03 * aSize));
      p.y += life * 1.4 - .7;
      p.xz *= turn(.07 * time + .1 * sin(wave));
    }
    float flight = smoothstep(.52*h + .045*aRandom, .52*h + .275 + .045*aRandom, intro);
    float rising = smoothstep(0., .16, intro);
    float ignition = exp(-pow(abs(intro - .52*h - .21) * 18., 2.));
    vec3 origin = vec3(cos(aPhase), 0., sin(aPhase)) * (1. + aRandom * 4.4) * rising;
    origin.y = -5.96 + rising * .22 * aSize;
    p = mix(origin,p,flight);
    p.xz = turn((1. - flight) * (time * 1.8 + 5. * h)) * p.xz;
    vec3 universe = aNebulaPos;
    universe.xz = turn(time * .042) * universe.xz;
    float burst = 4. * morph * (1. - morph);
    p = mix(p, universe, morph);
    p.xz = turn(burst * (h * 4. + sin(wave) * .43)) * p.xz;
    p += burst * vec3(sin(p.y + wave), cos(p.z * .6 + wave), sin(p.x + wave)) * 1.6;
    vec3 delta = p - pointer;
    float attraction = exp(-dot(delta,delta) * .65);
    p += delta * attraction * .82;
    p *= 1. + shock * (.028 + .063 * aRandom);
    vec4 mv = modelViewMatrix * vec4(p,1.);
    gl_Position = projectionMatrix * mv;
    float d = max(.2,-mv.z);
    blur = smoothstep(4.,17.,abs(d-20.));
    float sparkle = pow(.5+.5*sin(shimmer * (.7+aRandom) + aPhase), 14.);
    float intensity = (.11 + .38 * aRandom) * (1. + .35 * bass);
    vec3 champagne = mix(mix(secondary,star,.32),vec3(1.,.61,.22),.42);
    vec3 tint = primary;
    diamond = 0.;
    float diameter = .099;
    if (aRole > 3.5) {
      tint = mix(primary,accent,aRandom);
      intensity = (.15 + .6 * sparkle) * sin(3.14159 * fract(aRandom + time * (.055 + .03 * aSize)));
    } else if (aRole > 2.5) {
      float flash = sparkle * pow(aRandom, 3.);
      tint = mix(mix(primary,accent,.32),champagne,.45*aRandom);
      diamond = 1.;
      diameter = .11 + .38 * flash * aRandom;
      intensity = .13 + 4.3 * flash;
    } else if (aRole > 1.5) {
      tint = mix(secondary, star, .2);
      intensity = .22 + .82 * sparkle;
      diameter = .076;
    } else if (aRole > .5) {
      float vein = pow(.5 + .5 * sin(h * 31. - time * 2.2 + aRandom * .7), 4.);
      tint = mix(champagne,star,.4*vein);
      intensity = (.041 + .044 * aRandom + .086 * vein) * (1. + bass * .7);
      diameter = .087;
    } else {
      float reach = aProfile.x;
      float tip = smoothstep(.78,1.,reach);
      vec3 radial = normalize(vec3(aTreePos.x,.01,aTreePos.z));
      float front = smoothstep(-.8,.7,dot(mat3(modelViewMatrix)*radial,normalize(-mv.xyz)));
      vec3 root = primary * vec3(.32,.44,.72) + vec3(.008,.019,.062);
      tint = mix(root, primary, smoothstep(.22,.72,reach));
      tint = mix(tint,champagne,tip*(.12+.46*aRandom));
      intensity *= mix(.48,1.26,front) * (.54 + .6*reach + .4*tip);
    }
    if (morph > .001) {
      float ridge = aProfile.y, radius = aProfile.z;
      vec3 dust = mix(vec3(.055,.17,1.),vec3(.43,.09,.95),aRandom);
      vec3 arms = mix(mix(primary,accent,.32),primary,ridge);
      arms = mix(arms,dust,smoothstep(.45,.94,radius) * (1.-.27*ridge));
      tint = mix(tint,mix(champagne,arms,smoothstep(.07,.31,radius)),morph);
      intensity *= mix(1.,.74+.53*ridge,morph);
    }
    if (diamond > .5) tint = mix(tint,vec3(1.,.95,.79),smoothstep(.92,3.9,intensity));
    glow = (tint * intensity + ignition * vec3(1.,.58,.19) * .68 + star * attraction * .46)
         * (1. + .18 * sin(wave * 1.4)) * (1. + 1.35 * morph) * density
         * rising * mix(.045,1.,flight) * smoothstep(.5,4.,d);
    float px = diameter * aSize * screenHeight * .5 * projectionMatrix[1][1] / d;
    gl_PointSize = clamp(px * (1. + blur * .85), 1.2, 62.);
    glow *= min(1.,pow(px / 1.2,2.)) / (1. + 1.8 * blur);
  }`;

const fragment = `
  varying vec3 glow;
  varying float diamond, blur;
  void main() {
    vec2 p = abs(gl_PointCoord * 2. - 1.);
    float r2 = dot(p,p);
    float halo = .2 * exp(-5. * r2) + .94 * exp(-20. * r2);
    if (diamond > .5) {
      float core = 1. - smoothstep(.028,.21,p.x + p.y);
      float axial = max(p.x,p.y);
      float rays = exp(-min(p.x,p.y)*(38.+36.*axial)) * (1.-smoothstep(.02,1.,axial));
      halo = .23 * halo + 1.25 * core + .96 * rays;
    }
    halo = mix(halo, .14 * (1. - smoothstep(.42,1.,r2)), blur * .72);
    gl_FragColor = vec4(glow * halo, 1.);
  }`;

export class TreeParticles {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly viewport = new THREE.Vector2();

  constructor(preset: QualityPreset, colors: ThemeColorSet) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        primary: { value: colors.primary }, secondary: { value: colors.secondary },
        accent: { value: colors.accent }, star: { value: colors.star },
        time: { value: 0 }, intro: { value: 0 }, morph: { value: 0 }, shock: { value: 0 },
        bass: { value: 0 }, shimmer: { value: 0 }, pointer: { value: new THREE.Vector3() },
        density: { value: 1 }, screenHeight: { value: 1080 },
      },
      vertexShader: vertex, fragmentShader: fragment, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), material);
    this.points.frustumCulled = false;
    this.points.onBeforeRender = renderer => {
      material.uniforms.screenHeight.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(this.viewport).y;
    };
    this.group.add(this.points);
    this.rebuild(preset);
  }

  rebuild(preset: QualityPreset): void {
    this.points.geometry.dispose();
    this.points.geometry = buildTree(preset.treeParticles);
    this.points.material.uniforms.density.value = (100000 / Math.max(preset.treeParticles, 1)) ** .75;
  }

  update(params: {
    time: number; dt: number; introProgress: number; morph: number; colors: ThemeColorSet;
    audio: AudioReactiveData; pointerWorld?: THREE.Vector3 | null; shockwave: number;
  }): void {
    const { colors, audio, pointerWorld } = params;
    const u = this.points.material.uniforms;
    u.time.value = params.time;
    u.intro.value = params.introProgress;
    u.morph.value = params.morph;
    u.shock.value = params.shockwave;
    u.bass.value = audio.bass;
    u.shimmer.value += params.dt * (2.45 + audio.treble * 6);
    for (const tint of ['primary', 'secondary', 'accent', 'star'] as const) u[tint].value = colors[tint];
    if (pointerWorld) this.group.worldToLocal(u.pointer.value.copy(pointerWorld));
    else u.pointer.value.set(1000, 1000, 1000);
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.group.clear();
  }
}
