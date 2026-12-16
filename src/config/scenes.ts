import type { SceneId, ThemeId } from '../types';

export interface SceneMeta {
  id: SceneId;
  name: string;
  shortName: string;
  englishName: string;
  eyebrow: string;
  defaultGreeting: string;
  subtitle: string;
  defaultFireworkText: string;
  recommendedTheme: ThemeId;
  available: boolean;
  modeButtonLabel: string;
  modeAltLabel: string;
  actionButtonLabel: string;
}

export const SCENES: SceneMeta[] = [
  {
    id: 'newyear',
    name: '新年盛典烟花',
    shortName: '新年烟花',
    englishName: 'Grand New Year Gala',
    eyebrow: 'STARFALL · NEW YEAR GALA',
    defaultGreeting: 'Happy New Year',
    subtitle: 'Starfall · 新年海湾盛典烟花',
    defaultFireworkText: '2027 新年快乐',
    recommendedTheme: 'solar-crimson',
    available: true,
    modeButtonLabel: '阵型',
    modeAltLabel: '星灯',
    actionButtonLabel: '齐射',
  },
  {
    id: 'christmas',
    name: '星穹圣诞树',
    shortName: '星穹圣诞',
    englishName: 'Celestial Noel',
    eyebrow: 'STARFALL · WINTER PREMIERE',
    defaultGreeting: 'Merry Christmas',
    subtitle: 'Starfall · 星穹电影级圣诞树',
    defaultFireworkText: '圣诞快乐',
    recommendedTheme: 'rose-gold',
    available: true,
    modeButtonLabel: '星云',
    modeAltLabel: '聚树',
    actionButtonLabel: '烟花',
  },
  {
    id: 'snow',
    name: '冬夜雪境',
    shortName: '冬夜雪境',
    englishName: 'Winter Snow Sanctuary',
    eyebrow: 'STARFALL · WINTER SANCTUARY',
    defaultGreeting: 'Silent Winter',
    subtitle: 'Starfall · 极夜雪境与暖光木屋',
    defaultFireworkText: '瑞雪兆丰年',
    recommendedTheme: 'arctic-aurora',
    available: true,
    modeButtonLabel: '风雪',
    modeAltLabel: '暴雪',
    actionButtonLabel: '极光',
  },
  {
    id: 'meteor',
    name: '璀璨流星雨',
    shortName: '流星雨',
    englishName: 'Perseid Meteor Shower',
    eyebrow: 'STARFALL · PERSEID SHOWER',
    defaultGreeting: 'Make A Wish',
    subtitle: 'Starfall · 天空之镜英仙座流星雨',
    defaultFireworkText: '所愿皆成真',
    recommendedTheme: 'obsidian-violet',
    available: true,
    modeButtonLabel: '星雨',
    modeAltLabel: '暴雨',
    actionButtonLabel: '火流星',
  },
];

export const SCENE_MAP: Record<SceneId, SceneMeta> = SCENES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SceneId, SceneMeta>
);

export const DEFAULT_SCENE_ID: SceneId = 'newyear';

export function resolveInitialSceneFromUrl(): SceneId {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('scene') as SceneId | null;
    if (q && q in SCENE_MAP && SCENE_MAP[q].available) {
      return q;
    }
    const hash = window.location.hash;
    const match = hash.match(/scene=([a-z]+)/i);
    if (match) {
      const h = match[1].toLowerCase() as SceneId;
      if (h in SCENE_MAP && SCENE_MAP[h].available) {
        return h;
      }
    }
  } catch {
    // Ignore malformed URL
  }
  return DEFAULT_SCENE_ID;
}
