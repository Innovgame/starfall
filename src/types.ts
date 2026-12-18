import * as THREE from 'three';

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

export type SceneId = 'newyear' | 'christmas' | 'snow' | 'meteor';

export type SceneMode = 'tree' | 'nebula';

export type EffectiveDisplayLayout = 'standard' | 'ultrawide' | 'liauto-dual';

export type RendererBackendKind = 'webgpu' | 'webgl2';

export type ThemeId =
  | 'rose-gold'
  | 'arctic-aurora'
  | 'imperial-emerald'
  | 'obsidian-violet'
  | 'solar-crimson';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  englishName: string;
  swatch: [string, string];
  /** Primary foliage / outer nebula color */
  primary: string;
  /** Secondary highlight / inner core color */
  secondary: string;
  /** Accent sparkles & ornaments */
  accent: string;
  /** Bethlehem star & energy core */
  star: string;
  /** Ribbon primary tint */
  ribbonA: string;
  /** Ribbon secondary tint */
  ribbonB: string;
  /** Aurora curtain primary color */
  auroraA: string;
  /** Aurora curtain secondary color */
  auroraB: string;
  /** Sky zenith background */
  skyTop: string;
  /** Sky horizon glow */
  skyBottom: string;
  /** Anamorphic flare tint */
  flareTint: string;
  /** Base galaxy floor color */
  galaxyBase: string;
}

export interface QualityPreset {
  id: QualityLevel;
  label: string;
  maxDpr: number;
  treeParticles: number;
  ribbonParticles: number;
  snowParticles: number;
  galaxyParticles: number;
  starfieldCount: number;
  ornamentCount: number;
  bloomMipLevels: number;
  bloomScale: number;
  fireworkMaxParticles: number;
}

export interface AudioReactiveData {
  /** Normalized 0..1 overall energy */
  energy: number;
  /** Normalized 0..1 bass punch */
  bass: number;
  /** Normalized 0..1 mid presence */
  mid: number;
  /** Normalized 0..1 high shimmer */
  treble: number;
  /** Beat impulse 0..1 decaying quickly */
  beat: number;
}

export interface PhotoItem {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: number;
  isDefault?: boolean;
}

export interface BlessingConfig {
  greetingTitle: string;
  to: string;
  lines: string[];
  sender: string;
  fireworkText: string;
}

export interface ThemeColorSet {
  primary: THREE.Color;
  secondary: THREE.Color;
  accent: THREE.Color;
  star: THREE.Color;
  ribbonA: THREE.Color;
  ribbonB: THREE.Color;
  auroraA: THREE.Color;
  auroraB: THREE.Color;
  skyTop: THREE.Color;
  skyBottom: THREE.Color;
  flareTint: THREE.Color;
  galaxyBase: THREE.Color;
  gradeShadows: THREE.Color;
  gradeLights: THREE.Color;
}
