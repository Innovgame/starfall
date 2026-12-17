import * as THREE from 'three';
import type {
  AudioReactiveData,
  BlessingConfig,
  DisplayLayoutMode,
  EffectiveDisplayLayout,
  GestureState,
  PhotoItem,
  QualityLevel,
  RendererBackendKind,
  SceneId,
  SceneMode,
  ThemeColorSet,
  ThemeId,
} from './types';

export interface SceneModeInfo {
  label: string;
  step: number;
  total: number;
  active: boolean;
}

export interface TrackSummary {
  id: string;
  title: string;
  subtitle: string;
}

export interface ExperienceCallbacks {
  onStatus?: (message: string) => void;
  onIntroComplete?: () => void;
  onSceneChange?: (scene: SceneId) => void;
  onModeChange?: (mode: SceneMode) => void;
  onDisplayLayoutChange?: (
    mode: DisplayLayoutMode,
    effective: EffectiveDisplayLayout
  ) => void;
  onFireworksStateChange?: (active: boolean) => void;
  onFocusedPhotoChange?: (photo: PhotoItem | null) => void;
  onPhotoCountChange?: (count: number) => void;
}

export interface ExperienceAPI {
  setScene(scene: SceneId): void;
  getScene(): SceneId;
  setTheme(id: ThemeId): void;
  getTheme(): ThemeId;
  setQuality(level: QualityLevel): void;
  getQuality(): QualityLevel;
  setMode(mode: SceneMode): void;
  toggleMode(): SceneMode;
  getMode(): SceneMode;
  getSceneModeInfo(): SceneModeInfo;
  setBladeOpen(open: boolean): void;
  setAutoRotate(enabled: boolean): void;
  isAutoRotate(): boolean;
  setCinemaMode(enabled: boolean): void;
  isCinemaMode(): boolean;
  setDisplayLayout(mode: DisplayLayoutMode): void;
  getDisplayLayout(): DisplayLayoutMode;
  getEffectiveDisplayLayout(): EffectiveDisplayLayout;
  cycleDisplayLayout(): DisplayLayoutMode;
  replayIntro(): void;
  resetCamera(): void;
  triggerFireworksShow(blessing: BlessingConfig): void;
  stopFireworksShow(): void;
  isFireworksActive(): boolean;
  setPhotos(photos: PhotoItem[]): void;
  focusNearestPhoto(): boolean;
  unfocusPhoto(): void;
  isPhotoFocused(): boolean;
  scatterSparkAtNdc(ndcX: number, ndcY: number): void;
  applyGestureState(state: GestureState, dt: number): void;
  captureScreenshot(): string;
  getRendererBackend(): RendererBackendKind;
  getRendererAdapterLabel(): string;
  dispose(): void;
}

export interface SoundEngineAPI {
  isEnabled(): boolean;
  isPlaying(): boolean;
  toggle(): Promise<boolean>;
  enable(): Promise<boolean>;
  disable(): void;
  nextTrack(): { title: string; subtitle: string };
  selectTrack(index: number): { title: string; subtitle: string };
  getTrackIndex(): number;
  getTracks(): ReadonlyArray<TrackSummary>;
  getCurrentTrackInfo(): { title: string; subtitle: string };
  getReactiveData(): AudioReactiveData;
  playSparkChime(pitchVariance?: number): void;
  playModeTransition(toNebula: boolean): void;
  playThemeChime(): void;
  playPhotoFlip(open: boolean): void;
  playCountdownTick(step: number): void;
  playFireworkLaunch(): void;
  playFireworkBurst(intensity?: number): void;
  playIntroSwell(): void;
  dispose(): void;
}
