import * as THREE from 'three';
import type { QualityLevel, QualityPreset, ThemeColorSet, ThemeId, ThemePalette } from '../types';

export const THEMES: ThemePalette[] = [
  {
    id: 'rose-gold',
    name: '粉金星河',
    englishName: 'Rose Gold Nebula',
    swatch: ['#ff9ec7', '#ffd68a'],
    primary: '#ff8fb8',
    secondary: '#ffd796',
    accent: '#fff2d6',
    star: '#fff6d1',
    ribbonA: '#ffca78',
    ribbonB: '#ff7fb0',
    auroraA: '#ff6ba9',
    auroraB: '#ffc987',
    skyTop: '#04020a',
    skyBottom: '#16081c',
    flareTint: '#ffd3a0',
    galaxyBase: '#d47ca6',
  },
  {
    id: 'arctic-aurora',
    name: '冰蓝极光',
    englishName: 'Arctic Aurora',
    swatch: ['#5ee7ff', '#74ffd2'],
    primary: '#56d8ff',
    secondary: '#a8f0ff',
    accent: '#7dffcf',
    star: '#e6fbff',
    ribbonA: '#80eeff',
    ribbonB: '#6dffd2',
    auroraA: '#26f5be',
    auroraB: '#3ca8ff',
    skyTop: '#02060f',
    skyBottom: '#071a2b',
    flareTint: '#8deeff',
    galaxyBase: '#3d9fe8',
  },
  {
    id: 'imperial-emerald',
    name: '皇家绿金',
    englishName: 'Imperial Emerald',
    swatch: ['#29d483', '#ffd06b'],
    primary: '#22c77a',
    secondary: '#ffd470',
    accent: '#ff526b',
    star: '#fff4c2',
    ribbonA: '#ffcb63',
    ribbonB: '#4dffab',
    auroraA: '#23e688',
    auroraB: '#ffd166',
    skyTop: '#020907',
    skyBottom: '#0a1f18',
    flareTint: '#ffe194',
    galaxyBase: '#2ca372',
  },
  {
    id: 'obsidian-violet',
    name: '深空紫晶',
    englishName: 'Obsidian Violet',
    swatch: ['#b17aff', '#75d4ff'],
    primary: '#9e6dff',
    secondary: '#d9b5ff',
    accent: '#7ee6ff',
    star: '#f2e8ff',
    ribbonA: '#c48eff',
    ribbonB: '#73d4ff',
    auroraA: '#9f5cff',
    auroraB: '#4cd8ff',
    skyTop: '#04020c',
    skyBottom: '#140a29',
    flareTint: '#c8a8ff',
    galaxyBase: '#875ce8',
  },
  {
    id: 'solar-crimson',
    name: '赤金烈焰',
    englishName: 'Solar Crimson',
    swatch: ['#ff4f5e', '#ffc266'],
    primary: '#ff4757',
    secondary: '#ffbf5e',
    accent: '#fff0c4',
    star: '#fff2cc',
    ribbonA: '#ffba52',
    ribbonB: '#ff5468',
    auroraA: '#ff4b5c',
    auroraB: '#ffaa47',
    skyTop: '#0a0205',
    skyBottom: '#24090e',
    flareTint: '#ffbe78',
    galaxyBase: '#d94858',
  },
];

export const THEME_MAP: Record<ThemeId, ThemePalette> = THEMES.reduce(
  (acc, t) => {
    acc[t.id] = t;
    return acc;
  },
  {} as Record<ThemeId, ThemePalette>
);

// Shared linear HDR split toning. Unit luminance keeps exposure stable across palettes.
export const THEME_GRADE = { strength: 0.38, midtones: 0.32, highlights: 1.6 } as const;

function gradeTint(base: string, other: string, blend: number): THREE.Color {
  const color = new THREE.Color(base).lerp(new THREE.Color(other), blend);
  const luma = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return color.multiplyScalar(1 / Math.max(luma, 0.001));
}

