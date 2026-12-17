import { SCENES, SCENE_MAP } from '../config/scenes';
import { QUALITY_PRESETS, THEMES, THEME_MAP } from '../config/themes';
import type { ExperienceAPI, SoundEngineAPI } from '../contracts';
import type { HandController } from '../interaction/HandController';
import type { PhotoStore } from '../storage/PhotoStore';
import type { ShareService } from '../storage/ShareService';
import type {
  BlessingConfig,
  DisplayLayoutMode,
  EffectiveDisplayLayout,
  PhotoItem,
  QualityLevel,
  RendererBackendKind,
  SceneId,
  SceneMode,
  ThemeId,
} from '../types';
import type { BlessingFinale } from './BlessingFinale';
import { CommunityView } from './CommunityView';
import { icon, type IconName } from './icons';
import { StudioBlade, type StudioTab } from './StudioBlade';

export interface ControlsOptions {
  experience: ExperienceAPI;
  sound: SoundEngineAPI;
  photoStore: PhotoStore;
  shareService: ShareService;
  handController: HandController;
  blessingFinale: BlessingFinale;
  initialBlessing: BlessingConfig;
  initialPhotos: PhotoItem[];
  webgpuSupported: boolean;
  onBlessingChange: (next: BlessingConfig) => void;
  onPhotosChange: (next: PhotoItem[]) => void;
}

type OverlayId = 'studio' | 'audio' | 'tools' | 'mobile-theme' | 'mobile-stage';

const CLIMAX_LABELS: Record<SceneId, string> = {
  newyear: '烟花齐射',
  christmas: '星穹烟花',
  snow: '极光爆发',
  meteor: '火流星',
};

