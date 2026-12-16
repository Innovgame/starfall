import type { ExperienceAPI, ExperienceCallbacks, SoundEngineAPI } from '../contracts';
import type {
  QualityLevel,
  RendererBackendKind,
  RendererPreference,
  SceneId,
  ThemeId,
} from '../types';
import { Experience } from './Experience';

export interface RendererBootstrapResult {
  experience: ExperienceAPI;
  backend: RendererBackendKind;
  adapterLabel: string;
  webgpuSupported: boolean;
  fellBackFromWebGPU: boolean;
}

interface WebGPUAdapterInfoLike {
  vendor?: string;
  architecture?: string;
  device?: string;
}

interface WebGPUAdapterLike {
  info?: WebGPUAdapterInfoLike;
}

interface GPULike {
  requestAdapter: (options?: {
    powerPreference?: 'high-performance' | 'low-power';
  }) => Promise<WebGPUAdapterLike | null>;
}

export function getRequestedRendererPreference(): RendererPreference {
  try {
    const params = new URLSearchParams(window.location.search);
    const val = (params.get('renderer') ?? 'auto').toLowerCase();
    if (val === 'webgpu' || val === 'webgl2' || val === 'auto') {
      return val;
    }
  } catch {
    // Ignore malformed query string
  }
  return 'auto';
}

function formatAdapterLabel(info?: WebGPUAdapterInfoLike): string {
  const vendor = (info?.vendor ?? '').trim();
  const arch = (info?.architecture ?? '').trim();
  if (vendor.toLowerCase().includes('apple')) {
    return arch ? `WebGPU · Apple ${arch.toUpperCase()}` : 'WebGPU · Apple Metal';
  }
  if (vendor) {
    const cleanVendor = vendor.charAt(0).toUpperCase() + vendor.slice(1);
    return `WebGPU · ${cleanVendor}`;
  }
  return 'WebGPU · WGSL';
}

export async function probeWebGPUAdapter(timeoutMs = 1500): Promise<{
  supported: boolean;
  adapterLabel: string;
}> {
  const gpu = (navigator as unknown as { gpu?: GPULike }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return { supported: false, adapterLabel: 'WebGL2 · HDR' };
  }

  try {
    const adapter = await Promise.race<WebGPUAdapterLike | null>([
      gpu.requestAdapter({ powerPreference: 'high-performance' }),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);

    if (!adapter) {
      return { supported: false, adapterLabel: 'WebGL2 · HDR' };
    }
    return {
      supported: true,
      adapterLabel: formatAdapterLabel(adapter.info),
    };
  } catch {
    return { supported: false, adapterLabel: 'WebGL2 · HDR' };
  }
}

export async function createCinemaExperience(
  canvas: HTMLCanvasElement,
  sound: SoundEngineAPI,
  options: {
    initialScene?: SceneId;
    initialTheme?: ThemeId;
    initialQuality?: QualityLevel;
    callbacks?: ExperienceCallbacks;
  } = {}
): Promise<RendererBootstrapResult> {
  const preference = getRequestedRendererPreference();
  const probe = await probeWebGPUAdapter();

  const shouldTryWebGPU = preference !== 'webgl2' && probe.supported;
  let fellBackFromWebGPU = false;

  if (shouldTryWebGPU) {
    try {
      const { WebGPUExperience } = await import('./webgpu/WebGPUExperience');
      const webgpuExp = new WebGPUExperience(canvas, sound, {
        initialScene: options.initialScene,
        initialTheme: options.initialTheme,
        initialQuality: options.initialQuality,
        adapterLabel: probe.adapterLabel,
        callbacks: options.callbacks,
      });
      await webgpuExp.init();
      return {
        experience: webgpuExp,
        backend: 'webgpu',
        adapterLabel: webgpuExp.getRendererAdapterLabel(),
        webgpuSupported: true,
        fellBackFromWebGPU: false,
      };
    } catch (err) {
      console.warn('[CelestialNoel] WebGPU init failed, gracefully falling back to WebGL2 HDR:', err);
      fellBackFromWebGPU = true;
    }
  } else if (preference === 'webgpu' && !probe.supported) {
    fellBackFromWebGPU = true;
  }

  // Graceful Fallback (or explicit WebGL2 mode): Full custom 18-shader HDR WebGL2 Cinema Engine
  // Ensure a fresh canvas context if WebGPU attempted to acquire the canvas first
  let targetCanvas = canvas;
  if (fellBackFromWebGPU && canvas.parentElement) {
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.parentElement.replaceChild(fresh, canvas);
    targetCanvas = fresh;
  }

  const webglExp = new Experience(targetCanvas, sound, {
    initialScene: options.initialScene,
    initialTheme: options.initialTheme,
    initialQuality: options.initialQuality,
    callbacks: options.callbacks,
  });

  return {
    experience: webglExp,
    backend: 'webgl2',
    adapterLabel: webglExp.getRendererAdapterLabel(),
    webgpuSupported: probe.supported,
    fellBackFromWebGPU,
  };
}
