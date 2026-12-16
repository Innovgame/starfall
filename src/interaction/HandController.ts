import type { HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { GestureState, GestureType } from '../types';

export interface HandControllerCallbacks {
  onGestureState: (state: GestureState, dt: number) => void;
  onModeGesture: (mode: 'tree' | 'nebula') => void;
  onPinchAction: (active: boolean, ndcX: number, ndcY: number) => void;
  onFireworksCountdownTrigger: () => void;
  onStatus: (msg: string) => void;
  onActiveChange: (active: boolean) => void;
}

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const GESTURE_LABELS: Record<GestureType, string> = {
  none: '等待检测',
  fist: '✊ 聚拢成树',
  open: '🖐 散作星云',
  pinch: '🤏 捏合抓照',
  'countdown-3': '3 · 烟花倒数',
  'countdown-2': '2 · 准备绽放',
  'countdown-1': '1 · 星穹烟花!',
};

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export class HandController {
  private readonly callbacks: HandControllerCallbacks;

  private landmarker: HandLandmarker | null = null;
  private landmarkerPromise: Promise<HandLandmarker> | null = null;
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private active = false;
  private starting = false;
  private disposed = false;

  private lastVideoTime = -1;
  private lastFrameTs = 0;

  // Smoothed hand tracking state
  private hasPrevCenter = false;
  private smoothX = 0.5;
  private smoothY = 0.5;
  private smoothScale = 1.0;
  private reticleX = 0.5;
  private reticleY = 0.5;
  private pinching = false;

  // Debounce / stability tracking for mode switches
  private pendingMode: 'tree' | 'nebula' | null = null;
  private pendingModeSince = 0;
  private lastModeTriggerAt = 0;

  // 3 -> 2 -> 1 countdown state machine
  private countdownStage: 0 | 3 | 2 = 0;
  private countdownStartedAt = 0;
  private lastFireworksTriggerAt = 0;

  // DOM references (lazily resolved so constructor order never breaks)
  private panelEl: HTMLElement | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private overlayEl: HTMLCanvasElement | null = null;
  private labelEl: HTMLElement | null = null;
  private reticleEl: HTMLElement | null = null;
  private chips: NodeListOf<HTMLElement> | null = null;

  constructor(callbacks: HandControllerCallbacks) {
    this.callbacks = callbacks;
    this.resolveDom();
  }

  private resolveDom(): void {
    this.panelEl = document.getElementById('cam-panel');
    this.videoEl = document.getElementById('cam-video') as HTMLVideoElement | null;
    this.overlayEl = document.getElementById('cam-overlay') as HTMLCanvasElement | null;
    this.labelEl = document.getElementById('cam-gesture-label');
    this.reticleEl = document.getElementById('gesture-reticle');
    this.chips = document.querySelectorAll<HTMLElement>('#cam-panel .cam-chip');
  }

  public isActive(): boolean {
    return this.active;
  }

  public async toggle(): Promise<boolean> {
    if (this.active) {
      this.stop();
      return false;
    }
    return this.start();
  }

  public async start(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.active) return true;
    if (this.starting) return false;

    this.resolveDom();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.callbacks.onStatus('当前浏览器不支持摄像头访问（需 HTTPS 或 localhost）');
      return false;
    }

    this.starting = true;
    this.callbacks.onStatus('正在唤醒摄像头与手势识别引擎…');

    try {
      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        }),
        this.loadLandmarker(),
      ]);

      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        this.starting = false;
        return false;
      }

      this.stream = stream;
      this.landmarker = landmarker;

      if (this.videoEl) {
        this.videoEl.srcObject = stream;
        await this.videoEl.play().catch(() => {});
      }

      this.active = true;
      this.starting = false;
      this.lastVideoTime = -1;
      this.lastFrameTs = performance.now();
      this.resetTrackingState();

      this.panelEl?.classList.remove('hidden');
      this.updateGestureBadge('none');
      this.callbacks.onActiveChange(true);
      this.callbacks.onStatus('手势感应已开启 · 握拳聚树 / 张掌星云 / 捏合抓照 / 3-2-1 烟花');

      this.loop(performance.now());
      return true;
    } catch (err) {
      this.starting = false;
      this.cleanupStream();

      const error = err as DOMException | Error;
      if (error && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError')) {
        this.callbacks.onStatus('摄像头权限被拒绝，请在浏览器地址栏允许访问后重试');
      } else if (error && error.name === 'NotFoundError') {
        this.callbacks.onStatus('未检测到可用摄像头设备');
      } else {
        this.callbacks.onStatus('手势模型加载失败，请检查网络连接后重试');
      }
      this.callbacks.onActiveChange(false);
      return false;
    }
  }

  public stop(): void {
    const wasActive = this.active;
    this.active = false;
    this.starting = false;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.pinching) {
      this.pinching = false;
      this.callbacks.onPinchAction(false, 0, 0);
    }

    this.cleanupStream();
    this.clearOverlay();
    this.hideReticle();
    this.panelEl?.classList.add('hidden');
    this.resetTrackingState();

    this.callbacks.onGestureState(
      {
        active: false,
        gesture: 'none',
        pointerX: 0.5,
        pointerY: 0.5,
        deltaX: 0,
        deltaY: 0,
        scale: 1,
        pinching: false,
      },
      0.016
    );

    if (wasActive) {
      this.callbacks.onActiveChange(false);
      this.callbacks.onStatus('手势感应已关闭');
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stop();
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore close errors
      }
      this.landmarker = null;
    }
    this.landmarkerPromise = null;
  }

  private async loadLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    if (this.landmarkerPromise) return this.landmarkerPromise;

    this.landmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_CDN);
      try {
        return await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
      } catch {
        // Fallback to CPU delegate if WebGL GPU delegate is unavailable
        return await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.5,
        });
      }
    })();

    try {
      const instance = await this.landmarkerPromise;
      return instance;
    } catch (err) {
      this.landmarkerPromise = null;
      throw err;
    }
  }

  private cleanupStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }

  private resetTrackingState(): void {
    this.hasPrevCenter = false;
    this.smoothX = 0.5;
    this.smoothY = 0.5;
    this.smoothScale = 1.0;
    this.reticleX = 0.5;
    this.reticleY = 0.5;
    this.pendingMode = null;
    this.pendingModeSince = 0;
    this.countdownStage = 0;
    this.countdownStartedAt = 0;
  }

  private loop = (now: number): void => {
    if (!this.active || this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastFrameTs) / 1000));
    this.lastFrameTs = now;

    if (
      !this.videoEl ||
      !this.landmarker ||
      this.videoEl.readyState < 2 ||
      this.videoEl.videoWidth === 0
    ) {
      return;
    }

    if (this.videoEl.currentTime === this.lastVideoTime) {
      return;
    }
    this.lastVideoTime = this.videoEl.currentTime;

    let landmarks: NormalizedLandmark[] | null = null;
    try {
      const result = this.landmarker.detectForVideo(this.videoEl, now);
      if (result.landmarks && result.landmarks.length > 0) {
        landmarks = result.landmarks[0];
      }
    } catch {
      return;
    }

    if (!landmarks || landmarks.length < 21) {
      this.handleNoHand(dt, now);
      return;
    }

    this.drawSkeleton(landmarks);
    this.processLandmarks(landmarks, dt, now);
  };

  private handleNoHand(dt: number, now: number): void {
    this.clearOverlay();
    this.hasPrevCenter = false;
    this.pendingMode = null;

    if (this.countdownStage !== 0 && now - this.countdownStartedAt > 3500) {
      this.countdownStage = 0;
    }

    if (this.pinching) {
      this.pinching = false;
      this.callbacks.onPinchAction(false, 0, 0);
    }

    this.hideReticle();
    this.updateGestureBadge('none');

    this.callbacks.onGestureState(
      {
        active: false,
        gesture: 'none',
        pointerX: this.reticleX,
        pointerY: this.reticleY,
        deltaX: 0,
        deltaY: 0,
        scale: this.smoothScale,
        pinching: false,
      },
      dt
    );
  }

  private processLandmarks(lm: NormalizedLandmark[], dt: number, now: number): void {
    const wrist = lm[0];
    const indexMcp = lm[5];
    const middleMcp = lm[9];
    const ringMcp = lm[13];
    const pinkyMcp = lm[17];

    const palmScale = Math.max(0.06, dist2D(wrist, middleMcp));

    // Mirrored palm center for natural selfie-space interaction
    const rawCenterX =
      1 - (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5;
    const rawCenterY =
      (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5;

    const ema = 1 - Math.exp(-dt * 12);
    let deltaX = 0;
    let deltaY = 0;
    if (this.hasPrevCenter) {
      const nextX = this.smoothX + (rawCenterX - this.smoothX) * ema;
      const nextY = this.smoothY + (rawCenterY - this.smoothY) * ema;
      deltaX = nextX - this.smoothX;
      deltaY = nextY - this.smoothY;
      this.smoothX = nextX;
      this.smoothY = nextY;
    } else {
      this.smoothX = rawCenterX;
      this.smoothY = rawCenterY;
      this.hasPrevCenter = true;
    }

    const normalizedScale = Math.min(2.2, Math.max(0.45, palmScale / 0.17));
    this.smoothScale += (normalizedScale - this.smoothScale) * ema;

    // Finger extension checks using wrist distance (rotation-invariant)
    const isExtended = (tipIdx: number, pipIdx: number): boolean =>
      dist2D(lm[tipIdx], wrist) > dist2D(lm[pipIdx], wrist) * 1.12;
    const isCurled = (tipIdx: number, pipIdx: number): boolean =>
      dist2D(lm[tipIdx], wrist) < dist2D(lm[pipIdx], wrist) * 1.04;

    const indexExt = isExtended(8, 6);
    const middleExt = isExtended(12, 10);
    const ringExt = isExtended(16, 14);
    const pinkyExt = isExtended(20, 18);

    const indexCurl = isCurled(8, 6);
    const middleCurl = isCurled(12, 10);
    const ringCurl = isCurled(16, 14);
    const pinkyCurl = isCurled(20, 18);

    // Pinch detection with hysteresis
    const pinchRatio = dist2D(lm[4], lm[8]) / palmScale;
    const pinchActive = this.pinching ? pinchRatio < 0.44 : pinchRatio < 0.34;

    // Fingertip midpoint for reticle & raycast NDC
    const rawPointerX = 1 - (lm[4].x + lm[8].x) * 0.5;
    const rawPointerY = (lm[4].y + lm[8].y) * 0.5;
    const reticleEma = 1 - Math.exp(-dt * 18);
    this.reticleX += (rawPointerX - this.reticleX) * reticleEma;
    this.reticleY += (rawPointerY - this.reticleY) * reticleEma;

    const ndcX = this.reticleX * 2 - 1;
    const ndcY = -(this.reticleY * 2 - 1);

    if (pinchActive !== this.pinching) {
      this.pinching = pinchActive;
      this.callbacks.onPinchAction(this.pinching, ndcX, ndcY);
    }

    this.updateReticle(this.reticleX, this.reticleY, this.pinching);

    // Classify primary gesture
    let gesture: GestureType = 'none';

    // Expire stale countdown window (> 3.5s)
    if (this.countdownStage !== 0 && now - this.countdownStartedAt > 3500) {
      this.countdownStage = 0;
    }

    const isCount3 = indexExt && middleExt && ringExt && pinkyCurl;
    const isCount2 = indexExt && middleExt && ringCurl && pinkyCurl;
    const isCount1 = indexExt && middleCurl && ringCurl && pinkyCurl;
    const isFist = indexCurl && middleCurl && ringCurl && pinkyCurl && !this.pinching;
    const isOpenPalm =
      indexExt &&
      middleExt &&
      ringExt &&
      pinkyExt &&
      dist2D(lm[4], pinkyMcp) > palmScale * 0.85 &&
      !this.pinching;

    if (this.pinching) {
      gesture = 'pinch';
      this.pendingMode = null;
    } else if (isCount3) {
      gesture = 'countdown-3';
      if (this.countdownStage !== 3) {
        this.countdownStage = 3;
        this.countdownStartedAt = now;
      }
      this.pendingMode = null;
    } else if (isCount2 && this.countdownStage === 3 && now - this.countdownStartedAt <= 3500) {
      gesture = 'countdown-2';
      this.countdownStage = 2;
      this.pendingMode = null;
    } else if (isCount1 && this.countdownStage === 2 && now - this.countdownStartedAt <= 3500) {
      gesture = 'countdown-1';
      this.countdownStage = 0;
      this.pendingMode = null;
      if (now - this.lastFireworksTriggerAt > 4000) {
        this.lastFireworksTriggerAt = now;
        this.callbacks.onFireworksCountdownTrigger();
      }
    } else if (isFist) {
      gesture = 'fist';
      this.handleModeDebounce('tree', now);
    } else if (isOpenPalm) {
      gesture = 'open';
      this.handleModeDebounce('nebula', now);
    } else {
      this.pendingMode = null;
    }

    this.updateGestureBadge(gesture);

    this.callbacks.onGestureState(
      {
        active: true,
        gesture,
        pointerX: this.reticleX,
        pointerY: this.reticleY,
        deltaX,
        deltaY,
        scale: this.smoothScale,
        pinching: this.pinching,
      },
      dt
    );
  }

  private handleModeDebounce(targetMode: 'tree' | 'nebula', now: number): void {
    if (this.pendingMode !== targetMode) {
      this.pendingMode = targetMode;
      this.pendingModeSince = now;
      return;
    }

    const holdMs = now - this.pendingModeSince;
    const sinceLast = now - this.lastModeTriggerAt;
    if (holdMs >= 360 && sinceLast >= 950) {
      this.lastModeTriggerAt = now;
      this.pendingModeSince = now + 999999; // Require release/change before re-triggering
      this.callbacks.onModeGesture(targetMode);
    }
  }

  private drawSkeleton(lm: NormalizedLandmark[]): void {
    if (!this.overlayEl || !this.videoEl) return;

    const w = this.videoEl.videoWidth || 320;
    const h = this.videoEl.videoHeight || 240;
    if (this.overlayEl.width !== w || this.overlayEl.height !== h) {
      this.overlayEl.width = w;
      this.overlayEl.height = h;
    }

    const ctx = this.overlayEl.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);

    // Champagne-gold bone lines
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, w * 0.0045);
    ctx.strokeStyle = 'rgba(246, 214, 150, 0.72)';
    ctx.shadowColor = 'rgba(246, 206, 130, 0.55)';
    ctx.shadowBlur = 8;

    ctx.beginPath();
    for (const [start, end] of HAND_CONNECTIONS) {
      const a = lm[start];
      const b = lm[end];
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
    }
    ctx.stroke();

    // Glowing joint & fingertip pearls
    const fingertips = new Set([4, 8, 12, 16, 20]);
    for (let i = 0; i < lm.length; i++) {
      const pt = lm[i];
      const isTip = fingertips.has(i);
      const radius = isTip ? Math.max(4, w * 0.009) : Math.max(2.6, w * 0.0058);

      ctx.beginPath();
      ctx.arc(pt.x * w, pt.y * h, radius, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? '#fff7e0' : '#e8c483';
      ctx.fill();
    }
    ctx.restore();
  }

  private clearOverlay(): void {
    if (!this.overlayEl) return;
    const ctx = this.overlayEl.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, this.overlayEl.width, this.overlayEl.height);
    }
  }

  private updateReticle(normX: number, normY: number, pinching: boolean): void {
    if (!this.reticleEl) return;
    const px = normX * window.innerWidth;
    const py = normY * window.innerHeight;
    this.reticleEl.classList.remove('hidden');
    this.reticleEl.classList.toggle('pinching', pinching);
    this.reticleEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
  }

  private hideReticle(): void {
    if (!this.reticleEl) return;
    this.reticleEl.classList.add('hidden');
    this.reticleEl.classList.remove('pinching');
  }

  private updateGestureBadge(gesture: GestureType): void {
    if (this.labelEl) {
      this.labelEl.textContent = GESTURE_LABELS[gesture];
    }
    if (this.chips) {
      const chipKey = gesture.startsWith('countdown') ? 'countdown' : gesture;
      this.chips.forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.gesture === chipKey);
      });
    }
  }
}
