import * as THREE from 'three';
import type { SoundEngineAPI } from '../contracts';
import type { BlessingConfig, PhotoItem, QualityPreset, ThemeColorSet } from '../types';

type BurstStyle = 'chrysanthemum' | 'willow' | 'double-ring' | 'spiral-palm' | 'heart';
type ShowPhase = 'idle' | 'countdown' | 'salvo' | 'photos' | 'finale' | 'cooldown';

interface SampledPoint {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  size: number;
}

interface ActiveShell {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  fuseTime: number;
  trailTimer: number;
  style: BurstStyle;
  primary: THREE.Color;
  secondary: THREE.Color;
  accent: THREE.Color;
  scale: number;
  onDetonate?: (pos: THREE.Vector3) => void;
}

interface PendingCrackle {
  x: number;
  y: number;
  z: number;
  delay: number;
  radius: number;
  color: THREE.Color;
  count: number;
}

interface ActiveFormation {
  slotStart: number;
  count: number;
  mode: 'countdown' | 'photo' | 'text';
  age: number;
  sphereDur: number;
  morphDur: number;
  holdDur: number;
  dissolveDur: number;
  frameSparkTimer: number;
  offsetRight: number;
  offsetUp: number;
  offsetForward: number;
  width: number;
  height: number;
  // Local target coordinates (in camera-facing plane)
  targetX: Float32Array;
  targetY: Float32Array;
  targetZ: Float32Array;
  // Initial burst sphere offset around anchor
  sphereX: Float32Array;
  sphereY: Float32Array;
  sphereZ: Float32Array;
  // Drift velocity during dissolve
  driftX: Float32Array;
  driftY: Float32Array;
  driftZ: Float32Array;
  // Base RGB colors
  baseR: Float32Array;
  baseG: Float32Array;
  baseB: Float32Array;
  sizes: Float32Array;
  seeds: Float32Array;
  // Current world anchor locked smoothly to camera horizontal basis
  anchorX: number;
  anchorY: number;
  anchorZ: number;
}

const BALLISTIC_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aLife;
  attribute float aSize;
  attribute float aKind;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vLife;
  varying float vKind;
  varying float vFlicker;

  void main() {
    vColor = aColor;
    vLife = aLife;
    vKind = aKind;

    if (aLife <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vFlicker = 0.0;
      return;
    }

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float flicker = 0.78 + 0.22 * sin(uTime * 22.0 + aSeed * 53.7);
    if (aKind > 1.5) {
      // High-frequency crackle strobe
      flicker = step(0.32, fract(uTime * 16.0 + aSeed * 19.3)) * 1.45;
    } else if (aKind > 0.5) {
      // Weeping willow warm ember shimmer
      flicker = 0.72 + 0.28 * sin(uTime * 13.0 + aSeed * 37.1);
    }
    vFlicker = flicker;

    float fadeSize = mix(0.35, 1.0, smoothstep(0.0, 0.35, aLife));
    float dist = max(1.2, -mvPos.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (270.0 / dist) * fadeSize, 0.0, 56.0);
  }
`;

const BALLISTIC_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vLife;
  varying float vKind;
  varying float vFlicker;

  void main() {
    if (vLife <= 0.001) discard;

    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 44.0);
    float halo = exp(-d * d * 10.0);

    // Subtle 4-point star glare for bright sparks & crackles
    float star = (exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 7.5)
                + exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 7.5)) * 0.36;

    float lifeFade = smoothstep(0.0, 0.28, vLife);
    float alpha = (core * 1.15 + halo * 0.62 + star) * lifeFade * vFlicker;

    // Hot white-gold incandescent core transitioning into rich firework pigment
    vec3 hotCore = vec3(1.0, 0.97, 0.88);
    float heat = clamp(core * 0.9 + pow(vLife, 2.2) * 0.45, 0.0, 1.0);
    vec3 col = mix(vColor, hotCore, heat);

    // Crackle bursts get extra diamond-gold intensity
    float boost = vKind > 1.5 ? 2.1 : (vKind > 0.5 ? 1.55 : 1.4);
    gl_FragColor = vec4(col * boost, alpha);
  }
`;

const FORMATION_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;

    if (aAlpha <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vSparkle = 0.0;
      return;
    }

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    vSparkle = 0.86 + 0.14 * sin(uTime * 9.5 + aSeed * 61.2);
    float dist = max(1.5, -mvPos.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (235.0 / dist), 0.0, 38.0);
  }
`;

const FORMATION_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;

  void main() {
    if (vAlpha <= 0.002) discard;

    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 36.0);
    float halo = exp(-d * d * 9.5);
    float alpha = (core * 0.95 + halo * 0.45) * vAlpha * vSparkle;

    // Preserve exact photo RGB hue while keeping a luminous celestial center
    vec3 col = mix(vColor * 1.12, vec3(1.0, 0.98, 0.93), core * 0.34);
    gl_FragColor = vec4(col, alpha);
  }
`;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

const BURST_STYLES: BurstStyle[] = [
  'chrysanthemum',
  'willow',
  'double-ring',
  'spiral-palm',
  'heart',
];

export class FireworksShow {
  public readonly group = new THREE.Group();

  private readonly sound: SoundEngineAPI;
  private readonly onStateChange?: (active: boolean) => void;
  private preset: QualityPreset;

  // Ballistic GPU particle pool
  private ballisticCap = 0;
  private bPositions = new Float32Array(0);
  private bVelocities = new Float32Array(0);
  private bColors = new Float32Array(0);
  private bLives = new Float32Array(0);
  private bAges = new Float32Array(0);
  private bLifetimes = new Float32Array(0);
  private bSizes = new Float32Array(0);
  private bKinds = new Float32Array(0);
  private bDrags = new Float32Array(0);
  private bGravities = new Float32Array(0);
  private bSeeds = new Float32Array(0);
  private bCursor = 0;
  private bAliveCount = 0;
  private bNeedsUpload = false;
  private bGeo: THREE.BufferGeometry | null = null;
  private bMat: THREE.ShaderMaterial | null = null;
  private bPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  // Formation GPU particle pool (Countdown digits, 3D Photo mosaics, Custom Finale text)
  private formationCap = 0;
  private fPositions = new Float32Array(0);
  private fColors = new Float32Array(0);
  private fAlphas = new Float32Array(0);
  private fSizes = new Float32Array(0);
  private fSeeds = new Float32Array(0);
  private fNeedsUpload = false;
  private fGeo: THREE.BufferGeometry | null = null;
  private fMat: THREE.ShaderMaterial | null = null;
  private fPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  // Active simulation entities
  private readonly shells: ActiveShell[] = [];
  private readonly crackles: PendingCrackle[] = [];
  private readonly formations: ActiveFormation[] = [];

  // Show choreography state
  private active = false;
  private disposed = false;
  private showSessionId = 0;
  private phase: ShowPhase = 'idle';
  private phaseElapsed = 0;
  private countdownStep = 0;
  private salvoTimer = 0;
  private salvoStyleCursor = 0;

  // Pre-sampled photo waves for Phase 3
  private photoWaves: Array<SampledPoint[][]> = [];
  private photoWaveIndex = 0;
  private photoWaveTimer = 0;
  private photoWaveWaiting = false;
  private photosLoadingCount = 0;
  private pendingPhotos: PhotoItem[] = [];

  // Finale config
  private currentBlessing: BlessingConfig = {
    greetingTitle: 'Merry Christmas',
    to: '',
    lines: [],
    sender: '',
    fireworkText: '圣诞快乐',
  };
  private finaleLaunched = false;
  private finaleBarrageTimer = 0;

  // Frame-local impulses & camera basis scratch objects
  private frameFlash = 0;
  private frameShockwave = 0;
  private readonly camToCam = new THREE.Vector3(0, 0, 1);
  private readonly camRight = new THREE.Vector3(1, 0, 0);
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly tmpColorC = new THREE.Color();

