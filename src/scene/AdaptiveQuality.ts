import { QUALITY_PRESETS } from '../config/themes';
import type { QualityLevel } from '../types';

const levels: QualityLevel[] = ['low', 'medium', 'high', 'ultra'];
const pixelBudgets = [2_100_000, 3_200_000, 5_500_000, 8_300_000];
const scales = [1, 0.85, 0.72, 0.6];

// Keep the same particle buffers across quality changes. Scale rows independently
// of resolution: lowering resolution alone does not reduce vertex processing.
const particleFractions = [1, .68, .4, .2];
export class AdaptiveQuality {
  private readonly tier: number;
  private step = 0;
  private warmup = 2500;
  private elapsed = 0;
  private frames = 0;
  private streak = 0;
  private stalls = 0;

  constructor(device: Pick<Navigator, 'hardwareConcurrency' | 'maxTouchPoints'> & { deviceMemory?: number } = navigator) {
    const cores = device.hardwareConcurrency || 4;
    const memory = device.deviceMemory ?? 4;
    const touch = device.maxTouchPoints > 1;
    if (cores <= 2 || memory <= 2) this.tier = 0;
    else if (cores >= 12 && memory >= 8 && !touch) this.tier = 3;
    else if (cores >= 8 && (!touch || memory >= 8)) this.tier = 2;
    else this.tier = 1;
  }

  get particleFraction() { return particleFractions[this.step]; }
  get preset() { return QUALITY_PRESETS[levels[this.tier]]; }
  get optics() { return QUALITY_PRESETS[levels[Math.max(0, this.tier - this.step)]]; }

  pixelRatio(width: number, height: number, density: number): number {
    const budgetLimit = Math.sqrt(pixelBudgets[this.tier] / (width * height));
    return Math.min(density, this.preset.maxDpr, budgetLimit) * scales[this.step];
  }

  resetSampling(): void {
    this.warmup = 2500;
    this.elapsed = this.frames = this.streak = this.stalls = 0;
  }

  // Use real frame intervals, before the physics timestep is clamped. Require
  // two slow windows to reduce load and four fast windows before recovering.
  sample(ms: number, hidden: boolean): boolean {
    if (hidden || ms > 2000) {
      this.resetSampling();
      return false;
    }
    if (ms <= 0) return false;
    // A sustained slideshow needs relief before the normal sampling windows.
    // Ignore isolated shader compilation spikes and never count a hidden tab.
    this.stalls = ms > 85 ? this.stalls + 1 : 0;
    if (this.stalls >= 6 && this.step < scales.length - 1) {
      this.step = Math.min(scales.length - 1, this.step + 2);
      this.resetSampling();
      return true;
    }
    if (this.warmup > 0) {
      this.warmup -= ms;
      return false;
    }
    this.elapsed += Math.min(ms, 250);
    this.frames++;
    if (this.elapsed < 2000) return false;

    const fps = this.frames * 1000 / this.elapsed;
    this.elapsed = this.frames = 0;
    if (fps < 32 && this.step < scales.length - 1) this.streak = Math.max(0, this.streak) + 1;
    else if (fps > 54 && this.step > 0) this.streak = Math.min(0, this.streak) - 1;
    else this.streak = 0;
    if (this.streak < 2 && this.streak > -4) return false;

    this.step += this.streak > 0 ? 1 : -1;
    this.resetSampling();
    return true;
  }
}
