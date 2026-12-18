import './styles/fonts.css';
import './styles/tokens.css';
import './styles/hud.css';
import './styles/theater.css';

import { SoundEngine } from './audio/SoundEngine';
import { resolveInitialSceneFromUrl, SCENE_MAP } from './config/scenes';
import type { ExperienceAPI } from './contracts';
import { createCinemaExperience } from './scene/RendererBackend';
import {
  loadBlessing,
  PhotoStore,
  readSharedConfigFromHash,
} from './storage/PhotoStore';
import { ShareService } from './storage/ShareService';
import type { BlessingConfig, PhotoItem } from './types';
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

function showGraphicsError(message?: string): void {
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
    showGraphicsError('未找到 3D 渲染画布，请刷新页面重试。');
    return;
  }

  const initialScene = resolveInitialSceneFromUrl();
  const initialSceneMeta = SCENE_MAP[initialScene];
  let currentBlessing: BlessingConfig = loadBlessing();

  const shared = readSharedConfigFromHash();
  if (shared) {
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
  let experience: ExperienceAPI;

  setProgress(48, '正在初始化光影效果…');

  try {
    experience = await createCinemaExperience(canvas, sound, {
      initialScene,
      initialTheme: shared?.theme,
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
        onDisplayLayoutChange: (layout) => {
          controls?.syncDisplayLayout(layout);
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
  } catch (err) {
    console.error('[Starfall] Graphics init failed:', err);
    showGraphicsError();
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

  controls = new Controls({
    experience,
    sound,
    photoStore,
    shareService,
    blessingFinale,
    initialBlessing: currentBlessing,
    initialPhotos,
    onBlessingChange: (next) => {
      currentBlessing = next;
    },
    onPhotosChange: (next) => {
      experience.setPhotos(next);
    },
  });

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
  }

  window.addEventListener('beforeunload', () => {
    controls?.dispose();
    blessingFinale.dispose();
    experience.dispose();
    sound.dispose();
  });
}

void bootstrap();
