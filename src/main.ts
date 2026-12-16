import './style.css';

import { SoundEngine } from './audio/SoundEngine';
import { THEME_MAP } from './config/themes';
import type { ExperienceAPI } from './contracts';
import { HandController } from './interaction/HandController';
import {
  createCinemaExperience,
  type RendererBootstrapResult,
} from './scene/RendererBackend';
import {
  loadBlessing,
  PhotoStore,
  readSharedConfigFromHash,
} from './storage/PhotoStore';
import { ShareService } from './storage/ShareService';
import type { BlessingConfig, PhotoItem, ThemeId } from './types';
import { BlessingFinale } from './ui/BlessingFinale';
import { Controls } from './ui/Controls';

function showWebGLError(message?: string): void {
  const overlay = document.getElementById('webgl-error');
  const text = document.getElementById('webgl-error-text');
  if (text && message) {
    text.textContent = message;
  }
  overlay?.classList.remove('hidden');
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  if (!canvas) {
    showWebGLError('未找到 3D 渲染画布，请刷新页面重试。');
    return;
  }

  // Resolve persisted blessing & optional URL-shared theme/blessing override
  let currentBlessing: BlessingConfig = loadBlessing();
  let initialTheme: ThemeId = 'rose-gold';

  const shared = readSharedConfigFromHash();
  if (shared) {
    if (shared.theme && THEME_MAP[shared.theme]) {
      initialTheme = shared.theme;
    }
    if (shared.blessing) {
      currentBlessing = {
        ...currentBlessing,
        ...shared.blessing,
        lines:
          shared.blessing.lines && shared.blessing.lines.length > 0
            ? shared.blessing.lines
            : currentBlessing.lines,
      };
    }
  }

  const sound = new SoundEngine();
  const photoStore = new PhotoStore();
  const shareService = new ShareService();
  const blessingFinale = new BlessingFinale();

  let controls: Controls | null = null;
  let boot: RendererBootstrapResult;
  let experience: ExperienceAPI;

  try {
    boot = await createCinemaExperience(canvas, sound, {
      initialTheme,
      callbacks: {
        onStatus: (msg) => controls?.showToast(msg),
        onIntroComplete: () => {
          document.body.classList.remove('intro-pending');
          blessingFinale.show(currentBlessing, 9500);
        },
        onModeChange: (mode) => {
          blessingFinale.hide();
          controls?.syncMode(mode);
        },
        onDisplayLayoutChange: (mode, effective) => {
          controls?.syncDisplayLayout(mode, effective);
        },
        onFireworksStateChange: (active) => {
          if (active) blessingFinale.hide();
          controls?.syncFireworks(active);
          if (!active) {
            controls?.showToast('✨ 烟花秀落幕，星河依旧璀璨');
          }
        },
        onFocusedPhotoChange: (photo) => {
          if (photo) {
            controls?.showToast(`正在观赏：${photo.name}`, 2200);
          }
        },
        onPhotoCountChange: (count) => {
          controls?.syncPhotoCount(count);
        },
      },
    });
    experience = boot.experience;
  } catch (err) {
    console.error('[CelestialNoel] Graphics init failed:', err);
    showWebGLError('请使用支持 WebGPU 或 WebGL2 的最新版 Chrome、Edge、Safari 或 Firefox，并开启硬件加速。');
    return;
  }

  // Load persisted photos from IndexedDB
  let initialPhotos: PhotoItem[] = [];
  try {
    initialPhotos = await photoStore.loadAll();
    experience.setPhotos(initialPhotos);
  } catch (err) {
    console.warn('[CelestialNoel] Failed to load saved photos:', err);
  }

  // Hand gesture tracking controller (lazy-loaded on click)
  const handController = new HandController({
    onGestureState: (state, dt) => {
      experience.applyGestureState(state, dt);
    },
    onModeGesture: (mode) => {
      if (experience.getMode() !== mode) {
        experience.setMode(mode);
        controls?.showToast(mode === 'nebula' ? '🖐 星云散开 · 3D 画廊浮现' : '✊ 星河聚拢 · 重塑圣诞树');
      }
    },
    onPinchAction: (active, ndcX, ndcY) => {
      if (active) {
        if (experience.getMode() === 'nebula') {
          const focused = experience.focusNearestPhoto();
          if (!focused) {
            experience.scatterSparkAtNdc(ndcX, ndcY);
          }
        } else {
          experience.scatterSparkAtNdc(ndcX, ndcY);
        }
      } else if (experience.isPhotoFocused()) {
        experience.unfocusPhoto();
      }
    },
    onFireworksCountdownTrigger: () => {
      if (!experience.isFireworksActive()) {
        experience.triggerFireworksShow(currentBlessing);
        controls?.showToast('🎆 手势触发：星穹烟花秀启幕！');
      }
    },
    onStatus: (msg) => {
      controls?.showToast(msg);
    },
    onActiveChange: (active) => {
      const camBtn = document.getElementById('btn-cam');
      camBtn?.classList.toggle('active', active);
    },
  });

  // Wire HUD controls & modals
  controls = new Controls({
    experience,
    sound,
    photoStore,
    shareService,
    handController,
    blessingFinale,
    initialBlessing: currentBlessing,
    initialPhotos,
    webgpuSupported: boot.webgpuSupported,
    onBlessingChange: (next) => {
      currentBlessing = next;
    },
    onPhotosChange: (next) => {
      experience.setPhotos(next);
    },
  });
  controls.syncRendererBackend(boot.backend, boot.adapterLabel, boot.webgpuSupported);

  // Reveal UI cleanly once scene is running
  requestAnimationFrame(() => {
    document.body.classList.remove('intro-pending');
  });

  if (shared) {
    controls.showToast('✨ 已为你点亮专属分享星穹圣诞树', 3800);
  } else if (boot.backend === 'webgpu') {
    controls.showToast(`⚡ 已启用原生 ${boot.adapterLabel} 电影渲染引擎`, 3600);
  } else if (boot.fellBackFromWebGPU) {
    controls.showToast('✦ 当前环境不支持 WebGPU，已优雅降级至 WebGL2 HDR 电影引擎', 4000);
  } else {
    controls.showToast('✨ 正在点亮星穹圣诞树 · 点击右上角开启交响配乐', 3600);
  }

  // Clean up on unload
  window.addEventListener('beforeunload', () => {
    handController.dispose();
    controls?.dispose();
    blessingFinale.dispose();
    experience.dispose();
    sound.dispose();
  });
}

void bootstrap();
