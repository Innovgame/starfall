import {
  COMMUNITY_CONFIG,
  loadCustomQrs,
  saveCustomQrs,
  type CustomQrStore,
} from '../config/community';
import { DEFAULT_SCENE_ID, SCENE_MAP, SCENES } from '../config/scenes';
import { QUALITY_PRESETS, THEME_MAP, THEMES } from '../config/themes';
import type { ExperienceAPI, SoundEngineAPI } from '../contracts';
import type { HandController } from '../interaction/HandController';
import { PhotoStore, resetBlessing, saveBlessing } from '../storage/PhotoStore';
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

const BUILTIN_DEFAULT_GREETINGS = new Set<string>(SCENES.map((scene) => scene.defaultGreeting));
const BUILTIN_DEFAULT_FIREWORK_TEXTS = new Set<string>(
  SCENES.map((scene) => scene.defaultFireworkText)
);
const LIVE_SCENES: SceneId[] = SCENES.filter((scene) => scene.available).map((scene) => scene.id);
const UPCOMING_SCENE_TOAST =
  '✨ 该剧目正在电影级精修中，即将上线 Starfall 星落剧场';

const SCENE_MODE_TOOLTIPS: Record<SceneId, string> = {
  newyear: '切换新年无人机光影阵型 (T / X)',
  christmas: '圣诞树 ↔ 星云态变形 (T / X)',
  snow: '切换风雪强度：静谧飘雪 ↔ 极夜暴雪 (T / X)',
  meteor: '切换流星雨密度：星河微雨 ↔ 英仙座流星暴雨 (T / X)',
};

const SCENE_FIREWORK_TOOLTIPS: Record<SceneId, string> = {
  newyear: '触发零点盛典烟花齐射 (G)',
  christmas: '燃放星穹文字烟花秀 (G)',
  snow: '触发极夜极光大爆发 (G)',
  meteor: '召唤史诗级火流星划破长空 (G)',
};

const SCENE_LIAUTO_ACTIONS: Record<SceneId, { fireworks: string; mode: string }> = {
  newyear: { fireworks: '✦ 零点烟花齐射', mode: '✧ 切换无人机阵型' },
  christmas: { fireworks: '✦ 燃放烟花秀', mode: '✧ 切换星云画廊' },
  snow: { fireworks: '✦ 极光爆发', mode: '✧ 切换风雪强度' },
  meteor: { fireworks: '✦ 召唤史诗火流星', mode: '✧ 切换流星雨密度' },
};

export interface ControlsDeps {
  experience: ExperienceAPI;
  sound: SoundEngineAPI;
  photoStore: PhotoStore;
  shareService: ShareService;
  handController: HandController;
  blessingFinale: BlessingFinale;
  initialBlessing: BlessingConfig;
  initialPhotos: PhotoItem[];
  onBlessingChange: (b: BlessingConfig) => void;
  onPhotosChange: (p: PhotoItem[]) => void;
  webgpuSupported?: boolean;
}

export class Controls {
  private readonly deps: ControlsDeps;
  private readonly abortController = new AbortController();

  private blessing: BlessingConfig;
  private photos: PhotoItem[];
  private toastTimer: number | null = null;
  private reloadTimer: number | null = null;
  private currentShareUrl = '';
  private hudHidden = false;
  private immersivePseudoFullscreen = false;
  private greetingBackup = '';
  private customQrs: CustomQrStore = loadCustomQrs();
  private activeCommunityTab: 'group' | 'tip' = 'group';
  private currentRendererBackend: RendererBackendKind = 'webgl2';
  private webgpuSupported = false;
  private isSwitchingRenderer = false;
  private currentScene: SceneId = DEFAULT_SCENE_ID;

  // Cached DOM references (matching index.html 100%)
  private readonly heroEyebrowSpan = document.querySelector<HTMLSpanElement>('.hero-eyebrow span');
  private readonly greetingEl = document.getElementById('greeting');
  private readonly greetingSubEl = document.getElementById('greeting-sub');
  private readonly sceneSwitcher = document.getElementById('scene-switcher');
  private readonly toastEl = document.getElementById('status-toast');
  private readonly btnGpuEngine = document.getElementById('btn-gpu-engine') as HTMLButtonElement | null;
  private readonly gpuEngineIcon = document.getElementById('gpu-engine-icon');
  private readonly gpuEngineLabel = document.getElementById('gpu-engine-label');
  private readonly gpuEngineSwitchHint = document.getElementById('gpu-engine-switch-hint');

  // Ultrawide segmented 2-way micro-switch
  private readonly ultrawideModeBar = document.getElementById('ultrawide-mode-bar');
  private readonly btnUwCenter = document.getElementById('btn-uw-center') as HTMLButtonElement | null;
  private readonly btnUwLiauto = document.getElementById('btn-uw-liauto') as HTMLButtonElement | null;

  // Top-right rail
  private readonly btnSound = document.getElementById('btn-sound') as HTMLButtonElement | null;
  private readonly btnCinema = document.getElementById('btn-cinema') as HTMLButtonElement | null;
  private readonly btnLayout = document.getElementById('btn-layout') as HTMLButtonElement | null;
  private readonly btnFullscreenRail = document.getElementById('btn-fullscreen-rail') as HTMLButtonElement | null;
  private readonly btnScreenshot = document.getElementById('btn-screenshot') as HTMLButtonElement | null;
  private readonly btnHudToggle = document.getElementById('btn-hud-toggle') as HTMLButtonElement | null;

  // Bottom Cinema Dock
  private readonly btnRotate = document.getElementById('btn-rotate') as HTMLButtonElement | null;
  private readonly btnReplay = document.getElementById('btn-replay') as HTMLButtonElement | null;
  private readonly btnMode = document.getElementById('btn-mode') as HTMLButtonElement | null;
  private readonly btnFireworks = document.getElementById('btn-fireworks') as HTMLButtonElement | null;
  private readonly themeGroup = document.getElementById('theme-group');
  private readonly selectQuality = document.getElementById('select-quality') as HTMLSelectElement | null;
  private readonly btnCam = document.getElementById('btn-cam') as HTMLButtonElement | null;
  private readonly btnCamClose = document.getElementById('btn-cam-close') as HTMLButtonElement | null;
  private readonly btnPhotos = document.getElementById('btn-photos') as HTMLButtonElement | null;
  private readonly photoBadge = document.getElementById('photo-badge');
  private readonly btnBlessing = document.getElementById('btn-blessing') as HTMLButtonElement | null;
  private readonly btnShare = document.getElementById('btn-share') as HTMLButtonElement | null;
  private readonly btnCommunity = document.getElementById('btn-community') as HTMLButtonElement | null;
  private readonly btnTip = document.getElementById('btn-tip') as HTMLButtonElement | null;
  private readonly btnMusicNext = document.getElementById('btn-music-next') as HTMLButtonElement | null;
  private readonly btnReset = document.getElementById('btn-reset') as HTMLButtonElement | null;
  private readonly btnFull = document.getElementById('btn-full') as HTMLButtonElement | null;

  // Li Auto Dual-Screen Co-Pilot Wing
  private readonly liautoWing = document.getElementById('liauto-passenger-panel');
  private readonly btnLiautoCollapse = document.getElementById('btn-liauto-collapse') as HTMLButtonElement | null;
  private readonly btnLiautoRestore = document.getElementById('btn-liauto-restore') as HTMLButtonElement | null;
  private readonly btnLiautoSceneNewyear = document.getElementById(
    'btn-liauto-scene-newyear'
  ) as HTMLButtonElement | null;
  private readonly btnLiautoSceneChristmas = document.getElementById(
    'btn-liauto-scene-christmas'
  ) as HTMLButtonElement | null;
  private readonly btnLiautoSceneSnow = document.getElementById(
    'btn-liauto-scene-snow'
  ) as HTMLButtonElement | null;
  private readonly btnLiautoSceneMeteor = document.getElementById(
    'btn-liauto-scene-meteor'
  ) as HTMLButtonElement | null;
  private readonly liautoTo = document.getElementById('liauto-to');
  private readonly liautoLines = document.getElementById('liauto-lines');
  private readonly liautoSender = document.getElementById('liauto-sender');
  private readonly liautoThemePill = document.getElementById('liauto-theme-pill');
  private readonly btnLiautoCenter = document.getElementById('btn-liauto-center') as HTMLButtonElement | null;
  private readonly btnLiautoFireworks = document.getElementById('btn-liauto-fireworks') as HTMLButtonElement | null;
  private readonly btnLiautoNebula = document.getElementById('btn-liauto-nebula') as HTMLButtonElement | null;
  private readonly btnLiautoMusic = document.getElementById('btn-liauto-music') as HTMLButtonElement | null;
  private readonly btnLiautoCommunity = document.getElementById('btn-liauto-community') as HTMLButtonElement | null;

