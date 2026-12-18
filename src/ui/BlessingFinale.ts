import type { BlessingConfig } from '../types';

export interface BlessingFinaleOptions {
  eyebrow?: string;
  showAudioCta?: boolean;
  onEnterWithAudio?: () => void;
}

export class BlessingFinale {
  private readonly overlayEl: HTMLElement | null;
  private readonly eyebrowEl: HTMLElement | null;
  private readonly headingEl: HTMLElement | null;
  private readonly toEl: HTMLElement | null;
  private readonly linesEl: HTMLElement | null;
  private readonly senderEl: HTMLElement | null;
  private readonly closeBtn: HTMLButtonElement | null;
  private readonly enterAudioBtn: HTMLButtonElement | null;
  private readonly cardEl: HTMLElement | null;

  private visible = false;
  private hideTimer: number | null = null;
  private onEnterWithAudio: (() => void) | null = null;

  private readonly handleBackdropClick: (e: MouseEvent) => void;
  private readonly handleCloseClick: () => void;
  private readonly handleAudioEnterClick: () => void;

  constructor() {
    this.overlayEl = document.getElementById('blessing-finale-overlay');
    this.eyebrowEl = document.getElementById('finale-eyebrow');
    this.headingEl = document.getElementById('finale-heading');
    this.toEl = document.getElementById('finale-to');
    this.linesEl = document.getElementById('finale-lines');
    this.senderEl = document.getElementById('finale-sender');
    this.closeBtn = document.getElementById('btn-finale-close') as HTMLButtonElement | null;
    this.enterAudioBtn = document.getElementById('btn-finale-enter-audio') as HTMLButtonElement | null;
    this.cardEl = this.overlayEl?.querySelector('.finale-card') ?? null;

    this.handleBackdropClick = (e: MouseEvent) => {
      if (e.target === this.overlayEl) this.hide();
    };
    this.handleCloseClick = () => {
      this.hide();
    };
    this.handleAudioEnterClick = () => {
      const cb = this.onEnterWithAudio;
      this.hide();
      cb?.();
    };

    this.overlayEl?.addEventListener('click', this.handleBackdropClick);
    this.closeBtn?.addEventListener('click', this.handleCloseClick);
    this.enterAudioBtn?.addEventListener('click', this.handleAudioEnterClick);
  }

  public show(blessing: BlessingConfig, autoHideMs?: number, options?: BlessingFinaleOptions): void {
    if (this.overlayEl?.closest('.hud-hidden')) return;
    if (!this.overlayEl || !this.toEl || !this.linesEl || !this.senderEl) return;

    this.clearTimer();
    this.onEnterWithAudio = options?.onEnterWithAudio ?? null;

    if (this.eyebrowEl) {
      this.eyebrowEl.textContent = options?.eyebrow ?? 'STARFALL INVITATION';
    }

    if (this.headingEl) {
      const title = blessing.greetingTitle || 'Happy New Year';
      const isAscii = /^[\x20-\x7E]+$/.test(title);
      this.headingEl.textContent = title;
      this.headingEl.classList.toggle('is-cjk', !isAscii);
    }

    this.toEl.textContent = blessing.to || 'TO: 亲爱的你';
    this.linesEl.innerHTML = '';

    const cleanLines = blessing.lines.filter((line) => line.trim().length > 0);
    cleanLines.forEach((line, index) => {
      const p = document.createElement('p');
      p.className = 'finale-line';
      p.style.setProperty('--line-idx', String(index));
      p.textContent = line;
      this.linesEl?.appendChild(p);
    });

    this.senderEl.textContent = blessing.sender ? `— ${blessing.sender} —` : '';

    if (this.enterAudioBtn) {
      this.enterAudioBtn.hidden = !(options?.showAudioCta ?? false);
    }
    if (this.closeBtn) {
      this.closeBtn.textContent = options?.showAudioCta ? '静默观赏' : '继续漫游星穹';
    }

    if (this.cardEl) {
      this.overlayEl.classList.add('hidden');
      void this.cardEl.offsetWidth;
    }

    this.overlayEl.classList.remove('hidden');
    this.overlayEl.setAttribute('aria-hidden', 'false');
    this.visible = true;

    if (typeof autoHideMs === 'number' && autoHideMs > 0) {
      this.hideTimer = window.setTimeout(() => this.hide(), autoHideMs);
    }
  }

  public hide(): void {
    this.clearTimer();
    if (!this.overlayEl) return;
    this.overlayEl.classList.add('hidden');
    this.overlayEl.setAttribute('aria-hidden', 'true');
    this.visible = false;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.clearTimer();
    this.overlayEl?.removeEventListener('click', this.handleBackdropClick);
    this.closeBtn?.removeEventListener('click', this.handleCloseClick);
    this.enterAudioBtn?.removeEventListener('click', this.handleAudioEnterClick);
  }

  private clearTimer(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
