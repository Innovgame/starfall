import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../contracts';
import type { SceneId, ThemeId } from '../types';
import { Experience } from './Experience';

export async function createCinemaExperience(
  canvas: HTMLCanvasElement,
  sound: SoundEngineAPI,
  options: {
    initialScene?: SceneId;
    initialTheme?: ThemeId;
    callbacks?: ExperienceCallbacks;
  } = {}
): Promise<ExperienceAPI> {
  if (typeof navigator.gpu?.requestAdapter === 'function') {
    try {
      // Three requests the adapter and device. init() verifies the native backend and first render.
      const { WebGPUExperience } = await import('./webgpu/WebGPUExperience');
      const experience = new WebGPUExperience(canvas, sound, options);
      await experience.init();
      return experience;
    } catch (error) {
      console.warn('[Starfall] WebGPU initialization failed, using WebGL2.', error);
      // A canvas that already acquired a GPU context cannot switch context types.
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
  }

  return new Experience(canvas, sound, options);
}