  constructor(
    preset: QualityPreset,
    sound: SoundEngineAPI,
    onStateChange?: (active: boolean) => void
  ) {
    this.group.name = 'FireworksShow';
    this.preset = preset;
    this.sound = sound;
    this.onStateChange = onStateChange;
    this.allocatePools(preset);
  }

  public startShow(photos: PhotoItem[], blessing: BlessingConfig, colors: ThemeColorSet): void {
    if (this.disposed) return;

    this.showSessionId++;
    const sessionId = this.showSessionId;

    this.clearFormations();
    this.shells.length = 0;
    this.crackles.length = 0;

    this.currentBlessing = { ...blessing };
    this.pendingPhotos = photos.slice(0, 6).filter((p) => p && p.dataUrl);
    this.photoWaves = [];
    this.photoWaveIndex = 0;
    this.photoWaveTimer = 0;
    this.photoWaveWaiting = false;
    this.finaleLaunched = false;
    this.finaleBarrageTimer = 0;
    this.salvoTimer = 0;
    this.countdownStep = 0;

    // Pre-sample up to 6 photos asynchronously during Phase 1 & Phase 2
    this.presamplePhotos(this.pendingPhotos, sessionId);

    this.phase = 'countdown';
    this.phaseElapsed = 0;

    const wasActive = this.active;
    this.active = true;
    if (!wasActive) {
      this.onStateChange?.(true);
    }

    // Immediately trigger step "3"
    this.triggerCountdownDigit(3, colors);
  }

