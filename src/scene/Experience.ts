import * as THREE from 'three';
import {
  createThemeColorSet,
  lerpThemeColorSet,
  QUALITY_PRESETS,
  THEME_MAP,
} from '../config/themes';
import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../contracts';
import type {
  BlessingConfig,
  DisplayLayoutMode,
  EffectiveDisplayLayout,
  GestureState,
  PhotoItem,
  QualityLevel,
  RendererBackendKind,
  SceneId,
  SceneMode,
  ThemeColorSet,
  ThemeId,
} from '../types';
import { EnvironmentStage } from './EnvironmentStage';
import { FireworksShow } from './FireworksShow';
import { PhotoGallery } from './PhotoGallery';
import { CinematicPostProcessing } from './PostProcessing';
import { RibbonAndOrnaments } from './RibbonAndOrnaments';
import { MeteorShowerStage } from './scenes/MeteorShowerStage';
import { NewYearFireworksStage } from './scenes/NewYearFireworksStage';
import { WinterSnowStage } from './scenes/WinterSnowStage';
import { SparkBurst } from './SparkBurst';
import { TreeParticles } from './TreeParticles';

interface PointerDragState {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  movedDist: number;
}

const DEFAULT_RADIUS = 20.8;
const DEFAULT_POLAR = 1.46; // slightly below horizon looking heroically up
const DEFAULT_AZIMUTH = 0.25;
const INTRO_DURATION = 6.6;

export class Experience implements ExperienceAPI {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sound: SoundEngineAPI;
  private readonly callbacks: ExperienceCallbacks;

  private readonly post: CinematicPostProcessing;
  private readonly christmasGroup = new THREE.Group();
  private readonly environment: EnvironmentStage;
  private readonly treeParticles: TreeParticles;
  private readonly ribbonAndOrnaments: RibbonAndOrnaments;
  private readonly photoGallery: PhotoGallery;
  private readonly fireworks: FireworksShow;
  private readonly sparkBurst: SparkBurst;
  private readonly newYearStage: NewYearFireworksStage;
  private readonly meteorStage: MeteorShowerStage;
  private readonly snowStage: WinterSnowStage;

  // Theme, scene & quality state
  private activeScene: SceneId = 'newyear';
  private themeId: ThemeId = 'solar-crimson';
  private quality: QualityLevel;
  private readonly currentColors: ThemeColorSet;
  private readonly targetColors: ThemeColorSet;

  // Mode, intro & cinema state
  private mode: SceneMode = 'tree';
  private morphValue = 0;
  private morphTarget = 0;
  private autoRotate = true;
  private cinemaMode = false;
  private displayLayoutMode: DisplayLayoutMode = 'auto';
  private effectiveLayout: EffectiveDisplayLayout = 'standard';
  private viewOffsetRatio = 0; // smooth 0 -> 0.22 for Li Auto dual-screen left-screen alignment
  private bladeOpen = false;
  private modeSteps = { newyear: 0, snow: 0, meteor: 0 };
  private wideSpanValue = 1;

  private introElapsed = 0;
  private introProgress = 0;
  private introCompletedNotified = false;
  private starIgnitedThisIntro = false;

  // Dynamic FX impulses
  private shockwave = 0;
  private flashIntensity = 0;

  // Spherical camera rig with inertia damping
  private azimuth = DEFAULT_AZIMUTH;
  private targetAzimuth = DEFAULT_AZIMUTH;
  private polar = DEFAULT_POLAR;
  private targetPolar = DEFAULT_POLAR;
  private radius = DEFAULT_RADIUS;
  private targetRadius = DEFAULT_RADIUS;
  private readonly lookTarget = new THREE.Vector3(0, 0.25, 0);
  private readonly targetLook = new THREE.Vector3(0, 0.25, 0);

  // Pointer & touch state
  private readonly drag: PointerDragState = {
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    movedDist: 0,
  };
  private readonly activeTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDistance = 0;
  private pointerHoverNdc: THREE.Vector2 | null = null;
  private readonly pointerWorld = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly scratchVec3 = new THREE.Vector3();
  private readonly scratchVec2 = new THREE.Vector2();
  private readonly starWorldPos = new THREE.Vector3();
  private readonly starProjected = new THREE.Vector3();
  private readonly starScreenUv = new THREE.Vector2(0.5, 0.72);
  private readonly clickPlane = new THREE.Plane();
  private readonly clickNormal = new THREE.Vector3();

  // Loop & lifecycle
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private disposed = false;
  private readonly abortController = new AbortController();