export function createThemeColorSet(palette: ThemePalette): ThemeColorSet {
  return {
    primary: new THREE.Color(palette.primary),
    secondary: new THREE.Color(palette.secondary),
    accent: new THREE.Color(palette.accent),
    star: new THREE.Color(palette.star),
    ribbonA: new THREE.Color(palette.ribbonA),
    ribbonB: new THREE.Color(palette.ribbonB),
    auroraA: new THREE.Color(palette.auroraA),
    auroraB: new THREE.Color(palette.auroraB),
    skyTop: new THREE.Color(palette.skyTop),
    skyBottom: new THREE.Color(palette.skyBottom),
    flareTint: new THREE.Color(palette.flareTint),
    galaxyBase: new THREE.Color(palette.galaxyBase),
    gradeShadows: gradeTint(palette.galaxyBase, palette.primary, 0.45),
    gradeLights: gradeTint(palette.primary, palette.secondary, 0.44),
  };
}

export function lerpThemeColorSet(
  current: ThemeColorSet,
  target: ThemeColorSet,
  alpha: number
): void {
  current.primary.lerp(target.primary, alpha);
  current.secondary.lerp(target.secondary, alpha);
  current.accent.lerp(target.accent, alpha);
  current.star.lerp(target.star, alpha);
  current.ribbonA.lerp(target.ribbonA, alpha);
  current.ribbonB.lerp(target.ribbonB, alpha);
  current.auroraA.lerp(target.auroraA, alpha);
  current.auroraB.lerp(target.auroraB, alpha);
  current.skyTop.lerp(target.skyTop, alpha);
  current.skyBottom.lerp(target.skyBottom, alpha);
  current.flareTint.lerp(target.flareTint, alpha);
  current.galaxyBase.lerp(target.galaxyBase, alpha);
  current.gradeShadows.lerp(target.gradeShadows, alpha);
  current.gradeLights.lerp(target.gradeLights, alpha);
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    id: 'low',
    label: '流畅',
    maxDpr: 1.25,
    treeParticles: 48000,
    ribbonParticles: 8000,
    snowParticles: 2400,
    galaxyParticles: 16000,
    starfieldCount: 2800,
    ornamentCount: 64,
    bloomMipLevels: 4,
    bloomScale: 0.45,
    fireworkMaxParticles: 14000,
  },
  medium: {
    id: 'medium',
    label: '标准',
    maxDpr: 1.6,
    treeParticles: 88000,
    ribbonParticles: 14000,
    snowParticles: 4200,
    galaxyParticles: 26000,
    starfieldCount: 4500,
    ornamentCount: 110,
    bloomMipLevels: 5,
    bloomScale: 0.55,
    fireworkMaxParticles: 22000,
  },
  high: {
    id: 'high',
    label: '电影',
    maxDpr: 2.0,
    treeParticles: 135000,
    ribbonParticles: 22000,
    snowParticles: 6500,
    galaxyParticles: 38000,
    starfieldCount: 6500,
    ornamentCount: 160,
    bloomMipLevels: 5,
    bloomScale: 0.7,
    fireworkMaxParticles: 32000,
  },
  ultra: {
    id: 'ultra',
    label: 'IMAX',
    maxDpr: 2.0,
    treeParticles: 185000,
    ribbonParticles: 30000,
    snowParticles: 9000,
    galaxyParticles: 50000,
    starfieldCount: 8500,
    ornamentCount: 220,
    bloomMipLevels: 6,
    bloomScale: 0.85,
    fireworkMaxParticles: 45000,
  },
};

export const DEFAULT_BLESSING = {
  greetingTitle: 'Merry Christmas',
  to: 'TO: 亲爱的你',
  lines: [
    '愿漫天星河为你点亮冬夜，',
    '愿所有的温柔与奇迹如约而至，',
    '岁岁常欢愉，年年皆胜意。',
  ],
  sender: '星穹之约',
  fireworkText: '圣诞快乐',
};
