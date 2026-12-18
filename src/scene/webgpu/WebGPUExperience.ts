import { applyViewport, framingOffset, measureViewport, observeViewport, projectViewport, type Viewport } from '../Viewport';
import * as THREE from 'three/webgpu';
import { AdaptiveQuality } from '../AdaptiveQuality';
import { SceneTheme } from '../SceneTheme';
import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../../contracts';
import type {
  BlessingConfig, PhotoItem,
  SceneId, SceneMode, ThemeColorSet, ThemeId,
} from '../../types';
import { FORMATIONS, galaFrameSeconds } from '../NewYearFormations';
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

export class WebGPUExperience implements ExperienceAPI {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly camera = new THREE.PerspectiveCamera(45, 1, .1, 260);
  private readonly callbacks: ExperienceCallbacks;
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
  private readonly theme: SceneTheme;
  private readonly quality = new AdaptiveQuality();
  private scene: SceneId;
  private levels = { meteor: 0, snow: 0 };
  private bladeOpen = false;
  private showUntil = 0;
  private mode: SceneMode = 'tree';
  private viewport!: Viewport;
  private offset = 0;
  private cinema = false;
  private rotate = true;
  private introElapsed = 0;
  private lastFrame = 0;
  private frame = 0;
  private disposed = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly sound: SoundEngineAPI, options: {
    initialScene?: SceneId; initialTheme?: ThemeId; callbacks?: ExperienceCallbacks;
  } = {}, forceWebGL = false) {
    this.scene = options.initialScene ?? 'newyear';
    this.target.copy(framing[this.scene]);
    this.callbacks = options.callbacks ?? {};
    this.theme = new SceneTheme(this.scene, options.initialTheme);
    this.colors = this.theme.colors;
    this.renderer = new THREE.WebGPURenderer({
      canvas, antialias: false, powerPreference: 'high-performance', forceWebGL,
    });
  }

  async init(): Promise<void> {
    const renderer = this.renderer;
    try {
      await renderer.init();
      if (this.disposed) { renderer.dispose(); return; }
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      this.nodes = new WebGPUSceneNodes(renderer, this.camera, this.colors, this.quality.preset, this.sound, this.callbacks);
      this.resize();
      this.nodes.setScene(this.scene);
      this.advance(0);
      await this.renderFirstFrame();
      this.bindEvents();
      this.lastFrame = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  private async renderFirstFrame() {
    const { renderer } = this;
    if (!(renderer.backend instanceof THREE.WebGPUBackend)) {
      renderer.debug.onShaderError = (gl, program) => {
        throw new Error(gl.getProgramInfoLog(program) || 'WebGL2 shader link failed');
      };
      try { this.nodes.render(); }
      finally { renderer.debug.onShaderError = null; }
      return;
    }

    // WebGPU reports invalid shader modules asynchronously. Keep that failure
    // inside the same retry boundary as renderer initialization. The r187
    // backend exposes its device at runtime but omits it from the declaration.
    const { device } = renderer.backend as THREE.WebGPUBackend & { device: {
      pushErrorScope(filter: 'validation'): void;
      popErrorScope(): Promise<{ message: string } | null>;
    } };
    device.pushErrorScope('validation');
    try {
      this.nodes.render();
    } finally {
      const error = await device.popErrorScope();
      if (error) throw new Error(error.message);
    }
  }

  private readonly tick = (now: number) => {
    if (this.disposed) return;
    const frameMs = now - this.lastFrame;
    const dt = this.scene === 'newyear' ? galaFrameSeconds(frameMs) : clamp(frameMs * .001, .001, .05);
    this.lastFrame = now;
    if (this.viewport.density !== (window.devicePixelRatio || 1) || this.quality.sample(frameMs, document.hidden)) {
      this.resize();
    }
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
    this.theme.update(dt);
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
    const nextOffset = this.targetOffset();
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

  private targetOffset() {
    return framingOffset(this.viewport, this.bladeOpen, this.scene === 'christmas' && this.mode === 'nebula');
  }

  private project() {
    projectViewport(this.viewport, this.camera, this.offset);
    this.nodes.u.worldPerPixel.value = 2 / (this.canvas.height * this.camera.projectionMatrix.elements[5]);
  }

  private span() {
    const { aspect, layout, span } = this.viewport;
    if (this.scene === 'snow' || this.scene === 'meteor') return clamp(aspect / 1.63, .46, 2.65);
    if (this.scene === 'newyear' && layout === 'standard') return clamp(aspect / 1.48, .52, span);
    return span;
  }

  private resize() {
    const previous = this.viewport?.layout;
    this.quality.resetSampling();
    this.viewport = measureViewport(this.canvas, this.quality);
    this.nodes.u.detail.fraction = this.quality.particleFraction;
    this.nodes.setOpticsQuality(this.quality.optics);
    applyViewport(this.viewport, this.camera, this.renderer);
    this.offset = this.targetOffset();
    this.nodes.u.wideSpan.value = this.span();
    this.project();
    if (previous && previous !== this.viewport.layout) this.callbacks.onDisplayLayoutChange?.(this.viewport.layout);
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
    observeViewport(canvas, () => this.resize(), signal);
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
    this.quality.resetSampling();
    this.theme.setScene(scene);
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
    this.theme.select(id);
    this.nodes.u.shock.value = Math.max(this.nodes.u.shock.value, .42);
    this.sound.playThemeChime();
  }
  getTheme() { return this.theme.id; }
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
  get newYearFormations() {
    return this.scene === 'newyear' ? this.nodes.gala.formations : undefined;
  }
  toggleMode() {
    if (this.scene === 'newyear') {
      const formations = this.nodes.gala.formations;
      formations.next();
      this.callbacks.onStatus?.('无人机星光矩阵：' + formations.text);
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
      const { current, step } = this.nodes.gala.formations;
      return { label: current.label, step, total: FORMATIONS.length, active: step > 0 };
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
  getEffectiveDisplayLayout() { return this.viewport.layout; }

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
  unfocusPhoto() {
    if (!this.isPhotoFocused()) return;
    this.nodes.gallery.unfocus();
    this.sound.playPhotoFlip(false);
  }
  isPhotoFocused() { return this.nodes.gallery.getFocusedPhoto() !== null; }
  private scatterSparkAtNdc(x: number, y: number) {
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
  captureScreenshot() {
    this.nodes.render();
    return this.canvas.toDataURL('image/png');
  }
  getRendererBackend() { return this.renderer.backend instanceof THREE.WebGPUBackend ? 'webgpu' as const : 'webgl2' as const; }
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
