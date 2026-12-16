import * as THREE from 'three';
import type { ThemeColorSet } from '../types';

const MAX_SPARKS = 2600;
const MAX_RINGS = 12;

interface PooledRing {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  active: boolean;
  age: number;
  lifetime: number;
  maxScale: number;
}

const SPARK_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aLife;
  attribute float aSize;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vLife;
  varying float vTwinkle;

  void main() {
    vColor = aColor;
    vLife = aLife;

    if (aLife <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vTwinkle = 0.0;
      return;
    }

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 0.72 + 0.28 * sin(uTime * 19.0 + aSeed * 41.3);
    vTwinkle = twinkle;

    float birth = smoothstep(1.0, 0.9, aLife);
    float fade = smoothstep(0.0, 0.45, aLife);
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (230.0 / dist) * (0.45 + 0.55 * fade) * (0.7 + 0.3 * birth), 0.0, 48.0);
  }
`;

const SPARK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vLife;
  varying float vTwinkle;

  void main() {
    if (vLife <= 0.001) discard;

    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    // Hot white-gold star core + delicate 4-point diffraction cross + soft halo
    float core = exp(-d * d * 42.0);
    float halo = exp(-d * d * 10.5);
    float crossX = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 6.5);
    float crossY = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 6.5);
    float star = (crossX + crossY) * 0.42;

    float alpha = (core * 1.1 + halo * 0.65 + star) * smoothstep(0.0, 0.38, vLife) * vTwinkle;
    vec3 hotCore = vec3(1.0, 0.97, 0.88);
    vec3 col = mix(vColor, hotCore, clamp(core * 0.92 + star * 0.35, 0.0, 1.0)) * (1.25 + core * 0.9);

    gl_FragColor = vec4(col, alpha);
  }
`;

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uOpacity;
  uniform vec3 uColorA;
  uniform vec3 uColorB;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);
    float shimmer = 0.85 + 0.15 * sin(angle * 10.0 + uProgress * 12.0);

    // Primary luminous ring + soft trailing inner ring
    float outerBand = exp(-pow((r - 0.82) / 0.085, 2.0));
    float innerBand = exp(-pow((r - 0.64) / 0.11, 2.0)) * 0.42;
    float radialFade = smoothstep(1.0, 0.88, r);

    float intensity = (outerBand + innerBand) * radialFade * shimmer * uOpacity;
    vec3 col = mix(uColorA, uColorB, outerBand) * (1.35 + outerBand * 0.65);

    gl_FragColor = vec4(col, intensity);
  }
