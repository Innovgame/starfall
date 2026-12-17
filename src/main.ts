import './styles/fonts.css';
import './styles/tokens.css';
import './styles/hud.css';
import './styles/theater.css';

import { SoundEngine } from './audio/SoundEngine';
import { resolveInitialSceneFromUrl, SCENE_MAP } from './config/scenes';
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

const CLIMAX_END_COPY = {
  newyear: '新年烟花盛典落幕，点击天际继续放飞烟花',
  christmas: '星穹烟花秀落幕，星河依旧璀璨',
  snow: '极光大爆发余韵渐散，冬夜重归静谧',
  meteor: '史诗火流星划过天际，轻点湖面继续许愿',
} as const;

function initCurtainRail(): (pct: number, stage: string) => void {
  const rail = document.getElementById('load-rail');
  const pctEl = document.getElementById('load-pct');
  const stageEl = document.getElementById('load-stage');
  const cells: HTMLSpanElement[] = [];

  if (rail) {
    rail.innerHTML = '';
    for (let i = 0; i < 24; i++) {
      const cell = document.createElement('span');
      cell.className = 'rail-cell';
      rail.appendChild(cell);
      cells.push(cell);
    }
  }

  return (pct: number, stage: string) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (pctEl) pctEl.textContent = `${clamped}%`;
    if (stageEl) stageEl.textContent = stage;
    const lit = Math.round((clamped / 100) * cells.length);
    cells.forEach((cell, i) => {
      cell.classList.toggle('on', i < lit);
      cell.classList.toggle('lead', i === lit - 1 && lit > 0);
    });
  };
}

function showWebGLError(message?: string): void {
  const app = document.getElementById('app');
  app?.classList.add('ready');
  const overlay = document.getElementById('webgl-error');
  const text = document.getElementById('webgl-error-text');
  if (text && message) text.textContent = message;
  if (overlay) overlay.hidden = false;
}

async function bootstrap(): Promise<void> {
  const setProgress = initCurtainRail();
  setProgress(18, '正在解析剧目配置…');

  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  if (!canvas) {
    showWebGLError('未找到 3D 渲染画布，请刷新页面重试。');
    return;
  }

  const initialScene = resolveInitialSceneFromUrl();
  const initialSceneMeta = SCENE_MAP[initialScene];
  let currentBlessing: BlessingConfig = loadBlessing();
  let initialTheme: ThemeId = initialSceneMeta.recommendedTheme;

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
  } else if (initialScene === 'newyear' && currentBlessing.greetingTitle === 'Merry Christmas') {
    currentBlessing = {
      ...currentBlessing,
      greetingTitle: initialSceneMeta.defaultGreeting,
      fireworkText: initialSceneMeta.defaultFireworkText,
    };
  }

  const sound = new SoundEngine();
  const photoStore = new PhotoStore();
  const shareService = new ShareService();
  const blessingFinale = new BlessingFinale();

  let controls: Controls | null = null;
  let boot: RendererBootstrapResult;
  let experience: ExperienceAPI;

  setProgress(48, '正在唤醒 WebGPU / WebGL2 光影引擎…');

  try {
    boot = await createCinemaExperience(canvas, sound, {
      initialScene,
      initialTheme,
      callbacks: {
        onStatus: (msg) => controls?.showToast(msg),
        onIntroComplete: () => {
          // Only show BlessingFinale automatically when replaying Christmas intro (not interrupting normal New Year visits)
          if (!shared && experience.getScene() === 'christmas' && experience.getEffectiveDisplayLayout() !== 'liauto-dual') {
            blessingFinale.show(currentBlessing, 9000, {
              eyebrow: 'STARFALL PREMIERE',
              showAudioCta: false,
            });
          }
        },
        onSceneChange: (scene) => {
          blessingFinale.hide();
          controls?.syncScene(scene);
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
            controls?.showToast(CLIMAX_END_COPY[experience.getScene()]);
          }
        },
        onFocusedPhotoChange: (photo) => {
          if (photo) controls?.showToast(`正在观赏：${photo.name}`, 2200);
        },
        onPhotoCountChange: (count) => {
          controls?.syncPhotoCount(count);
        },
      },
    });
    experience = boot.experience;
  } catch (err) {
    console.error('[Starfall] Graphics init failed:', err);
    showWebGLError('请使用支持 WebGPU 或 WebGL2 的最新版 Chrome、Edge、Safari 或 Firefox，并开启硬件加速。');
    return;
  }

  setProgress(78, '正在加载星廊照片与交互系统…');

  let initialPhotos: PhotoItem[] = [];
  try {
    initialPhotos = await photoStore.loadAll();
    experience.setPhotos(initialPhotos);
  } catch (err) {
    console.warn('[Starfall] Failed to load saved photos:', err);
  }

  const handController = new HandController({
    onGestureState: (state, dt) => {
      experience.applyGestureState(state, dt);
    },
    onModeGesture: (mode) => {
      if (experience.getMode() !== mode) {
        experience.setMode(mode);
        controls?.showToast(mode === 'nebula' ? '星云散开 · 3D 照片星廊浮现' : '星河聚拢 · 重塑星穹圣诞树');
      }
    },
    onPinchAction: (active, ndcX, ndcY) => {
      if (active) {
        if (experience.getMode() === 'nebula') {
          const focused = experience.focusNearestPhoto();
          if (!focused) experience.scatterSparkAtNdc(ndcX, ndcY);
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
        controls?.showToast('手势触发：剧目高潮启幕');
      }
    },
    onStatus: (msg) => controls?.showToast(msg),
    onActiveChange: (active) => controls?.syncHandActive(active),
  });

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
  controls.syncScene(experience.getScene());

  setProgress(100, '星落剧场已就绪');

  // Reveal stage & HUD cleanly once first frame has rendered
  const appEl = document.getElementById('app');
  requestAnimationFrame(() => {
    appEl?.classList.add('ready', 'live');
  });

  // Smart split opening flow: shared link opens frosted invitation card with audio-unlock CTA
  if (shared) {
    blessingFinale.show(currentBlessing, undefined, {
      eyebrow: 'STARFALL INVITATION',
      showAudioCta: true,
      onEnterWithAudio: () => {
        void sound.enable().then(() => {
          controls?.syncAudioUI();
          controls?.showToast(`专属星落剧场已点亮 · ${sound.getCurrentTrackInfo().subtitle}`, 3200);
        });
      },
    });
  } else if (boot.fellBackFromWebGPU) {
    controls.showToast('当前环境不支持 WebGPU，已优雅降级至 WebGL2 HDR 引擎', 3600);
  } else {
    const label = boot.backend === 'webgpu' ? `WebGPU · ${boot.adapterLabel}` : 'WebGL2 HDR';
    controls.showToast(`${SCENE_MAP[experience.getScene()].name} 已就绪（${label}）· 轻点天际互动`, 3400);
  }

  window.addEventListener('beforeunload', () => {
    handController.dispose();
    controls?.dispose();
    blessingFinale.dispose();
    experience.dispose();
    sound.dispose();
  });
}

void bootstrap();
