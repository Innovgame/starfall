import { SCENE_MAP } from '../config/scenes';
import { DEFAULT_BLESSING, THEME_MAP } from '../config/themes';
import type { ExperienceAPI } from '../contracts';
import {
  PhotoStore,
  saveBlessing,
  type PhotoStore as PhotoStoreType,
} from '../storage/PhotoStore';

const MAX_PHOTOS = 25;
import type { ShareService } from '../storage/ShareService';
import type { BlessingConfig, PhotoItem, SceneId } from '../types';
import { icon } from './icons';

export type StudioTab = 'blessing' | 'photos' | 'share';

export interface StudioBladeOptions {
  signal: AbortSignal;
  experience: ExperienceAPI;
  photoStore: PhotoStoreType;
  shareService: ShareService;
  initialBlessing: BlessingConfig;
  initialPhotos: PhotoItem[];
  onBlessingChange: (next: BlessingConfig) => void;
  onPhotosChange: (next: PhotoItem[]) => void;
  onPreviewBlessing: (blessing: BlessingConfig) => void;
  onGotoChristmasNebula: () => void;
  onTabSync: () => void;
  onToast: (msg: string, opts?: { duration?: number; error?: boolean; thumbUrl?: string; sub?: string }) => void;
  onShutter: () => void;
}

export class StudioBlade {
  private readonly experience: ExperienceAPI;
  private readonly photoStore: PhotoStore;
  private readonly shareService: ShareService;
  private readonly opts: StudioBladeOptions;

  private blessing: BlessingConfig;
  private photos: PhotoItem[];
  private activeTab: StudioTab = 'blessing';

  private readonly greetingInput: HTMLInputElement | null;
  private readonly toInput: HTMLInputElement | null;
  private readonly linesInput: HTMLTextAreaElement | null;
  private readonly senderInput: HTMLInputElement | null;
  private readonly fireworkInput: HTMLInputElement | null;

  private readonly photoCallout: HTMLElement | null;
  private readonly photoCountLabel: HTMLElement | null;
  private readonly photoGrid: HTMLElement | null;
  private readonly photoInput: HTMLInputElement | null;

  private readonly shareUrlInput: HTMLInputElement | null;
  private readonly shareQrCanvas: HTMLCanvasElement | null;
  private readonly shareMeta: HTMLElement | null;

  constructor(opts: StudioBladeOptions) {
    this.opts = opts;
    this.experience = opts.experience;
    this.photoStore = opts.photoStore;
    this.shareService = opts.shareService;
    this.blessing = { ...opts.initialBlessing, lines: [...opts.initialBlessing.lines] };
    this.photos = [...opts.initialPhotos];

    this.greetingInput = document.getElementById('input-greeting-title') as HTMLInputElement | null;
    this.toInput = document.getElementById('input-blessing-to') as HTMLInputElement | null;
    this.linesInput = document.getElementById('input-blessing-lines') as HTMLTextAreaElement | null;
    this.senderInput = document.getElementById('input-blessing-sender') as HTMLInputElement | null;
    this.fireworkInput = document.getElementById('input-firework-text') as HTMLInputElement | null;

    this.photoCallout = document.getElementById('photo-scene-callout');
    this.photoCountLabel = document.getElementById('photo-count-label');
    this.photoGrid = document.getElementById('photo-grid');
    this.photoInput = document.getElementById('photo-input') as HTMLInputElement | null;

    this.shareUrlInput = document.getElementById('share-url-input') as HTMLInputElement | null;
    this.shareQrCanvas = document.getElementById('share-qr-canvas') as HTMLCanvasElement | null;
    this.shareMeta = document.getElementById('share-meta-summary');

    this.fillBlessingForm();
    this.renderPhotos();
    this.bind(opts.signal);
  }

  public getBlessing(): BlessingConfig {
    return this.blessing;
  }

  public setBlessing(next: BlessingConfig): void {
    this.blessing = { ...next, lines: [...next.lines] };
    this.fillBlessingForm();
  }

  public getPhotoCount(): number {
    return this.photos.length;
  }

  public getActiveTab(): StudioTab {
    return this.activeTab;
  }