`;

export class SparkBurst {
  public readonly group = new THREE.Group();

  private readonly positions = new Float32Array(MAX_SPARKS * 3);
  private readonly velocities = new Float32Array(MAX_SPARKS * 3);
  private readonly colors = new Float32Array(MAX_SPARKS * 3);
  private readonly lives = new Float32Array(MAX_SPARKS);
  private readonly ages = new Float32Array(MAX_SPARKS);
  private readonly lifetimes = new Float32Array(MAX_SPARKS);
  private readonly sizes = new Float32Array(MAX_SPARKS);
  private readonly seeds = new Float32Array(MAX_SPARKS);

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly rings: PooledRing[] = [];
  private ringCursor = 0;

  private sparkCursor = 0;
  private activeSparkCount = 0;
  private needsUpload = false;

  private readonly tmpColor = new THREE.Color();

  constructor() {
    this.group.name = 'SparkBurst';

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aLife', new THREE.BufferAttribute(this.lives, 1));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // Pooled 3D shockwave rings
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX_SHADER,
        fragmentShader: RING_FRAGMENT_SHADER,
        uniforms: {
          uProgress: { value: 0 },
          uOpacity: { value: 0 },
          uColorA: { value: new THREE.Color(0xffd78a) },
          uColorB: { value: new THREE.Color(0xfff7dc) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });

      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);

      this.rings.push({
        mesh,
        active: false,
        age: 0,
        lifetime: 0.65,
        maxScale: 3.4,
      });
    }
  }

  public triggerAt(worldPos: THREE.Vector3, colors: ThemeColorSet, intensity = 1): void {
    const power = Math.max(0.5, Math.min(1.8, intensity));
    const count = Math.round(180 + Math.min(80, power * 55));

    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;

      const wasDead = this.lives[idx] <= 0;
      if (wasDead) {
        this.activeSparkCount++;
      }

      // Uniform spherical direction with subtle equatorial ring emphasis
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const radial = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = radial * Math.cos(theta);
      const dy = u;
      const dz = radial * Math.sin(theta);

      const speed = (2.1 + Math.pow(Math.random(), 0.72) * 6.4) * (0.78 + 0.28 * power);

      const i3 = idx * 3;
      this.positions[i3] = worldPos.x + dx * 0.08;
      this.positions[i3 + 1] = worldPos.y + dy * 0.08;
      this.positions[i3 + 2] = worldPos.z + dz * 0.08;

      this.velocities[i3] = dx * speed;
      this.velocities[i3 + 1] = dy * speed + 0.55;
      this.velocities[i3 + 2] = dz * speed;

      const roll = Math.random();
      if (roll < 0.36) {
        this.tmpColor.copy(colors.star);
      } else if (roll < 0.66) {
        this.tmpColor.copy(colors.accent);
      } else if (roll < 0.86) {
        this.tmpColor.copy(colors.secondary);
      } else {
        this.tmpColor.copy(colors.primary);
      }
      this.tmpColor.offsetHSL((Math.random() - 0.5) * 0.04, 0.05, Math.random() * 0.08);

      this.colors[i3] = this.tmpColor.r;
      this.colors[i3 + 1] = this.tmpColor.g;
      this.colors[i3 + 2] = this.tmpColor.b;

      this.ages[idx] = 0;
      this.lifetimes[idx] = 0.75 + Math.random() * 0.95;
      this.lives[idx] = 1.0;
      this.sizes[idx] = (0.36 + Math.random() * 0.78) * (0.85 + 0.25 * power);
      this.seeds[idx] = Math.random();
    }

    this.needsUpload = true;

    // Activate two crossed 3D golden shockwave light-rings from the pool for rich volumetric presence
    for (let r = 0; r < 2; r++) {
      const ring = this.rings[this.ringCursor];
      this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;

      ring.active = true;
      ring.age = 0;
      ring.lifetime = r === 0 ? 0.62 : 0.76;
      ring.maxScale = (r === 0 ? 3.2 : 2.55) * (0.82 + 0.28 * power);

      ring.mesh.position.copy(worldPos);
      ring.mesh.rotation.set(
        r === 0 ? Math.PI * 0.5 + (Math.random() - 0.5) * 0.5 : (Math.random() - 0.5) * 0.7,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.5
      );
      ring.mesh.scale.setScalar(0.15);
      ring.mesh.visible = true;

      ring.mesh.material.uniforms.uColorA.value.copy(colors.secondary);
      ring.mesh.material.uniforms.uColorB.value.copy(colors.star);
      ring.mesh.material.uniforms.uProgress.value = 0;
      ring.mesh.material.uniforms.uOpacity.value = r === 0 ? 0.95 : 0.65;
    }
  }

  public update(dt: number, time: number): void {
    const safeDt = Math.min(dt, 0.05);
    this.material.uniforms.uTime.value = time;

    // Update shockwave rings
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      if (!ring.active) continue;

      ring.age += safeDt;
      const t = ring.age / ring.lifetime;
      if (t >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }

      const easeOut = 1 - Math.pow(1 - t, 3);
      const scale = 0.18 + (ring.maxScale - 0.18) * easeOut;
      ring.mesh.scale.setScalar(scale);
      ring.mesh.rotation.z += safeDt * 0.65;

      ring.mesh.material.uniforms.uProgress.value = t;
      ring.mesh.material.uniforms.uOpacity.value = Math.pow(1 - t, 1.85) * 0.92;
    }

    if (this.activeSparkCount <= 0 && !this.needsUpload) {
      return;
    }

    const drag = Math.exp(-2.15 * safeDt);
    let alive = 0;

    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.lives[i] <= 0) continue;

      this.ages[i] += safeDt;
      const norm = 1 - this.ages[i] / this.lifetimes[i];
      if (norm <= 0) {
        this.lives[i] = 0;
        continue;
      }

      this.lives[i] = norm;
      alive++;

      const i3 = i * 3;
      const seed = this.seeds[i] * 12.566;
      const swirlPhase = time * 4.2 + seed + this.ages[i] * 5.0;

      // Curl swirl perturbation + exponential drag + gentle gravity fade
      const curlStrength = 2.6 * norm * safeDt;
      this.velocities[i3] = this.velocities[i3] * drag + Math.cos(swirlPhase) * curlStrength;
      this.velocities[i3 + 1] = this.velocities[i3 + 1] * drag - 1.95 * safeDt + Math.sin(swirlPhase * 0.7) * curlStrength * 0.4;
      this.velocities[i3 + 2] = this.velocities[i3 + 2] * drag + Math.sin(swirlPhase) * curlStrength;

      this.positions[i3] += this.velocities[i3] * safeDt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * safeDt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * safeDt;
    }

    this.activeSparkCount = alive;
    this.needsUpload = false;

    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSeed') as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.ringGeo.dispose();
    for (const ring of this.rings) {
      ring.mesh.material.dispose();
    }
    this.rings.length = 0;
    this.group.clear();
  }
}