  // Photo Modal
  private readonly photoModal = document.getElementById('photo-modal');
  private readonly btnPhotoClose = document.getElementById('btn-photo-close') as HTMLButtonElement | null;
  private readonly btnPhotoUpload = document.getElementById('btn-photo-upload') as HTMLButtonElement | null;
  private readonly photoInput = document.getElementById('photo-input') as HTMLInputElement | null;
  private readonly photoModalCount = document.getElementById('photo-modal-count');
  private readonly btnPhotoClear = document.getElementById('btn-photo-clear') as HTMLButtonElement | null;
  private readonly photoGrid = document.getElementById('photo-grid');

  // Blessing Modal
  private readonly blessingModal = document.getElementById('blessing-modal');
  private readonly btnBlessingClose = document.getElementById('btn-blessing-close') as HTMLButtonElement | null;
  private readonly btnBlessingCancel = document.getElementById('btn-blessing-cancel') as HTMLButtonElement | null;
  private readonly btnBlessingReset = document.getElementById('btn-blessing-reset') as HTMLButtonElement | null;
  private readonly blessingForm = document.getElementById('blessing-form') as HTMLFormElement | null;
  private readonly inputGreetingTitle = document.getElementById('input-greeting-title') as HTMLInputElement | null;
  private readonly inputBlessingTo = document.getElementById('input-blessing-to') as HTMLInputElement | null;
  private readonly inputBlessingLines = document.getElementById('input-blessing-lines') as HTMLTextAreaElement | null;
  private readonly inputBlessingSender = document.getElementById('input-blessing-sender') as HTMLInputElement | null;
  private readonly inputFireworkText = document.getElementById('input-firework-text') as HTMLInputElement | null;

  // Share Modal
  private readonly shareModal = document.getElementById('share-modal');
  private readonly btnShareClose = document.getElementById('btn-share-close') as HTMLButtonElement | null;
  private readonly shareQrCanvas = document.getElementById('share-qr-canvas') as HTMLCanvasElement | null;
  private readonly shareUrlInput = document.getElementById('share-url-input') as HTMLInputElement | null;
  private readonly shareMetaSummary = document.getElementById('share-meta-summary');
  private readonly btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement | null;
  private readonly btnDownloadPoster = document.getElementById('btn-download-poster') as HTMLButtonElement | null;

  // Community & Tip QR Modal
  private readonly communityModal = document.getElementById('community-modal');
  private readonly btnCommunityClose = document.getElementById('btn-community-close') as HTMLButtonElement | null;
  private readonly tabCommunityGroup = document.getElementById('tab-community-group') as HTMLButtonElement | null;
  private readonly tabCommunityTip = document.getElementById('tab-community-tip') as HTMLButtonElement | null;
  private readonly panelCommunityGroup = document.getElementById('panel-community-group');
  private readonly panelCommunityTip = document.getElementById('panel-community-tip');
  private readonly communityGroupTitle = document.getElementById('community-group-title');
  private readonly communityGroupSubtitle = document.getElementById('community-group-subtitle');
  private readonly communityGroupNotice = document.getElementById('community-group-notice');
  private readonly communityTipTitle = document.getElementById('community-tip-title');
  private readonly communityTipSubtitle = document.getElementById('community-tip-subtitle');
  private readonly linkCommunityRepo = document.getElementById('link-community-repo') as HTMLAnchorElement | null;
  private readonly inputQrGroup = document.getElementById('input-qr-group') as HTMLInputElement | null;
  private readonly inputQrWechat = document.getElementById('input-qr-wechat') as HTMLInputElement | null;
  private readonly inputQrAlipay = document.getElementById('input-qr-alipay') as HTMLInputElement | null;
  private readonly imgQrGroup = document.getElementById('img-qr-group') as HTMLImageElement | null;
  private readonly canvasQrGroup = document.getElementById('canvas-qr-group') as HTMLCanvasElement | null;
  private readonly badgeQrGroup = document.getElementById('badge-qr-group');
  private readonly imgQrWechat = document.getElementById('img-qr-wechat') as HTMLImageElement | null;
  private readonly canvasQrWechat = document.getElementById('canvas-qr-wechat') as HTMLCanvasElement | null;
  private readonly badgeQrWechat = document.getElementById('badge-qr-wechat');
  private readonly imgQrAlipay = document.getElementById('img-qr-alipay') as HTMLImageElement | null;
  private readonly canvasQrAlipay = document.getElementById('canvas-qr-alipay') as HTMLCanvasElement | null;
  private readonly badgeQrAlipay = document.getElementById('badge-qr-alipay');
  private readonly btnUploadQrGroup = document.getElementById('btn-upload-qr-group') as HTMLButtonElement | null;
  private readonly btnResetQrGroup = document.getElementById('btn-reset-qr-group') as HTMLButtonElement | null;
  private readonly btnUploadQrWechat = document.getElementById('btn-upload-qr-wechat') as HTMLButtonElement | null;
  private readonly btnResetQrWechat = document.getElementById('btn-reset-qr-wechat') as HTMLButtonElement | null;
  private readonly btnUploadQrAlipay = document.getElementById('btn-upload-qr-alipay') as HTMLButtonElement | null;
  private readonly btnResetQrAlipay = document.getElementById('btn-reset-qr-alipay') as HTMLButtonElement | null;

  constructor(deps: ControlsDeps) {
    this.deps = deps;
    this.blessing = { ...deps.initialBlessing, lines: [...deps.initialBlessing.lines] };
    this.photos = [...deps.initialPhotos];

    this.initThemeSwatches();
    this.hydrateInitialState();
    this.bindEvents();
  }