  public stopShow(): void {
    this.showSessionId++;
    this.shells.length = 0;
    this.crackles.length = 0;
    this.clearFormations();
    this.photoWaves = [];
    this.phase = 'idle';
    this.phaseElapsed = 0;

    if (this.active) {
      this.active = false;
      this.onStateChange?.(false);
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public launchAmbientShell(colors: ThemeColorSet): void {
    if (this.disposed) return;
    const style = BURST_STYLES[this.salvoStyleCursor % BURST_STYLES.length];
    this.salvoStyleCursor++;

    const side = (Math.random() - 0.5) * 16;
    const depth = -2 - Math.random() * 8;
    const targetY = 4.2 + Math.random() * 4.8;
    const target = new THREE.Vector3()
      .addScaledVector(this.camRight, side)
      .addScaledVector(this.camToCam, depth);
    target.y = targetY;

    this.launchShellTo(target, style, colors, 0.92 + Math.random() * 0.25);
  }

  public rebuild(preset: QualityPreset): void {
    if (this.disposed) return;
    const wasActive = this.active;
    this.stopShow();
    this.disposePools();
    this.preset = preset;
    this.allocatePools(preset);
    if (wasActive) {
      this.onStateChange?.(false);
    }
  }

  public update(params: {
    time: number;
    dt: number;
    colors: ThemeColorSet;
    camera: THREE.PerspectiveCamera;
  }): { flashIntensity: number; shockwaveImpulse: number } {
    const { time, dt, colors, camera } = params;
    const safeDt = Math.min(dt, 0.05);

    this.frameFlash = 0;
    this.frameShockwave = 0;

    if (this.bMat) this.bMat.uniforms.uTime.value = time;
    if (this.fMat) this.fMat.uniforms.uTime.value = time;

    // Compute horizontal camera basis so formations always face the viewer cleanly
    this.camToCam.set(camera.position.x, 0, camera.position.z);
    if (this.camToCam.lengthSq() < 0.001) {
      this.camToCam.set(0, 0, 1);
    } else {
      this.camToCam.normalize();
    }
    this.camRight.crossVectors(this.worldUp, this.camToCam).normalize();

    // Update choreography state machine
    if (this.active) {
      this.updateShowDirector(safeDt, colors);
    }

    // Early out if completely idle
    if (
      !this.active &&
      this.shells.length === 0 &&
      this.crackles.length === 0 &&
      this.formations.length === 0 &&
      this.bAliveCount === 0 &&
      !this.bNeedsUpload &&
      !this.fNeedsUpload
    ) {
      return { flashIntensity: 0, shockwaveImpulse: 0 };
    }

    this.updateShells(safeDt);
    this.updateCrackles(safeDt);
    this.updateBallisticParticles(safeDt, time);
    this.updateFormations(safeDt, time, colors);

    return {
      flashIntensity: clamp(this.frameFlash, 0, 1.5),
      shockwaveImpulse: clamp(this.frameShockwave, 0, 1.5),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.showSessionId++;
    this.shells.length = 0;
    this.crackles.length = 0;
    this.formations.length = 0;
    this.photoWaves = [];
    this.disposePools();
    this.group.clear();
  }

  // ---------------------------------------------------------------------------
  // Pool Allocation & Disposal
  // ---------------------------------------------------------------------------

  private allocatePools(preset: QualityPreset): void {
    const total = Math.max(8000, preset.fireworkMaxParticles);
    this.formationCap = Math.min(14000, Math.floor(total * 0.36));
    this.ballisticCap = Math.max(4000, total - this.formationCap);

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, preset.maxDpr) : 1;

    // Ballistic pool
    this.bPositions = new Float32Array(this.ballisticCap * 3);
    this.bVelocities = new Float32Array(this.ballisticCap * 3);
    this.bColors = new Float32Array(this.ballisticCap * 3);
    this.bLives = new Float32Array(this.ballisticCap);
    this.bAges = new Float32Array(this.ballisticCap);
    this.bLifetimes = new Float32Array(this.ballisticCap);
    this.bSizes = new Float32Array(this.ballisticCap);
    this.bKinds = new Float32Array(this.ballisticCap);
    this.bDrags = new Float32Array(this.ballisticCap);
    this.bGravities = new Float32Array(this.ballisticCap);
    this.bSeeds = new Float32Array(this.ballisticCap);
    this.bCursor = 0;
    this.bAliveCount = 0;
    this.bNeedsUpload = false;

    this.bGeo = new THREE.BufferGeometry();
    this.bGeo.setAttribute('position', new THREE.BufferAttribute(this.bPositions, 3));
    this.bGeo.setAttribute('aColor', new THREE.BufferAttribute(this.bColors, 3));
    this.bGeo.setAttribute('aLife', new THREE.BufferAttribute(this.bLives, 1));
    this.bGeo.setAttribute('aSize', new THREE.BufferAttribute(this.bSizes, 1));
    this.bGeo.setAttribute('aKind', new THREE.BufferAttribute(this.bKinds, 1));
    this.bGeo.setAttribute('aSeed', new THREE.BufferAttribute(this.bSeeds, 1));

    this.bMat = new THREE.ShaderMaterial({
      vertexShader: BALLISTIC_VERTEX_SHADER,
      fragmentShader: BALLISTIC_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.bPoints = new THREE.Points(this.bGeo, this.bMat);
    this.bPoints.frustumCulled = false;
    this.group.add(this.bPoints);

    // Formation pool
    this.fPositions = new Float32Array(this.formationCap * 3);
    this.fColors = new Float32Array(this.formationCap * 3);
    this.fAlphas = new Float32Array(this.formationCap);
    this.fSizes = new Float32Array(this.formationCap);
    this.fSeeds = new Float32Array(this.formationCap);
    this.fNeedsUpload = false;

    this.fGeo = new THREE.BufferGeometry();
    this.fGeo.setAttribute('position', new THREE.BufferAttribute(this.fPositions, 3));
    this.fGeo.setAttribute('aColor', new THREE.BufferAttribute(this.fColors, 3));
    this.fGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.fAlphas, 1));
    this.fGeo.setAttribute('aSize', new THREE.BufferAttribute(this.fSizes, 1));
    this.fGeo.setAttribute('aSeed', new THREE.BufferAttribute(this.fSeeds, 1));

    this.fMat = new THREE.ShaderMaterial({
      vertexShader: FORMATION_VERTEX_SHADER,
      fragmentShader: FORMATION_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.fPoints = new THREE.Points(this.fGeo, this.fMat);
    this.fPoints.frustumCulled = false;
    this.group.add(this.fPoints);
  }

  private disposePools(): void {
    if (this.bPoints) this.group.remove(this.bPoints);
    if (this.fPoints) this.group.remove(this.fPoints);
    this.bGeo?.dispose();
    this.bMat?.dispose();
    this.fGeo?.dispose();
    this.fMat?.dispose();
    this.bGeo = null;
    this.bMat = null;
    this.bPoints = null;
    this.fGeo = null;
    this.fMat = null;
    this.fPoints = null;
  }

  // ---------------------------------------------------------------------------
  // 4-Phase Cinematic Show Director
  // ---------------------------------------------------------------------------

  private updateShowDirector(dt: number, colors: ThemeColorSet): void {
    this.phaseElapsed += dt;

    if (this.phase === 'countdown') {
      // Phase 1: 3 -> 2 -> 1 over 3.6s
      if (this.countdownStep === 3 && this.phaseElapsed >= 1.2) {
        this.triggerCountdownDigit(2, colors);
      } else if (this.countdownStep === 2 && this.phaseElapsed >= 2.4) {
        this.triggerCountdownDigit(1, colors);
      } else if (this.phaseElapsed >= 3.6) {
        this.phase = 'salvo';
        this.phaseElapsed = 0;
        this.salvoTimer = 0;
        // Opening grand tri-salvo burst
        this.launchOpeningSalvo(colors);
      }
      return;
    }

    if (this.phase === 'salvo') {
      // Phase 2: Grand Ballistic Fireworks Salvo (~4.2s showcase before photos)
      this.salvoTimer -= dt;
      if (this.salvoTimer <= 0 && this.phaseElapsed < 3.6) {
        this.launchThemedShowShell(colors, false);
        this.salvoTimer = 0.58 + Math.random() * 0.34;
      }

      if (this.phaseElapsed >= 4.2 && this.photosLoadingCount <= 0) {
        if (this.photoWaves.length > 0) {
          this.phase = 'photos';
          this.phaseElapsed = 0;
          this.photoWaveIndex = 0;
          this.photoWaveTimer = 0;
          this.photoWaveWaiting = false;
          this.launchNextPhotoWave(colors);
        } else {
          this.enterFinale(colors);
        }
      }
      return;
    }

    if (this.phase === 'photos') {
      // Phase 3: 3D Photo Particle Fireworks + gentle background ballistic accent shells
      if (!this.photoWaveWaiting) {
        this.salvoTimer -= dt;
        if (this.salvoTimer <= 0) {
          this.launchBackgroundAccentShell(colors);
          this.salvoTimer = 2.15 + Math.random() * 1.1;
        }
      }

      this.photoWaveTimer += dt;
      // Launch next wave's herald rocket while current wave is completing its ember dissolve
      if (!this.photoWaveWaiting && this.photoWaveTimer >= 5.3) {
        if (this.photoWaveIndex < this.photoWaves.length) {
          this.photoWaveTimer = 0;
          this.launchNextPhotoWave(colors);
        } else {
          this.photoWaveWaiting = true;
        }
      }

      if (this.photoWaveWaiting && this.formations.length === 0 && this.shells.length === 0) {
        this.enterFinale(colors);
      }
      return;
    }

    if (this.phase === 'finale') {
      // Phase 4: Custom 3D Particle Text Finale + celebratory grand finale barrage
      if (this.finaleLaunched && this.phaseElapsed < 6.4) {
        this.finaleBarrageTimer -= dt;
        if (this.finaleBarrageTimer <= 0) {
          this.launchFinaleBarrageShell(colors);
          // Intensify barrage cadence near peak
          this.finaleBarrageTimer = this.phaseElapsed < 4.4 ? 0.46 + Math.random() * 0.24 : 0.75;
        }
      }

      if (this.phaseElapsed >= 7.8 && this.formations.length === 0) {
        this.phase = 'cooldown';
        this.phaseElapsed = 0;
      }
      return;
    }

    if (this.phase === 'cooldown') {
      if (this.phaseElapsed >= 2.2 || (this.shells.length === 0 && this.bAliveCount < 40)) {
        this.phase = 'idle';
        this.active = false;
        this.onStateChange?.(false);
      }
    }
  }

  private triggerCountdownDigit(step: number, colors: ThemeColorSet): void {
    this.countdownStep = step;
    this.sound.playCountdownTick(step);
    this.frameFlash = Math.max(this.frameFlash, 0.42);
    this.frameShockwave = Math.max(this.frameShockwave, 0.55);

    this.clearFormations();

    const maxPts = Math.min(3000, Math.floor(this.formationCap * 0.65));
    const sampled = this.sampleCountdownDigit(String(step), colors, maxPts);
    this.spawnFormation(sampled, {
      mode: 'countdown',
      slotStart: 0,
      offsetRight: 0,
      offsetUp: 1.5,
      offsetForward: 4.0,
      width: 4.8,
      height: 5.4,
      sphereDur: 0.08,
      morphDur: 0.24,
      holdDur: 0.58,
      dissolveDur: 0.34,
    });

    // Radial shockwave ring + swirling golden embers centered at (0, 1.5, 4) in camera basis
    const center = this.getFormationAnchor(0, 1.5, 4.0, this.tmpVec);
    const ringCount = 150;
    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2;
      const spd = 4.6 + Math.random() * 2.2;
      const vx = this.camRight.x * Math.cos(ang) * spd + (Math.random() - 0.5) * 0.8;
      const vy = Math.sin(ang) * spd + (Math.random() - 0.5) * 0.8;
      const vz = this.camRight.z * Math.cos(ang) * spd + (Math.random() - 0.5) * 0.8;
      const col = i % 3 === 0 ? colors.star : i % 3 === 1 ? colors.secondary : colors.accent;
      this.spawnBallisticParticle(
        center.x,
        center.y,
        center.z,
        vx,
        vy,
        vz,
        col,
        0.75 + Math.random() * 0.55,
        0.65 + Math.random() * 0.5,
        0,
        2.4,
        0.6
      );
    }
  }

  private launchOpeningSalvo(colors: ThemeColorSet): void {
    const layouts: Array<{ right: number; y: number; fwd: number; style: BurstStyle }> = [
      { right: -6.8, y: 6.4, fwd: -3.5, style: 'willow' },
      { right: 0.0, y: 8.2, fwd: -5.5, style: 'chrysanthemum' },
      { right: 6.8, y: 6.4, fwd: -3.5, style: 'double-ring' },
    ];
    for (const item of layouts) {
      const target = this.getFormationAnchor(item.right, item.y, item.fwd, new THREE.Vector3());
      this.launchShellTo(target, item.style, colors, 1.15);
    }
  }

  private launchThemedShowShell(colors: ThemeColorSet, favorWillow: boolean): void {
    const style: BurstStyle = favorWillow
      ? Math.random() < 0.55
        ? 'willow'
        : 'chrysanthemum'
      : BURST_STYLES[this.salvoStyleCursor++ % BURST_STYLES.length];

    const right = (Math.random() - 0.5) * 18;
    const fwd = -2.5 - Math.random() * 7.5;
    const y = 4.6 + Math.random() * 4.8;
    const target = this.getFormationAnchor(right, y, fwd, new THREE.Vector3());
    this.launchShellTo(target, style, colors, 0.95 + Math.random() * 0.3);
  }

  private launchBackgroundAccentShell(colors: ThemeColorSet): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const right = side * (7.5 + Math.random() * 5.0);
    const fwd = -6.5 - Math.random() * 4.0;
    const y = 5.5 + Math.random() * 3.8;
    const style: BurstStyle = Math.random() < 0.5 ? 'willow' : 'chrysanthemum';
    const target = this.getFormationAnchor(right, y, fwd, new THREE.Vector3());
    this.launchShellTo(target, style, colors, 0.82);
  }

  private launchFinaleBarrageShell(colors: ThemeColorSet): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const right = side * (4.2 + Math.random() * 8.5);
    const fwd = -4.5 - Math.random() * 5.5;
    const y = 5.0 + Math.random() * 4.8;
    const style: BurstStyle =
      Math.random() < 0.52 ? 'willow' : Math.random() < 0.78 ? 'chrysanthemum' : 'spiral-palm';
    const target = this.getFormationAnchor(right, y, fwd, new THREE.Vector3());
    this.launchShellTo(target, style, colors, 1.18);
  }

  private launchNextPhotoWave(colors: ThemeColorSet): void {
    const wave = this.photoWaves[this.photoWaveIndex++];
    if (!wave || wave.length === 0) return;

    const isPair = wave.length >= 2;
    const slotStride = Math.floor(this.formationCap / wave.length);
    const waveSession = this.showSessionId;

    wave.forEach((points, idx) => {
      const offsetRight = isPair ? (idx === 0 ? -4.35 : 4.35) : 0;
      const offsetUp = isPair ? (idx === 0 ? 2.55 : 2.15) : 2.35;
      const offsetForward = 3.2;
      const size = isPair ? 6.4 : 7.6;

      const target = this.getFormationAnchor(offsetRight, offsetUp, offsetForward, new THREE.Vector3());
      const slotStart = idx * slotStride;

      // Launch a golden photo-rocket that detonates into the luminous expanding sphere -> crisp photo mosaic!
      this.launchShellTo(target, 'chrysanthemum', colors, 0.85, () => {
        if (waveSession !== this.showSessionId || this.disposed) return;
        this.clearFormationSlotRange(slotStart, slotStride);
        this.frameFlash = Math.max(this.frameFlash, 0.65);
        this.frameShockwave = Math.max(this.frameShockwave, 0.75);
        this.spawnFormation(points.slice(0, slotStride), {
          mode: 'photo',
          slotStart,
          offsetRight,
          offsetUp,
          offsetForward,
          width: size,
          height: size,
          sphereDur: 0.44,
          morphDur: 0.56,
          holdDur: 3.05,
          dissolveDur: 1.15,
        });
      });
    });
  }

  private enterFinale(colors: ThemeColorSet): void {
    this.phase = 'finale';
    this.phaseElapsed = 0;
    this.finaleLaunched = false;
    this.finaleBarrageTimer = 0.9;
    this.clearFormations();

    const mainText = (this.currentBlessing.fireworkText || '圣诞快乐').trim() || '圣诞快乐';
    const senderText = this.currentBlessing.sender?.trim()
      ? `From ${this.currentBlessing.sender.trim()}`
      : '';

    const maxPts = Math.min(5400, Math.floor(this.formationCap * 0.88));
    const sampled = this.sampleFinaleText(mainText, senderText, colors, maxPts);

    const targetCenter = this.getFormationAnchor(0, 2.55, 3.6, new THREE.Vector3());

    // Twin golden herald rockets launching into the text constellation
    const leftLaunch = this.getFormationAnchor(-3.2, 4.2, -1.0, new THREE.Vector3());
    this.launchShellTo(leftLaunch, 'willow', colors, 1.1);

    this.launchShellTo(targetCenter, 'chrysanthemum', colors, 1.0, () => {
      this.finaleLaunched = true;
      this.frameFlash = Math.max(this.frameFlash, 0.95);
      this.frameShockwave = Math.max(this.frameShockwave, 1.0);
      this.spawnFormation(sampled, {
        mode: 'text',
        slotStart: 0,
        offsetRight: 0,
        offsetUp: 2.55,
        offsetForward: 3.6,
        width: 11.4,
        height: 4.6,
        sphereDur: 0.42,
        morphDur: 0.62,
        holdDur: 4.5,
        dissolveDur: 1.75,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Ballistic Shells, Bursts & Secondary Crackle Sub-Sparks
  // ---------------------------------------------------------------------------

  private launchShellTo(
    target: THREE.Vector3,
    style: BurstStyle,
    colors: ThemeColorSet,
    scale: number,
    onDetonate?: (pos: THREE.Vector3) => void
  ): void {
    const fuseTime = 0.68 + Math.random() * 0.2;
    const gravity = 7.4;

    // Ground arc origin near y = -6.0
    const originX = target.x * 0.45 + (Math.random() - 0.5) * 3.5;
    const originY = -6.0;
    const originZ = target.z * 0.55 + (Math.random() - 0.5) * 2.5;

    const vx = (target.x - originX) / fuseTime;
    const vy = (target.y - originY + 0.5 * gravity * fuseTime * fuseTime) / fuseTime;
    const vz = (target.z - originZ) / fuseTime;

    const primary = new THREE.Color().copy(style === 'willow' ? colors.secondary : colors.primary);
    const secondary = new THREE.Color().copy(style === 'heart' ? new THREE.Color('#ff638a') : colors.secondary);
    const accent = new THREE.Color().copy(colors.star);

    // Enrich firework warmth with champagne gold for willow & chrysanthemum
    if (style === 'willow') {
      primary.set('#ffd478').lerp(colors.secondary, 0.35);
      secondary.set('#ffaa44').lerp(colors.ribbonA, 0.35);
    } else if (style === 'heart') {
      primary.set('#ff4d7d').lerp(colors.primary, 0.3);
      secondary.set('#ffd29d');
    }

    this.shells.push({
      x: originX,
      y: originY,
      z: originZ,
      vx,
      vy,
      vz,
      age: 0,
      fuseTime,
      trailTimer: 0,
      style,
      primary,
      secondary,
      accent,
      scale,
      onDetonate,
    });

    this.sound.playFireworkLaunch();
  }

  private updateShells(dt: number): void {
    const gravity = 7.4;

    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.age += dt;
      s.vy -= gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      // Glowing rising golden spark trail
      s.trailTimer -= dt;
      if (s.trailTimer <= 0) {
        s.trailTimer = 0.015;
        for (let k = 0; k < 2; k++) {
          this.spawnBallisticParticle(
            s.x + (Math.random() - 0.5) * 0.14,
            s.y + (Math.random() - 0.5) * 0.14,
            s.z + (Math.random() - 0.5) * 0.14,
            -s.vx * 0.08 + (Math.random() - 0.5) * 0.9,
            -s.vy * 0.08 + (Math.random() - 0.5) * 0.6,
            -s.vz * 0.08 + (Math.random() - 0.5) * 0.9,
            k === 0 ? s.accent : s.secondary,
            0.34 + Math.random() * 0.25,
            0.55 + Math.random() * 0.38,
            1,
            2.6,
            1.8
          );
        }
      }

      if (s.age >= s.fuseTime) {
        this.detonateShell(s);
        this.shells.splice(i, 1);
      }
    }
  }

  private detonateShell(shell: ActiveShell): void {
    const pos = this.tmpVec.set(shell.x, shell.y, shell.z);
    this.sound.playFireworkBurst(shell.scale);

    // Post-processing exposure flash + shockwave impulse
    this.frameFlash = Math.max(this.frameFlash, 0.52 * shell.scale);
    this.frameShockwave = Math.max(this.frameShockwave, 0.62 * shell.scale);

    if (shell.onDetonate) {
      // Lighter luminous halo burst so the photo/text formation takes center stage cleanly
      this.spawnBurstChrysanthemum(shell, 0.35);
      shell.onDetonate(pos.clone());
      return;
    }

    switch (shell.style) {
      case 'chrysanthemum':
        this.spawnBurstChrysanthemum(shell, 1.0);
        break;
      case 'willow':
        this.spawnBurstWillow(shell);
        break;
      case 'double-ring':
        this.spawnBurstDoubleRing(shell);
        break;
      case 'spiral-palm':
        this.spawnBurstSpiralPalm(shell);
        break;
      case 'heart':
        this.spawnBurstHeart(shell);
        break;
    }

    // Schedule secondary glittering crackle sub-sparks ~0.6s after main detonation
    this.crackles.push({
      x: shell.x,
      y: shell.y,
      z: shell.z,
      delay: 0.55 + Math.random() * 0.18,
      radius: 2.9 * shell.scale,
      color: shell.accent.clone(),
      count: Math.round(14 * shell.scale),
    });
  }

  private spawnBurstChrysanthemum(shell: ActiveShell, densityMul: number): void {
    const qualityScale = this.ballisticCap / 20000;
    const count = Math.round(clamp(260 * densityMul * (0.65 + 0.5 * qualityScale), 70, 520));
    const speedBase = 6.2 * shell.scale;

    for (let i = 0; i < count; i++) {
      // Golden-ratio Fibonacci sphere + organic jitter
      const u = 1 - ((i + 0.5) / count) * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      const phi = i * 2.399963229728653 + (Math.random() - 0.5) * 0.2;
      const dx = r * Math.cos(phi);
      const dy = u;
      const dz = r * Math.sin(phi);

      const isInner = i % 4 === 0;
      const spd = speedBase * (isInner ? 0.58 + Math.random() * 0.2 : 0.88 + Math.random() * 0.28);
      const col = isInner ? shell.accent : i % 2 === 0 ? shell.primary : shell.secondary;

      this.spawnBallisticParticle(
        shell.x,
        shell.y,
        shell.z,
        dx * spd,
        dy * spd,
        dz * spd,
        col,
        1.55 + Math.random() * 0.9,
        (isInner ? 0.72 : 0.92) + Math.random() * 0.45,
        0,
        1.65,
        2.35
      );
    }
  }

  private spawnBurstWillow(shell: ActiveShell): void {
    const qualityScale = this.ballisticCap / 20000;
    const rays = Math.round(clamp(76 * (0.65 + 0.5 * qualityScale), 46, 130));
    const dropletsPerRay = 5;
    const baseSpeed = 5.6 * shell.scale;

    for (let i = 0; i < rays; i++) {
      const u = 1 - ((i + 0.5) / rays) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - u * u));
      const phi = i * 2.399963229728653 + (Math.random() - 0.5) * 0.26;
      const dx = rad * Math.cos(phi);
      const dy = u * 0.88 + 0.14;
      const dz = rad * Math.sin(phi);

      // Multi-layer droplets along each ray produce lush continuous drooping golden willow curtains
      for (let d = 0; d < dropletsPerRay; d++) {
        const frac = 1 - d * 0.13;
        const spd = baseSpeed * frac * (0.88 + Math.random() * 0.2);
        this.tmpColorA.copy(shell.primary).lerp(shell.secondary, d / dropletsPerRay);
        if (d === 0) this.tmpColorA.lerp(shell.accent, 0.45);

        this.spawnBallisticParticle(
          shell.x,
          shell.y,
          shell.z,
          dx * spd,
          dy * spd,
          dz * spd,
          this.tmpColorA,
          2.6 + Math.random() * 1.15 - d * 0.22,
          (1.02 - d * 0.12) * shell.scale,
          1,
          1.35 + d * 0.16,
          4.15
        );
      }
    }
  }

  private spawnBurstDoubleRing(shell: ActiveShell): void {
    // Random 3D ring orientation basis
    const tiltX = (Math.random() - 0.5) * 1.2;
    const tiltY = Math.random() * Math.PI;
    const tiltZ = (Math.random() - 0.5) * 1.2;
    const euler = new THREE.Euler(tiltX, tiltY, tiltZ);
    const dir = new THREE.Vector3();

    // Outer primary ring
    const outerCount = 130;
    for (let i = 0; i < outerCount; i++) {
      const ang = (i / outerCount) * Math.PI * 2;
      dir.set(Math.cos(ang), Math.sin(ang), (Math.random() - 0.5) * 0.08).applyEuler(euler);
      const spd = (6.4 + Math.random() * 0.7) * shell.scale;
      this.spawnBallisticParticle(
        shell.x,
        shell.y,
        shell.z,
        dir.x * spd,
        dir.y * spd,
        dir.z * spd,
        i % 2 === 0 ? shell.primary : shell.secondary,
        1.75 + Math.random() * 0.65,
        0.95 + Math.random() * 0.35,
        0,
        1.55,
        2.1
      );
    }

    // Inner contrasting orthogonal/tilted accent ring
    const innerEuler = new THREE.Euler(tiltX + 0.55, tiltY + 0.8, tiltZ - 0.4);
    const innerCount = 86;
    for (let i = 0; i < innerCount; i++) {
      const ang = (i / innerCount) * Math.PI * 2;
      dir.set(Math.cos(ang), Math.sin(ang), (Math.random() - 0.5) * 0.06).applyEuler(innerEuler);
      const spd = (3.8 + Math.random() * 0.45) * shell.scale;
      this.spawnBallisticParticle(
        shell.x,
        shell.y,
        shell.z,
        dir.x * spd,
        dir.y * spd,
        dir.z * spd,
        shell.accent,
        1.55 + Math.random() * 0.55,
        0.82 + Math.random() * 0.3,
        0,
        1.65,
        2.0
      );
    }
  }

  private spawnBurstSpiralPalm(shell: ActiveShell): void {
    const arms = 7;
    const perArm = 38;
    const baseSpeed = 6.3 * shell.scale;

    for (let a = 0; a < arms; a++) {
      const armBaseAngle = (a / arms) * Math.PI * 2;
      const elev = ((a % 3) - 1) * 0.38;

      for (let j = 0; j < perArm; j++) {
        const t = (j + 1) / perArm;
        const twist = armBaseAngle + t * 2.15;
        const cosE = Math.cos(elev + t * 0.35);
        const dx = Math.cos(twist) * cosE;
        const dy = Math.sin(elev + t * 0.35);
        const dz = Math.sin(twist) * cosE;

        const spd = baseSpeed * (0.28 + t * 0.88);
        this.tmpColorA.copy(shell.accent).lerp(shell.primary, t);

        this.spawnBallisticParticle(
          shell.x,
          shell.y,
          shell.z,
          dx * spd,
          dy * spd,
          dz * spd,
          this.tmpColorA,
          1.7 + t * 0.9,
          (0.68 + t * 0.55) * shell.scale,
          1,
          1.55,
          2.65
        );
      }
    }
  }

  private spawnBurstHeart(shell: ActiveShell): void {
    const count = 210;
    const scaleSpeed = 0.36 * shell.scale;

    for (let i = 0; i < count; i++) {
      const t = (i / count) * Math.PI * 2;
      const sinT = Math.sin(t);
      const hx = 16 * sinT * sinT * sinT;
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const hz = (Math.random() - 0.5) * 2.2;

      // Orient heart facing the camera horizontally
      const vx = (this.camRight.x * hx + this.camToCam.x * hz) * scaleSpeed;
      const vy = hy * scaleSpeed + 0.6;
      const vz = (this.camRight.z * hx + this.camToCam.z * hz) * scaleSpeed;

      const col = i % 3 === 0 ? shell.secondary : shell.primary;
      this.spawnBallisticParticle(
        shell.x,
        shell.y,
        shell.z,
        vx,
        vy,
        vz,
        col,
        2.0 + Math.random() * 0.65,
        0.92 + Math.random() * 0.36,
        0,
        1.7,
        1.55
      );
    }
  }

  private updateCrackles(dt: number): void {
    for (let i = this.crackles.length - 1; i >= 0; i--) {
      const c = this.crackles[i];
      c.delay -= dt;
      if (c.delay > 0) continue;

      // Trigger sparkling crackle sub-pops around burst sphere
      for (let p = 0; p < c.count; p++) {
        const u = Math.random() * 2 - 1;
        const theta = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, 1 - u * u)) * c.radius * (0.65 + Math.random() * 0.5);
        const cx = c.x + r * Math.cos(theta);
        const cy = c.y + u * c.radius * 0.85 - 0.6;
        const cz = c.z + r * Math.sin(theta);

        for (let s = 0; s < 5; s++) {
          const sx = (Math.random() - 0.5) * 4.4;
          const sy = (Math.random() - 0.5) * 4.4;
          const sz = (Math.random() - 0.5) * 4.4;
          this.spawnBallisticParticle(
            cx,
            cy,
            cz,
            sx,
            sy,
            sz,
            c.color,
            0.32 + Math.random() * 0.28,
            0.85 + Math.random() * 0.45,
            2,
            2.8,
            2.2
          );
        }
      }

      this.crackles.splice(i, 1);
    }
  }

  private spawnBallisticParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: THREE.Color,
    lifetime: number,
    size: number,
    kind: number,
    drag: number,
    gravity: number
  ): void {
    if (this.ballisticCap === 0) return;

    const idx = this.bCursor;
    this.bCursor = (this.bCursor + 1) % this.ballisticCap;

    if (this.bLives[idx] <= 0) {
      this.bAliveCount++;
    }

    const i3 = idx * 3;
    this.bPositions[i3] = x;
    this.bPositions[i3 + 1] = y;
    this.bPositions[i3 + 2] = z;

    this.bVelocities[i3] = vx;
    this.bVelocities[i3 + 1] = vy;
    this.bVelocities[i3 + 2] = vz;

    this.bColors[i3] = color.r;
    this.bColors[i3 + 1] = color.g;
    this.bColors[i3 + 2] = color.b;

    this.bAges[idx] = 0;
    this.bLifetimes[idx] = lifetime;
    this.bLives[idx] = 1.0;
    this.bSizes[idx] = size;
    this.bKinds[idx] = kind;
    this.bDrags[idx] = drag;
    this.bGravities[idx] = gravity;
    this.bSeeds[idx] = Math.random();
    this.bNeedsUpload = true;
  }

