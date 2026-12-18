import { SCENE_MAP } from '../config/scenes';
import { createThemeColorSet, lerpThemeColorSet, THEME_MAP } from '../config/themes';
import type { SceneId, ThemeColorSet, ThemeId } from '../types';

/** One per experience. Shader uniforms keep the same color references across scene changes. */
export class SceneTheme {
  readonly colors: ThemeColorSet;
  private target: ThemeColorSet;
  private active: ThemeId;
  private pinned: boolean;

  constructor(scene: SceneId, selection?: ThemeId) {
    this.pinned = selection !== undefined;
    this.active = selection ?? SCENE_MAP[scene].recommendedTheme;
    this.colors = createThemeColorSet(THEME_MAP[this.active]);
    this.target = this.colors;
  }

  get id(): ThemeId { return this.active; }

  setScene(scene: SceneId): void {
    if (!this.pinned) this.transitionTo(SCENE_MAP[scene].recommendedTheme);
  }

  select(id: ThemeId): void {
    // Selecting even the current recommendation is an explicit choice.
    this.pinned = true;
    this.transitionTo(id);
  }

  private transitionTo(id: ThemeId): void {
    if (id === this.active) return;
    this.active = id;
    this.target = createThemeColorSet(THEME_MAP[id]);
  }

  update(dt: number): void {
    if (this.colors !== this.target) {
      lerpThemeColorSet(this.colors, this.target, 1 - Math.exp(-dt * 3.8));
    }
  }
}