function customAccent(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum >= 0.36) return hex;
  // Gently lift low-luminance hues so icons & indicator dots remain crisp on dark glass
  const mix = (c: number) => Math.round((c * 0.58 + 0.96 * 0.42) * 255);
  return `rgb(${mix(r)} ${mix(g)} ${mix(b)})`;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class Controls {
  private readonly experience: ExperienceAPI;
  private readonly sound: SoundEngineAPI;
  private readonly handController: HandController;
  private readonly blessingFinale: BlessingFinale;
  private readonly webgpuSupported: boolean;
  private readonly ac = new AbortController();

  private readonly appEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly canvasEl: HTMLCanvasElement;
  private readonly mobileDockEl: HTMLElement | null;
  private readonly shutterEl: HTMLElement | null;
  private readonly toastEl: HTMLElement | null;
  private readonly toastTextEl: HTMLElement | null;
  private readonly toastSubEl: HTMLElement | null;
  private readonly toastThumbEl: HTMLImageElement | null;
  private readonly toastIconEl: HTMLElement | null;

  private readonly studioBlade: StudioBlade;
  private readonly communityView: CommunityView;

  private activeOverlay: OverlayId | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private toolsSubView: 'main' | 'community' = 'main';
  private pureView = false;
  private rendererBackend: RendererBackendKind = 'webgl2';

  private toastTimer: number | null = null;
  private idleTimer: number | null = null;
  private orbitTimer: number | null = null;
  private lastWakeAt = 0;

  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private dragDist = 0;
  private pointerWasMulti = false;
  private segObserver: ResizeObserver | null = null;

  constructor(opts: ControlsOptions) {
    this.experience = opts.experience;
    this.sound = opts.sound;
    this.handController = opts.handController;
    this.blessingFinale = opts.blessingFinale;
    this.webgpuSupported = opts.webgpuSupported;

    this.appEl = document.getElementById('app')!;
    this.hudEl = document.getElementById('hud')!;
    this.canvasEl = document.getElementById('scene') as HTMLCanvasElement;
    this.mobileDockEl = document.getElementById('mobile-dock');
    this.shutterEl = document.getElementById('shutter-flash');
    this.toastEl = document.getElementById('toast');
    this.toastTextEl = document.getElementById('toast-text');
    this.toastSubEl = document.getElementById('toast-sub');
    this.toastThumbEl = document.getElementById('toast-thumb') as HTMLImageElement | null;
    this.toastIconEl = document.getElementById('toast-icon');

    this.hydrateIcons();
    this.renderThemeBeads();
    this.renderTrackList();

    this.studioBlade = new StudioBlade({
      signal: this.ac.signal,
      experience: opts.experience,
      photoStore: opts.photoStore,
      shareService: opts.shareService,
      initialBlessing: opts.initialBlessing,
      initialPhotos: opts.initialPhotos,
      onBlessingChange: (next) => {
        opts.onBlessingChange(next);
        this.syncLiAutoBlessing(next);
      },
      onPhotosChange: (next) => {
        opts.onPhotosChange(next);
        this.syncPhotoCount(next.length);
      },
      onPreviewBlessing: (blessing) => {
        this.closeOverlay(false);
        this.blessingFinale.show(blessing, 9000, {
          eyebrow: 'STARFALL PREVIEW',
          showAudioCta: false,
        });
      },
      onGotoChristmasNebula: () => {
        this.closeOverlay(false);
        this.experience.setScene('christmas');
        this.experience.setMode('nebula');
        this.syncScene('christmas');
        this.syncMode('nebula');
        this.showToast('已切换至星穹圣诞 · 星云 3D 照片星廊');
      },
      onTabSync: () => this.syncIndicators(false),
      onToast: (msg, o) => this.showToast(msg, o?.duration, o),
      onShutter: () => this.triggerShutterFlash(),
    });

    this.communityView = new CommunityView({
      signal: this.ac.signal,
      onToast: (msg) => this.showToast(msg),
      onTabSync: () => this.syncIndicators(false),
    });

    this.bindControls();
    this.bindLifecycle();
    this.bindSwipeDismiss();
    this.bindKeyboard();

    this.syncTheme(this.experience.getTheme());
    this.syncQuality(this.experience.getQuality());
    this.syncDisplayLayout(this.experience.getDisplayLayout(), this.experience.getEffectiveDisplayLayout());
    this.syncAutoRotate(this.experience.isAutoRotate());
    this.syncAudioUI();
    this.syncPhotoCount(opts.initialPhotos.length);
    this.syncLiAutoBlessing(opts.initialBlessing);

    this.setupSegmentedObserver();
    this.wake();
  }

  // ==================== Public Sync Hooks ====================

  public syncRendererBackend(
    backend: RendererBackendKind,
    adapterLabel: string,
    webgpuSupported: boolean
  ): void {
    this.rendererBackend = backend;
    const dot = document.getElementById('backend-dot');
    const label = document.getElementById('backend-label');
    const switchText = document.getElementById('renderer-switch-text');
    const switchTag = document.getElementById('renderer-switch-tag');
    const switchBtn = document.getElementById('btn-renderer-switch') as HTMLButtonElement | null;

    dot?.classList.toggle('webgpu', backend === 'webgpu');
    if (label) {
      label.textContent = backend === 'webgpu' ? `WebGPU` : 'WebGL2';
      label.title = adapterLabel;
    }
    if (switchText && switchTag && switchBtn) {
      if (backend === 'webgpu') {
        switchText.textContent = '切换至 WebGL2 HDR';
        switchTag.textContent = '重载';
        switchBtn.disabled = false;
      } else if (webgpuSupported) {
        switchText.textContent = '切换至 WebGPU 引擎';
        switchTag.textContent = '重载';
        switchBtn.disabled = false;
      } else {
        switchText.textContent = 'WebGPU 暂不可用';
        switchTag.textContent = 'HDR';
        switchBtn.disabled = true;
      }
    }
  }

  public syncScene(scene: SceneId): void {
    const meta = SCENE_MAP[scene];
    const subEl = document.getElementById('scene-subtitle');
    if (subEl) subEl.textContent = meta.subtitle.replace(/^Starfall\s*·\s*/, '');

    document.querySelectorAll<HTMLButtonElement>('#scene-switcher .scene-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.scene === scene));
    });

    const recommended = meta.recommendedTheme;
    if (this.experience.getTheme() !== recommended) {
      this.experience.setTheme(recommended);
    }
    this.syncTheme(this.experience.getTheme());

    // Keep default greeting/firework text synced when user hasn't customized away from scene presets
    const cur = this.studioBlade.getBlessing();
    const knownGreetings = new Set(SCENES.map((s) => s.defaultGreeting));
    const knownFireworks = new Set(SCENES.map((s) => s.defaultFireworkText));
    if (knownGreetings.has(cur.greetingTitle) || knownFireworks.has(cur.fireworkText)) {
      const next: BlessingConfig = {
        ...cur,
        greetingTitle: knownGreetings.has(cur.greetingTitle) ? meta.defaultGreeting : cur.greetingTitle,
        fireworkText: knownFireworks.has(cur.fireworkText) ? meta.defaultFireworkText : cur.fireworkText,
      };
      this.studioBlade.setBlessing(next);
      this.syncLiAutoBlessing(next);
    }

    this.studioBlade.syncSceneCallout(scene);
    this.syncMode(this.experience.getMode());
    this.syncFireworks(this.experience.isFireworksActive());
    this.syncIndicators(false);
  }

  public syncMode(_mode: SceneMode): void {
    const info = this.experience.getSceneModeInfo();
    const labelEl = document.getElementById('mode-label');
    const pipsEl = document.getElementById('mode-pips');
    const modeBtn = document.getElementById('btn-mode');

    if (labelEl) labelEl.textContent = info.label;
    if (modeBtn) {
      modeBtn.setAttribute('aria-label', `切换剧目形态：当前 ${info.label}`);
    }
    if (pipsEl) {
      pipsEl.innerHTML = '';
      for (let i = 0; i < info.total; i++) {
        const pip = document.createElement('span');
        pip.className = i === info.step ? 'mode-pip active' : 'mode-pip';
        pipsEl.appendChild(pip);
      }
    }

    const liautoMode = document.getElementById('liauto-mode-label');
    if (liautoMode) liautoMode.textContent = info.label;

    if (this.activeOverlay === 'mobile-stage') {
      this.renderMobileSheet('stage');
    }
  }

  public syncFireworks(active: boolean): void {
    const scene = this.experience.getScene();
    const baseLabel = CLIMAX_LABELS[scene];
    const label = active && scene === 'christmas' ? '停止烟花' : baseLabel;

    const btn = document.getElementById('btn-climax');
    const lbl = document.getElementById('climax-label');
    if (btn) btn.setAttribute('aria-pressed', String(active));
    if (lbl) lbl.textContent = label;

    const mobStage = document.getElementById('mob-stage-meta');
    if (mobStage) mobStage.textContent = label;

    const liautoClimax = document.getElementById('liauto-climax-label');
    if (liautoClimax) liautoClimax.textContent = label;

    if (this.activeOverlay === 'mobile-stage') {
      this.renderMobileSheet('stage');
    }
  }

  public syncDisplayLayout(_mode: DisplayLayoutMode, effective: EffectiveDisplayLayout): void {
    document.querySelectorAll<HTMLButtonElement>('#layout-radios .radio-opt').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.layout === effective));
    });
    const restoreBtn = document.getElementById('btn-liauto-restore');
    const wing = document.getElementById('liauto-wing');
    if (effective !== 'liauto-dual') {
      wing?.classList.remove('collapsed');
      if (restoreBtn) restoreBtn.hidden = true;
    }
    this.syncMoreIndicator();
  }

  public syncPhotoCount(count: number): void {
    const studioBtn = document.getElementById('btn-studio');
    studioBtn?.classList.toggle('customized', count > 0);
  }

  public syncHandActive(active: boolean): void {
    const sw = document.getElementById('btn-cam-switch');
    sw?.setAttribute('aria-checked', String(active));
    this.syncMoreIndicator();
  }

  public syncAudioUI(): void {
    const enabled = this.sound.isEnabled();
    const audioBtn = document.getElementById('btn-audio');
    const sw = document.getElementById('btn-sound-switch');

    audioBtn?.setAttribute('aria-pressed', String(enabled));
    sw?.setAttribute('aria-checked', String(enabled));

    const idx = this.sound.getTrackIndex();
    document.querySelectorAll<HTMLButtonElement>('#track-list .track-row').forEach((row) => {
      row.setAttribute('aria-current', String(Number(row.dataset.index) === idx));
    });
  }

  public showToast(
    message: string,
    durationMs = 2400,
    options?: { error?: boolean; thumbUrl?: string; sub?: string }
  ): void {
    if (!this.toastEl || !this.toastTextEl) return;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    const isPhoto = Boolean(options?.thumbUrl);
    this.toastEl.classList.toggle('error', Boolean(options?.error));
    this.toastEl.classList.toggle('photo-toast', isPhoto);
    this.toastTextEl.textContent = message;

    if (this.toastSubEl) {
      this.toastSubEl.textContent = options?.sub ?? '';
    }
    if (this.toastThumbEl && options?.thumbUrl) {
      this.toastThumbEl.src = options.thumbUrl;
    }
    if (this.toastIconEl) {
      this.toastIconEl.innerHTML = icon(options?.error ? 'alert' : 'sparkles', 14);
    }

    this.toastEl.hidden = false;
    const ms = options?.error ? Math.max(durationMs, 3800) : durationMs;
    this.toastTimer = window.setTimeout(() => {
      if (this.toastEl) this.toastEl.hidden = true;
      this.toastTimer = null;
    }, ms);
  }

  public dispose(): void {
    this.ac.abort();
    this.segObserver?.disconnect();
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    if (this.orbitTimer !== null) window.clearTimeout(this.orbitTimer);
  }

  // ==================== Internal UI Rendering ====================

  private hydrateIcons(): void {
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
      const name = el.dataset.icon as IconName | undefined;
      const size = Number(el.dataset.size || 15);
      if (name) el.innerHTML = icon(name, size);
    });
  }

  private renderThemeBeads(): void {
    const mount = document.getElementById('theme-beads');
    if (!mount) return;
    mount.innerHTML = '';
    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bead';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.setAttribute('aria-label', theme.name);
      btn.setAttribute('data-tip', theme.name);
      btn.setAttribute('data-tip-pos', 'top');
      btn.dataset.themeId = theme.id;
      btn.style.setProperty('--bead-a', theme.swatch[0]);
      btn.style.setProperty('--bead-b', theme.swatch[1]);
      btn.addEventListener(
        'click',
        () => {
          this.experience.setTheme(theme.id);
          this.syncTheme(theme.id);
        },
        { signal: this.ac.signal }
      );
      mount.appendChild(btn);
    }
  }

  private renderTrackList(): void {
    const mount = document.getElementById('track-list');
    if (!mount) return;
    mount.innerHTML = '';
    const tracks = this.sound.getTracks();
    tracks.forEach((track, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-row';
      btn.dataset.index = String(idx);
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-current', 'false');
      btn.innerHTML = `
        <span class="track-idx">${String(idx + 1).padStart(2, '0')}</span>
        <span class="track-copy">
          <strong>${track.subtitle}</strong>
          <small class="mono">${track.title}</small>
        </span>
        <span class="track-dot" aria-hidden="true"></span>
      `;
      btn.addEventListener(
        'click',
        async () => {
          const info = this.sound.selectTrack(idx);
          if (!this.sound.isEnabled()) {
            await this.sound.enable();
          }
          this.syncAudioUI();
          this.showToast(`正在演奏：${info.subtitle}`);
        },
        { signal: this.ac.signal }
      );
      mount.appendChild(btn);
    });
  }

  private renderMobileSheet(kind: 'theme' | 'stage'): void {
    const titleEl = document.getElementById('mobile-sheet-title');
    const bodyEl = document.getElementById('mobile-sheet-body');
    if (!titleEl || !bodyEl) return;
    bodyEl.innerHTML = '';

    if (kind === 'theme') {
      const current = this.experience.getTheme();
      titleEl.textContent = `光影主题 · ${THEME_MAP[current].name}`;
      const row = document.createElement('div');
      row.className = 'sheet-theme-row';
      for (const theme of THEMES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bead';
        btn.setAttribute('aria-label', theme.name);
        btn.setAttribute('aria-checked', String(theme.id === current));
        btn.style.setProperty('--bead-a', theme.swatch[0]);
        btn.style.setProperty('--bead-b', theme.swatch[1]);
        btn.addEventListener('click', () => {
          this.experience.setTheme(theme.id);
          this.syncTheme(theme.id);
          this.renderMobileSheet('theme');
        });
        row.appendChild(btn);
      }
      bodyEl.appendChild(row);
      return;
    }

    const modeInfo = this.experience.getSceneModeInfo();
    const scene = this.experience.getScene();
    const fwActive = this.experience.isFireworksActive();
    const rotating = this.experience.isAutoRotate();

    titleEl.textContent = `剧目演绎 · ${SCENE_MAP[scene].shortName}`;
    const grid = document.createElement('div');
    grid.className = 'sheet-action-grid';

    const mkBtn = (icoName: IconName, label: string, pressed: boolean, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sheet-action-btn';
      b.setAttribute('aria-pressed', String(pressed));
      b.innerHTML = `${icon(icoName, 16)}<span>${label}</span>`;
      b.addEventListener('click', onClick);
      return b;
    };

    grid.append(
      mkBtn('flame', fwActive && scene === 'christmas' ? '停止烟花' : CLIMAX_LABELS[scene], fwActive, () => {
        this.handleClimax();
      }),
      mkBtn('layers', modeInfo.label, modeInfo.active, () => {
        this.handleModeCycle();
      }),
      mkBtn('rotateCw', rotating ? '环绕中' : '已暂停', rotating, () => {
        const next = !this.experience.isAutoRotate();
        this.experience.setAutoRotate(next);
        this.syncAutoRotate(next);
        this.renderMobileSheet('stage');
      })
    );
    bodyEl.appendChild(grid);
  }

  private syncTheme(id: ThemeId): void {
    const theme = THEME_MAP[id];
    const root = document.documentElement;
    root.style.setProperty('--paint', theme.primary);
    root.style.setProperty('--paint-accent', customAccent(theme.primary));
    root.style.setProperty('--paint-secondary', theme.secondary);

    const nameEl = document.getElementById('theme-name');
    if (nameEl) nameEl.textContent = theme.name;
    const mobTheme = document.getElementById('mob-theme-meta');
    if (mobTheme) mobTheme.textContent = theme.name;
    const liautoPill = document.getElementById('liauto-theme-pill');
    if (liautoPill) liautoPill.textContent = theme.name;

    document.querySelectorAll<HTMLButtonElement>('#theme-beads .bead').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.themeId === id));
    });
  }

  private syncQuality(level: QualityLevel): void {
    const meta = document.getElementById('quality-meta');
    if (meta) meta.textContent = QUALITY_PRESETS[level].label;
    document.querySelectorAll<HTMLButtonElement>('#quality-radios .radio-opt').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.quality === level));
    });
  }

  private syncAutoRotate(enabled: boolean): void {
    document.getElementById('btn-rotate')?.setAttribute('aria-pressed', String(enabled));
  }

  private syncCinema(enabled: boolean): void {
    this.appEl.classList.toggle('cinema', enabled);
    document.getElementById('btn-cinema')?.setAttribute('aria-pressed', String(enabled));
  }

  private syncMoreIndicator(): void {
    const hasActive =
      this.handController.isActive() || this.experience.getEffectiveDisplayLayout() !== 'standard';
    document.getElementById('btn-more')?.classList.toggle('has-active', hasActive);
  }

  private syncLiAutoBlessing(blessing: BlessingConfig): void {
    const title = document.getElementById('liauto-title');
    const to = document.getElementById('liauto-to');
    const lines = document.getElementById('liauto-lines');
    const sender = document.getElementById('liauto-sender');
    if (title) title.textContent = blessing.greetingTitle;
    if (to) to.textContent = blessing.to;
    if (lines) lines.textContent = blessing.lines.join(' ');
    if (sender) sender.textContent = `— ${blessing.sender} —`;
  }

  // ==================== Overlay & Segmented Indicator Engine ====================

  private openOverlay(id: OverlayId, trigger: HTMLElement | null, studioTab?: StudioTab): void {
    if (this.activeOverlay === id && !studioTab) {
      this.closeOverlay(false);
      trigger?.classList.add('tip-muted');
      return;
    }

    this.closeOverlay(false);
    this.activeOverlay = id;
    this.returnFocusEl = trigger;
    this.blessingFinale.hide();

    const blade = document.getElementById('studio-blade');
    const audio = document.getElementById('audio-panel');
    const tools = document.getElementById('tools-panel');
    const sheet = document.getElementById('mobile-sheet');

    if (id === 'studio' && blade) {
      blade.hidden = false;
      this.appEl.classList.add('blade-open');
      this.experience.setBladeOpen(true);
      document.getElementById('btn-studio')?.setAttribute('aria-expanded', 'true');
      this.studioBlade.selectTab(studioTab ?? this.studioBlade.getActiveTab());
    } else if (id === 'audio' && audio) {
      audio.hidden = false;
      document.getElementById('btn-audio')?.setAttribute('aria-expanded', 'true');
      this.syncAudioUI();
    } else if (id === 'tools' && tools) {
      tools.hidden = false;
      this.setToolsSubView('main');
      document.getElementById('btn-more')?.setAttribute('aria-expanded', 'true');
    } else if ((id === 'mobile-theme' || id === 'mobile-stage') && sheet) {
      this.renderMobileSheet(id === 'mobile-theme' ? 'theme' : 'stage');
      sheet.hidden = false;
    }

    if (this.mobileDockEl) {
      this.mobileDockEl.inert = true;
    }

    this.wake();
    requestAnimationFrame(() => this.syncIndicators(true));
  }

  private closeOverlay(restoreFocus: boolean): void {
    const prev = this.activeOverlay;
    if (!prev) return;
    this.activeOverlay = null;

    const blade = document.getElementById('studio-blade');
    const audio = document.getElementById('audio-panel');
    const tools = document.getElementById('tools-panel');
    const sheet = document.getElementById('mobile-sheet');

    if (blade) {
      blade.hidden = true;
      blade.style.removeProperty('--drag-y');
    }
    if (audio) audio.hidden = true;
    if (tools) tools.hidden = true;
    if (sheet) {
      sheet.hidden = true;
      sheet.style.removeProperty('--drag-y');
    }

    this.appEl.classList.remove('blade-open');
    this.experience.setBladeOpen(false);
    document.getElementById('btn-studio')?.setAttribute('aria-expanded', 'false');
    document.getElementById('btn-audio')?.setAttribute('aria-expanded', 'false');
    document.getElementById('btn-more')?.setAttribute('aria-expanded', 'false');

    if (this.mobileDockEl) {
      this.mobileDockEl.inert = false;
    }

    if (restoreFocus && this.returnFocusEl) {
      this.returnFocusEl.focus();
    }
    this.returnFocusEl = null;
    this.wake();
  }

  private setToolsSubView(view: 'main' | 'community'): void {
    this.toolsSubView = view;
    const main = document.getElementById('tools-main');
    const comm = document.getElementById('tools-community');
    if (main) main.hidden = view !== 'main';
    if (comm) comm.hidden = view !== 'community';
    if (view === 'community') {
      this.communityView.ensureRendered();
      requestAnimationFrame(() => this.syncIndicators(true));
    }
  }

  private setupSegmentedObserver(): void {
    this.segObserver = new ResizeObserver(() => this.syncIndicators(true));
    document.querySelectorAll<HTMLElement>('.segmented').forEach((el) => {
      this.segObserver?.observe(el);
    });
    if (document.fonts) {
      void document.fonts.ready.then(() => this.syncIndicators(true));
    }
    requestAnimationFrame(() => this.syncIndicators(true));
  }

  private syncIndicators(instant: boolean): void {
    const groups = document.querySelectorAll<HTMLElement>('.segmented');
    const measurements: Array<{
      group: HTMLElement;
      x: number;
      y: number;
      w: number;
      h: number;
    }> = [];

    groups.forEach((group) => {
      if (group.offsetWidth === 0 || group.offsetHeight === 0) return;
      const active = group.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
      if (!active) return;
      measurements.push({
        group,
        x: active.offsetLeft,
        y: active.offsetTop,
        w: active.offsetWidth,
        h: active.offsetHeight,
      });
    });

    for (const m of measurements) {
      if (instant || prefersReducedMotion()) m.group.classList.add('segmented-instant');
      m.group.style.setProperty('--seg-x', `${m.x}px`);
      m.group.style.setProperty('--seg-y', `${m.y}px`);
      m.group.style.setProperty('--seg-w', `${m.w}px`);
      m.group.style.setProperty('--seg-h', `${m.h}px`);
      m.group.classList.add('segmented-ready');
      if (instant && !prefersReducedMotion()) {
        requestAnimationFrame(() => m.group.classList.remove('segmented-instant'));
      }
    }
  }

  // ==================== Action Handlers ====================

  private handleModeCycle(): void {
    this.blessingFinale.hide();
    this.experience.toggleMode();
    this.syncMode(this.experience.getMode());
  }

  private handleClimax(): void {
    this.blessingFinale.hide();
    const scene = this.experience.getScene();
    if (scene === 'christmas' && this.experience.isFireworksActive()) {
      this.experience.stopFireworksShow();
      this.syncFireworks(false);
      return;
    }
    this.experience.triggerFireworksShow(this.studioBlade.getBlessing());
    this.syncFireworks(this.experience.isFireworksActive());
  }

  private async handleToggleSound(): Promise<void> {
    const running = await this.sound.toggle();
    this.syncAudioUI();
    if (this.sound.isEnabled()) {
      const info = this.sound.getCurrentTrackInfo();
      this.showToast(running ? `交响乐章已开启 · ${info.subtitle}` : '轻点画面即可解锁音效');
    } else {
      this.showToast('交响音效已静音');
    }
  }

  private async handleNextTrack(): Promise<void> {
    if (!this.sound.isEnabled()) {
      await this.sound.enable();
    }
    const info = this.sound.nextTrack();
    this.syncAudioUI();
    this.showToast(`切换乐章 · ${info.subtitle}`);
  }

  private handleToggleCinema(): void {
    const next = !this.experience.isCinemaMode();
    this.experience.setCinemaMode(next);
    this.syncCinema(next);
    this.showToast(next ? '2.39:1 电影模式已开启' : '已退出电影模式');
  }

  private async handleToggleFullscreen(): Promise<void> {
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const isFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    try {
      if (isFs) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      }
    } catch {
      this.showToast('当前环境不支持原生全屏', 3400, { error: true });
    }
    this.syncFullscreenButton();
  }

  private syncFullscreenButton(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element };
    const isFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    const btn = document.getElementById('btn-fullscreen');
    if (btn) {
      btn.setAttribute('aria-pressed', String(isFs));
      btn.setAttribute('data-tip', isFs ? '退出全屏 (F)' : '全屏 (F)');
      btn.innerHTML = icon(isFs ? 'minimize' : 'maximize', 15);
    }
  }

  private handleScreenshot(): void {
    try {
      this.triggerShutterFlash();
      const dataUrl = this.experience.captureScreenshot();
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `starfall-${this.experience.getScene()}-${Date.now()}.png`;
      link.click();
      this.showToast('高清剧照已保存', 3000, {
        thumbUrl: dataUrl,
        sub: `${SCENE_MAP[this.experience.getScene()].shortName} · PNG`,
      });
    } catch {
      this.showToast('剧照捕捉失败，请重试', 3400, { error: true });
    }
  }

  private triggerShutterFlash(): void {
    if (!this.shutterEl || prefersReducedMotion()) return;
    this.shutterEl.classList.remove('flashing');
    void this.shutterEl.offsetWidth;
    this.shutterEl.classList.add('flashing');
  }

  private setPureView(enabled: boolean): void {
    if (this.pureView === enabled) return;
    this.pureView = enabled;
    if (enabled) this.closeOverlay(false);
    this.appEl.classList.toggle('hud-hidden', enabled);
    this.hudEl.inert = enabled;
    if (enabled) {
      this.showToast('纯净赏景 · 轻点画面、按 H 或 Esc 恢复界面', 1900);
    } else {
      this.wake();
    }
  }

  // ==================== Event Bindings ====================

  private bindControls(): void {
    const { signal } = this.ac;

    // 4-Scene Segmented Switcher
    document.querySelectorAll<HTMLButtonElement>('#scene-switcher .scene-btn').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          const id = btn.dataset.scene as SceneId | undefined;
          if (id && id !== this.experience.getScene()) {
            this.experience.setScene(id);
          }
        },
        { signal }
      );
    });

    // Top-right 4 tools
    document.getElementById('btn-audio')?.addEventListener(
      'click',
      (e) => this.openOverlay('audio', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('btn-cinema')?.addEventListener('click', () => this.handleToggleCinema(), { signal });
    document.getElementById('btn-fullscreen')?.addEventListener('click', () => void this.handleToggleFullscreen(), { signal });
    document.getElementById('btn-more')?.addEventListener(
      'click',
      (e) => this.openOverlay('tools', e.currentTarget as HTMLElement),
      { signal }
    );

    // Bottom wings
    document.getElementById('btn-studio')?.addEventListener(
      'click',
      (e) => this.openOverlay('studio', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('btn-blade-close')?.addEventListener('click', () => this.closeOverlay(true), { signal });
    document.getElementById('btn-rotate')?.addEventListener(
      'click',
      () => {
        const next = !this.experience.isAutoRotate();
        this.experience.setAutoRotate(next);
        this.syncAutoRotate(next);
      },
      { signal }
    );
    document.getElementById('btn-mode')?.addEventListener('click', () => this.handleModeCycle(), { signal });
    document.getElementById('btn-climax')?.addEventListener('click', () => this.handleClimax(), { signal });

    // Mobile 3-segment dock
    document.getElementById('mob-btn-stage')?.addEventListener(
      'click',
      (e) => this.openOverlay('mobile-stage', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('mob-btn-theme')?.addEventListener(
      'click',
      (e) => this.openOverlay('mobile-theme', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('mob-btn-studio')?.addEventListener(
      'click',
      (e) => this.openOverlay('studio', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('btn-sheet-close')?.addEventListener('click', () => this.closeOverlay(true), { signal });

    // Audio Popover
    document.getElementById('btn-sound-switch')?.addEventListener('click', () => void this.handleToggleSound(), { signal });
    document.getElementById('btn-next-track')?.addEventListener('click', () => void this.handleNextTrack(), { signal });

    // Theater Tools Popover
    document.getElementById('btn-replay')?.addEventListener(
      'click',
      () => {
        this.closeOverlay(false);
        this.experience.replayIntro();
        this.showToast('正在重播开场序幕');
      },
      { signal }
    );
    document.getElementById('btn-reset')?.addEventListener(
      'click',
      () => {
        this.closeOverlay(false);
        this.experience.resetCamera();
        this.showToast('观景视角已复位');
      },
      { signal }
    );
    document.getElementById('btn-screenshot')?.addEventListener(
      'click',
      () => {
        this.closeOverlay(false);
        this.handleScreenshot();
      },
      { signal }
    );
    document.getElementById('btn-pure-view')?.addEventListener('click', () => this.setPureView(true), { signal });

    document.querySelectorAll<HTMLButtonElement>('#quality-radios .radio-opt').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          const level = btn.dataset.quality as QualityLevel | undefined;
          if (!level) return;
          this.experience.setQuality(level);
          this.syncQuality(level);
          this.showToast(`渲染画质已切换为 ${QUALITY_PRESETS[level].label}`);
        },
        { signal }
      );
    });

    document.querySelectorAll<HTMLButtonElement>('#layout-radios .radio-opt').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          const layout = btn.dataset.layout as DisplayLayoutMode | undefined;
          if (!layout) return;
          this.experience.setDisplayLayout(layout);
        },
        { signal }
      );
    });

    document.getElementById('btn-renderer-switch')?.addEventListener(
      'click',
      () => {
        if (this.rendererBackend === 'webgl2' && !this.webgpuSupported) {
          this.showToast('当前浏览器或设备暂不支持 WebGPU', 3400, { error: true });
          return;
        }
        const target = this.rendererBackend === 'webgpu' ? 'webgl2' : 'webgpu';
        this.showToast(`正在切换至 ${target === 'webgpu' ? 'WebGPU' : 'WebGL2 HDR'} 引擎…`, 1800);
        window.setTimeout(() => {
          const url = new URL(window.location.href);
          url.searchParams.set('renderer', target);
          url.searchParams.set('scene', this.experience.getScene());
          window.location.assign(url.toString());
        }, 180);
      },
      { signal }
    );

    document.getElementById('btn-cam-switch')?.addEventListener(
      'click',
      () => {
        void this.handController.toggle();
      },
      { signal }
    );
    document.getElementById('btn-cam-close')?.addEventListener('click', () => this.handController.stop(), { signal });

    document.getElementById('btn-open-community')?.addEventListener(
      'click',
      () => this.setToolsSubView('community'),
      { signal }
    );
    document.getElementById('btn-community-back')?.addEventListener(
      'click',
      () => this.setToolsSubView('main'),
      { signal }
    );

    // Li Auto 32:9 Co-Pilot Blade
    document.getElementById('btn-liauto-collapse')?.addEventListener(
      'click',
      () => {
        document.getElementById('liauto-wing')?.classList.add('collapsed');
        const restore = document.getElementById('btn-liauto-restore');
        if (restore) restore.hidden = false;
      },
      { signal }
    );
    document.getElementById('btn-liauto-restore')?.addEventListener(
      'click',
      () => {
        document.getElementById('liauto-wing')?.classList.remove('collapsed');
        const restore = document.getElementById('btn-liauto-restore');
        if (restore) restore.hidden = true;
      },
      { signal }
    );
    document.getElementById('btn-liauto-climax')?.addEventListener('click', () => this.handleClimax(), { signal });
    document.getElementById('btn-liauto-mode')?.addEventListener('click', () => this.handleModeCycle(), { signal });
    document.getElementById('btn-liauto-music')?.addEventListener('click', () => void this.handleNextTrack(), { signal });
    document.getElementById('btn-liauto-studio')?.addEventListener(
      'click',
      (e) => this.openOverlay('studio', e.currentTarget as HTMLElement),
      { signal }
    );
    document.getElementById('btn-liauto-center')?.addEventListener(
      'click',
      () => {
        this.experience.setDisplayLayout('ultrawide');
        this.showToast('已切换至带鱼屏居中视图');
      },
      { signal }
    );

    document.addEventListener('fullscreenchange', () => this.syncFullscreenButton(), { signal });
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenButton(), { signal });
  }

  private bindLifecycle(): void {
    const { signal } = this.ac;

    // Pointer-vs-keyboard focus hygiene & tooltip unmuting
    window.addEventListener(
      'pointerdown',
      (e) => {
        this.appEl.classList.add('pointer-focus');
        this.wake();
        if (this.activeOverlay) {
          const target = e.target as Node;
          const openPanel = document.querySelector('#studio-blade:not([hidden]), #audio-panel:not([hidden]), #tools-panel:not([hidden]), #mobile-sheet:not([hidden])');
          const insideTrigger =
            target instanceof Element &&
            Boolean(target.closest('#btn-studio, #btn-audio, #btn-more, #mob-btn-stage, #mob-btn-theme, #mob-btn-studio'));
          if (openPanel && !openPanel.contains(target) && !insideTrigger) {
            this.closeOverlay(false);
          }
        }
      },
      { capture: true, signal }
    );

    document.querySelectorAll<HTMLElement>('[data-tip]').forEach((el) => {
      el.addEventListener('pointerleave', () => el.classList.remove('tip-muted'), { signal });
    });

    // Canvas orbiting auto-fade + pure-view single-tap restore (pinch-safe!)
    this.canvasEl.addEventListener(
      'pointerdown',
      (e) => {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activePointers.size === 1) {
          this.dragDist = 0;
          this.pointerWasMulti = false;
        } else {
          this.pointerWasMulti = true;
        }
      },
      { signal }
    );

    this.canvasEl.addEventListener(
      'pointermove',
      (e) => {
        const pt = this.activePointers.get(e.pointerId);
        if (!pt) return;
        this.dragDist += Math.hypot(e.clientX - pt.x, e.clientY - pt.y);
        pt.x = e.clientX;
        pt.y = e.clientY;
        if (this.dragDist > 6 && !this.pureView) {
          if (this.orbitTimer !== null) {
            window.clearTimeout(this.orbitTimer);
            this.orbitTimer = null;
          }
          this.appEl.classList.add('orbiting', 'orbiting-drag');
        }
      },
      { signal }
    );

    const endCanvasPointer = (e: PointerEvent) => {
      if (!this.activePointers.delete(e.pointerId)) return;
      if (this.activePointers.size === 0) {
        // Immediate click-hit restore on pointer release (zero dead-zone)
        this.appEl.classList.remove('orbiting-drag');
        if (this.appEl.classList.contains('orbiting')) {
          if (prefersReducedMotion()) {
            this.appEl.classList.remove('orbiting');
          } else {
            this.orbitTimer = window.setTimeout(() => {
              this.appEl.classList.remove('orbiting');
              this.orbitTimer = null;
            }, 420);
          }
        }
        // Pure-view single-tap restore (only when single pointer and <= 8px movement)
        if (this.pureView && !this.pointerWasMulti && this.dragDist <= 8) {
          this.setPureView(false);
        }
      }
    };

    this.canvasEl.addEventListener('pointerup', endCanvasPointer, { signal });
    this.canvasEl.addEventListener('pointercancel', endCanvasPointer, { signal });
    this.canvasEl.addEventListener('lostpointercapture', endCanvasPointer, { signal });

    window.addEventListener('pointermove', () => this.wake(), { passive: true, signal });
    window.addEventListener('wheel', () => this.wake(), { passive: true, signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') this.appEl.classList.remove('pointer-focus');
      this.wake();
    }, { signal });
  }

  private bindSwipeDismiss(): void {
    const { signal } = this.ac;
    document.querySelectorAll<HTMLElement>('[data-sheet-handle]').forEach((handle) => {
      let startY = 0;
      let dragging = false;
      const panel = handle.closest<HTMLElement>('.glass-panel');
      if (!panel) return;

      handle.addEventListener(
        'pointerdown',
        (e) => {
          dragging = true;
          startY = e.clientY;
          handle.setPointerCapture(e.pointerId);
          panel.classList.add('dragging');
        },
        { signal }
      );
      handle.addEventListener(
        'pointermove',
        (e) => {
          if (!dragging) return;
          const dy = Math.max(0, e.clientY - startY);
          panel.style.setProperty('--drag-y', `${dy}px`);
        },
        { signal }
      );
      const finish = (e: PointerEvent) => {
        if (!dragging) return;
        dragging = false;
        panel.classList.remove('dragging');
        const dy = Math.max(0, e.clientY - startY);
        panel.style.removeProperty('--drag-y');
        if (dy > 52) this.closeOverlay(false);
      };
      handle.addEventListener('pointerup', finish, { signal });
      handle.addEventListener('pointercancel', finish, { signal });
    });
  }

  private bindKeyboard(): void {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const target = e.target as HTMLElement | null;
        const typing = Boolean(
          target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        );

        if (e.key === 'Escape') {
          if (this.blessingFinale.isVisible()) {
            this.blessingFinale.hide();
          } else if (this.activeOverlay) {
            if (this.activeOverlay === 'tools' && this.toolsSubView === 'community') {
              this.setToolsSubView('main');
            } else {
              this.closeOverlay(true);
            }
          } else if (this.pureView) {
            this.setPureView(false);
          } else if (this.experience.isPhotoFocused()) {
            this.experience.unfocusPhoto();
          } else if (this.experience.isCinemaMode()) {
            this.handleToggleCinema();
          }
          return;
        }

        if (typing) return;

        const key = e.key.toLowerCase();
        if (key === '[' || key === ']') {
          const idx = SCENES.findIndex((s) => s.id === this.experience.getScene());
          const delta = key === ']' ? 1 : -1;
          const next = SCENES[(idx + delta + SCENES.length) % SCENES.length];
          this.experience.setScene(next.id);
        } else if (e.code === 'Space') {
          e.preventDefault();
          const next = !this.experience.isAutoRotate();
          this.experience.setAutoRotate(next);
          this.syncAutoRotate(next);
        } else if (key === 'x' || key === 't') {
          this.handleModeCycle();
        } else if (key === '1') {
          if (this.experience.getScene() === 'christmas') this.experience.setMode('tree');
          else this.handleModeCycle();
        } else if (key === '2') {
          if (this.experience.getScene() === 'christmas') this.experience.setMode('nebula');
          else this.handleModeCycle();
        } else if (key === 'g') {
          this.handleClimax();
        } else if (key === 'm') {
          void this.handleToggleSound();
        } else if (key === 'n') {
          void this.handleNextTrack();
        } else if (key === 'c') {
          this.handleToggleCinema();
        } else if (key === 'f') {
          void this.handleToggleFullscreen();
        } else if (key === 'i') {
          this.experience.replayIntro();
        } else if (key === 'r') {
          this.experience.resetCamera();
          this.showToast('观景视角已复位');
        } else if (key === 'p') {
          this.handleScreenshot();
        } else if (key === 'w') {
          this.experience.cycleDisplayLayout();
        } else if (key === 'h') {
          this.setPureView(!this.pureView);
        }
      },
      { signal: this.ac.signal }
    );
  }

  private wake(): void {
    const now = performance.now();
    if (now - this.lastWakeAt < 500 && !this.appEl.classList.contains('idle')) return;
    this.lastWakeAt = now;
    this.appEl.classList.remove('idle');
    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      const focusedInsideHud = this.hudEl.contains(document.activeElement) && !this.appEl.classList.contains('pointer-focus');
      if (!this.activeOverlay && !this.pureView && !focusedInsideHud) {
        this.appEl.classList.add('idle');
      }
    }, 6000);
  }
}
