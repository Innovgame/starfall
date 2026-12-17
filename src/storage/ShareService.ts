import QRCode from 'qrcode';
import type { BlessingConfig, ThemeId } from '../types';

function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load poster image source'));
    img.src = src;
  });
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fillStyle: string
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  let current = '';

  for (const char of Array.from(text)) {
    const candidate = current + char;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      result.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }
  if (current) result.push(current);
  return result;
}

export class ShareService {
  public buildShareUrl(theme: ThemeId, blessing: BlessingConfig): string {
    const compactPayload = {
      t: theme,
      g: blessing.greetingTitle,
      o: blessing.to,
      l: blessing.lines,
      s: blessing.sender,
      f: blessing.fireworkText,
    };
    const encoded = encodeUtf8ToBase64Url(JSON.stringify(compactPayload));
    const baseUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
    return `${baseUrl}#share=${encoded}`;
  }

  public async renderQrCode(canvas: HTMLCanvasElement, url: string): Promise<void> {
    await QRCode.toCanvas(canvas, url, {
      width: 200,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#f5d89e',
        light: '#080a12',
      },
    });
  }

  public async generateHolidayPoster(params: {
    screenshotDataUrl: string;
    blessing: BlessingConfig;
    themeName: string;
    shareUrl: string;
  }): Promise<string> {
    const W = 1080;
    const H = 1920;

    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Proceed with loaded/fallback fonts
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize Canvas 2D for poster generation');
    }

    // 1. Deep Obsidian Base & Atmospheric Champagne Halo
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#05060c');
    bgGrad.addColorStop(0.55, '#090b15');
    bgGrad.addColorStop(1, '#04050a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const haloGrad = ctx.createRadialGradient(W * 0.5, H * 0.34, 60, W * 0.5, H * 0.38, 760);
    haloGrad.addColorStop(0, 'rgba(246, 212, 146, 0.14)');
    haloGrad.addColorStop(0.5, 'rgba(218, 174, 102, 0.04)');
    haloGrad.addColorStop(1, 'rgba(5, 6, 12, 0)');
    ctx.fillStyle = haloGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Cinema 3D Scene Window (upper-mid hero viewport)
    const sceneX = 64;
    const sceneY = 148;
    const sceneW = W - 128;
    const sceneH = 1040;

    try {
      const screenshot = await loadImage(params.screenshotDataUrl);
      ctx.save();
      this.roundRectPath(ctx, sceneX, sceneY, sceneW, sceneH, 24);
      ctx.clip();

      const srcRatio = screenshot.width / Math.max(1, screenshot.height);
      const dstRatio = sceneW / sceneH;
      let drawW = sceneW;
      let drawH = sceneH;
      let offsetX = sceneX;
      let offsetY = sceneY;

      if (srcRatio > dstRatio) {
        drawH = sceneH;
        drawW = drawH * srcRatio;
        offsetX = sceneX - (drawW - sceneW) * 0.5;
      } else {
        drawW = sceneW;
        drawH = drawW / srcRatio;
        offsetY = sceneY - (drawH - sceneH) * 0.5;
      }

      ctx.drawImage(screenshot, offsetX, offsetY, drawW, drawH);

      // Soft cinema vignette fading cleanly into lower obsidian typography stage
      const topVig = ctx.createLinearGradient(0, sceneY, 0, sceneY + 180);
      topVig.addColorStop(0, 'rgba(5, 6, 12, 0.45)');
      topVig.addColorStop(1, 'rgba(5, 6, 12, 0)');
      ctx.fillStyle = topVig;
      ctx.fillRect(sceneX, sceneY, sceneW, 180);

      const bottomVig = ctx.createLinearGradient(0, sceneY + sceneH - 340, 0, sceneY + sceneH);
      bottomVig.addColorStop(0, 'rgba(6, 7, 13, 0)');
      bottomVig.addColorStop(0.65, 'rgba(6, 7, 13, 0.72)');
      bottomVig.addColorStop(1, 'rgba(6, 7, 13, 0.98)');
      ctx.fillStyle = bottomVig;
      ctx.fillRect(sceneX, sceneY + sceneH - 340, sceneW, 340);

      ctx.restore();

      // Subtle hairline frame around 3D scene window
      ctx.save();
      this.roundRectPath(ctx, sceneX, sceneY, sceneW, sceneH, 24);
      ctx.strokeStyle = 'rgba(255, 218, 152, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } catch {
      // Fallback atmospheric backdrop if screenshot fails
    }

    // 3. Outer Double Filigree Champagne-Gold Border & Corner Stars
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 218, 152, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(30, 30, W - 60, H - 60);

    ctx.strokeStyle = 'rgba(255, 218, 152, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(42, 42, W - 84, H - 84);

    drawFourPointStar(ctx, 42, 42, 11, 3.2, '#f6ddb0');
    drawFourPointStar(ctx, W - 42, 42, 11, 3.2, '#f6ddb0');
    drawFourPointStar(ctx, 42, H - 42, 11, 3.2, '#f6ddb0');
    drawFourPointStar(ctx, W - 42, H - 42, 11, 3.2, '#f6ddb0');
    ctx.restore();

    // 4. Top Editorial Header
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(246, 221, 176, 0.82)';
    ctx.font = '600 18px "Cinzel", Georgia, serif';
    ctx.fillText('STARFALL  ·  CINEMA PARTICLE THEATER', W * 0.5, 92);

    ctx.fillStyle = 'rgba(232, 196, 131, 0.62)';
    ctx.font = '300 20px "Noto Serif SC", Georgia, serif';
    ctx.fillText(`光影主题：${params.themeName}`, W * 0.5, 124);
    ctx.restore();

    // 5. Calligraphic Hero Title (overlapping bottom edge of scene window)
    ctx.save();
    ctx.textAlign = 'center';
    const titleGrad = ctx.createLinearGradient(W * 0.2, 1140, W * 0.8, 1240);
    titleGrad.addColorStop(0, '#fff7e5');
    titleGrad.addColorStop(0.45, '#f6d696');
    titleGrad.addColorStop(1, '#fff3d6');
    ctx.fillStyle = titleGrad;
    ctx.shadowColor = 'rgba(246, 206, 130, 0.35)';
    ctx.shadowBlur = 24;

    const rawTitle = params.blessing.greetingTitle || 'Merry Christmas';
    const isAscii = /^[\x20-\x7E]+$/.test(rawTitle);
    ctx.font = isAscii
      ? '400 104px "Great Vibes", "Cinzel", Georgia, serif'
      : '500 66px "Noto Serif SC", Georgia, serif';
    ctx.fillText(rawTitle, W * 0.5, 1218, W - 160);
    ctx.restore();

    // 6. Winter Blessing Letter Block
    ctx.save();
    ctx.textAlign = 'center';

    // Recipient
    ctx.fillStyle = 'rgba(232, 196, 131, 0.88)';
    ctx.font = '500 24px "Cinzel", "Noto Serif SC", Georgia, serif';
    ctx.fillText(params.blessing.to || 'TO: 亲爱的你', W * 0.5, 1296);

    // Blessing Lines
    ctx.fillStyle = 'rgba(255, 248, 236, 0.94)';
    ctx.font = '300 32px "Noto Serif SC", Georgia, serif';
    const renderedLines: string[] = [];
    for (const line of params.blessing.lines) {
      renderedLines.push(...wrapTextLines(ctx, line, W - 210));
    }

    const visibleLines = renderedLines.slice(0, 5);
    const lineHeight = 52;
    let cursorY = 1364;
    for (const line of visibleLines) {
      ctx.fillText(line, W * 0.5, cursorY);
      cursorY += lineHeight;
    }

    // Gold hairline divider & signature
    const dividerY = Math.max(1548, cursorY + 14);
    const divGrad = ctx.createLinearGradient(W * 0.5 - 120, dividerY, W * 0.5 + 120, dividerY);
    divGrad.addColorStop(0, 'rgba(255, 218, 152, 0)');
    divGrad.addColorStop(0.5, 'rgba(255, 218, 152, 0.65)');
    divGrad.addColorStop(1, 'rgba(255, 218, 152, 0)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(W * 0.5 - 120, dividerY);
    ctx.lineTo(W * 0.5 + 120, dividerY);
    ctx.stroke();

    ctx.fillStyle = '#f6ddb0';
    ctx.font = '400 26px "Noto Serif SC", Georgia, serif';
    ctx.fillText(`—  ${params.blessing.sender || '星穹之约'}  —`, W * 0.5, dividerY + 46);
    ctx.restore();

    // 7. Footer Pedestal with Scannable QR Code
    const footerTop = 1666;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 218, 152, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(84, footerTop);
    ctx.lineTo(W - 84, footerTop);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff5e0';
    ctx.font = '500 27px "Noto Serif SC", Georgia, serif';
    ctx.fillText('扫码点亮你的专属星落剧场', 92, footerTop + 76);

    ctx.fillStyle = 'rgba(232, 196, 131, 0.72)';
    ctx.font = '400 17px "Cinzel", Georgia, serif';
    ctx.fillText('SCAN QR TO EXPERIENCE IN INTERACTIVE 3D', 92, footerTop + 114);

    ctx.fillStyle = 'rgba(220, 212, 198, 0.5)';
    ctx.font = '400 18px "Inter", "Noto Serif SC", sans-serif';
    ctx.fillText('Starfall · 星落剧场 WebGPU / WebGL2 粒子剧场', 92, footerTop + 154);

    // Render QR onto offscreen canvas
    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, params.shareUrl, {
      width: 172,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#f6ddb0',
        light: '#080a12',
      },
    });

    const qrBoxSize = 186;
    const qrX = W - 92 - qrBoxSize;
    const qrY = footerTop + 18;
    this.roundRectPath(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 16);
    ctx.fillStyle = '#080a12';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 218, 152, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.drawImage(qrCanvas, qrX + 7, qrY + 7, 172, 172);
    ctx.restore();

    // 8. Subtle Cinema Film Grain Overlay
    this.applySubtleFilmGrain(ctx, W, H);

    return canvas.toDataURL('image/png');
  }

  public downloadDataUrl(dataUrl: string, filename: string): void {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  private roundRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  private applySubtleFilmGrain(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
  ): void {
    const tile = document.createElement('canvas');
    tile.width = 128;
    tile.height = 128;
    const tctx = tile.getContext('2d');
    if (!tctx) return;

    const imgData = tctx.createImageData(128, 128);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.random() > 0.5 ? 255 : 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 7;
    }
    tctx.putImageData(imgData, 0, 0);

    const pattern = ctx.createPattern(tile, 'repeat');
    if (!pattern) return;
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