  public showToast(message: string, durationMs = 2800): void {
    if (!this.toastEl || !message) return;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');

    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.classList.remove('visible');
      this.toastTimer = null;
    }, durationMs);
  }

  public syncScene(sceneId: SceneId): void {
    const resolvedScene: SceneId = sceneId in SCENE_MAP ? sceneId : DEFAULT_SCENE_ID;
    const meta = SCENE_MAP[resolvedScene];
    this.currentScene = resolvedScene;
    document.body.dataset.scene = resolvedScene;

    // 1. Top-center scene switcher pills
    const pills = this.sceneSwitcher?.querySelectorAll<HTMLButtonElement>('.scene-pill');
    pills?.forEach((btn) => {
      const isCurrent = btn.dataset.scene === resolvedScene;
      btn.classList.toggle('active', isCurrent);
      btn.setAttribute('aria-selected', String(isCurrent));
    });

    // 2. Li Auto co-pilot wing 4-scene quick switcher pills
    const liautoSceneButtons: Array<[SceneId, HTMLButtonElement | null]> = [
      ['newyear', this.btnLiautoSceneNewyear],
      ['christmas', this.btnLiautoSceneChristmas],
      ['snow', this.btnLiautoSceneSnow],
      ['meteor', this.btnLiautoSceneMeteor],
    ];
    for (const [id, btn] of liautoSceneButtons) {
      const isCurrent = resolvedScene === id;
      btn?.classList.toggle('active', isCurrent);
      btn?.setAttribute('aria-selected', String(isCurrent));
    }

    // 3. Hero eyebrow, subtitle, and built-in default greeting/firework text
    if (this.heroEyebrowSpan) {
      this.heroEyebrowSpan.textContent = meta.eyebrow;
    }
    if (this.greetingSubEl) {
      this.greetingSubEl.textContent = meta.subtitle;
    }

    let blessingUpdated = false;
    const currentGreeting = this.blessing.greetingTitle.trim();
    if (!currentGreeting || BUILTIN_DEFAULT_GREETINGS.has(currentGreeting)) {
      if (this.blessing.greetingTitle !== meta.defaultGreeting) {
        this.blessing = { ...this.blessing, greetingTitle: meta.defaultGreeting };
        blessingUpdated = true;
      }
      if (this.greetingEl && this.greetingEl.getAttribute('contenteditable') !== 'true') {
        this.greetingEl.textContent = meta.defaultGreeting;
      }
    }

    const currentFwText = this.blessing.fireworkText.trim();
    if (!currentFwText || BUILTIN_DEFAULT_FIREWORK_TEXTS.has(currentFwText)) {
      if (this.blessing.fireworkText !== meta.defaultFireworkText) {
        this.blessing = { ...this.blessing, fireworkText: meta.defaultFireworkText };
        blessingUpdated = true;
      }
    }

    if (blessingUpdated) {
      this.deps.onBlessingChange(this.blessing);
    }

    // 4. Context-aware Cinema Dock labels & tooltips
    this.syncMode(this.deps.experience.getMode());

    if (this.btnFireworks) {
      const fwLabel = this.btnFireworks.querySelector('.dock-label');
      if (fwLabel) {
        fwLabel.textContent = meta.actionButtonLabel;
      }
      this.btnFireworks.title = SCENE_FIREWORK_TOOLTIPS[resolvedScene];
    }

    // 5. Li Auto co-pilot wing dynamic quick action labels
    const liautoActions = SCENE_LIAUTO_ACTIONS[resolvedScene];
    if (this.btnLiautoFireworks) {
      this.btnLiautoFireworks.textContent = liautoActions.fireworks;
    }
    if (this.btnLiautoNebula) {
      this.btnLiautoNebula.textContent = liautoActions.mode;
    }

    // 6. Keep theme swatches & Li Auto wing metadata synced
    this.syncThemeUI(this.deps.experience.getTheme());
    this.syncLiautoWingContent();
  }

  public syncMode(mode: SceneMode): void {
    if (!this.btnMode) return;
    const isNebula = mode === 'nebula';
    this.btnMode.classList.toggle('active', isNebula);
    this.btnMode.setAttribute('aria-pressed', String(isNebula));
    const meta = SCENE_MAP[this.currentScene];
    const label = this.btnMode.querySelector('.dock-label');
    if (label) {
      label.textContent =
        this.currentScene === 'newyear'
          ? meta.modeButtonLabel
          : isNebula
            ? meta.modeAltLabel
            : meta.modeButtonLabel;
    }
    this.btnMode.title = SCENE_MODE_TOOLTIPS[this.currentScene];
  }

  public syncFireworks(active: boolean): void {
    if (!this.btnFireworks) return;
    this.btnFireworks.classList.toggle('active', active);
    this.btnFireworks.setAttribute('aria-pressed', String(active));
  }

  public syncPhotoCount(count: number): void {
    if (this.photoBadge) {
      this.photoBadge.textContent = String(count);
      this.photoBadge.classList.toggle('empty', count === 0);
    }
    if (this.photoModalCount) {
      this.photoModalCount.textContent = `${count} / 25 张`;
    }
  }

  public syncSoundState(): void {
    if (!this.btnSound) return;
    const enabled = this.deps.sound.isEnabled();
    const playing = this.deps.sound.isPlaying();
    const active = enabled || playing;
    this.btnSound.classList.toggle('active', active);
    this.btnSound.classList.toggle('sound-ready', !active);
    this.btnSound.setAttribute('aria-pressed', String(active));
  }

  public syncDisplayLayout(mode: DisplayLayoutMode, effective: EffectiveDisplayLayout): void {
    this.syncUltrawideViewportClass();

    const isWide = effective !== 'standard';
    this.btnLayout?.classList.toggle('active', isWide);
    this.btnLayout?.setAttribute('aria-pressed', String(isWide));

    const labelMap: Record<EffectiveDisplayLayout, string> = {
      standard: '标准视口',
      ultrawide: '带鱼屏居中',
      'liauto-dual': '理想双联避缝',
    };
    if (this.btnLayout) {
      const prefix = mode === 'auto' ? '智能适配 · ' : '';
      const tip = `${prefix}${labelMap[effective]}`;
      this.btnLayout.dataset.tooltip = tip;
      this.btnLayout.title = `${tip} (W)`;
    }

    const isCenterWide = effective === 'ultrawide';
    const isLiautoDual = effective === 'liauto-dual';

    this.btnUwCenter?.classList.toggle('active', isCenterWide);
    this.btnUwCenter?.setAttribute('aria-pressed', String(isCenterWide));
    this.btnUwLiauto?.classList.toggle('active', isLiautoDual);
    this.btnUwLiauto?.setAttribute('aria-pressed', String(isLiautoDual));
    if (this.ultrawideModeBar) {
      this.ultrawideModeBar.dataset.layout = effective;
    }

    this.syncLiautoWingContent();
  }

  public syncRendererBackend(
    backend: RendererBackendKind,
    adapterLabel: string,
    webgpuSupported: boolean
  ): void {
    this.currentRendererBackend = backend;
    this.webgpuSupported = webgpuSupported || backend === 'webgpu';

    const trimmed = adapterLabel.trim();
    const isWebGpu = backend === 'webgpu';

    const displayLabel = isWebGpu
      ? trimmed
        ? /webgpu/i.test(trimmed)
          ? trimmed.toUpperCase()
          : `WEBGPU · ${trimmed.toUpperCase()}`
        : 'WEBGPU · NEXT'
      : trimmed
        ? /webgl/i.test(trimmed)
          ? trimmed.toUpperCase()
          : `WEBGL2 · ${trimmed.toUpperCase()}`
        : 'WEBGL2 · HDR';

    if (this.gpuEngineIcon) {
      this.gpuEngineIcon.textContent = isWebGpu ? '⚡' : '✦';
    }
    if (this.gpuEngineLabel) {
      this.gpuEngineLabel.textContent = displayLabel;
    }
    if (this.gpuEngineSwitchHint) {
      this.gpuEngineSwitchHint.textContent = isWebGpu
        ? '⇄ GL2'
        : this.webgpuSupported
          ? '⇄ GPU'
          : 'HDR';
    }
    if (this.btnGpuEngine) {
      this.btnGpuEngine.classList.toggle('is-webgpu', isWebGpu);
      this.btnGpuEngine.classList.toggle('is-webgl2', !isWebGpu);
      this.btnGpuEngine.classList.toggle('is-fallback-only', !isWebGpu && !this.webgpuSupported);
      this.btnGpuEngine.dataset.backend = backend;

      const tooltip = isWebGpu
        ? '当前运行 WebGPU 引擎，点击可切换回 WebGL2 HDR 引擎'
        : this.webgpuSupported
          ? '当前运行 WebGL2 HDR 引擎，点击可切换体验 WebGPU 引擎'
          : '当前浏览器不支持 WebGPU，已自动优雅降级为 WebGL2 HDR 电影渲染引擎';
      this.btnGpuEngine.title = tooltip;
      this.btnGpuEngine.setAttribute('aria-label', `${displayLabel} — ${tooltip}`);
    }
  }

  public dispose(): void {
    this.abortController.abort();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.reloadTimer !== null) {
      window.clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
  }

  private hydrateInitialState(): void {
    if (this.greetingEl) {
      this.greetingEl.textContent = this.blessing.greetingTitle;
    }

    this.syncScene(this.deps.experience.getScene());
    this.syncFireworks(this.deps.experience.isFireworksActive());
    this.syncPhotoCount(this.photos.length);
    this.syncSoundState();
    this.syncRotateUI(this.deps.experience.isAutoRotate());
    this.syncCinemaUI(this.deps.experience.isCinemaMode());
    this.syncDisplayLayout(
      this.deps.experience.getDisplayLayout(),
      this.deps.experience.getEffectiveDisplayLayout()
    );
    const initialBackend = this.deps.experience.getRendererBackend();
    const initialAdapter = this.deps.experience.getRendererAdapterLabel();
    const initialWebGpuSupported =
      typeof this.deps.webgpuSupported === 'boolean'
        ? this.deps.webgpuSupported
        : this.detectNavigatorGpu();
    this.syncRendererBackend(initialBackend, initialAdapter, initialWebGpuSupported);
    this.syncCamUI(this.deps.handController.isActive());
    this.hydrateCommunityText();
    this.syncLiautoWingContent();

    if (this.selectQuality) {
      this.selectQuality.value = this.deps.experience.getQuality();
    }

    this.renderPhotoGrid();
  }

  private initThemeSwatches(): void {
    if (!this.themeGroup) return;
    this.themeGroup.innerHTML = '';

    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-swatch';
      btn.dataset.theme = theme.id;
      btn.title = `${theme.name} · ${theme.englishName}`;
      btn.setAttribute('aria-label', theme.name);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.style.setProperty('--swatch-a', theme.swatch[0]);
      btn.style.setProperty('--swatch-b', theme.swatch[1]);
      this.themeGroup.appendChild(btn);
    }
  }

  private bindEvents(): void {
    const signal = this.abortController.signal;

    // 1. Inline editable hero greeting
    this.greetingEl?.addEventListener(
      'dblclick',
      () => {
        if (!this.greetingEl) return;
        this.greetingBackup = this.greetingEl.textContent?.trim() || this.blessing.greetingTitle;
        this.greetingEl.setAttribute('contenteditable', 'true');
        this.greetingEl.focus();

        const range = document.createRange();
        range.selectNodeContents(this.greetingEl);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      },
      { signal }
    );

    this.greetingEl?.addEventListener(
      'keydown',
      (e) => {
        if (this.greetingEl?.getAttribute('contenteditable') !== 'true') return;
        if (e.key === 'Enter') {
          e.preventDefault();
          this.commitInlineGreeting();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (this.greetingEl) {
            this.greetingEl.textContent = this.greetingBackup;
            this.greetingEl.setAttribute('contenteditable', 'false');
            this.greetingEl.blur();
          }
        }
      },
      { signal }
    );

    this.greetingEl?.addEventListener(
      'blur',
      () => {
        if (this.greetingEl?.getAttribute('contenteditable') === 'true') {
          this.commitInlineGreeting();
        }
      },
      { signal }
    );

    // 1.5 Top-Center Cinema Scene Switcher
    this.sceneSwitcher?.addEventListener(
      'click',
      (e) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.scene-pill');
        if (!target) return;
        const sceneId = target.dataset.scene as SceneId | undefined;
        if (!sceneId || !(sceneId in SCENE_MAP)) return;
        this.handleSelectScene(sceneId);
      },
      { signal }
    );

    // 2. Top-Right Quick Rail & GPU Engine / Ultrawide Switchers
    this.btnGpuEngine?.addEventListener('click', () => this.handleToggleRendererBackend(), { signal });
    this.btnUwCenter?.addEventListener('click', () => this.handleSetDisplayLayout('ultrawide'), { signal });
    this.btnUwLiauto?.addEventListener('click', () => this.handleSetDisplayLayout('liauto-dual'), { signal });
    this.btnSound?.addEventListener('click', () => void this.handleToggleSound(), { signal });
    this.btnCinema?.addEventListener('click', () => this.handleToggleCinema(), { signal });
    this.btnLayout?.addEventListener('click', () => this.handleCycleDisplayLayout(), { signal });
    this.btnFullscreenRail?.addEventListener('click', () => void this.handleToggleFullscreen(), { signal });
    this.btnScreenshot?.addEventListener('click', () => this.handleScreenshot(), { signal });
    this.btnHudToggle?.addEventListener('click', () => this.handleToggleHud(), { signal });

    // 3. Cinema Dock Playback
    this.btnRotate?.addEventListener('click', () => this.handleToggleRotate(), { signal });
    this.btnReplay?.addEventListener('click', () => this.handleReplayIntro(), { signal });
    this.btnMode?.addEventListener('click', () => this.handleToggleMode(), { signal });
    this.btnFireworks?.addEventListener('click', () => this.handleToggleFireworks(), { signal });

    // 4. Theme Swatches
    this.themeGroup?.addEventListener(
      'click',
      (e) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.theme-swatch');
        if (!target) return;
        const themeId = target.dataset.theme as ThemeId | undefined;
        if (!themeId || !(themeId in THEME_MAP)) return;

        this.deps.blessingFinale.hide();
        this.deps.experience.setTheme(themeId);
        this.deps.sound.playThemeChime();
        this.syncThemeUI(themeId);
        this.syncLiautoWingContent();
        const palette = THEME_MAP[themeId];
        this.showToast(`光影主题已切换：${palette.name} · ${palette.englishName}`);
      },
      { signal }
    );

    // 5. Quality Selector
    this.selectQuality?.addEventListener(
      'change',
      () => {
        if (!this.selectQuality) return;
        const level = this.selectQuality.value as QualityLevel;
        if (!(level in QUALITY_PRESETS)) return;
        this.deps.experience.setQuality(level);
        this.showToast(`渲染画质已切换：${QUALITY_PRESETS[level].label}`);
      },
      { signal }
    );

    // 6. Interactive Group
    this.btnCam?.addEventListener(
      'click',
      async () => {
        const active = await this.deps.handController.toggle();
        this.syncCamUI(active);
      },
      { signal }
    );

    this.btnCamClose?.addEventListener(
      'click',
      () => {
        this.deps.handController.stop();
        this.syncCamUI(false);
      },
      { signal }
    );

    this.btnPhotos?.addEventListener('click', () => this.openPhotoModal(), { signal });
    this.btnBlessing?.addEventListener('click', () => this.openBlessingModal(), { signal });
    this.btnShare?.addEventListener('click', () => void this.openShareModal(), { signal });
    this.btnCommunity?.addEventListener('click', () => void this.openCommunityModal('group'), { signal });
    this.btnTip?.addEventListener('click', () => void this.openCommunityModal('tip'), { signal });
    this.btnMusicNext?.addEventListener('click', () => void this.handleNextTrack(), { signal });
    this.btnReset?.addEventListener('click', () => this.handleResetCamera(), { signal });
    this.btnFull?.addEventListener('click', () => void this.handleToggleFullscreen(), { signal });

    // 6.5 Li Auto Co-Pilot Wing Quick Actions
    this.btnLiautoSceneNewyear?.addEventListener('click', () => this.handleSelectScene('newyear'), {
      signal,
    });
    this.btnLiautoSceneChristmas?.addEventListener(
      'click',
      () => this.handleSelectScene('christmas'),
      { signal }
    );
    this.btnLiautoSceneSnow?.addEventListener('click', () => this.handleSelectScene('snow'), {
      signal,
    });
    this.btnLiautoSceneMeteor?.addEventListener('click', () => this.handleSelectScene('meteor'), {
      signal,
    });
    this.btnLiautoCollapse?.addEventListener(
      'click',
      () => {
        this.liautoWing?.classList.add('collapsed');
        this.btnLiautoRestore?.classList.remove('hidden');
      },
      { signal }
    );
    this.btnLiautoRestore?.addEventListener(
      'click',
      () => {
        this.liautoWing?.classList.remove('collapsed');
        this.btnLiautoRestore?.classList.add('hidden');
      },
      { signal }
    );
    this.btnLiautoCenter?.addEventListener(
      'click',
      () => this.handleSetDisplayLayout('ultrawide'),
      { signal }
    );
    this.btnLiautoFireworks?.addEventListener('click', () => this.handleToggleFireworks(), { signal });
    this.btnLiautoNebula?.addEventListener('click', () => this.handleToggleMode(), { signal });
    this.btnLiautoMusic?.addEventListener('click', () => void this.handleNextTrack(), { signal });
    this.btnLiautoCommunity?.addEventListener(
      'click',
      () => void this.openCommunityModal('group'),
      { signal }
    );

    // 7. Photo Modal Events
    this.btnPhotoClose?.addEventListener('click', () => this.closeModal(this.photoModal), { signal });
    this.bindBackdropClose(this.photoModal, signal);

    this.btnPhotoUpload?.addEventListener(
      'click',
      () => {
        this.photoInput?.click();
      },
      { signal }
    );

    this.photoInput?.addEventListener(
      'change',
      async () => {
        if (!this.photoInput?.files || this.photoInput.files.length === 0) return;
        const files = Array.from(this.photoInput.files);
        this.photoInput.value = '';

        const prevCount = this.photos.length;
        this.showToast('正在为照片注入星辉材质…');
        const updated = await this.deps.photoStore.addFiles(files);
        this.photos = updated;
        this.deps.experience.setPhotos(this.photos);
        this.deps.onPhotosChange(this.photos);
        this.syncPhotoCount(this.photos.length);
        this.renderPhotoGrid();

        const added = this.photos.length - prevCount;
        if (added > 0) {
          this.deps.sound.playSparkChime(0.15);
          this.showToast(`已点亮 ${added} 张记忆照片（共 ${this.photos.length} / 25 张）`);
        } else if (prevCount >= 25) {
          this.showToast('已达到 25 张照片上限，可先删除部分后再上传');
        } else {
          this.showToast('未读取到有效图片文件');
        }
      },
      { signal }
    );

    this.btnPhotoClear?.addEventListener(
      'click',
      async () => {
        if (this.photos.length === 0) return;
        await this.deps.photoStore.clear();
        this.photos = [];
        this.deps.experience.setPhotos([]);
        this.deps.onPhotosChange([]);
        this.syncPhotoCount(0);
        this.renderPhotoGrid();
        this.showToast('已清空全部本地记忆照片');
      },
      { signal }
    );

    this.photoGrid?.addEventListener(
      'click',
      async (e) => {
        const delBtn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.photo-delete-btn');
        if (!delBtn) return;
        const id = delBtn.dataset.photoId;
        if (!id) return;

        const updated = await this.deps.photoStore.remove(id);
        this.photos = updated;
        this.deps.experience.setPhotos(this.photos);
        this.deps.onPhotosChange(this.photos);
        this.syncPhotoCount(this.photos.length);
        this.renderPhotoGrid();
        this.showToast('已移除该张记忆照片');
      },
      { signal }
    );

    // 8. Blessing Modal Events
    this.btnBlessingClose?.addEventListener('click', () => this.closeModal(this.blessingModal), { signal });
    this.btnBlessingCancel?.addEventListener('click', () => this.closeModal(this.blessingModal), { signal });
    this.bindBackdropClose(this.blessingModal, signal);

    this.btnBlessingReset?.addEventListener(
      'click',
      () => {
        const fresh = resetBlessing();
        const meta = SCENE_MAP[this.currentScene];
        const sceneFresh: BlessingConfig = {
          ...fresh,
          greetingTitle: meta.defaultGreeting,
          fireworkText: meta.defaultFireworkText,
        };
        this.applyBlessing(sceneFresh);
        this.populateBlessingForm(sceneFresh);
        this.showToast('已恢复当前剧目默认祝福');
      },
      { signal }
    );

    this.blessingForm?.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        const lines = (this.inputBlessingLines?.value ?? '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        const next: BlessingConfig = {
          greetingTitle: (this.inputGreetingTitle?.value ?? '').trim() || this.blessing.greetingTitle,
          to: (this.inputBlessingTo?.value ?? '').trim() || this.blessing.to,
          lines: lines.length > 0 ? lines : [...this.blessing.lines],
          sender: (this.inputBlessingSender?.value ?? '').trim() || this.blessing.sender,
          fireworkText: (this.inputFireworkText?.value ?? '').trim() || this.blessing.fireworkText,
        };

        saveBlessing(next);
        this.applyBlessing(next);
        this.closeModal(this.blessingModal);
        this.deps.sound.playSparkChime(0.2);
        this.deps.blessingFinale.show(next, 9000);
        this.showToast('冬日祝福已保存并开启预览');
      },
      { signal }
    );

    // 9. Share Modal Events
    this.btnShareClose?.addEventListener('click', () => this.closeModal(this.shareModal), { signal });
    this.bindBackdropClose(this.shareModal, signal);

    this.btnCopyLink?.addEventListener('click', () => void this.handleCopyShareLink(), { signal });
    this.btnDownloadPoster?.addEventListener('click', () => void this.handleDownloadPoster(), { signal });

    // 9.5 Community & Tip QR Modal Events
    this.btnCommunityClose?.addEventListener('click', () => this.closeModal(this.communityModal), { signal });
    this.bindBackdropClose(this.communityModal, signal);
    this.tabCommunityGroup?.addEventListener('click', () => this.switchCommunityTab('group'), { signal });
    this.tabCommunityTip?.addEventListener('click', () => this.switchCommunityTab('tip'), { signal });

    this.btnUploadQrGroup?.addEventListener('click', () => this.inputQrGroup?.click(), { signal });
    this.btnUploadQrWechat?.addEventListener('click', () => this.inputQrWechat?.click(), { signal });
    this.btnUploadQrAlipay?.addEventListener('click', () => this.inputQrAlipay?.click(), { signal });

    this.inputQrGroup?.addEventListener('change', () => void this.handleQrFileUpload('group', this.inputQrGroup), { signal });
    this.inputQrWechat?.addEventListener('change', () => void this.handleQrFileUpload('wechat', this.inputQrWechat), { signal });
    this.inputQrAlipay?.addEventListener('change', () => void this.handleQrFileUpload('alipay', this.inputQrAlipay), { signal });

    this.btnResetQrGroup?.addEventListener('click', () => void this.handleResetCustomQr('group'), { signal });
    this.btnResetQrWechat?.addEventListener('click', () => void this.handleResetCustomQr('wechat'), { signal });
    this.btnResetQrAlipay?.addEventListener('click', () => void this.handleResetCustomQr('alipay'), { signal });

    // 10. Fullscreen & Keyboard Shortcuts
    const syncFs = () => this.syncFullscreenUI();
    document.addEventListener('fullscreenchange', syncFs, { signal });
    document.addEventListener('webkitfullscreenchange', syncFs as EventListener, { signal });

    window.addEventListener('resize', () => this.syncUltrawideViewportClass(), { signal });
    window.addEventListener('keydown', (e) => this.handleKeydown(e), { signal });
  }

  private bindBackdropClose(modal: HTMLElement | null, signal: AbortSignal): void {
    modal?.addEventListener(
      'click',
      (e) => {
        if (e.target === modal) {
          this.closeModal(modal);
        }
      },
      { signal }
    );
  }

  private commitInlineGreeting(): void {
    if (!this.greetingEl) return;
    this.greetingEl.setAttribute('contenteditable', 'false');
    const nextTitle =
      this.greetingEl.textContent?.trim() ||
      this.greetingBackup ||
      SCENE_MAP[this.currentScene].defaultGreeting;
    this.greetingEl.textContent = nextTitle;

    if (nextTitle !== this.blessing.greetingTitle) {
      const updated: BlessingConfig = {
        ...this.blessing,
        greetingTitle: nextTitle,
      };
      saveBlessing(updated);
      this.applyBlessing(updated);
      this.showToast('主屏鎏金标题已更新');
    }
  }

  private applyBlessing(next: BlessingConfig): void {
    this.blessing = { ...next, lines: [...next.lines] };
    if (this.greetingEl) {
      this.greetingEl.textContent = this.blessing.greetingTitle;
    }
    this.syncLiautoWingContent();
    this.deps.onBlessingChange(this.blessing);
  }

  private async handleToggleSound(): Promise<void> {
    const active = await this.deps.sound.toggle();
    this.syncSoundState();
    if (active) {
      const track = this.deps.sound.getCurrentTrackInfo();
      this.showToast(`星穹乐章开启：${track.title} · ${track.subtitle}`);
    } else {
      this.showToast('已静音星穹配乐');
    }
  }

  private async handleNextTrack(): Promise<void> {
    if (!this.deps.sound.isEnabled()) {
      await this.deps.sound.enable();
    }
    const track = this.deps.sound.nextTrack();
    this.syncSoundState();
    this.showToast(`切换乐章：${track.title} · ${track.subtitle}`);
  }

  private handleToggleCinema(): void {
    const next = !this.deps.experience.isCinemaMode();
    this.deps.experience.setCinemaMode(next);
    this.syncCinemaUI(next);
    this.showToast(next ? '已进入电影宽银幕模式（悬停底部可呼出控制栏）' : '已退出电影模式');
  }

  private handleScreenshot(): void {
    try {
      const dataUrl = this.deps.experience.captureScreenshot();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      this.deps.shareService.downloadDataUrl(dataUrl, `celestial-noel-${stamp}.png`);
      this.deps.sound.playSparkChime(0.25);
      this.showToast('已定格并保存高清 3D 剧照');
    } catch {
      this.showToast('剧照保存失败，请稍后重试');
    }
  }

  private handleToggleHud(): void {
    this.hudHidden = !this.hudHidden;
    document.body.classList.toggle('hud-hidden', this.hudHidden);
    this.btnHudToggle?.classList.toggle('active', this.hudHidden);
    this.btnHudToggle?.setAttribute('aria-pressed', String(this.hudHidden));
    if (!this.hudHidden) {
      this.showToast('控制界面已恢复显示');
    }
  }

  private handleToggleRotate(): void {
    const next = !this.deps.experience.isAutoRotate();
    this.deps.experience.setAutoRotate(next);
    this.syncRotateUI(next);
    this.showToast(next ? '已开启星穹自动环绕' : '已暂停自动环绕');
  }

  private handleReplayIntro(): void {
    this.deps.blessingFinale.hide();
    this.deps.experience.replayIntro();
    this.deps.sound.playIntroSwell();
    this.showToast('正在重播三幕电影序曲…');
  }

  private handleSelectScene(sceneId: SceneId): void {
    const meta = SCENE_MAP[sceneId];
    if (!meta) return;

    if (!meta.available) {
      this.deps.sound.playSparkChime(0.12);
      this.showToast(UPCOMING_SCENE_TOAST, 3600);
      return;
    }

    if (sceneId === this.currentScene && this.deps.experience.getScene() === sceneId) {
      return;
    }

    this.deps.blessingFinale.hide();
    this.deps.experience.setScene(sceneId);
    if (this.deps.experience.getTheme() !== meta.recommendedTheme) {
      this.deps.experience.setTheme(meta.recommendedTheme);
    }
    this.deps.sound.playModeTransition(true);
    this.syncScene(sceneId);
    this.showToast(`剧目已切换：${meta.name} · ${meta.englishName}`, 3000);
  }

  private handleCycleScene(direction: 1 | -1): void {
    if (LIVE_SCENES.length < 2) return;
    const currentIndex = LIVE_SCENES.indexOf(this.currentScene);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (baseIndex + direction + LIVE_SCENES.length) % LIVE_SCENES.length;
    this.handleSelectScene(LIVE_SCENES[nextIndex]);
  }

  private getModeToastMessage(scene: SceneId, mode: SceneMode): string {
    const isAlt = mode === 'nebula';
    switch (scene) {
      case 'newyear':
        return isAlt ? '无人机星灯已切换至全景祝愿阵型' : '无人机群已重塑新年盛典主阵型';
      case 'snow':
        return isAlt
          ? '极夜暴雪模式已开启 · 漫天飞雪纷扬'
          : '冬夜雪境回归静谧飘雪 · 暖光木屋静候';
      case 'meteor':
        return isAlt
          ? '英仙座流星暴雨已降临 · 万千流星划破镜湖'
          : '天空之镜回归静谧星雨 · 繁星倒映微澜';
      case 'christmas':
      default:
        return isAlt ? '粒子已舒展为漫天星云态' : '万千星尘已聚拢为圣诞树';
    }
  }

  private getFireworksToastMessage(scene: SceneId, active: boolean): string {
    const text = this.blessing.fireworkText;
    switch (scene) {
      case 'newyear':
        return active
          ? `新年盛典零点烟花齐射开启 · 「${text}」`
          : '盛典烟花齐射已收束';
      case 'snow':
        return active
          ? `极夜极光大爆发 · 翡翠星幕垂落雪境 · 「${text}」`
          : '极光光幕已渐归静谧极夜';
      case 'meteor':
        return active
          ? `史诗级火流星划破英仙座夜空 · 许愿「${text}」`
          : '火流星余晖已散入镜湖星海';
      case 'christmas':
      default:
        return active ? `星穹烟花盛典开启 · 「${text}」` : '烟花秀已收束';
    }
  }

  private handleToggleMode(): void {
    const nextMode = this.deps.experience.toggleMode();
    this.deps.sound.playModeTransition(nextMode === 'nebula');
    this.syncMode(nextMode);
    this.showToast(this.getModeToastMessage(this.currentScene, nextMode));
  }

  private handleSetMode(mode: SceneMode): void {
    if (this.deps.experience.getMode() === mode) return;
    this.deps.experience.setMode(mode);
    this.deps.sound.playModeTransition(mode === 'nebula');
    this.syncMode(mode);
    this.showToast(this.getModeToastMessage(this.currentScene, mode));
  }

  private handleToggleFireworks(): void {
    if (this.deps.experience.isFireworksActive()) {
      this.deps.experience.stopFireworksShow();
      this.syncFireworks(false);
      this.showToast(this.getFireworksToastMessage(this.currentScene, false));
    } else {
      this.deps.experience.triggerFireworksShow(this.blessing);
      this.deps.sound.playFireworkLaunch();
      this.syncFireworks(true);
      this.showToast(this.getFireworksToastMessage(this.currentScene, true));
    }
  }

  private handleResetCamera(): void {
    this.deps.experience.resetCamera();
    this.deps.sound.playSparkChime(-0.1);
    this.showToast('镜头视角已归位');
  }

  private detectNavigatorGpu(): boolean {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { gpu?: unknown };
    return Boolean(nav.gpu);
  }

  private syncUltrawideViewportClass(): void {
    const aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    document.body.classList.toggle('has-ultrawide-viewport', aspect >= 2.05);
  }

  private reloadWithRenderer(target: RendererBackendKind): void {
    const url = new URL(window.location.href);
    url.searchParams.set('renderer', target);
    // Preserves path, existing query parameters, and #share= hash intact
    this.reloadTimer = window.setTimeout(() => {
      window.location.assign(url.toString());
    }, 180);
  }

  private handleToggleRendererBackend(): void {
    if (this.isSwitchingRenderer) return;

    if (this.currentRendererBackend === 'webgpu') {
      this.isSwitchingRenderer = true;
      this.deps.sound.playSparkChime(0.12);
      this.showToast('正在切换至 WebGL2 HDR 电影渲染引擎…', 2200);
      this.reloadWithRenderer('webgl2');
      return;
    }

    if (this.webgpuSupported) {
      this.isSwitchingRenderer = true;
      this.deps.sound.playSparkChime(0.24);
      this.showToast('正在切换至 WebGPU 下一代粒子渲染引擎…', 2200);
      this.reloadWithRenderer('webgpu');
      return;
    }

    this.showToast('当前浏览器不支持 WebGPU，已自动优雅降级为 WebGL2 HDR 电影渲染引擎', 3800);
  }

  private handleSetDisplayLayout(mode: DisplayLayoutMode): void {
    this.deps.experience.setDisplayLayout(mode);
    if (mode === 'liauto-dual') {
      this.liautoWing?.classList.remove('collapsed');
      this.btnLiautoRestore?.classList.add('hidden');
    }
    const effective = this.deps.experience.getEffectiveDisplayLayout();
    this.syncDisplayLayout(mode, effective);
    this.deps.sound.playSparkChime(0.16);

    const toastMap: Record<DisplayLayoutMode, string> = {
      auto: `视口模式：智能适配（当前 ${effective === 'liauto-dual' ? '理想双联避缝' : effective === 'ultrawide' ? '带鱼屏居中' : '标准视口'}）`,
      ultrawide: '视口模式：带鱼屏居中显示（圣诞树与控制栏居于屏幕正中）',
      'liauto-dual': '视口模式：理想双联避缝（左屏圣诞树 · 右屏副驾礼遇）',
      standard: '视口模式：标准 16:9 居中视口',
    };
    this.showToast(toastMap[mode], 3200);
  }

  private handleCycleDisplayLayout(): void {
    const mode = this.deps.experience.cycleDisplayLayout();
    const effective = this.deps.experience.getEffectiveDisplayLayout();
    this.syncDisplayLayout(mode, effective);
    this.deps.sound.playSparkChime(0.15);

    const toastMap: Record<DisplayLayoutMode, string> = {
      auto: `视口模式：智能适配（当前 ${effective === 'liauto-dual' ? '理想双联避缝' : effective === 'ultrawide' ? '带鱼屏居中' : '标准视口'}）`,
      ultrawide: '视口模式：带鱼屏居中显示（21:9 / 32:9 全景居中）',
      'liauto-dual': '视口模式：理想双联避缝（左树右副驾礼遇，自动避开中缝）',
      standard: '视口模式：标准 16:9 居中视口',
    };
    this.showToast(toastMap[mode], 3400);
  }

  private isNativeFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncFullscreenUI(): void {
    const isFull = this.isNativeFullscreen() || this.immersivePseudoFullscreen;
    document.body.classList.toggle('is-fullscreen', isFull);
    for (const btn of [this.btnFull, this.btnFullscreenRail]) {
      btn?.classList.toggle('active', isFull);
      btn?.setAttribute('aria-pressed', String(isFull));
    }
    if (this.btnFullscreenRail) {
      this.btnFullscreenRail.dataset.tooltip = isFull ? '退出全屏' : '全屏显示';
    }
  }

  private async handleToggleFullscreen(): Promise<void> {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (this.isNativeFullscreen()) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
        this.immersivePseudoFullscreen = false;
        this.syncFullscreenUI();
        this.showToast('已退出全屏显示');
        return;
      }

      if (root.requestFullscreen) {
        await root.requestFullscreen();
        this.immersivePseudoFullscreen = false;
        this.syncFullscreenUI();
        this.showToast('已进入全屏沉浸视界 (Esc 退出)');
        return;
      }

      if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
        this.immersivePseudoFullscreen = false;
        this.syncFullscreenUI();
        this.showToast('已进入全屏沉浸视界');
        return;
      }
    } catch {
      // Fallback for iOS Safari / in-car WebViews where native Fullscreen API is restricted
    }

    this.immersivePseudoFullscreen = !this.immersivePseudoFullscreen;
    document.body.classList.toggle('immersive-fullscreen', this.immersivePseudoFullscreen);
    if (this.immersivePseudoFullscreen) {
      window.scrollTo(0, 1);
      this.showToast('已开启座舱沉浸全屏视图');
    } else {
      this.showToast('已退出沉浸全屏视图');
    }
    this.syncFullscreenUI();
  }

  private syncThemeUI(themeId: ThemeId): void {
    const palette = THEME_MAP[themeId];
    if (palette) {
      document.documentElement.style.setProperty('--theme-primary', palette.primary);
      document.documentElement.style.setProperty('--theme-secondary', palette.secondary);
    }

    const swatches = this.themeGroup?.querySelectorAll<HTMLButtonElement>('.theme-swatch');
    swatches?.forEach((btn) => {
      const isCurrent = btn.dataset.theme === themeId;
      btn.classList.toggle('active', isCurrent);
      btn.setAttribute('aria-checked', String(isCurrent));
    });
  }

  private syncRotateUI(enabled: boolean): void {
    this.btnRotate?.classList.toggle('active', enabled);
    this.btnRotate?.setAttribute('aria-pressed', String(enabled));
  }

  private syncCinemaUI(enabled: boolean): void {
    document.body.classList.toggle('cinema-mode', enabled);
    this.btnCinema?.classList.toggle('active', enabled);
    this.btnCinema?.setAttribute('aria-pressed', String(enabled));
  }

  private syncCamUI(active: boolean): void {
    this.btnCam?.classList.toggle('active', active);
    this.btnCam?.setAttribute('aria-pressed', String(active));
  }

  private openPhotoModal(): void {
    this.renderPhotoGrid();
    this.syncPhotoCount(this.photos.length);
    this.openModal(this.photoModal);
  }

  private openBlessingModal(): void {
    this.populateBlessingForm(this.blessing);
    this.openModal(this.blessingModal);
  }

  private populateBlessingForm(b: BlessingConfig): void {
    if (this.inputGreetingTitle) this.inputGreetingTitle.value = b.greetingTitle;
    if (this.inputBlessingTo) this.inputBlessingTo.value = b.to;
    if (this.inputBlessingLines) this.inputBlessingLines.value = b.lines.join('\n');
    if (this.inputBlessingSender) this.inputBlessingSender.value = b.sender;
    if (this.inputFireworkText) this.inputFireworkText.value = b.fireworkText;
  }

  private async openShareModal(): Promise<void> {
    const themeId = this.deps.experience.getTheme();
    const palette = THEME_MAP[themeId];
    this.currentShareUrl = this.deps.shareService.buildShareUrl(themeId, this.blessing);

    if (this.shareUrlInput) {
      this.shareUrlInput.value = this.currentShareUrl;
    }
    if (this.shareMetaSummary) {
      this.shareMetaSummary.textContent = `${palette.name} · ${this.blessing.to} · 烟花「${this.blessing.fireworkText}」`;
    }

    this.openModal(this.shareModal);

    if (this.shareQrCanvas) {
      try {
        await this.deps.shareService.renderQrCode(this.shareQrCanvas, this.currentShareUrl);
      } catch {
        this.showToast('二维码渲染失败，请直接复制专属链接');
      }
    }
  }

  private async handleCopyShareLink(): Promise<void> {
    if (!this.currentShareUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(this.currentShareUrl);
      } else if (this.shareUrlInput) {
        this.shareUrlInput.select();
        document.execCommand('copy');
      }
      this.deps.sound.playSparkChime(0.18);
      this.showToast('专属星穹链接已复制，快去分享祝福吧');
    } catch {
      this.showToast('复制失败，请手动选中链接复制');
    }
  }

  private async handleDownloadPoster(): Promise<void> {
    if (!this.btnDownloadPoster) return;
    const labelSpan = this.btnDownloadPoster.querySelector('span');
    const prevText = labelSpan?.textContent ?? '下载高清电影海报';

    this.btnDownloadPoster.disabled = true;
    if (labelSpan) labelSpan.textContent = '正在渲染 1080×1920 典藏海报…';

    try {
      const screenshotDataUrl = this.deps.experience.captureScreenshot();
      const themeId = this.deps.experience.getTheme();
      const palette = THEME_MAP[themeId];
      const shareUrl =
        this.currentShareUrl || this.deps.shareService.buildShareUrl(themeId, this.blessing);

      const posterDataUrl = await this.deps.shareService.generateHolidayPoster({
        screenshotDataUrl,
        blessing: this.blessing,
        themeName: `${palette.name} · ${palette.englishName}`,
        shareUrl,
      });

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      this.deps.shareService.downloadDataUrl(posterDataUrl, `celestial-noel-poster-${stamp}.png`);
      this.deps.sound.playSparkChime(0.3);
      this.showToast('高清电影级节日海报已导出');
    } catch {
      this.showToast('海报生成失败，请重试');
    } finally {
      this.btnDownloadPoster.disabled = false;
      if (labelSpan) labelSpan.textContent = prevText;
    }
  }

  private renderPhotoGrid(): void {
    if (!this.photoGrid) return;
    this.photoGrid.innerHTML = '';

    if (this.photos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'photo-empty-state';
      empty.innerHTML = `
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" style="color: var(--gold-300); opacity: 0.78;">
          <rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect>
          <circle cx="9" cy="9.5" r="1.4"></circle>
          <path d="M20.5 15.5l-4.5-4.5-6.5 6.5"></path>
        </svg>
        <span>尚未上传个人照片，当前树梢展示星穹默认艺术典藏卡片</span>
      `;
      this.photoGrid.appendChild(empty);
      return;
    }

    for (const item of this.photos) {
      const card = document.createElement('div');
      card.className = 'photo-card';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = item.name;
      img.loading = 'lazy';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'photo-delete-btn';
      delBtn.dataset.photoId = item.id;
      delBtn.title = '移除照片';
      delBtn.setAttribute('aria-label', `移除照片 ${item.name}`);
      delBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <line x1="6" y1="6" x2="18" y2="18"></line>
          <line x1="18" y1="6" x2="6" y2="18"></line>
        </svg>
      `;

      card.appendChild(img);
      card.appendChild(delBtn);
      this.photoGrid.appendChild(card);
    }
  }

  private openModal(modal: HTMLElement | null): void {
    if (!modal) return;
    this.deps.blessingFinale.hide();
    this.closeAllModals();
    modal.classList.remove('hidden');
  }

  private closeModal(modal: HTMLElement | null): void {
    modal?.classList.add('hidden');
  }

  private closeAllModals(): boolean {
    let closed = false;
    for (const modal of [this.photoModal, this.blessingModal, this.shareModal, this.communityModal]) {
      if (modal && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
        closed = true;
      }
    }
    return closed;
  }

  private isAnyModalOpen(): boolean {
    return [this.photoModal, this.blessingModal, this.shareModal, this.communityModal].some(
      (m) => m !== null && !m.classList.contains('hidden')
    );
  }

  private hydrateCommunityText(): void {
    if (this.communityGroupTitle) this.communityGroupTitle.textContent = COMMUNITY_CONFIG.groupTitle;
    if (this.communityGroupSubtitle) this.communityGroupSubtitle.textContent = COMMUNITY_CONFIG.groupSubtitle;
    if (this.communityGroupNotice) this.communityGroupNotice.textContent = COMMUNITY_CONFIG.groupNotice;
    if (this.communityTipTitle) this.communityTipTitle.textContent = COMMUNITY_CONFIG.tipTitle;
    if (this.communityTipSubtitle) this.communityTipSubtitle.textContent = COMMUNITY_CONFIG.tipSubtitle;
    if (this.linkCommunityRepo) this.linkCommunityRepo.href = COMMUNITY_CONFIG.repoUrl;
  }

  private syncLiautoWingContent(): void {
    if (this.liautoTo) this.liautoTo.textContent = this.blessing.to;
    if (this.liautoLines) {
      this.liautoLines.innerHTML = '';
      for (const line of this.blessing.lines) {
        const p = document.createElement('p');
        p.textContent = line;
        this.liautoLines.appendChild(p);
      }
    }
    if (this.liautoSender) {
      this.liautoSender.textContent = this.blessing.sender ? `— ${this.blessing.sender} —` : '';
    }
    if (this.liautoThemePill) {
      const palette = THEME_MAP[this.deps.experience.getTheme()];
      this.liautoThemePill.textContent = palette?.name ?? '粉金星河';
    }
  }

  private async openCommunityModal(tab: 'group' | 'tip'): Promise<void> {
    this.switchCommunityTab(tab);
    this.openModal(this.communityModal);
    await Promise.all([
      this.renderQrSlot(
        'group',
        this.imgQrGroup,
        this.canvasQrGroup,
        this.badgeQrGroup,
        COMMUNITY_CONFIG.groupQrImage,
        COMMUNITY_CONFIG.groupFallbackUrl,
        '开源星穹社区入口'
      ),
      this.renderQrSlot(
        'wechat',
        this.imgQrWechat,
        this.canvasQrWechat,
        this.badgeQrWechat,
        COMMUNITY_CONFIG.wechatTipImage,
        COMMUNITY_CONFIG.wechatFallbackUrl,
        '默认项目主页 · 可上传微信码'
      ),
      this.renderQrSlot(
        'alipay',
        this.imgQrAlipay,
        this.canvasQrAlipay,
        this.badgeQrAlipay,
        COMMUNITY_CONFIG.alipayTipImage,
        COMMUNITY_CONFIG.alipayFallbackUrl,
        '默认项目主页 · 可上传支付宝码'
      ),
    ]);
  }

  private switchCommunityTab(tab: 'group' | 'tip'): void {
    this.activeCommunityTab = tab;
    const isGroup = tab === 'group';
    this.tabCommunityGroup?.classList.toggle('active', isGroup);
    this.tabCommunityGroup?.setAttribute('aria-selected', String(isGroup));
    this.tabCommunityTip?.classList.toggle('active', !isGroup);
    this.tabCommunityTip?.setAttribute('aria-selected', String(!isGroup));
    this.panelCommunityGroup?.classList.toggle('hidden', !isGroup);
    this.panelCommunityTip?.classList.toggle('hidden', isGroup);
  }

  private probeImage(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  private async renderQrSlot(
    slot: keyof CustomQrStore,
    imgEl: HTMLImageElement | null,
    canvasEl: HTMLCanvasElement | null,
    badgeEl: HTMLElement | null,
    staticUrl: string,
    fallbackUrl: string,
    fallbackBadge: string
  ): Promise<void> {
    if (!imgEl || !canvasEl) return;
    const visualBox = imgEl.parentElement;

    // 1. User-uploaded custom QR stored locally
    const customDataUrl = this.customQrs[slot];
    if (customDataUrl) {
      imgEl.src = customDataUrl;
      imgEl.classList.remove('hidden');
      canvasEl.classList.add('hidden');
      visualBox?.classList.add('has-photo-qr');
      if (badgeEl) badgeEl.textContent = '已启用自定义二维码';
      return;
    }

    // 2. Static project asset in public/qr/*.png if provided by repo owner
    const hasStatic = await this.probeImage(staticUrl);
    if (hasStatic) {
      imgEl.src = staticUrl;
      imgEl.classList.remove('hidden');
      canvasEl.classList.add('hidden');
      visualBox?.classList.add('has-photo-qr');
      if (badgeEl) badgeEl.textContent = '官方配置二维码';
      return;
    }

    // 3. Fallback: live champagne-gold QR code (zero broken image icon ever)
    imgEl.classList.add('hidden');
    canvasEl.classList.remove('hidden');
    visualBox?.classList.remove('has-photo-qr');
    try {
      await this.deps.shareService.renderQrCode(canvasEl, fallbackUrl);
    } catch {
      // Ignore canvas render error
    }
    if (badgeEl) badgeEl.textContent = fallbackBadge;
  }

  private async handleQrFileUpload(
    slot: keyof CustomQrStore,
    input: HTMLInputElement | null
  ): Promise<void> {
    const file = input?.files?.[0];
    if (!file) return;

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('READ_FAILED'));
        reader.readAsDataURL(file);
      });

      this.customQrs = { ...this.customQrs, [slot]: dataUrl };
      saveCustomQrs(this.customQrs);
      await this.openCommunityModal(this.activeCommunityTab);
      this.deps.sound.playSparkChime(0.22);
      const labels: Record<keyof CustomQrStore, string> = {
        group: '交流群二维码',
        wechat: '微信赞赏码',
        alipay: '支付宝打赏码',
      };
      this.showToast(`已更新本地${labels[slot]}`);
    } catch {
      this.showToast('图片读取失败，请重试');
    } finally {
      if (input) input.value = '';
    }
  }

  private async handleResetCustomQr(slot: keyof CustomQrStore): Promise<void> {
    const next = { ...this.customQrs };
    delete next[slot];
    this.customQrs = next;
    saveCustomQrs(this.customQrs);
    await this.openCommunityModal(this.activeCommunityTab);
    this.showToast('已恢复默认二维码');
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target.isContentEditable;
  }

  private handleKeydown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape') {
      if (this.closeAllModals()) {
        e.preventDefault();
        return;
      }
      if (this.deps.blessingFinale.isVisible()) {
        this.deps.blessingFinale.hide();
        e.preventDefault();
        return;
      }
      if (this.deps.experience.isPhotoFocused()) {
        this.deps.experience.unfocusPhoto();
        this.deps.sound.playPhotoFlip(false);
        e.preventDefault();
        return;
      }
      if (this.deps.experience.isCinemaMode()) {
        this.deps.experience.setCinemaMode(false);
        this.syncCinemaUI(false);
        this.showToast('已退出电影模式');
        e.preventDefault();
      }
      return;
    }

    if (this.isTypingTarget(e.target) || this.isAnyModalOpen()) {
      return;
    }

    const key = e.key.toLowerCase();
    switch (key) {
      case '[':
        e.preventDefault();
        this.handleCycleScene(-1);
        break;
      case ']':
        e.preventDefault();
        this.handleCycleScene(1);
        break;
      case ' ':
        e.preventDefault();
        this.handleToggleRotate();
        break;
      case 'i':
        this.handleReplayIntro();
        break;
      case 'x':
      case '2':
        this.handleSetMode('nebula');
        break;
      case 't':
      case '1':
        this.handleSetMode('tree');
        break;
      case 'g':
        this.handleToggleFireworks();
        break;
      case 'm':
        void this.handleToggleSound();
        break;
      case 'n':
        void this.handleNextTrack();
        break;
      case 'r':
        this.handleResetCamera();
        break;
      case 'f':
        void this.handleToggleFullscreen();
        break;
      case 'w':
        this.handleCycleDisplayLayout();
        break;
      case 'h':
        this.handleToggleHud();
        break;
      case 'c':
        this.handleToggleCinema();
        break;
      case 'p':
        this.handleScreenshot();
        break;
      default:
        break;
    }
  }
}
