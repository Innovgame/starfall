import type { BlessingConfig } from '../types';

export class BlessingFinale {
  private overlayEl: HTMLElement | null;
  private toEl: HTMLElement | null;
  private linesEl: HTMLElement | null;
  private senderEl: HTMLElement | null;
  private closeBtn: HTMLButtonElement | null;
  private cardEl: HTMLElement | null;

  private visible = false;
  private hideTimer: number | null = null;
  private readonly handleOverlayClick: () => void;

  constructor() {
    this.overlayEl = document.getElementById('blessing-finale-overlay');
    this.toEl = document.getElementById('finale-to');
    this.linesEl = document.getElementById('finale-lines');
    this.senderEl = document.getElementById('finale-sender');
    this.closeBtn = document.getElementById('btn-finale-close') as HTMLButtonElement | null;
    this.cardEl = this.overlayEl?.querySelector('.finale-card') ?? null;

    this.handleOverlayClick = () => {
      this.hide();
    };

    this.overlayEl?.addEventListener('click', this.handleOverlayClick);
    this.closeBtn?.addEventListener('click', this.handleOverlayClick);
  }

  public show(blessing: BlessingConfig, autoHideMs?: number): void {
    if (!this.overlayEl || !this.toEl || !this.linesEl || !this.senderEl) return;

    this.clearTimer();

    // Populate content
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

    const senderDelaySec = 0.55 + cleanLines.length * 0.36;
    if (this.cardEl) {
      this.cardEl.style.setProperty('--sender-delay', `${senderDelaySec.toFixed(2)}s`);
      this.cardEl.style.setProperty('--dismiss-delay', `${(senderDelaySec + 0.38).toFixed(2)}s`);
    }

    this.senderEl.textContent = blessing.sender ? `— ${blessing.sender} —` : '';

    // Restart CSS entrance animations cleanly on repeated previews
    if (this.cardEl) {
      this.overlayEl.classList.add('hidden');
      void this.cardEl.offsetWidth;
    }

    this.overlayEl.classList.remove('hidden');
    this.overlayEl.setAttribute('aria-hidden', 'false');
    this.visible = true;

    if (typeof autoHideMs === 'number' && autoHideMs > 0) {
      this.hideTimer = window.setTimeout(() => {
        this.hide();
      }, autoHideMs);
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
    this.overlayEl?.removeEventListener('click', this.handleOverlayClick);
    this.closeBtn?.removeEventListener('click', this.handleOverlayClick);
  }

  private clearTimer(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
