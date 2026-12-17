import QRCode from 'qrcode';
import {
  COMMUNITY_CONFIG,
  loadCustomQrs,
  saveCustomQrs,
  type CustomQrStore,
} from '../config/community';

type QrSlot = 'group' | 'wechat' | 'alipay';

interface SlotDom {
  img: HTMLImageElement | null;
  canvas: HTMLCanvasElement | null;
  resetBtn: HTMLButtonElement | null;
  staticPath: string;
  fallbackUrl: string;
  size: number;
}

export class CommunityView {
  private customQrs: CustomQrStore = loadCustomQrs();
  private pendingSlot: QrSlot | null = null;
  private readonly fileInput: HTMLInputElement | null;
  private readonly slots: Record<QrSlot, SlotDom>;
  private readonly onToast: (msg: string) => void;
  private readonly onTabSync: () => void;
  private rendered = false;

  constructor(options: {
    signal: AbortSignal;
    onToast: (msg: string) => void;
    onTabSync: () => void;
  }) {
    this.onToast = options.onToast;
    this.onTabSync = options.onTabSync;
    this.fileInput = document.getElementById('community-qr-input') as HTMLInputElement | null;

    this.slots = {
      group: {
        img: document.getElementById('img-qr-group') as HTMLImageElement | null,
        canvas: document.getElementById('canvas-qr-group') as HTMLCanvasElement | null,
        resetBtn: document.getElementById('btn-reset-qr-group') as HTMLButtonElement | null,
        staticPath: COMMUNITY_CONFIG.groupQrImage,
        fallbackUrl: COMMUNITY_CONFIG.groupFallbackUrl,
        size: 132,
      },
      wechat: {
        img: document.getElementById('img-qr-wechat') as HTMLImageElement | null,
        canvas: document.getElementById('canvas-qr-wechat') as HTMLCanvasElement | null,
        resetBtn: document.getElementById('btn-reset-qr-wechat') as HTMLButtonElement | null,
        staticPath: COMMUNITY_CONFIG.wechatTipImage,
        fallbackUrl: COMMUNITY_CONFIG.wechatFallbackUrl,
        size: 108,
      },
      alipay: {
        img: document.getElementById('img-qr-alipay') as HTMLImageElement | null,
        canvas: document.getElementById('canvas-qr-alipay') as HTMLCanvasElement | null,
        resetBtn: document.getElementById('btn-reset-qr-alipay') as HTMLButtonElement | null,
        staticPath: COMMUNITY_CONFIG.alipayTipImage,
        fallbackUrl: COMMUNITY_CONFIG.alipayFallbackUrl,
        size: 108,
      },
    };

    const desc = document.getElementById('community-group-desc');
    if (desc) desc.textContent = COMMUNITY_CONFIG.groupNotice;

    const repoLink = document.getElementById('link-community-repo') as HTMLAnchorElement | null;
    if (repoLink) repoLink.href = COMMUNITY_CONFIG.repoUrl;

    this.bind(options.signal);
  }

  public ensureRendered(): void {
    if (this.rendered) return;
    this.rendered = true;
    void this.renderSlot('group');
    void this.renderSlot('wechat');
    void this.renderSlot('alipay');
  }

  public selectTab(tab: 'group' | 'tip'): void {
    const groupPane = document.getElementById('cpane-group');
    const tipPane = document.getElementById('cpane-tip');
    if (groupPane) groupPane.hidden = tab !== 'group';
    if (tipPane) tipPane.hidden = tab !== 'tip';

    document.querySelectorAll<HTMLButtonElement>('#community-tabs [data-ctab]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.ctab === tab));
    });
    this.onTabSync();
  }

  private bind(signal: AbortSignal): void {
    document.querySelectorAll<HTMLButtonElement>('#community-tabs [data-ctab]').forEach((btn) => {
      btn.addEventListener(
        'click',
        () => {
          this.selectTab(btn.dataset.ctab === 'tip' ? 'tip' : 'group');
        },
        { signal }
      );
    });

    const bindUpload = (id: string, slot: QrSlot) => {
      document.getElementById(id)?.addEventListener(
        'click',
        () => {
          this.pendingSlot = slot;
          if (this.fileInput) {
            this.fileInput.value = '';
            this.fileInput.click();
          }
        },
        { signal }
      );
    };

    const bindReset = (id: string, slot: QrSlot) => {
      document.getElementById(id)?.addEventListener(
        'click',
        () => {
          delete this.customQrs[slot];
          saveCustomQrs(this.customQrs);
          void this.renderSlot(slot);
          this.onToast('已恢复默认二维码');
        },
        { signal }
      );
    };

    bindUpload('btn-upload-qr-group', 'group');
    bindUpload('btn-upload-qr-wechat', 'wechat');
    bindUpload('btn-upload-qr-alipay', 'alipay');
    bindReset('btn-reset-qr-group', 'group');
    bindReset('btn-reset-qr-wechat', 'wechat');
    bindReset('btn-reset-qr-alipay', 'alipay');

    this.fileInput?.addEventListener(
      'change',
      () => {
        const file = this.fileInput?.files?.[0];
        const slot = this.pendingSlot;
        if (!file || !slot) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            this.customQrs[slot] = reader.result;
            saveCustomQrs(this.customQrs);
            void this.renderSlot(slot);
            this.onToast('已更新本地二维码');
          }
        };
        reader.readAsDataURL(file);
      },
      { signal }
    );
  }

  private async renderSlot(slot: QrSlot): Promise<void> {
    const dom = this.slots[slot];
    const custom = this.customQrs[slot];
    if (dom.resetBtn) dom.resetBtn.hidden = !custom;

    if (custom && dom.img) {
      dom.img.src = custom;
      dom.img.hidden = false;
      if (dom.canvas) dom.canvas.hidden = true;
      return;
    }

    const staticOk = await this.probeImage(dom.staticPath);
    if (staticOk && dom.img) {
      dom.img.src = dom.staticPath;
      dom.img.hidden = false;
      if (dom.canvas) dom.canvas.hidden = true;
      return;
    }

    if (dom.img) dom.img.hidden = true;
    if (dom.canvas) {
      dom.canvas.hidden = false;
      try {
        await QRCode.toCanvas(dom.canvas, dom.fallbackUrl, {
          width: dom.size,
          margin: 1,
          color: { dark: '#f6d594', light: '#090a0d' },
        });
      } catch {
        // Ignore fallback QR generation error
      }
    }
  }

  private probeImage(src: string): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => resolve(false);
      img.src = src;
    });
  }
}