  public selectTab(tab: StudioTab): void {
    this.activeTab = tab;
    const panes: Record<StudioTab, HTMLElement | null> = {
      blessing: document.getElementById('pane-blessing'),
      photos: document.getElementById('pane-photos'),
      share: document.getElementById('pane-share'),
    };
    (Object.keys(panes) as StudioTab[]).forEach((k) => {
      const el = panes[k];
      if (el) el.hidden = k !== tab;
    });
    document.querySelectorAll<HTMLButtonElement>('#studio-tabs [data-tab]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.tab === tab));
    });

    if (tab === 'photos') {
      this.syncSceneCallout(this.experience.getScene());
    } else if (tab === 'share') {
      void this.refreshShare();
    }
    this.opts.onTabSync();
  }

  public syncSceneCallout(scene: SceneId): void {
    if (this.photoCallout) {
      this.photoCallout.hidden = scene === 'christmas';
    }
  }

  public async refreshShare(): Promise<void> {
    const theme = THEME_MAP[this.experience.getTheme()];
    const sceneMeta = SCENE_MAP[this.experience.getScene()];
    const url = this.shareService.buildShareUrl(this.experience.getTheme(), this.blessing);
    if (this.shareUrlInput) this.shareUrlInput.value = url;
    if (this.shareMeta) {
      this.shareMeta.textContent = `${sceneMeta.shortName} · ${theme.name} · 扫码点亮专属祝福`;
    }
    if (this.shareQrCanvas) {
      await this.shareService.renderQrCode(this.shareQrCanvas, url);
    }
  }

  private fillBlessingForm(): void {
    if (this.greetingInput) this.greetingInput.value = this.blessing.greetingTitle;
    if (this.toInput) this.toInput.value = this.blessing.to;
    if (this.linesInput) this.linesInput.value = this.blessing.lines.join('\n');
    if (this.senderInput) this.senderInput.value = this.blessing.sender;
    if (this.fireworkInput) this.fireworkInput.value = this.blessing.fireworkText;
  }

  private readBlessingForm(): BlessingConfig {
    const sceneMeta = SCENE_MAP[this.experience.getScene()];
    const rawLines = (this.linesInput?.value ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    return {
      greetingTitle: (this.greetingInput?.value ?? '').trim() || sceneMeta.defaultGreeting,
      to: (this.toInput?.value ?? '').trim() || DEFAULT_BLESSING.to,
      lines: rawLines.length > 0 ? rawLines.slice(0, 5) : [...DEFAULT_BLESSING.lines],
      sender: (this.senderInput?.value ?? '').trim() || DEFAULT_BLESSING.sender,
      fireworkText: (this.fireworkInput?.value ?? '').trim() || sceneMeta.defaultFireworkText,
    };
  }

  private renderPhotos(): void {
    if (this.photoCountLabel) {
      this.photoCountLabel.textContent = `${this.photos.length} / ${MAX_PHOTOS} 张`;
    }
    if (!this.photoGrid) return;
    this.photoGrid.innerHTML = '';

    if (this.photos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'photo-empty';
      empty.textContent = '暂未上传个人照片（圣诞星云态将默认呈现内置冬日星穹艺廊卡片）';
      this.photoGrid.appendChild(empty);
      return;
    }

    for (const item of this.photos) {
      const card = document.createElement('div');
      card.className = 'photo-thumb';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = item.name;
      img.loading = 'lazy';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-del';
      del.setAttribute('aria-label', `删除 ${item.name}`);
      del.innerHTML = icon('trash', 12);
      del.addEventListener('click', () => {
        void this.removePhoto(item.id);
      });

      card.append(img, del);
      this.photoGrid.appendChild(card);
    }
  }

  private async handleFiles(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    const remaining = MAX_PHOTOS - this.photos.length;
    if (remaining <= 0) {
      this.opts.onToast(`最多可保存 ${MAX_PHOTOS} 张照片`, { error: true });
      return;
    }
    const before = this.photos.length;
    const next = await this.photoStore.addFiles(files);
    const addedCount = Math.max(0, next.length - before);
    this.photos = next;
    this.renderPhotos();
    this.opts.onPhotosChange(this.photos);
    if (addedCount > 0) {
      this.opts.onToast(`已添加 ${addedCount} 张星廊照片`);
    }
  }

  private async removePhoto(id: string): Promise<void> {
    await this.photoStore.remove(id);
    this.photos = this.photos.filter((p) => p.id !== id);
    this.renderPhotos();
    this.opts.onPhotosChange(this.photos);
    this.opts.onToast('已移除照片');
  }

  private bind(signal: AbortSignal): void {
    document.querySelectorAll<HTMLButtonElement>('#studio-tabs [data-tab]').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          const tab = btn.dataset.tab as StudioTab | undefined;
          if (tab) this.selectTab(tab);
        },
        { signal }
      );
    });

    document.getElementById('pane-blessing')?.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        this.blessing = this.readBlessingForm();
        saveBlessing(this.blessing);
        this.opts.onBlessingChange(this.blessing);
        this.opts.onToast('星穹祝福已保存');
      },
      { signal }
    );

    document.getElementById('btn-blessing-reset')?.addEventListener(
      'click',
      () => {
        const sceneMeta = SCENE_MAP[this.experience.getScene()];
        this.blessing = {
          ...DEFAULT_BLESSING,
          lines: [...DEFAULT_BLESSING.lines],
          greetingTitle: sceneMeta.defaultGreeting,
          fireworkText: sceneMeta.defaultFireworkText,
        };
        saveBlessing(this.blessing);
        this.fillBlessingForm();
        this.opts.onBlessingChange(this.blessing);
        this.opts.onToast('已恢复当前剧目默认祝福');
      },
      { signal }
    );

    document.getElementById('btn-blessing-preview')?.addEventListener(
      'click',
      () => {
        this.blessing = this.readBlessingForm();
        saveBlessing(this.blessing);
        this.opts.onBlessingChange(this.blessing);
        this.opts.onPreviewBlessing(this.blessing);
      },
      { signal }
    );

    document.getElementById('btn-photo-upload')?.addEventListener(
      'click',
      () => {
        if (this.photoInput) {
          this.photoInput.value = '';
          this.photoInput.click();
        }
      },
      { signal }
    );

    this.photoInput?.addEventListener(
      'change',
      () => {
        void this.handleFiles(this.photoInput?.files ?? null);
      },
      { signal }
    );

    document.getElementById('btn-photo-clear')?.addEventListener(
      'click',
      async () => {
        if (this.photos.length === 0) return;
        await this.photoStore.clear();
        this.photos = [];
        this.renderPhotos();
        this.opts.onPhotosChange(this.photos);
        this.opts.onToast('已清空个人照片');
      },
      { signal }
    );

    document.getElementById('btn-goto-christmas-nebula')?.addEventListener(
      'click',
      () => this.opts.onGotoChristmasNebula(),
      { signal }
    );

    document.getElementById('btn-copy-link')?.addEventListener(
      'click',
      async () => {
        const url = this.shareUrlInput?.value ?? this.shareService.buildShareUrl(this.experience.getTheme(), this.blessing);
        let ok = false;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            ok = true;
          }
        } catch {
          ok = false;
        }
        if (!ok && this.shareUrlInput) {
          this.shareUrlInput.select();
          try {
            ok = document.execCommand('copy');
          } catch {
            ok = false;
          }
        }
        this.opts.onToast(ok ? '专属分享链接已复制' : '复制失败，请手动选中链接', { error: !ok });
      },
      { signal }
    );

    document.getElementById('btn-download-poster')?.addEventListener(
      'click',
      async () => {
        const btn = document.getElementById('btn-download-poster') as HTMLButtonElement | null;
        if (btn) btn.disabled = true;
        try {
          this.opts.onShutter();
          const screenshot = this.experience.captureScreenshot();
          const theme = THEME_MAP[this.experience.getTheme()];
          const shareUrl = this.shareService.buildShareUrl(this.experience.getTheme(), this.blessing);
          const poster = await this.shareService.generateHolidayPoster({
            screenshotDataUrl: screenshot,
            blessing: this.blessing,
            themeName: theme.name,
            shareUrl,
          });
          this.shareService.downloadDataUrl(poster, `starfall-poster-${Date.now()}.png`);
          this.opts.onToast('电影海报已导出', {
            duration: 3400,
            thumbUrl: poster,
            sub: '1080 × 1920 PNG',
          });
        } catch {
          this.opts.onToast('海报生成失败，请重试', { error: true });
        } finally {
          if (btn) btn.disabled = false;
        }
      },
      { signal }
    );
  }
}
