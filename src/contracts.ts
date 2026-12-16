import * as THREE from 'three';
import type {
  AudioReactiveData,
  BlessingConfig,
  GestureState,
  PhotoItem,
  QualityLevel,
  SceneMode,
  ThemeColorSet,
  ThemeId,
} from './types';

export interface ExperienceCallbacks {
  onStatus?: (message: string) => void;
  onIntroComplete?: () => void;
  onModeChange?: (mode: SceneMode) => void;
  onFireworksStateChange?: (active: boolean) => void;
  onFocusedPhotoChange?: (photo: PhotoItem | null) => void;
  onPhotoCountChange?: (count: number) => void;
}

export interface ExperienceAPI {
  setTheme(id: ThemeId): void;
  getTheme(): ThemeId;
  setQuality(level: QualityLevel): void;
  getQuality(): QualityLevel;
  setMode(mode: SceneMode): void;
  toggleMode(): SceneMode;
  getMode(): SceneMode;
  setAutoRotate(enabled: boolean): void;
  isAutoRotate(): boolean;
  setCinemaMode(enabled: boolean): void;
  isCinemaMode(): boolean;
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
  dispose(): void;
}

export interface SoundEngineAPI {
  isEnabled(): boolean;
  isPlaying(): boolean;
  toggle(): Promise<boolean>;
  enable(): Promise<boolean>;
  disable(): void;
  nextTrack(): { title: string; subtitle: string };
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