  constructor(
    canvas: HTMLCanvasElement,
    sound: SoundEngineAPI,
    options: {
      initialScene?: SceneId;
      initialTheme?: ThemeId;
      initialQuality?: QualityLevel;
      callbacks?: ExperienceCallbacks;
    } = {}
  ) {
    this.canvas = canvas;
    this.sound = sound;
    this.callbacks = options.callbacks ?? {};
    this.activeScene = options.initialScene ?? 'newyear';
    const defaultThemeByScene: Record<SceneId, ThemeId> = {
      newyear: 'solar-crimson',
      christmas: 'rose-gold',
      snow: 'arctic-aurora',
      meteor: 'obsidian-violet',
    };
    this.themeId = options.initialTheme ?? defaultThemeByScene[this.activeScene];
    this.quality = options.initialQuality ?? this.detectDefaultQuality();

    const initialPalette = THEME_MAP[this.themeId];
    this.currentColors = createThemeColorSet(initialPalette);
    this.targetColors = createThemeColorSet(initialPalette);

    // Initialize WebGL2 renderer
    const context = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      depth: true,
      stencil: false,
    });
    if (!context) {
      throw new Error('WEBGL2_UNSUPPORTED');
    }

    const preset = QUALITY_PRESETS[this.quality];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.autoClear = true;
    this.renderer.setClearColor(0x020206, 1);
    this.renderer.toneMapping = THREE.NoToneMapping; // Handled in CinematicPostProcessing HDR pass

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.1,
      260
    );

    const drawSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(drawSize);
    this.post = new CinematicPostProcessing(this.renderer, drawSize.x, drawSize.y, preset);

    // Build all scene layers
    this.environment = new EnvironmentStage(preset, this.currentColors);
    this.treeParticles = new TreeParticles(preset, this.currentColors);
    this.ribbonAndOrnaments = new RibbonAndOrnaments(preset, this.currentColors);
    this.photoGallery = new PhotoGallery((photo) => {
      this.callbacks.onFocusedPhotoChange?.(photo);
      if (photo) {
        this.sound.playPhotoFlip(true);
      }
    });
    this.fireworks = new FireworksShow(preset, this.sound, (active) => {
      this.callbacks.onFireworksStateChange?.(active);
    });
    this.sparkBurst = new SparkBurst();
    this.newYearStage = new NewYearFireworksStage(preset, this.currentColors, this.sound);
    this.meteorStage = new MeteorShowerStage(preset, this.currentColors, this.sound);
    this.snowStage = new WinterSnowStage(preset, this.currentColors, this.sound);

    this.christmasGroup.add(
      this.environment.group,
      this.treeParticles.group,
      this.ribbonAndOrnaments.group,
      this.photoGallery.group,
      this.fireworks.group,
      this.sparkBurst.group
    );

    this.christmasGroup.visible = this.activeScene === 'christmas';
    this.newYearStage.group.visible = this.activeScene === 'newyear';
    this.meteorStage.group.visible = this.activeScene === 'meteor';
    this.snowStage.group.visible = this.activeScene === 'snow';

    if (this.activeScene !== 'christmas') {
      this.applySceneCameraPreset(this.activeScene);
      this.introElapsed = INTRO_DURATION;
      this.introProgress = 1;
      this.introCompletedNotified = true;
    }

    this.scene.add(
      this.christmasGroup,
      this.newYearStage.group,
      this.meteorStage.group,
      this.snowStage.group
    );

    this.updateDisplayLayout(true);
    this.updateCameraTransform(0, 1);
    this.bindEvents();
    this.startLoop();
  }

  private detectDefaultQuality(): QualityLevel {
    const mobile = window.innerWidth < 768 || navigator.maxTouchPoints > 1;
    if (mobile) return 'medium';
    const cores = navigator.hardwareConcurrency ?? 4;
    return cores >= 8 ? 'high' : 'medium';
  }

  private bindEvents(): void {
    const { signal } = this.abortController;

    window.addEventListener('resize', () => this.handleResize(), { signal });

    this.canvas.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        this.canvas.setPointerCapture(e.pointerId);
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.activeTouches.size === 1) {
          this.drag.active = true;
          this.drag.pointerId = e.pointerId;
          this.drag.startX = e.clientX;
          this.drag.startY = e.clientY;
          this.drag.lastX = e.clientX;
          this.drag.lastY = e.clientY;
          this.drag.movedDist = 0;
        } else if (this.activeTouches.size === 2) {
          this.drag.active = false;
          this.lastPinchDistance = this.getTwoTouchDistance();
        }
      },
      { signal }
    );

    this.canvas.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
          if (!this.pointerHoverNdc) this.pointerHoverNdc = new THREE.Vector2(nx, ny);
          else this.pointerHoverNdc.set(nx, ny);
        }

        if (this.activeTouches.has(e.pointerId)) {
          this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }

        if (this.activeTouches.size === 2) {
          const dist = this.getTwoTouchDistance();
          if (this.lastPinchDistance > 0 && dist > 0) {
            const delta = this.lastPinchDistance - dist;
            this.targetRadius = THREE.MathUtils.clamp(this.targetRadius + delta * 0.045, 9.5, 36);
          }
          this.lastPinchDistance = dist;
          return;
        }

        if (!this.drag.active || this.drag.pointerId !== e.pointerId) return;

        const dx = e.clientX - this.drag.lastX;
        const dy = e.clientY - this.drag.lastY;
        this.drag.lastX = e.clientX;
        this.drag.lastY = e.clientY;
        this.drag.movedDist += Math.hypot(dx, dy);

        this.targetAzimuth -= dx * 0.0058;
        this.targetPolar = THREE.MathUtils.clamp(this.targetPolar - dy * 0.0046, 0.52, 2.08);
      },
      { signal }
    );

    const endPointer = (e: PointerEvent, allowClick: boolean) => {
      const wasPrimaryDrag = this.drag.active && this.drag.pointerId === e.pointerId;
      const moved = this.drag.movedDist;
      this.activeTouches.delete(e.pointerId);
      if (this.activeTouches.size < 2) {
        this.lastPinchDistance = 0;
      }
      if (wasPrimaryDrag) {
        this.drag.active = false;
        this.drag.pointerId = -1;
      }
      if (allowClick && wasPrimaryDrag && moved < 9) {
        const rect = this.canvas.getBoundingClientRect();
        const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ndcY = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
        this.handleCanvasTap(ndcX, ndcY);
      }
    };

    this.canvas.addEventListener('pointerup', (e) => endPointer(e, true), { signal });
    this.canvas.addEventListener('pointercancel', (e) => endPointer(e, false), { signal });
    this.canvas.addEventListener(
      'pointerleave',
      () => {
        this.pointerHoverNdc = null;
      },
      { signal }
    );

    this.canvas.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        const zoomDelta = e.deltaY * 0.014;
        this.targetRadius = THREE.MathUtils.clamp(this.targetRadius + zoomDelta, 9.5, 36);
      },
      { passive: false, signal }
    );

    // WebGL context loss safety
    this.canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this.callbacks.onStatus?.('WebGL 渲染上下文暂停，正在恢复…');
      },
      { signal }
    );
  }

  private getTwoTouchDistance(): number {
    const pts = Array.from(this.activeTouches.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private handleCanvasTap(ndcX: number, ndcY: number): void {
    // Non-Christmas scenes handle interactive sky/terrain taps directly
    if (this.activeScene !== 'christmas') {
      this.scatterSparkAtNdc(ndcX, ndcY);
      return;
    }

    // In Nebula mode, check photo medallion click first
    if (this.morphValue > 0.35) {
      const picked = this.photoGallery.pickAtNdc(ndcX, ndcY, this.camera);
      const currentFocused = this.photoGallery.getFocusedPhoto();
      if (picked) {
        if (currentFocused && currentFocused.id === picked.id) {
          this.photoGallery.unfocus();
          this.sound.playPhotoFlip(false);
        } else {
          this.photoGallery.focusPhotoById(picked.id);
        }
        return;
      }
      if (currentFocused) {
        this.photoGallery.unfocus();
        this.sound.playPhotoFlip(false);
        return;
      }
    }

    // Otherwise scatter starlight sparks at clicked 3D position
    this.scatterSparkAtNdc(ndcX, ndcY);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const preset = QUALITY_PRESETS[this.quality];

    this.camera.aspect = width / height;
    this.updateDisplayLayout(false);
    this.applyCameraProjection(width, height);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxDpr));
    this.renderer.setSize(width, height, false);

    const drawSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(drawSize);
    this.post.resize(drawSize.x, drawSize.y, preset);
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) * 0.001));
      this.lastFrameMs = nowMs;
      this.stepAndRender(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stepAndRender(dt: number): void {
    this.elapsedTime += dt;

    // 1. Smooth theme color cross-fade
    lerpThemeColorSet(this.currentColors, this.targetColors, 1 - Math.exp(-dt * 3.8));

    // 2. Smooth morph interpolation (Tree <-> Spiral Nebula)
    this.morphValue = THREE.MathUtils.damp(this.morphValue, this.morphTarget, 2.8, dt);

    // 3. 3-Act Opening Intro progression
    if (this.introElapsed < INTRO_DURATION) {
      this.introElapsed = Math.min(INTRO_DURATION, this.introElapsed + dt);
      const t = this.introElapsed / INTRO_DURATION;
      // Smooth dramatic ease-out with gentle anticipation
      this.introProgress = t < 0.15
        ? (t / 0.15) * 0.14
        : 0.14 + 0.86 * (1 - Math.pow(1 - (t - 0.15) / 0.85, 2.35));

      if (!this.starIgnitedThisIntro && this.introProgress >= 0.8) {
        this.starIgnitedThisIntro = true;
        this.shockwave = Math.max(this.shockwave, 0.72);
        this.flashIntensity = Math.max(this.flashIntensity, 0.32);
      }

      if (this.introElapsed >= INTRO_DURATION && !this.introCompletedNotified) {
        this.introProgress = 1;
        this.introCompletedNotified = true;
        this.callbacks.onIntroComplete?.();
      }
    } else {
      this.introProgress = 1;
    }

    // 4. Audio reactive FFT analysis
    const audio = this.sound.getReactiveData();

    // 4.5 Smooth panoramic, Li Auto dual-screen & left-blade frustum offset interpolation
    const desktopWidth = Math.max(1, window.innerWidth);
    const targetOffset =
      this.effectiveLayout === 'liauto-dual' &&
      (this.activeScene !== 'christmas' || this.mode === 'tree')
        ? 0.215
        : this.bladeOpen && desktopWidth >= 768 && this.effectiveLayout !== 'liauto-dual'
          ? -Math.min(180, desktopWidth * 0.125) / desktopWidth
          : 0;
    const targetWideSpan =
      this.effectiveLayout === 'liauto-dual'
        ? 1.68
        : this.effectiveLayout === 'ultrawide'
          ? 1.42
          : 1.0;
    const prevOffset = this.viewOffsetRatio;
    this.viewOffsetRatio = THREE.MathUtils.damp(this.viewOffsetRatio, targetOffset, 4.2, dt);
    this.wideSpanValue = THREE.MathUtils.damp(this.wideSpanValue, targetWideSpan, 3.6, dt);
    if (Math.abs(this.viewOffsetRatio - prevOffset) > 0.0001) {
      this.applyCameraProjection(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
    }

    // 5. Camera choreography & damping
    this.updateCameraTransform(dt, 0);

    // 6. Pointer hover world-space raycast for subtle tree particle repulsion/shimmer
    let pointerWorldArg: THREE.Vector3 | null = null;
    if (this.pointerHoverNdc && !this.drag.active) {
      this.raycaster.setFromCamera(this.pointerHoverNdc, this.camera);
      this.camera.getWorldDirection(this.clickNormal);
      this.clickPlane.setFromNormalAndCoplanarPoint(this.clickNormal, this.lookTarget);
      if (this.raycaster.ray.intersectPlane(this.clickPlane, this.pointerWorld)) {
        pointerWorldArg = this.pointerWorld;
      }
    }

    // 7. Decay impulses
    this.shockwave = Math.max(0, this.shockwave - dt * 1.18);
    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 2.4);

    // 8. Update active 3D scene layers
    let starVis = 0;

    if (this.activeScene === 'newyear' || this.activeScene === 'meteor' || this.activeScene === 'snow') {
      const stage =
        this.activeScene === 'newyear'
          ? this.newYearStage
          : this.activeScene === 'meteor'
            ? this.meteorStage
            : this.snowStage;
      const stageResult = stage.update({
        time: this.elapsedTime,
        dt,
        colors: this.currentColors,
        audio,
        wideSpan: this.wideSpanValue,
        camera: this.camera,
      });
      if (stageResult.flashIntensity > 0) {
        this.flashIntensity = Math.min(1, Math.max(this.flashIntensity, stageResult.flashIntensity));
      }
      if (stageResult.shockwaveImpulse > 0) {
        this.shockwave = Math.min(1, Math.max(this.shockwave, stageResult.shockwaveImpulse));
      }
      this.starProjected.copy(stageResult.focalWorldPos).project(this.camera);
      const inFront = this.starProjected.z > -1 && this.starProjected.z < 1;
      this.starScreenUv.set(
        this.starProjected.x * 0.5 + 0.5,
        this.starProjected.y * 0.5 + 0.5
      );
      starVis = (inFront ? 1 : 0) * Math.min(0.65, this.flashIntensity * 0.85);
    } else {
      this.environment.update({
        time: this.elapsedTime,
        dt,
        introProgress: this.introProgress,
        morph: this.morphValue,
        colors: this.currentColors,
        audio,
        shockwave: this.shockwave,
        wideSpan: this.wideSpanValue,
      });

      this.treeParticles.update({
        time: this.elapsedTime,
        dt,
        introProgress: this.introProgress,
        morph: this.morphValue,
        colors: this.currentColors,
        audio,
        pointerWorld: pointerWorldArg,
        shockwave: this.shockwave,
      });

      this.ribbonAndOrnaments.update({
        time: this.elapsedTime,
        dt,
        introProgress: this.introProgress,
        morph: this.morphValue,
        colors: this.currentColors,
        audio,
      });

      this.photoGallery.update({
        time: this.elapsedTime,
        dt,
        morph: this.morphValue,
        colors: this.currentColors,
        camera: this.camera,
      });

      const fwResult = this.fireworks.update({
        time: this.elapsedTime,
        dt,
        colors: this.currentColors,
        camera: this.camera,
      });
      if (fwResult.flashIntensity > 0) {
        this.flashIntensity = Math.min(1, Math.max(this.flashIntensity, fwResult.flashIntensity));
      }
      if (fwResult.shockwaveImpulse > 0) {
        this.shockwave = Math.min(1, Math.max(this.shockwave, fwResult.shockwaveImpulse));
      }

      this.sparkBurst.update(dt, this.elapsedTime);

      // 9. Project Bethlehem Star for volumetric God-Rays
      this.ribbonAndOrnaments.getStarWorldPosition(this.starWorldPos);
      this.starProjected.copy(this.starWorldPos).project(this.camera);
      const inFront = this.starProjected.z > -1 && this.starProjected.z < 1;
      this.starScreenUv.set(
        this.starProjected.x * 0.5 + 0.5,
        this.starProjected.y * 0.5 + 0.5
      );
      const offscreenDist = Math.hypot(
        Math.max(0, Math.abs(this.starScreenUv.x - 0.5) - 0.55),
        Math.max(0, Math.abs(this.starScreenUv.y - 0.5) - 0.55)
      );
      starVis =
        (inFront ? 1 : 0) *
        THREE.MathUtils.smoothstep(this.introProgress, 0.78, 0.92) *
        (1 - THREE.MathUtils.smoothstep(this.morphValue, 0.05, 0.7)) *
        Math.exp(-offscreenDist * 5.0);
    }

    // 10. Render scene into HDR target & run full cinema post-processing stack
    this.renderer.setRenderTarget(this.post.getRenderTarget());
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    this.post.render({
      time: this.elapsedTime,
      flareTint: this.currentColors.flareTint,
      starScreenPos: this.starScreenUv,
      starVisibility: starVis,
      shockwave: this.shockwave,
      cinemaMode: this.cinemaMode,
      bloomStrength: 1.18 + this.flashIntensity * 0.42,
      exposure: 1.04 + this.flashIntensity * 0.24 + audio.beat * 0.05,
      audioEnergy: audio.energy,
    });
  }

  private updateCameraTransform(dt: number, immediate: number): void {
    const fwActive = this.fireworks.isActive();
    const isScenicPanorama = this.activeScene !== 'christmas';
    const isIntro = !isScenicPanorama && this.introElapsed < INTRO_DURATION;

    if (isScenicPanorama) {
      const baseLookY =
        this.activeScene === 'newyear' ? 1.45 : this.activeScene === 'meteor' ? 1.7 : 0.45;
      const baseRadius =
        this.activeScene === 'newyear' ? 22.8 : this.activeScene === 'meteor' ? 23.4 : 21.2;
      const basePolar =
        this.activeScene === 'meteor' ? 1.42 : this.activeScene === 'snow' ? 1.48 : 1.46;

      if (this.cinemaMode && !this.drag.active) {
        const pan = Math.sin(this.elapsedTime * 0.15) * 0.24;
        this.targetAzimuth = THREE.MathUtils.damp(this.targetAzimuth, pan, 1.4, dt);
        this.targetPolar = THREE.MathUtils.damp(
          this.targetPolar,
          basePolar + 0.06 * Math.cos(this.elapsedTime * 0.14),
          1.4,
          dt
        );
        this.targetRadius = THREE.MathUtils.damp(
          this.targetRadius,
          baseRadius + 1.8 + 1.4 * Math.sin(this.elapsedTime * 0.12),
          1.2,
          dt
        );
      } else if (this.autoRotate && !this.drag.active) {
        const sway = Math.sin(this.elapsedTime * 0.11) * (this.activeScene === 'snow' ? 0.22 : 0.16);
        this.targetAzimuth = THREE.MathUtils.damp(this.targetAzimuth, sway, 1.2, dt);
      }
      this.targetLook.y = THREE.MathUtils.damp(this.targetLook.y, baseLookY, 2.2, dt);
    } else if (isIntro && !this.drag.active) {
      // Dramatic 3-act crane sweep during opening sequence
      const t = this.introElapsed / INTRO_DURATION;
      const craneEase = 1 - Math.pow(1 - t, 3);
      this.targetAzimuth = DEFAULT_AZIMUTH - 1.35 * (1 - craneEase);
      this.targetPolar = THREE.MathUtils.lerp(1.74, DEFAULT_POLAR, craneEase);
      this.targetRadius = THREE.MathUtils.lerp(14.5, DEFAULT_RADIUS, craneEase);
      this.targetLook.set(0, THREE.MathUtils.lerp(-2.2, 0.35, craneEase), 0);
    } else {
      // Subtle auto-rotation or Cinema Director's choreography
      if (this.cinemaMode && !this.drag.active && !this.photoGallery.getFocusedPhoto()) {
        this.targetAzimuth += dt * 0.16;
        const directorWave = Math.sin(this.elapsedTime * 0.22);
        const directorWave2 = Math.cos(this.elapsedTime * 0.14);
        this.targetPolar = THREE.MathUtils.damp(
          this.targetPolar,
          1.42 + 0.16 * directorWave,
          1.2,
          dt
        );
        this.targetRadius = THREE.MathUtils.damp(
          this.targetRadius,
          (fwActive ? 26.2 : 24.4) + 2.2 * directorWave2,
          1.2,
          dt
        );
        this.targetLook.y = THREE.MathUtils.damp(
          this.targetLook.y,
          (fwActive ? 1.3 : 0.48) + 0.45 * Math.sin(this.elapsedTime * 0.18),
          1.4,
          dt
        );
      } else {
        if (this.autoRotate && !this.drag.active && !this.photoGallery.getFocusedPhoto()) {
          this.targetAzimuth += dt * (this.mode === 'nebula' ? 0.085 : 0.145);
        }
        const desiredLookY = fwActive ? 1.45 : this.mode === 'nebula' ? 0.1 : 0.35;
        this.targetLook.y = THREE.MathUtils.damp(this.targetLook.y, desiredLookY, 2.2, dt);
      }
    }

    if (immediate) {
      this.azimuth = this.targetAzimuth;
      this.polar = this.targetPolar;
      this.radius = this.targetRadius;
      this.lookTarget.copy(this.targetLook);
    } else {
      const damping = 5.4;
      this.azimuth = THREE.MathUtils.damp(this.azimuth, this.targetAzimuth, damping, dt);
      this.polar = THREE.MathUtils.damp(this.polar, this.targetPolar, damping, dt);
      this.radius = THREE.MathUtils.damp(this.radius, this.targetRadius, damping, dt);
      this.lookTarget.lerp(this.targetLook, 1 - Math.exp(-dt * 4.5));
    }

    const sinPolar = Math.sin(this.polar);
    const cosPolar = Math.cos(this.polar);
    const x = this.radius * sinPolar * Math.sin(this.azimuth);
    const y = this.lookTarget.y + this.radius * cosPolar;
    const z = this.radius * sinPolar * Math.cos(this.azimuth);

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.lookTarget);
  }

  private applySceneCameraPreset(scene: SceneId): void {
    if (scene === 'newyear') {
      this.targetAzimuth = 0;
      this.targetPolar = 1.46;
      this.targetRadius = 22.8;
      this.targetLook.set(0, 1.45, 0);
    } else if (scene === 'meteor') {
      this.targetAzimuth = 0;
      this.targetPolar = 1.42;
      this.targetRadius = 23.4;
      this.targetLook.set(0, 1.7, 0);
    } else if (scene === 'snow') {
      this.targetAzimuth = 0.08;
      this.targetPolar = 1.48;
      this.targetRadius = 21.2;
      this.targetLook.set(0, 0.45, 0);
    } else {
      this.targetAzimuth = DEFAULT_AZIMUTH;
      this.targetPolar = DEFAULT_POLAR;
      this.targetRadius = DEFAULT_RADIUS;
      this.targetLook.set(0, 0.35, 0);
    }
  }

  // ==================== Public ExperienceAPI ====================

  public setScene(scene: SceneId): void {
    if (this.activeScene === scene) return;

    this.activeScene = scene;
    this.christmasGroup.visible = scene === 'christmas';
    this.newYearStage.group.visible = scene === 'newyear';
    this.meteorStage.group.visible = scene === 'meteor';
    this.snowStage.group.visible = scene === 'snow';

    // Cinematic starlight warp transition impulse
    this.shockwave = Math.max(this.shockwave, 0.78);
    this.flashIntensity = Math.max(this.flashIntensity, 0.36);

    if (scene !== 'christmas') {
      this.photoGallery.unfocus();
      this.fireworks.stopShow();
      this.applySceneCameraPreset(scene);
      if (scene === 'newyear') this.newYearStage.replayOpening();
      else if (scene === 'meteor') this.meteorStage.replayOpening();
      else if (scene === 'snow') this.snowStage.replayOpening();
    } else {
      this.applySceneCameraPreset('christmas');
      this.introElapsed = INTRO_DURATION;
      this.introProgress = 1;
      this.introCompletedNotified = true;
    }

    this.callbacks.onSceneChange?.(scene);
  }

  public getScene(): SceneId {
    return this.activeScene;
  }

  public setTheme(id: ThemeId): void {
    const palette = THEME_MAP[id];
    if (!palette) return;
    this.themeId = id;
    const nextColors = createThemeColorSet(palette);
    this.targetColors.primary.copy(nextColors.primary);
    this.targetColors.secondary.copy(nextColors.secondary);
    this.targetColors.accent.copy(nextColors.accent);
    this.targetColors.star.copy(nextColors.star);
    this.targetColors.ribbonA.copy(nextColors.ribbonA);
    this.targetColors.ribbonB.copy(nextColors.ribbonB);
    this.targetColors.auroraA.copy(nextColors.auroraA);
    this.targetColors.auroraB.copy(nextColors.auroraB);
    this.targetColors.skyTop.copy(nextColors.skyTop);
    this.targetColors.skyBottom.copy(nextColors.skyBottom);
    this.targetColors.flareTint.copy(nextColors.flareTint);
    this.targetColors.galaxyBase.copy(nextColors.galaxyBase);
    this.shockwave = Math.max(this.shockwave, 0.42);
    this.sound.playThemeChime();
  }

  public getTheme(): ThemeId {
    return this.themeId;
  }

  public setQuality(level: QualityLevel): void {
    if (this.quality === level) return;
    this.quality = level;
    const preset = QUALITY_PRESETS[level];

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    const drawSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(drawSize);
    this.post.resize(drawSize.x, drawSize.y, preset);
    this.environment.rebuild(preset);
    this.treeParticles.rebuild(preset);
    this.ribbonAndOrnaments.rebuild(preset);
    this.fireworks.rebuild(preset);
    this.newYearStage.rebuild(preset);
    this.meteorStage.rebuild(preset);
    this.snowStage.rebuild(preset);
  }

  public getQuality(): QualityLevel {
    return this.quality;
  }

  public setMode(mode: SceneMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.morphTarget = mode === 'nebula' ? 1 : 0;
    this.shockwave = Math.max(this.shockwave, 0.85);
    this.flashIntensity = Math.max(this.flashIntensity, 0.25);

    if (mode === 'tree') {
      this.photoGallery.unfocus();
      if (this.targetRadius > 26) this.targetRadius = DEFAULT_RADIUS;
    } else {
      if (this.targetRadius < 18) this.targetRadius = 22.0;
    }

    this.sound.playModeTransition(mode === 'nebula');
    this.callbacks.onModeChange?.(mode);
  }

  public toggleMode(): SceneMode {
    if (this.activeScene === 'newyear') {
      const formationName = this.newYearStage.cycleDroneFormation();
      this.modeSteps.newyear = (this.modeSteps.newyear + 1) % 4;
      this.shockwave = Math.max(this.shockwave, 0.38);
      this.callbacks.onStatus?.(`无人机星光矩阵：${formationName}`);
      return this.mode;
    }
    if (this.activeScene === 'meteor') {
      const intensityLabel = this.meteorStage.cycleShowerIntensity();
      this.modeSteps.meteor = (this.modeSteps.meteor + 1) % 3;
      this.shockwave = Math.max(this.shockwave, 0.3);
      this.callbacks.onStatus?.(`流星雨强度：${intensityLabel}`);
      return this.mode;
    }
    if (this.activeScene === 'snow') {
      const weatherLabel = this.snowStage.cycleWeatherMode();
      this.modeSteps.snow = (this.modeSteps.snow + 1) % 3;
      this.shockwave = Math.max(this.shockwave, 0.28);
      this.callbacks.onStatus?.(`冬夜风雪：${weatherLabel}`);
      return this.mode;
    }
    const next: SceneMode = this.mode === 'tree' ? 'nebula' : 'tree';
    this.setMode(next);
    return next;
  }

  public getMode(): SceneMode {
    return this.mode;
  }

  public getSceneModeInfo() {
    if (this.activeScene === 'newyear') {
      const step = this.modeSteps.newyear;
      return { label: ['星穹阵', '2027 阵', '祈福灯', '贺岁阵'][step], step, total: 4, active: step > 0 };
    }
    if (this.activeScene === 'snow') {
      const step = this.modeSteps.snow;
      return { label: ['微雪', '纷雪', '暴雪'][step], step, total: 3, active: step > 0 };
    }
    if (this.activeScene === 'meteor') {
      const step = this.modeSteps.meteor;
      return { label: ['静谧', '爆发', '暴雨'][step], step, total: 3, active: step > 0 };
    }
    const isNebula = this.mode === 'nebula';
    return { label: isNebula ? '星云' : '聚树', step: isNebula ? 1 : 0, total: 2, active: isNebula };
  }

  public setBladeOpen(open: boolean): void {
    this.bladeOpen = open;
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
  }

  public isAutoRotate(): boolean {
    return this.autoRotate;
  }

  public setCinemaMode(enabled: boolean): void {
    this.cinemaMode = enabled;
    document.body.classList.toggle('cinema-mode', enabled);
  }

  public isCinemaMode(): boolean {
    return this.cinemaMode;
  }

  public setDisplayLayout(mode: DisplayLayoutMode): void {
    this.displayLayoutMode = mode;
    this.updateDisplayLayout(true);
  }

  public getDisplayLayout(): DisplayLayoutMode {
    return this.displayLayoutMode;
  }

  public getEffectiveDisplayLayout(): EffectiveDisplayLayout {
    return this.effectiveLayout;
  }

  public cycleDisplayLayout(): DisplayLayoutMode {
    const order: DisplayLayoutMode[] = ['auto', 'ultrawide', 'liauto-dual', 'standard'];
    const idx = order.indexOf(this.displayLayoutMode);
    const next = order[(idx + 1) % order.length];
    this.setDisplayLayout(next);
    return next;
  }

  private resolveEffectiveLayout(): EffectiveDisplayLayout {
    if (this.displayLayoutMode !== 'auto') {
      return this.displayLayoutMode;
    }
    const aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    if (aspect >= 2.75) return 'liauto-dual';
    if (aspect >= 2.1) return 'ultrawide';
    return 'standard';
  }

  private updateDisplayLayout(notify: boolean): void {
    const nextEffective = this.resolveEffectiveLayout();
    const changed = nextEffective !== this.effectiveLayout;
    this.effectiveLayout = nextEffective;

    document.body.dataset.layout = nextEffective;
    document.body.classList.toggle('is-ultrawide', nextEffective !== 'standard');
    document.body.classList.toggle('is-liauto-dual', nextEffective === 'liauto-dual');

    // Optimal FOV for ultrawide displays avoids peripheral edge distortion
    const desiredFov = nextEffective === 'standard' ? 45 : 41.5;
    if (this.camera.fov !== desiredFov) {
      this.camera.fov = desiredFov;
    }
    this.applyCameraProjection(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));

    if (notify || changed) {
      this.callbacks.onDisplayLayoutChange?.(this.displayLayoutMode, this.effectiveLayout);
    }
  }

  private applyCameraProjection(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    if (Math.abs(this.viewOffsetRatio) > 0.0005) {
      // Shift view frustum right so the Christmas tree centers cleanly in the left half-screen (avoiding Li Auto center bezel!)
      this.camera.setViewOffset(w, h, w * this.viewOffsetRatio, 0, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  public replayIntro(): void {
    if (this.activeScene === 'newyear') {
      this.newYearStage.replayOpening();
      this.shockwave = 0.6;
      this.sound.playIntroSwell();
      return;
    }
    if (this.activeScene === 'meteor') {
      this.meteorStage.replayOpening();
      this.shockwave = 0.55;
      this.sound.playIntroSwell();
      return;
    }
    if (this.activeScene === 'snow') {
      this.snowStage.replayOpening();
      this.shockwave = 0.45;
      this.sound.playIntroSwell();
      return;
    }
    this.setMode('tree');
    this.photoGallery.unfocus();
    this.introElapsed = 0;
    this.introProgress = 0;
    this.introCompletedNotified = false;
    this.starIgnitedThisIntro = false;
    this.shockwave = 0.65;
    this.sound.playIntroSwell();
  }

  public resetCamera(): void {
    this.photoGallery.unfocus();
    this.applySceneCameraPreset(this.activeScene);
  }

  public triggerFireworksShow(blessing: BlessingConfig): void {
    if (this.activeScene === 'newyear') {
      this.newYearStage.setBlessing(blessing);
      this.newYearStage.triggerGrandSalvo(blessing);
      this.shockwave = Math.max(this.shockwave, 0.55);
      return;
    }
    if (this.activeScene === 'meteor') {
      this.meteorStage.triggerSuperBolide();
      this.shockwave = Math.max(this.shockwave, 0.65);
      this.flashIntensity = Math.max(this.flashIntensity, 0.45);
      return;
    }
    if (this.activeScene === 'snow') {
      this.snowStage.triggerAuroraSurge();
      this.shockwave = Math.max(this.shockwave, 0.48);
      return;
    }
    // Gently pull camera back slightly for an IMAX panorama view of the tree & sky fireworks
    this.photoGallery.unfocus();
    if (this.mode === 'nebula') {
      this.setMode('tree');
    }
    this.targetRadius = Math.max(this.targetRadius, 23.0);
    this.targetPolar = THREE.MathUtils.clamp(this.targetPolar, 1.38, 1.56);
    const galleryPhotos = this.photoGallery.getPhotos();
    this.fireworks.startShow(galleryPhotos, blessing, this.currentColors);
  }

  public stopFireworksShow(): void {
    this.fireworks.stopShow();
  }

  public isFireworksActive(): boolean {
    return this.fireworks.isActive();
  }

  public setPhotos(photos: PhotoItem[]): void {
    this.photoGallery.setPhotos(photos);
    this.callbacks.onPhotoCountChange?.(photos.length);
  }

  public focusNearestPhoto(): boolean {
    if (this.mode !== 'nebula') {
      this.setMode('nebula');
    }
    return this.photoGallery.focusNearestToCamera(this.camera);
  }

  public unfocusPhoto(): void {
    if (this.photoGallery.getFocusedPhoto()) {
      this.photoGallery.unfocus();
      this.sound.playPhotoFlip(false);
    }
  }

  public isPhotoFocused(): boolean {
    return this.photoGallery.getFocusedPhoto() !== null;
  }

  public scatterSparkAtNdc(ndcX: number, ndcY: number): void {
    this.scratchVec2.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.scratchVec2, this.camera);
    this.camera.getWorldDirection(this.clickNormal);
    this.clickPlane.setFromNormalAndCoplanarPoint(this.clickNormal, this.lookTarget);

    if (this.raycaster.ray.intersectPlane(this.clickPlane, this.scratchVec3)) {
      if (this.activeScene === 'newyear') {
        this.scratchVec3.y = THREE.MathUtils.clamp(this.scratchVec3.y, 0.8, 10.5);
        this.newYearStage.launchShellToward(this.scratchVec3, this.currentColors);
        this.shockwave = Math.max(this.shockwave, 0.25);
        return;
      }
      if (this.activeScene === 'meteor') {
        this.scratchVec3.y = THREE.MathUtils.clamp(this.scratchVec3.y, -2.5, 11.5);
        this.meteorStage.summonWishAtWorld(this.scratchVec3, this.currentColors);
        this.shockwave = Math.max(this.shockwave, 0.26);
        this.sound.playSparkChime(0.35);
        return;
      }
      if (this.activeScene === 'snow') {
        this.snowStage.stirWindAtWorld(this.scratchVec3, this.currentColors);
        this.shockwave = Math.max(this.shockwave, 0.22);
        this.sound.playSparkChime(-0.15);
        return;
      }
      this.sparkBurst.triggerAt(this.scratchVec3, this.currentColors, 1.0);
      this.shockwave = Math.max(this.shockwave, 0.32);
      this.sound.playSparkChime((ndcY + 1) * 0.5);
    }
  }

  public applyGestureState(state: GestureState, dt: number): void {
    if (!state.active) return;

    // Smooth displacement-driven orbit
    if (Math.abs(state.deltaX) > 0.0005 || Math.abs(state.deltaY) > 0.0005) {
      this.targetAzimuth -= state.deltaX * 5.2;
      this.targetPolar = THREE.MathUtils.clamp(
        this.targetPolar - state.deltaY * 3.4,
        0.58,
        2.02
      );
    }

    // Distance-based smooth zoom from palm scale
    if (state.scale > 0.04) {
      const desiredRadius = THREE.MathUtils.clamp(31.5 - state.scale * 55, 11.5, 30);
      this.targetRadius = THREE.MathUtils.damp(this.targetRadius, desiredRadius, 2.5, dt);
    }
  }

  public captureScreenshot(): string {
    // Render one synchronous frame so the canvas drawing buffer is guaranteed fresh
    this.renderer.setRenderTarget(this.post.getRenderTarget());
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.post.render({
      time: this.elapsedTime,
      flareTint: this.currentColors.flareTint,
      starScreenPos: this.starScreenUv,
      starVisibility:
        THREE.MathUtils.smoothstep(this.introProgress, 0.78, 0.92) * (1 - this.morphValue),
      shockwave: this.shockwave,
      cinemaMode: this.cinemaMode,
      bloomStrength: 1.18,
      exposure: 1.04,
      audioEnergy: 0.2,
    });
    return this.canvas.toDataURL('image/png');
  }

  public getRendererBackend(): RendererBackendKind {
    return 'webgl2';
  }

  public getRendererAdapterLabel(): string {
    return 'WebGL2 · HDR';
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.abortController.abort();
    this.post.dispose();
    this.environment.dispose();
    this.treeParticles.dispose();
    this.ribbonAndOrnaments.dispose();
    this.photoGallery.dispose();
    this.fireworks.dispose();
    this.sparkBurst.dispose();
    this.newYearStage.dispose();
    this.meteorStage.dispose();
    this.snowStage.dispose();
    this.renderer.dispose();
  }
}
