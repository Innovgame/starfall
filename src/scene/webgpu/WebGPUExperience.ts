import * as THREE from 'three/webgpu';
import { createThemeColorSet, lerpThemeColorSet, QUALITY_PRESETS, THEME_MAP } from '../../config/themes';
import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../../contracts';
import type {
  BlessingConfig, DisplayLayoutMode, EffectiveDisplayLayout, GestureState, PhotoItem,
  QualityLevel, SceneId, SceneMode, ThemeColorSet, ThemeId,
} from '../../types';
import { WebGPUSceneNodes } from './WebGPUSceneNodes';

const { clamp, damp, lerp } = THREE.MathUtils;
const INTRO_SECONDS = 6.6;
const HOME = new THREE.Spherical(22.4, 1.46, .25);
const HARBOR = new THREE.Spherical(22.8, 1.46, 0);
const framing = {
  newyear: HARBOR, christmas: HOME,
  meteor: new THREE.Spherical(21.5, 1.47, 0), snow: new THREE.Spherical(18.5, 1.49, .04),
};
const atmosphereLabels = {
  meteor: ['静谧流星雨', '英仙座大爆发', '史诗流星暴雨'],
  snow: ['静谧微雪', '浪漫纷雪', '极夜暴风雪'],
};
const layouts: DisplayLayoutMode[] = ['auto', 'ultrawide', 'liauto-dual', 'standard'];

