import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../contracts';
import type { SceneId, ThemeId } from '../types';
import { WebGPUExperience } from './webgpu/WebGPUExperience';

export async function createCinemaExperience(
  canvas: HTMLCanvasElement,
  sound: SoundEngineAPI,
  options: {
    initialScene?: SceneId;
    initialTheme?: ThemeId;
    callbacks?: ExperienceCallbacks;
  } = {}
): Promise<ExperienceAPI> {
  const native = 'gpu' in navigator && !!navigator.gpu;
  try {
    const experience = new WebGPUExperience(canvas, sound, options, !native);
    await experience.init();
    return experience;
  } catch (error) {
    if (!native) throw error;
    console.warn('[Starfall] Retrying the same scenes on WebGL2.', error);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    const experience = new WebGPUExperience(fresh, sound, options, true);
    await experience.init();
    return experience;
  }
}