  private updateBallisticParticles(dt: number, time: number): void {
    if (this.bAliveCount <= 0 && !this.bNeedsUpload) return;

    let alive = 0;
    const cap = this.ballisticCap;

    for (let i = 0; i < cap; i++) {
      if (this.bLives[i] <= 0) continue;

      this.bAges[i] += dt;
      const norm = 1 - this.bAges[i] / this.bLifetimes[i];
      if (norm <= 0) {
        this.bLives[i] = 0;
        continue;
      }

      this.bLives[i] = norm;
      alive++;

      const i3 = i * 3;
      const dragFactor = Math.exp(-this.bDrags[i] * dt);
      const windX = Math.sin(time * 0.9 + this.bSeeds[i] * 10.0) * 0.22 * dt;

      this.bVelocities[i3] = this.bVelocities[i3] * dragFactor + windX;
      this.bVelocities[i3 + 1] = this.bVelocities[i3 + 1] * dragFactor - this.bGravities[i] * dt;
      this.bVelocities[i3 + 2] = this.bVelocities[i3 + 2] * dragFactor;

      this.bPositions[i3] += this.bVelocities[i3] * dt;
      this.bPositions[i3 + 1] += this.bVelocities[i3 + 1] * dt;
      this.bPositions[i3 + 2] += this.bVelocities[i3 + 2] * dt;
    }

    this.bAliveCount = alive;
    this.bNeedsUpload = false;

    if (this.bGeo) {
      (this.bGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.bGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (this.bGeo.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
      (this.bGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.bGeo.getAttribute('aKind') as THREE.BufferAttribute).needsUpdate = true;
      (this.bGeo.getAttribute('aSeed') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------------
  // 3D Particle Formations (Countdown, Photo Mosaics, Finale Text)
  // ---------------------------------------------------------------------------

  private getFormationAnchor(
    offsetRight: number,
    offsetUp: number,
    offsetForward: number,
    out: THREE.Vector3
  ): THREE.Vector3 {
    out
      .set(0, offsetUp, 0)
      .addScaledVector(this.camRight, offsetRight)
      .addScaledVector(this.camToCam, offsetForward);
    return out;
  }

  private spawnFormation(
    points: SampledPoint[],
    opts: {
      mode: 'countdown' | 'photo' | 'text';
      slotStart: number;
      offsetRight: number;
      offsetUp: number;
      offsetForward: number;
      width: number;
      height: number;
      sphereDur: number;
      morphDur: number;
      holdDur: number;
      dissolveDur: number;
    }
  ): void {
    const available = Math.max(0, this.formationCap - opts.slotStart);
    const count = Math.min(points.length, available);
    if (count === 0) return;

    const targetX = new Float32Array(count);
    const targetY = new Float32Array(count);
    const targetZ = new Float32Array(count);
    const sphereX = new Float32Array(count);
    const sphereY = new Float32Array(count);
    const sphereZ = new Float32Array(count);
    const driftX = new Float32Array(count);
    const driftY = new Float32Array(count);
    const driftZ = new Float32Array(count);
    const baseR = new Float32Array(count);
    const baseG = new Float32Array(count);
    const baseB = new Float32Array(count);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);

    const sphereRadius = opts.mode === 'countdown' ? 2.8 : opts.mode === 'photo' ? 3.5 : 4.6;

    for (let i = 0; i < count; i++) {
      const pt = points[i];
      targetX[i] = pt.x * opts.width;
      targetY[i] = pt.y * opts.height;
      targetZ[i] = pt.z;

      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.max(0, 1 - u * u)) * sphereRadius * (0.45 + Math.random() * 0.65);
      sphereX[i] = rad * Math.cos(theta);
      sphereY[i] = u * sphereRadius * (0.45 + Math.random() * 0.65);
      sphereZ[i] = rad * Math.sin(theta);

      driftX[i] = (Math.random() - 0.5) * 2.6 + pt.x * 1.4;
      driftY[i] = -0.8 - Math.random() * 1.6 + pt.y * 0.6;
      driftZ[i] = (Math.random() - 0.5) * 2.2;

      baseR[i] = pt.r;
      baseG[i] = pt.g;
      baseB[i] = pt.b;
      sizes[i] = pt.size;
      seeds[i] = Math.random();

      const slot = opts.slotStart + i;
      this.fSizes[slot] = pt.size;
      this.fSeeds[slot] = seeds[i];
    }

    const anchor = this.getFormationAnchor(
      opts.offsetRight,
      opts.offsetUp,
      opts.offsetForward,
      this.tmpVec
    );

    this.formations.push({
      slotStart: opts.slotStart,
      count,
      mode: opts.mode,
      age: 0,
      sphereDur: opts.sphereDur,
      morphDur: opts.morphDur,
      holdDur: opts.holdDur,
      dissolveDur: opts.dissolveDur,
      frameSparkTimer: 0,
      offsetRight: opts.offsetRight,
      offsetUp: opts.offsetUp,
      offsetForward: opts.offsetForward,
      width: opts.width,
      height: opts.height,
      targetX,
      targetY,
      targetZ,
      sphereX,
      sphereY,
      sphereZ,
      driftX,
      driftY,
      driftZ,
      baseR,
      baseG,
      baseB,
      sizes,
      seeds,
      anchorX: anchor.x,
      anchorY: anchor.y,
      anchorZ: anchor.z,
    });

    this.fNeedsUpload = true;
  }

  private clearFormations(): void {
    this.formations.length = 0;
    this.fAlphas.fill(0);
    this.fNeedsUpload = true;
  }

  private clearFormationSlotRange(slotStart: number, slotLength: number): void {
    const slotEnd = Math.min(this.formationCap, slotStart + slotLength);
    for (let i = this.formations.length - 1; i >= 0; i--) {
      const f = this.formations[i];
      const fEnd = f.slotStart + f.count;
      if (f.slotStart < slotEnd && fEnd > slotStart) {
        this.formations.splice(i, 1);
      }
    }
    this.fAlphas.fill(0, slotStart, slotEnd);
    this.fNeedsUpload = true;
  }

  private updateFormations(dt: number, time: number, colors: ThemeColorSet): void {
    if (this.formations.length === 0 && !this.fNeedsUpload) return;

    const anchorLerp = 1 - Math.exp(-5.0 * dt);

    for (let fIdx = this.formations.length - 1; fIdx >= 0; fIdx--) {
      const f = this.formations[fIdx];
      f.age += dt;

      const tSphereEnd = f.sphereDur;
      const tMorphEnd = tSphereEnd + f.morphDur;
      const tHoldEnd = tMorphEnd + f.holdDur;
      const tTotal = tHoldEnd + f.dissolveDur;

      if (f.age >= tTotal) {
        // Clear slots cleanly
        for (let i = 0; i < f.count; i++) {
          this.fAlphas[f.slotStart + i] = 0;
        }
        this.formations.splice(fIdx, 1);
        this.fNeedsUpload = true;
        continue;
      }

      // Smoothly track camera-facing anchor
      const desired = this.getFormationAnchor(f.offsetRight, f.offsetUp, f.offsetForward, this.tmpVec);
      f.anchorX += (desired.x - f.anchorX) * anchorLerp;
      f.anchorY += (desired.y - f.anchorY) * anchorLerp;
      f.anchorZ += (desired.z - f.anchorZ) * anchorLerp;

      const rx = this.camRight.x;
      const rz = this.camRight.z;
      const fx = this.camToCam.x;
      const fz = this.camToCam.z;

      // Golden framing sparks around photo mosaics & finale text during hold
      if ((f.mode === 'photo' || f.mode === 'text') && f.age > tMorphEnd * 0.8 && f.age < tHoldEnd) {
        f.frameSparkTimer -= dt;
        if (f.frameSparkTimer <= 0) {
          f.frameSparkTimer = 0.045;
          const ang = time * 2.8 + Math.random() * Math.PI * 2;
          const edgeX = Math.cos(ang) * f.width * 0.54;
          const edgeY = Math.sin(ang) * f.height * 0.54;
          const wx = f.anchorX + rx * edgeX;
          const wy = f.anchorY + edgeY;
          const wz = f.anchorZ + rz * edgeX;
          this.spawnBallisticParticle(
            wx,
            wy,
            wz,
            (Math.random() - 0.5) * 0.8,
            0.35 + Math.random() * 0.6,
            (Math.random() - 0.5) * 0.8,
            Math.random() < 0.5 ? colors.star : colors.secondary,
            0.65 + Math.random() * 0.5,
            0.48 + Math.random() * 0.35,
            1,
            1.6,
            0.8
          );
        }
      }

      const goldR = colors.star.r;
      const goldG = colors.star.g;
      const goldB = colors.star.b;

      for (let i = 0; i < f.count; i++) {
        const slot = f.slotStart + i;
        const s3 = slot * 3;

        let lx = 0;
        let ly = 0;
        let lz = 0;
        let alpha = 1;
        let goldMix = 0;

        if (f.age < tSphereEnd) {
          // Luminous expanding golden explosion sphere
          const p = easeOutCubic(f.age / Math.max(0.001, tSphereEnd));
          lx = f.sphereX[i] * p;
          ly = f.sphereY[i] * p;
          lz = f.sphereZ[i] * p;
          alpha = Math.min(1, p * 1.4);
          goldMix = 0.85;
        } else if (f.age < tMorphEnd) {
          // Crisp morph into glowing 3D formation
          const p = easeOutCubic((f.age - tSphereEnd) / Math.max(0.001, f.morphDur));
          lx = f.sphereX[i] + (f.targetX[i] - f.sphereX[i]) * p;
          ly = f.sphereY[i] + (f.targetY[i] - f.sphereY[i]) * p;
          lz = f.sphereZ[i] + (f.targetZ[i] - f.sphereZ[i]) * p;
          alpha = 0.9 + 0.1 * p;
          goldMix = (1 - p) * 0.72;
        } else if (f.age < tHoldEnd) {
          // Clear luminous hold with subtle floating parallax depth
          const floatWave = Math.sin(time * 2.1 + f.seeds[i] * 6.283 + f.targetX[i] * 0.5);
          lx = f.targetX[i];
          ly = f.targetY[i] + floatWave * (f.mode === 'photo' ? 0.045 : 0.065);
          lz = f.targetZ[i] + Math.cos(time * 1.6 + f.targetY[i] * 0.6) * 0.08;
          alpha = 1.0;
          goldMix = 0;
        } else {
          // Dissolve into drifting glowing embers
          const p = clamp((f.age - tHoldEnd) / Math.max(0.001, f.dissolveDur), 0, 1);
          const p2 = p * p;
          lx = f.targetX[i] + f.driftX[i] * p;
          ly = f.targetY[i] + f.driftY[i] * p - 1.4 * p2;
          lz = f.targetZ[i] + f.driftZ[i] * p;
          alpha = Math.pow(1 - p, 1.55);
          goldMix = p * 0.55;
        }

        this.fPositions[s3] = f.anchorX + rx * lx + fx * lz;
        this.fPositions[s3 + 1] = f.anchorY + ly;
        this.fPositions[s3 + 2] = f.anchorZ + rz * lx + fz * lz;

        this.fColors[s3] = f.baseR[i] + (goldR - f.baseR[i]) * goldMix;
        this.fColors[s3 + 1] = f.baseG[i] + (goldG - f.baseG[i]) * goldMix;
        this.fColors[s3 + 2] = f.baseB[i] + (goldB - f.baseB[i]) * goldMix;
        this.fAlphas[slot] = alpha;
      }

      this.fNeedsUpload = true;
    }

    if (this.fNeedsUpload && this.fGeo) {
      this.fNeedsUpload = false;
      (this.fGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.fGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
      (this.fGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
      (this.fGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.fGeo.getAttribute('aSeed') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Offscreen Canvas2D Samplers (Countdown, Photos, Finale Text)
  // ---------------------------------------------------------------------------

  private sampleCountdownDigit(
    digit: string,
    colors: ThemeColorSet,
    maxPoints: number
  ): SampledPoint[] {
    if (typeof document === 'undefined') return [];

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    ctx.clearRect(0, 0, size, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 205px Georgia, "Times New Roman", serif';

    const grad = ctx.createLinearGradient(0, 30, 0, size - 30);
    grad.addColorStop(0, '#fff9df');
    grad.addColorStop(0.5, '#ffd782');
    grad.addColorStop(1, '#ff9f5a');
    ctx.fillStyle = grad;
    ctx.fillText(digit, size * 0.5, size * 0.53);

    const img = ctx.getImageData(0, 0, size, size).data;
    const candidates: Array<{ x: number; y: number; lum: number }> = [];

    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const a = img[(y * size + x) * 4 + 3];
        if (a > 90) {
          candidates.push({
            x: x / size - 0.5,
            y: 0.5 - y / size,
            lum: a / 255,
          });
        }
      }
    }

    const stride = Math.max(1, candidates.length / maxPoints);
    const out: SampledPoint[] = [];

    for (let i = 0; i < candidates.length && out.length < maxPoints; i += stride) {
      const c = candidates[Math.floor(i)];
      this.tmpColorB.copy(colors.star).lerp(colors.secondary, Math.random() * 0.65);
      out.push({
        x: c.x + (Math.random() - 0.5) * 0.008,
        y: c.y + (Math.random() - 0.5) * 0.008,
        z: (Math.random() - 0.5) * 0.42,
        r: this.tmpColorB.r,
        g: this.tmpColorB.g,
        b: this.tmpColorB.b,
        size: 0.72 + Math.random() * 0.45,
      });
    }

    return out;
  }

  private sampleFinaleText(
    mainText: string,
    senderText: string,
    colors: ThemeColorSet,
    maxPoints: number
  ): SampledPoint[] {
    if (typeof document === 'undefined') return [];

    const w = 680;
    const h = 260;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Dynamically fit main text so long blessings never clip
    let mainFontSize = 112;
    const fontFamily = '"PingFang SC", "Noto Serif SC", "Microsoft YaHei", Georgia, serif';
    ctx.font = `700 ${mainFontSize}px ${fontFamily}`;
    let measured = ctx.measureText(mainText).width;
    while (measured > w * 0.88 && mainFontSize > 42) {
      mainFontSize -= 6;
      ctx.font = `700 ${mainFontSize}px ${fontFamily}`;
      measured = ctx.measureText(mainText).width;
    }

    const mainY = senderText ? h * 0.4 : h * 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(mainText, w * 0.5, mainY);

    if (senderText) {
      let subSize = 40;
      ctx.font = `500 ${subSize}px Georgia, "PingFang SC", serif`;
      while (ctx.measureText(senderText).width > w * 0.84 && subSize > 22) {
        subSize -= 3;
        ctx.font = `500 ${subSize}px Georgia, "PingFang SC", serif`;
      }
      ctx.fillStyle = '#ffe2a0';
      ctx.fillText(senderText, w * 0.5, h * 0.78);
    }

    const img = ctx.getImageData(0, 0, w, h).data;
    const candidates: Array<{ x: number; y: number; isSub: boolean }> = [];

    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const a = img[(y * w + x) * 4 + 3];
        if (a > 95) {
          candidates.push({
            x: x / w - 0.5,
            y: 0.5 - y / h,
            isSub: senderText.length > 0 && y > h * 0.62,
          });
        }
      }
    }

    const stride = Math.max(1, candidates.length / maxPoints);
    const out: SampledPoint[] = [];

    for (let i = 0; i < candidates.length && out.length < maxPoints; i += stride) {
      const c = candidates[Math.floor(i)];
      if (c.isSub) {
        this.tmpColorC.copy(colors.accent).lerp(colors.primary, 0.35);
      } else {
        const gradMix = clamp(c.x + 0.5, 0, 1);
        this.tmpColorC.copy(colors.star).lerp(colors.secondary, gradMix * 0.75);
        if (Math.random() < 0.22) {
          this.tmpColorC.lerp(colors.primary, 0.45);
        }
      }

      out.push({
        x: c.x + (Math.random() - 0.5) * 0.004,
        y: c.y + (Math.random() - 0.5) * 0.006,
        z: (Math.random() - 0.5) * 0.35,
        r: this.tmpColorC.r,
        g: this.tmpColorC.g,
        b: this.tmpColorC.b,
        size: c.isSub ? 0.56 + Math.random() * 0.28 : 0.68 + Math.random() * 0.42,
      });
    }

    return out;
  }

  private presamplePhotos(photos: PhotoItem[], sessionId: number): void {
    if (photos.length === 0 || typeof Image === 'undefined' || typeof document === 'undefined') {
      this.photosLoadingCount = 0;
      return;
    }

    // Group into cinematic waves: 1 photo per wave for <= 2 photos, or 2 per wave for 3..6 photos
    const usePairs = photos.length >= 3;
    const perPhotoTarget = usePairs
      ? Math.min(3800, Math.max(2400, Math.floor(this.formationCap * 0.48)))
      : Math.min(4200, Math.max(2800, Math.floor(this.formationCap * 0.78)));

    const results: Array<SampledPoint[] | null> = new Array(photos.length).fill(null);
    this.photosLoadingCount = photos.length;

    const finalize = (): void => {
      if (sessionId !== this.showSessionId || this.disposed) return;
      const valid = results.filter((pts): pts is SampledPoint[] => pts !== null && pts.length > 0);
      this.photoWaves = [];

      if (usePairs) {
        for (let i = 0; i < valid.length; i += 2) {
          const wave = valid.slice(i, i + 2);
          if (wave.length > 0) this.photoWaves.push(wave);
        }
      } else {
        for (const pts of valid) {
          this.photoWaves.push([pts]);
        }
      }
    };

    photos.forEach((photo, idx) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (sessionId === this.showSessionId && !this.disposed) {
          results[idx] = this.sampleImageToPoints(img, perPhotoTarget);
        }
        this.photosLoadingCount = Math.max(0, this.photosLoadingCount - 1);
        if (this.photosLoadingCount === 0) finalize();
      };
      img.onerror = () => {
        this.photosLoadingCount = Math.max(0, this.photosLoadingCount - 1);
        if (this.photosLoadingCount === 0) finalize();
      };
      img.src = photo.dataUrl;
    });
  }

  private sampleImageToPoints(img: HTMLImageElement, targetCount: number): SampledPoint[] {
    const grid = 112;
    const canvas = document.createElement('canvas');
    canvas.width = grid;
    canvas.height = grid;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    // Center-crop square
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const side = Math.min(iw, ih);
    const sx = (iw - side) * 0.5;
    const sy = (ih - side) * 0.5;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, grid, grid);

    const data = ctx.getImageData(0, 0, grid, grid).data;
    const candidates: SampledPoint[] = [];

    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const nx = x / grid - 0.5;
        const ny = 0.5 - y / grid;

        // Soft circular medallion mask so photo particle mosaic looks cohesive & sculptural
        const dist = Math.hypot(nx * 2, ny * 2);
        if (dist > 0.98) continue;

        const off = (y * grid + x) * 4;
        const a = data[off + 3] / 255;
        if (a < 0.15) continue;

        // Decode sRGB roughly to linear + gentle cinema contrast & vibrance boost
        const sr = data[off] / 255;
        const sg = data[off + 1] / 255;
        const sb = data[off + 2] / 255;
        const lum = 0.299 * sr + 0.587 * sg + 0.114 * sb;

        // Skip ultra-dark background pixels selectively to concentrate particles on vivid subject details
        if (lum < 0.065 && Math.random() > 0.22) continue;

        // Gentle sRGB-to-linear curve preserving vibrant midtones
        const r = Math.pow(clamp(sr * 1.12, 0, 1), 1.65);
        const g = Math.pow(clamp(sg * 1.12, 0, 1), 1.65);
        const b = Math.pow(clamp(sb * 1.12, 0, 1), 1.65);

        // Subtle 3D parallax relief depth driven by luminance
        const depthZ = (lum - 0.5) * 0.72 + (Math.random() - 0.5) * 0.08;

        candidates.push({
          x: nx + (Math.random() - 0.5) * 0.004,
          y: ny + (Math.random() - 0.5) * 0.004,
          z: depthZ,
          r: Math.max(0.04, r),
          g: Math.max(0.04, g),
          b: Math.max(0.04, b),
          size: 0.52 + lum * 0.42,
        });
      }
    }

    if (candidates.length <= targetCount) {
      return candidates;
    }

    // Evenly subsample across the full canvas grid for uniform crisp coverage
    const stride = candidates.length / targetCount;
    const out: SampledPoint[] = [];
    for (let i = 0; i < targetCount; i++) {
      out.push(candidates[Math.min(candidates.length - 1, Math.floor(i * stride))]);
    }
    return out;
  }
}
