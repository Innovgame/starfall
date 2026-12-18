import type { AdaptiveQuality } from './AdaptiveQuality';
import type { PerspectiveCamera } from 'three';
import type { EffectiveDisplayLayout } from '../types';

export function measureViewport(canvas: HTMLCanvasElement, quality: AdaptiveQuality) {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const aspect = width / height;
  // The passenger panel needs enough vertical room between the two toolbars.
  const layout: EffectiveDisplayLayout = aspect >= 2.75 && height >= 480
    ? 'liauto-dual' : aspect >= 2.1 ? 'ultrawide' : 'standard';
  const density = window.devicePixelRatio || 1;
  const pixelRatio = quality.pixelRatio(width, height, density);
  const span = layout === 'liauto-dual' ? 1.68 : layout === 'ultrawide' ? 1.42 : 1;
  return { width, height, aspect, layout, density, pixelRatio, span };
}

export type Viewport = ReturnType<typeof measureViewport>;

export function applyViewport(view: Viewport, camera: PerspectiveCamera, renderer: {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle: boolean): void;
}) {
  const { width, height, aspect, pixelRatio, layout } = view;
  document.body.dataset.layout = layout;
  document.body.classList.toggle('is-ultrawide', layout !== 'standard');
  document.body.classList.toggle('is-liauto-dual', layout === 'liauto-dual');
  camera.aspect = aspect;
  camera.fov = layout === 'standard' ? 45 : 41.5;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
}

export function framingOffset(view: Viewport, bladeOpen: boolean, gallery: boolean) {
  if (view.layout === 'liauto-dual') return gallery ? 0 : 0.215;
  return bladeOpen && view.width >= 768 ? -Math.min(180 / view.width, 0.125) : 0;
}

export function projectViewport(view: Viewport, camera: PerspectiveCamera, offset: number) {
  const { width, height } = view;
  if (offset) camera.setViewOffset(width, height, width * offset, 0, width, height);
  else camera.clearViewOffset();
}

export function observeViewport(canvas: HTMLCanvasElement, resize: () => void, signal: AbortSignal) {
  // The canvas follows 100dvh, including fullscreen and mobile browser chrome changes.
  let width = canvas.clientWidth;
  let height = canvas.clientHeight;
  const observer = new ResizeObserver(() => {
    if (canvas.clientWidth === width && canvas.clientHeight === height) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    resize();
  });
  observer.observe(canvas);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}
