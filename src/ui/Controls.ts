import { QUALITY_PRESETS, THEME_MAP, THEMES } from '../config/themes';
import type { ExperienceAPI, SoundEngineAPI } from '../contracts';
import type { HandController } from '../interaction/HandController';
import { PhotoStore, resetBlessing, saveBlessing } from '../storage/PhotoStore';
import type { ShareService } from '../storage/ShareService';
import type { BlessingConfig, PhotoItem, QualityLevel, SceneMode, ThemeId } from '../types';
import type { BlessingFinale } from './BlessingFinale';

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
}

export class Controls {
  private readonly deps: ControlsDeps;
  private readonly abortController = new AbortController();

  private blessing: BlessingConfig;
  private photos: PhotoItem[];
  private toastTimer: number | null = null;
  private currentShareUrl = '';
  private hudHidden = false;
  private greetingBackup = '';

  // Cached DOM references (matching index.html 100%)
  private readonly greetingEl = document.getElementById('greeting');
  private readonly toastEl = document.getElementById('status-toast');

  // Top-right rail
  private readonly btnSound = document.getElementById('btn-sound') as HTMLButtonElement | null;
  private readonly btnCinema = document.getElementById('btn-cinema') as HTMLButtonElement | null;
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
  private readonly btnMusicNext = document.getElementById('btn-music-next') as HTMLButtonElement | null;
  private readonly btnReset = document.getElementById('btn-reset') as HTMLButtonElement | null;
  private readonly btnFull = document.getElementById('btn-full') as HTMLButtonElement | null;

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

  public syncMode(mode: SceneMode): void {
    if (!this.btnMode) return;
    const isNebula = mode === 'nebula';
    this.btnMode.classList.toggle('active', isNebula);
    this.btnMode.setAttribute('aria-pressed', String(isNebula));
    const label = this.btnMode.querySelector('.dock-label');
    if (label) {
      label.textContent = isNebula ? '聚树' : '星云';
    }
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

  public dispose(): void {
    this.abortController.abort();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  private hydrateInitialState(): void {
    if (this.greetingEl) {
      this.greetingEl.textContent = this.blessing.greetingTitle;
    }

    this.syncThemeUI(this.deps.experience.getTheme());
    this.syncMode(this.deps.experience.getMode());
    this.syncFireworks(this.deps.experience.isFireworksActive());
    this.syncPhotoCount(this.photos.length);
    this.syncSoundState();
    this.syncRotateUI(this.deps.experience.isAutoRotate());
    this.syncCinemaUI(this.deps.experience.isCinemaMode());
    this.syncCamUI(this.deps.handController.isActive());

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

    // 2. Top-Right Quick Rail
    this.btnSound?.addEventListener('click', () => void this.handleToggleSound(), { signal });
    this.btnCinema?.addEventListener('click', () => this.handleToggleCinema(), { signal });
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

        this.deps.experience.setTheme(themeId);
        this.deps.sound.playThemeChime();
        this.syncThemeUI(themeId);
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
    this.btnMusicNext?.addEventListener('click', () => void this.handleNextTrack(), { signal });
    this.btnReset?.addEventListener('click', () => this.handleResetCamera(), { signal });
    this.btnFull?.addEventListener('click', () => void this.handleToggleFullscreen(), { signal });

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
        this.applyBlessing(fresh);
        this.populateBlessingForm(fresh);
        this.showToast('已恢复默认冬日祝福');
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

    // 10. Fullscreen & Keyboard Shortcuts
    document.addEventListener(
      'fullscreenchange',
      () => {
        const isFull = Boolean(document.fullscreenElement);
        this.btnFull?.classList.toggle('active', isFull);
        this.btnFull?.setAttribute('aria-pressed', String(isFull));
      },
      { signal }
    );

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
    const nextTitle = this.greetingEl.textContent?.trim() || this.greetingBackup || 'Merry Christmas';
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

  private handleToggleMode(): void {
    const nextMode = this.deps.experience.toggleMode();
    this.deps.sound.playModeTransition(nextMode === 'nebula');
    this.syncMode(nextMode);
    this.showToast(nextMode === 'nebula' ? '粒子已舒展为漫天星云态' : '万千星尘已聚拢为圣诞树');
  }

  private handleSetMode(mode: SceneMode): void {
    if (this.deps.experience.getMode() === mode) return;
    this.deps.experience.setMode(mode);
    this.deps.sound.playModeTransition(mode === 'nebula');
    this.syncMode(mode);
    this.showToast(mode === 'nebula' ? '粒子已舒展为漫天星云态' : '万千星尘已聚拢为圣诞树');
  }

  private handleToggleFireworks(): void {
    if (this.deps.experience.isFireworksActive()) {
      this.deps.experience.stopFireworksShow();
      this.syncFireworks(false);
      this.showToast('烟花秀已收束');
    } else {
      this.deps.experience.triggerFireworksShow(this.blessing);
      this.deps.sound.playFireworkLaunch();
      this.syncFireworks(true);
      this.showToast(`星穹烟花盛典开启 · 「${this.blessing.fireworkText}」`);
    }
  }

  private handleResetCamera(): void {
    this.deps.experience.resetCamera();
    this.deps.sound.playSparkChime(-0.1);
    this.showToast('镜头视角已归位');
  }

  private async handleToggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.showToast('当前环境不支持全屏切换');
    }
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
    this.closeAllModals();
    modal.classList.remove('hidden');
  }

  private closeModal(modal: HTMLElement | null): void {
    modal?.classList.add('hidden');
  }

  private closeAllModals(): boolean {
    let closed = false;
    for (const modal of [this.photoModal, this.blessingModal, this.shareModal]) {
      if (modal && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
        closed = true;
      }
    }
    return closed;
  }

  private isAnyModalOpen(): boolean {
    return [this.photoModal, this.blessingModal, this.shareModal].some(
      (m) => m !== null && !m.classList.contains('hidden')
    );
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