export class WebGPUExperience implements ExperienceAPI {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly camera = new THREE.PerspectiveCamera(45, 1, .1, 260);
  private readonly callbacks: ExperienceCallbacks;
  private readonly adapter: string;
  private readonly events = new AbortController();
  private readonly orbit = HOME.clone();
  private readonly target = HOME.clone();
  private readonly look = new THREE.Vector3(0, .35, 0);
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane();
  private readonly normal = new THREE.Vector3();
  private readonly hit = new THREE.Vector3();
  private readonly pointers = new Map<number, THREE.Vector2>();
  private readonly hover = new THREE.Vector2();
  private hovering = false;
  private moved = 0;
  private nodes!: WebGPUSceneNodes;
  private readonly colors: ThemeColorSet;
  private targetColors: ThemeColorSet;
  private theme: ThemeId;
  private quality: QualityLevel;
  private scene: SceneId;
  private levels = { meteor: 0, snow: 0 };
  private newyearStep = 0;
  private bladeOpen = false;
  private showUntil = 0;
  private mode: SceneMode = 'tree';
  private layout: DisplayLayoutMode = 'auto';
  private effective: EffectiveDisplayLayout = 'standard';
  private offset = 0;
  private cinema = false;
  private rotate = true;
  private introElapsed = 0;
  private lastFrame = 0;
  private frame = 0;
  private disposed = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly sound: SoundEngineAPI, options: {
    initialScene?: SceneId; initialTheme?: ThemeId; initialQuality?: QualityLevel; adapterLabel?: string; callbacks?: ExperienceCallbacks;
  } = {}) {
    this.scene = options.initialScene ?? 'newyear';
    this.target.copy(framing[this.scene]);
    this.callbacks = options.callbacks ?? {};
    this.adapter = options.adapterLabel || 'WebGPU · WGSL';
    this.theme = options.initialTheme ?? 'rose-gold';
    this.colors = createThemeColorSet(THEME_MAP[this.theme]);
    this.targetColors = createThemeColorSet(THEME_MAP[this.theme]);
    const desktop = innerWidth >= 768 && navigator.maxTouchPoints <= 1 && navigator.hardwareConcurrency >= 8;
    this.quality = options.initialQuality ?? (desktop ? 'high' : 'medium');
    this.renderer = new THREE.WebGPURenderer({
      canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: false,
    });
  }

  async init(): Promise<void> {
    const renderer = this.renderer;
    try {
      await renderer.init();
      if (this.disposed) { renderer.dispose(); return; }
      const backend = renderer.backend as { isWebGPUBackend?: boolean };
      if (backend?.isWebGPUBackend !== true) throw new Error('WEBGPU_BACKEND_UNAVAILABLE');
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      this.nodes = new WebGPUSceneNodes(renderer, this.camera, this.colors, QUALITY_PRESETS[this.quality], this.sound, this.callbacks);
      this.resize(true);
      this.nodes.setScene(this.scene);
      this.advance(0);
      // Let shader graph construction fail inside the caller's fallback boundary.
      this.nodes.render();
      this.bindEvents();
      this.lastFrame = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private readonly tick = (now: number) => {
    if (this.disposed) return;
    const dt = clamp((now - this.lastFrame) * .001, .001, .05);
    this.lastFrame = now;
    this.advance(dt);
    this.nodes.render();
    this.frame = requestAnimationFrame(this.tick);
  };

  private advance(dt: number) {
    const u = this.nodes.u;
    u.time.value += dt;
    const audio = this.sound.getReactiveData();
    u.bass.value = audio.bass;
    u.energy.value = audio.energy;
    u.beat.value = audio.beat;
    u.shimmer.value += dt * (2.45 + audio.treble * 6);
    u.transition.value = Math.max(0, u.transition.value - dt * 1.5);
    u.flash.value = Math.max(0, u.flash.value - dt * 2.4);
    u.shock.value = Math.max(0, u.shock.value - dt * 1.18);
    u.cinemaBars.value = damp(u.cinemaBars.value, Number(this.cinema), 4.6, dt);
    u.morph.value = damp(u.morph.value, Number(this.mode === 'nebula'), 2.8, dt);
    lerpThemeColorSet(this.colors, this.targetColors, 1 - Math.exp(-dt * 3.8));
    if (this.introElapsed < INTRO_SECONDS) {
      this.introElapsed = Math.min(INTRO_SECONDS, this.introElapsed + dt);
      const t = this.introElapsed / INTRO_SECONDS;
      const progress = t < .15 ? t * .14 / .15 : 1 - .86 * ((1 - t) / .85) ** 2.35;
      if (this.scene === 'christmas' && u.intro.value < .8 && progress >= .8) {
        u.shock.value = .72;
        u.flash.value = .32;
      }
      u.intro.value = progress;
      if (this.introElapsed === INTRO_SECONDS && this.scene === 'christmas') {
        this.callbacks.onIntroComplete?.();
      }
    }
    const dual = this.effective === 'liauto-dual';
    const nextOffset =
      dual && this.scene === 'christmas' && this.mode === 'tree'
        ? 0.215
        : this.bladeOpen && innerWidth >= 768 && !dual
          ? -Math.min(180, innerWidth * 0.125) / Math.max(1, innerWidth)
          : 0;
    u.wideSpan.value = damp(u.wideSpan.value, this.span(), 3.6, dt);
    // Keep the tree and medallions inside the usable height of the film gate.
    const aspect = this.camera.aspect;
    const zoom = lerp(Math.min(1, aspect / .69), Math.min(1, aspect / 2.39), u.cinemaBars.value);
    if (this.offset !== nextOffset || Math.abs(zoom - this.camera.zoom) > .0001) {
      this.camera.zoom = zoom;
      this.offset = damp(this.offset, nextOffset, 4.2, dt);
      if (Math.abs(this.offset - nextOffset) < .0001) this.offset = nextOffset;
      this.project();
    }
    this.animateCamera(dt);
    if (this.hovering && !this.pointers.size && this.intersect(this.hover)) u.pointer.value.copy(this.hit);
    else u.pointer.value.set(1000, 1000, 1000);
    if (this.showUntil && u.time.value >= this.showUntil) this.finishShow();
    this.nodes.update(dt, this.scene === 'snow' || this.scene === 'meteor' ? this.levels[this.scene] : 0);
  }

  private animateCamera(dt: number) {
    const { target, orbit, camera } = this;
    const t = this.nodes.u.time.value;
    const show = this.isFireworksActive();
    const free = !this.pointers.size && !this.isPhotoFocused();
    let height = show ? 1.45 : this.mode === 'nebula' ? .1 : .51;
    if (this.scene === 'newyear') {
      // Keep the skyline in view and the camera above the waterline.
      height = 1.4;
      if (free && (this.cinema || this.rotate)) {
        target.theta = damp(target.theta, (this.cinema ? .16 : .055) * Math.sin(t * .17), 1.4, dt);
        if (this.cinema) target.radius = damp(target.radius, HARBOR.radius + 1.6 * Math.sin(t * .24), 1.2, dt);
      }
      target.theta = clamp(target.theta, -.48, .48);
      target.phi = clamp(target.phi, 1.15, 1.64);
    } else if (this.scene === 'snow' || this.scene === 'meteor') {
      const winter = this.scene === 'snow';
      const home = framing[this.scene];
      height = winter ? -.78 - .82 * (1 - this.nodes.u.intro.value) : -1.20;
      if (free && (this.rotate || this.cinema)) {
        target.theta = damp(target.theta, home.theta + (this.cinema ? .13 : .053) * Math.sin(t * .16), 1.45, dt);
        if (this.cinema) target.radius = damp(target.radius, home.radius + 1.5 * Math.sin(t * .21), 1.2, dt);
      }
      target.theta = clamp(target.theta, -.27, .27);
      target.phi = clamp(target.phi, 1.36, 1.64);
      target.radius = clamp(target.radius, winter ? 13 : 17, winter ? 24 : 31);
    } else if (free && !show && this.introElapsed < INTRO_SECONDS) {
      const crane = 1 - (1 - this.introElapsed / INTRO_SECONDS) ** 3;
      target.set(lerp(14.5, HOME.radius, crane), lerp(1.74, HOME.phi, crane), HOME.theta - 1.35 * (1 - crane));
      height = lerp(-2.2, .51, crane);
    } else if (free && this.cinema) {
      target.theta += dt * .16;
      target.phi = damp(target.phi, 1.42 + .16 * Math.sin(t * .22), 1.2, dt);
      target.radius = damp(target.radius, (show ? 26.2 : 24.4) + 2.2 * Math.cos(t * .14), 1.2, dt);
      height = (show ? 1.3 : .48) + .45 * Math.sin(t * .18);
    } else if (free && this.rotate) target.theta += dt * (this.mode === 'nebula' ? .085 : .145);
    if (!dt) orbit.copy(target);
    orbit.theta = damp(orbit.theta, target.theta, 5.4, dt);
    orbit.phi = damp(orbit.phi, target.phi, 5.4, dt);
    orbit.radius = damp(orbit.radius, target.radius, 5.4, dt);
    this.look.y = dt ? damp(this.look.y, height, 4.5, dt) : height;
    camera.position.setFromSpherical(orbit).add(this.look);
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
  }

  private project() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.camera.aspect = w / h;
    if (this.offset) this.camera.setViewOffset(w, h, w * this.offset, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.nodes.u.worldPerPixel.value = 2 / (this.canvas.height * this.camera.projectionMatrix.elements[5]);
  }

  private span() {
    const aspect = innerWidth / Math.max(1, innerHeight);
    if (this.scene === 'snow' || this.scene === 'meteor') return clamp(aspect / 1.63, .46, 2.65);
    const span = this.effective === 'liauto-dual' ? 1.68 : this.effective === 'ultrawide' ? 1.42 : 1;
    // A forced wide layout can have less horizontal room than its nominal span.
    if (this.scene === 'newyear' && (this.effective === 'standard' || this.layout !== 'auto')) {
      return clamp(aspect / 1.48, .52, span);
    }
    return span;
  }

  private resize(notify = false) {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    const previous = this.effective;
    this.effective = this.layout !== 'auto' ? this.layout : w / h >= 2.75 ? 'liauto-dual' : w / h >= 2.1 ? 'ultrawide' : 'standard';
    document.body.dataset.layout = this.effective;
    document.body.classList.toggle('is-ultrawide', this.effective !== 'standard');
    document.body.classList.toggle('is-liauto-dual', this.effective === 'liauto-dual');
    if (!this.lastFrame && this.scene !== 'christmas') this.nodes.u.wideSpan.value = this.span();
    this.camera.fov = this.effective === 'standard' ? 45 : 41.5;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY_PRESETS[this.quality].maxDpr));
    this.renderer.setSize(w, h, false);
    this.project();
    if (notify || previous !== this.effective) this.callbacks.onDisplayLayoutChange?.(this.layout, this.effective);
  }

  private intersect(point: THREE.Vector2) {
    this.ray.setFromCamera(point, this.camera);
    this.plane.setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(this.normal), this.look);
    return this.ray.ray.intersectPlane(this.plane, this.hit);
  }

  private ndc(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return this.hover.set((event.clientX - rect.left) * 2 / Math.max(1, rect.width) - 1,
      1 - (event.clientY - rect.top) * 2 / Math.max(1, rect.height));
  }

  private bindEvents() {
    const { canvas, pointers, target } = this;
    const { signal } = this.events;
    window.addEventListener('resize', () => this.resize(), { signal });
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
      this.moved = pointers.size === 1 ? 0 : Infinity;
    }, { signal });
    canvas.addEventListener('pointermove', e => {
      this.ndc(e);
      this.hovering = e.pointerType !== 'touch';
      const point = pointers.get(e.pointerId);
      if (!point) return;
      const dx = e.clientX - point.x, dy = e.clientY - point.y;
      this.moved += Math.hypot(dx, dy);
      if (pointers.size === 2) {
        const [a, b] = pointers.values();
        const old = a.distanceTo(b);
        point.set(e.clientX, e.clientY);
        target.radius = clamp(target.radius + (old - a.distanceTo(b)) * .045, 9.5, 36);
      } else if (pointers.size === 1) {
        target.theta -= dx * .0058;
        target.phi = clamp(target.phi - dy * .0046, .52, 2.08);
        point.set(e.clientX, e.clientY);
      }
    }, { signal });
    canvas.addEventListener('pointerup', e => {
      if (!pointers.delete(e.pointerId) || this.moved >= 9) return;
      const { x, y } = this.ndc(e);
      const gallery = this.nodes.gallery;
      if (this.scene === 'christmas' && this.nodes.u.morph.value > .35) {
        const picked = gallery.pickAtNdc(x, y, this.camera);
        if (picked && gallery.getFocusedPhoto()?.id !== picked.id) { gallery.focusPhotoById(picked.id); return; }
        if (this.isPhotoFocused()) { this.unfocusPhoto(); return; }
      }
      this.scatterSparkAtNdc(x, y);
    }, { signal });
    canvas.addEventListener('pointercancel', e => pointers.delete(e.pointerId), { signal });
    canvas.addEventListener('lostpointercapture', e => pointers.delete(e.pointerId), { signal });
    canvas.addEventListener('pointerleave', () => { this.hovering = false; }, { signal });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      target.radius = clamp(target.radius + e.deltaY * .014, 9.5, 36);
    }, { passive: false, signal });
  }

  setScene(scene: SceneId): void {
    if (scene === this.scene) return;
    if (!this.nodes) {
      this.scene = scene;
      this.target.copy(framing[scene]);
      return;
    }
    this.stopFireworksShow();
    this.unfocusPhoto();
    this.setMode('tree');
    this.scene = scene;
    this.resetCamera();
    // Avoid crossing the back of a panoramic set when leaving an orbiting tree.
    if (scene !== 'christmas') {
      this.orbit.theta = clamp(this.orbit.theta, -.24, .24);
      this.orbit.phi = clamp(this.orbit.phi, 1.35, 1.63);
    }
    const u = this.nodes.u;
    if (scene === 'christmas' && this.introElapsed < INTRO_SECONDS) {
      this.introElapsed = INTRO_SECONDS;
      u.intro.value = 1;
      this.callbacks.onIntroComplete?.();
    }
    u.wideSpan.value = this.span();
    u.morph.value = 0;
    u.shock.value = u.flash.value = u.transition.value = 1;
    this.nodes.setScene(scene);
    this.sound.playIntroSwell();
    this.callbacks.onSceneChange?.(scene);
  }
  getScene(): SceneId { return this.scene; }
  setTheme(id: ThemeId) {
    this.theme = id;
    this.targetColors = createThemeColorSet(THEME_MAP[id]);
    this.nodes.u.shock.value = Math.max(this.nodes.u.shock.value, .42);
    this.sound.playThemeChime();
  }
  getTheme() { return this.theme; }
  setQuality(level: QualityLevel) {
    if (level === this.quality) return;
    this.finishShow();
    this.quality = level;
    this.nodes.rebuild(QUALITY_PRESETS[level]);
    this.resize();
  }
  getQuality() { return this.quality; }
  setMode(mode: SceneMode) {
    if (this.scene !== 'christmas' || this.mode === mode) return;
    this.mode = mode;
    const u = this.nodes.u;
    u.shock.value = Math.max(u.shock.value, .85);
    u.flash.value = Math.max(u.flash.value, .25);
    if (mode === 'tree') {
      this.nodes.gallery.unfocus();
      if (this.target.radius > 26) this.target.radius = HOME.radius;
    } else {
      // Choose the opening angle once so subsequent drags can still explore the disk edge-on.
      if (u.morph.value < .05) u.diskAngle.value = -.42 - this.orbit.theta;
      if (this.target.radius < 18) this.target.radius = 22;
    }
    this.sound.playModeTransition(mode === 'nebula');
    this.callbacks.onModeChange?.(mode);
  }
  toggleMode() {
    if (this.scene === 'newyear') {
      const label = this.nodes.gala.nextFormation();
      this.newyearStep = (this.newyearStep + 1) % 4;
      this.callbacks.onStatus?.('无人机星光矩阵：' + label);
      this.sound.playModeTransition(true);
    } else if (this.scene === 'meteor' || this.scene === 'snow') {
      const level = this.levels[this.scene] = (this.levels[this.scene] + 1) % 3;
      this.callbacks.onStatus?.(atmosphereLabels[this.scene][level]);
      this.sound.playModeTransition(level > 0);
    } else this.setMode(this.mode === 'tree' ? 'nebula' : 'tree');
    return this.mode;
  }
  getMode() { return this.mode; }
  getSceneModeInfo() {
    if (this.scene === 'newyear') {
      const step = this.newyearStep;
      return { label: ['星穹阵', '2027 阵', '祈福灯', '贺岁阵'][step], step, total: 4, active: step > 0 };
    }
    if (this.scene === 'snow') {
      const step = this.levels.snow;
      return { label: ['微雪', '纷雪', '暴雪'][step], step, total: 3, active: step > 0 };
    }
    if (this.scene === 'meteor') {
      const step = this.levels.meteor;
      return { label: ['静谧', '爆发', '暴雨'][step], step, total: 3, active: step > 0 };
    }
    const isNebula = this.mode === 'nebula';
    return { label: isNebula ? '星云' : '聚树', step: isNebula ? 1 : 0, total: 2, active: isNebula };
  }
  setBladeOpen(open: boolean) { this.bladeOpen = open; }
  setAutoRotate(enabled: boolean) { this.rotate = enabled; }
  isAutoRotate() { return this.rotate; }
  setCinemaMode(enabled: boolean) {
    this.cinema = enabled;
    document.body.classList.toggle('cinema-mode', enabled);
  }
  isCinemaMode() { return this.cinema; }
  setDisplayLayout(mode: DisplayLayoutMode) { this.layout = mode; this.resize(true); }
  getDisplayLayout() { return this.layout; }
  getEffectiveDisplayLayout() { return this.effective; }
  cycleDisplayLayout() {
    this.setDisplayLayout(layouts[(layouts.indexOf(this.layout) + 1) % layouts.length]);
    return this.layout;
  }

  replayIntro() {
    if (this.scene === 'newyear') {
      this.resetCamera();
      this.nodes.gala.opening();
    } else if (this.scene === 'meteor' || this.scene === 'snow') {
      this.finishShow();
      this.resetCamera();
      this.nodes[this.scene].opening();
    }
    this.setMode('tree');
    this.nodes.gallery.unfocus();
    this.introElapsed = this.nodes.u.intro.value = 0;
    this.nodes.u.shock.value = .65;
    this.sound.playIntroSwell();
  }
  resetCamera() {
    this.nodes.gallery.unfocus();
    const home = framing[this.scene];
    this.target.copy(home);
    this.orbit.theta = home.theta + THREE.MathUtils.euclideanModulo(this.orbit.theta - home.theta + Math.PI, Math.PI * 2) - Math.PI;
  }
  triggerFireworksShow(blessing: BlessingConfig) {
    if (this.scene === 'newyear') {
      this.resetCamera();
      this.nodes.gala.startShow(blessing.fireworkText);
      return;
    }
    if (this.scene === 'meteor' || this.scene === 'snow') {
      const active = !!this.showUntil;
      this.showUntil = this.nodes.u.time.value + 5;
      this.nodes[this.scene].action();
      if (!active) this.callbacks.onFireworksStateChange?.(true);
      this.callbacks.onStatus?.(this.scene === 'meteor' ? '史诗火流星爆发' : '极光大爆发');
      return;
    }
    this.nodes.gallery.unfocus();
    this.setMode('tree');
    this.target.radius = Math.max(this.target.radius, 23);
    this.target.phi = clamp(this.target.phi, 1.38, 1.56);
    this.nodes.fireworks.startShow(this.nodes.gallery.getPhotos(), blessing, this.colors);
  }
  private finishShow() {
    if (!this.showUntil) return;
    this.showUntil = 0;
    this.callbacks.onFireworksStateChange?.(false);
  }
  stopFireworksShow() {
    if (this.scene === 'meteor' || this.scene === 'snow') {
      this.nodes[this.scene].stop();
      this.finishShow();
      return;
    }
    if (this.scene === 'newyear') this.nodes.gala.stopShow();
    else this.nodes.fireworks.stopShow();
  }
  isFireworksActive() {
    if (this.scene === 'meteor' || this.scene === 'snow') return !!this.showUntil;
    return this.scene === 'newyear' ? this.nodes.gala.isActive() : this.nodes.fireworks.isActive();
  }
  setPhotos(photos: PhotoItem[]) {
    this.nodes.setPhotos(photos);
    this.callbacks.onPhotoCountChange?.(photos.length);
  }
  focusNearestPhoto() {
    if (this.scene !== 'christmas') return false;
    this.setMode('nebula');
    return this.nodes.gallery.focusNearestToCamera(this.camera);
  }
  unfocusPhoto() {
    if (!this.isPhotoFocused()) return;
    this.nodes.gallery.unfocus();
    this.sound.playPhotoFlip(false);
  }
  isPhotoFocused() { return this.nodes.gallery.getFocusedPhoto() !== null; }
  scatterSparkAtNdc(x: number, y: number) {
    if (this.scene === 'newyear') {
      this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      this.plane.set(this.normal.set(0, 0, 1), 13.5);
      if (this.ray.ray.intersectPlane(this.plane, this.hit)) {
        this.nodes.gala.launch(this.hit.x, Math.max(1.2, this.hit.y), this.hit.z);
      }
      return;
    }
    if (this.scene === 'meteor') {
      this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const waterHit = this.ray.ray.direction.y < -0.02
        ? this.ray.ray.intersectPlane(this.plane.set(this.normal.set(0, 1, 0), 5.85), this.hit)
        : null;
      if (waterHit && this.hit.z < 18 && this.hit.z > -42) {
        this.nodes.meteor.tap(this.hit);
      } else {
        this.plane.set(this.normal.set(0, 0, 1), 14);
        if (this.ray.ray.intersectPlane(this.plane, this.hit)) this.nodes.meteor.tap(this.hit);
      }
      this.sound.playSparkChime((y + 1) * .5);
      return;
    }
    if (!this.intersect(new THREE.Vector2(x, y))) return;
    if (this.scene === 'snow') {
      this.nodes.snow.tap(this.hit);
      this.sound.playSparkChime(.16);
      return;
    }
    this.nodes.sparks.triggerAt(this.hit, this.colors);
    this.nodes.u.shock.value = Math.max(this.nodes.u.shock.value, .32);
    this.sound.playSparkChime((y + 1) * .5);
  }
  applyGestureState(state: GestureState, dt: number) {
    if (!state.active) return;
    this.target.theta -= state.deltaX * 5.2;
    this.target.phi = clamp(this.target.phi - state.deltaY * 3.4, .58, 2.02);
    if (state.scale > .04) {
      this.target.radius = damp(this.target.radius, clamp(31.5 - state.scale * 55, 11.5, 30), 2.5, dt);
    }
  }
  captureScreenshot() {
    this.nodes.render();
    return this.canvas.toDataURL('image/png');
  }
  getRendererBackend() { return 'webgpu' as const; }
  getRendererAdapterLabel() { return this.adapter; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.events.abort();
    this.pointers.clear();
    this.finishShow();
    this.nodes?.dispose();
    if (this.renderer.hasInitialized()) this.renderer.dispose();
  }
}
