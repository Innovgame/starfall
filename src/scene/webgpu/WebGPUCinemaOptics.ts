import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, exp, float, fract, length, luminance, min, mix, pass, pow,
  screenSize, screenUV, sin, smoothstep, vec2, vec3, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { THEME_GRADE } from '../../config/themes';
import type { QualityPreset } from '../../types';

type Expr = THREE.Node<'float'>;

export interface CinemaOpticsUniforms {
  time: THREE.UniformNode<'float'>;
  flash: THREE.UniformNode<'float'>;
  beat: THREE.UniformNode<'float'>;
  cinemaBars: THREE.UniformNode<'float'>;
  transition: THREE.UniformNode<'float'>;
  star: THREE.UniformNode<'color'>;
  flareTint: THREE.UniformNode<'color'>;
  gradeShadows: THREE.UniformNode<'color'>;
  gradeLights: THREE.UniformNode<'color'>;
  morph: THREE.UniformNode<'float'>;
}

const gaussian = (x: Expr) => exp(x.mul(x).negate());

/**
 * Exquisite Cinema-Grade WebGPU / TSL Optical Post-Processing Pipeline:
 * 1. Edge-Weighted Radial Chromatic Dispersion (zero center softness)
 * 2. Shared optical bloom for the bright core, warm halo and shafts
 * 3. Artifact-Free Silky Anamorphic Lens Streaks (fed from smooth coreBloom texture -> zero horizontal comb lines)
 * 4. Subtle Screen-Space Volumetric Radial Light Shafts
 * 5. Jewel-Tone Filmic DI Grading (vibrance preservation, hue-safe shoulder, deep obsidian shadow toe, split-tone)
 * 6. Luminance-Weighted 35mm Organic Film Grain + Optical Vignette + 2.39:1 Cinema Gate
 */
export function createCinemaOptics(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  u: CinemaOpticsUniforms,
) {
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output');

  // Share one five-level blur pyramid across the core, halo, shafts and flare.
  const coreBloom = bloom(sceneColor, 0.42, 0.42, 1.04);
  const haloRatio = 0.13 / 0.42;

  // BloomNode still exposes getTextureNode at runtime; @types/three names it getTexture.
  const coreBloomTex = (coreBloom as typeof coreBloom & { getTextureNode(): THREE.TextureNode }).getTextureNode();
  // Stage 2: reuse the blurred mip composite for symmetric horizontal highlights.
  const anamorphicTint = mix(vec3(0.46, 0.78, 1.0), u.flareTint, 0.54);
  let streak: THREE.Node<'vec3'> = vec3(0);
  for (const distance of [2, 6, 12, 22]) {
    const offset = vec2(float(distance).div(screenSize.x), 0);
    for (const coord of [screenUV.add(offset), screenUV.sub(offset)]) {
      const tap = coreBloomTex.sample(coord).rgb;
      streak = streak.add(tap.mul(luminance(tap).sub(0.68).max(0)).mul(1 - distance / 28));
    }
  }

  const coords = screenUV.sub(0.5);
  const aspect = screenSize.x.div(screenSize.y.max(1));
  const aspectCoords = coords.mul(vec2(aspect, 1));
  const radialDist = length(aspectCoords);

  // Stage 3: Radial Edge-Weighted Lateral Chromatic Aberration (razor-sharp center, optical corners)
  // Bound dispersion in framebuffer pixels so a distant star stays a single point on wide displays.
  const edgeMask = smoothstep(0.24, 0.72, length(coords));
  const fringePx = mix(float(0.42), float(0.62), u.cinemaBars).mul(edgeMask);
  const caDir = aspectCoords.div(radialDist.max(0.001)).mul(fringePx).div(screenSize);
  const rSample = sceneColor.sample(screenUV.add(caDir)).r;
  const gSample = sceneColor.g;
  const bSample = sceneColor.sample(screenUV.sub(caDir)).b;
  const opticalBase = vec3(rSample, gSample, bSample);

  // Stage 4: Delicate Screen-Space Volumetric Radial Light Shafts
  const shaftOrigin = vec2(0.5, 0.38);
  const toOrigin = shaftOrigin.sub(screenUV);
  let shafts: THREE.Node<'vec3'> = vec3(0);
  const tapWeights = [0.24, 0.20, 0.16, 0.13, 0.10, 0.08];
  for (let i = 0; i < tapWeights.length; i++) {
    const frac = (i + 1) * 0.082;
    const sampleUV = clamp(screenUV.add(toOrigin.mul(frac)), 0.002, 0.998);
    shafts = shafts.add(coreBloomTex.sample(sampleUV).rgb.mul(tapWeights[i]));
  }
  const shaftRadialFade = exp(length(screenUV.sub(shaftOrigin)).mul(-2.1));
  const volumetricShafts = shafts
    .mul(shaftRadialFade).mul(haloRatio)
    .mul(mix(vec3(0.90, 0.94, 1.0), u.flareTint, 0.45))
    .mul(mix(float(0.09), float(0.15), u.cinemaBars));

  // Kodak Vision3 500T warm anti-halation halo around luminous highlights
  const halationTint = mix(vec3(1.0, 0.54, 0.32), u.flareTint, 0.50);
  const halationGlow = coreBloom.rgb.mul(halationTint).mul(0.62 * haloRatio);

  // Silky soft-knee anamorphic flare roll-off with horizontal edge taper
  const edgeTaper = smoothstep(0.14, 0.50, abs(coords.x)).oneMinus();
  const rawFlare = streak.mul(anamorphicTint).mul(3.2)
    .mul(mix(float(0.0085), float(0.0145), u.cinemaBars))
    .mul(edgeTaper.mul(0.70).add(0.30));
  const anamorphicFlare = rawFlare.div(rawFlare.add(0.36)).mul(0.36);

  // Combine HDR optical layers
  let hdr: THREE.Node<'vec3'> = opticalBase
    .add(coreBloom.rgb)
    .add(halationGlow)
    .add(volumetricShafts)
    .add(anamorphicFlare);

  // Scene warp transition veil
  const wave = gaussian(radialDist.sub(u.transition.oneMinus().mul(0.96)).mul(20)).mul(u.transition);
  const veil = u.star.mul(wave.mul(0.26).add(pow(u.transition, 4).mul(0.54)));
  hdr = hdr.add(veil);

  // Stage 5: Jewel-Tone Filmic DI Grading (Pure TSL)
  const power = u.flash.mul(0.18).add(u.beat.mul(0.042)).add(1);
  hdr = hdr.mul(power);

  // Same HDR grade as WebGL. Keep bright cores and gallery photos in their original colors.
  const luma = luminance(hdr);
  const { strength, midtones, highlights } = THEME_GRADE;
  const tone = mix(u.gradeShadows, u.gradeLights, smoothstep(0, midtones, luma));
  const weight = smoothstep(midtones, highlights, luma).oneMinus().mul(u.morph.oneMinus()).mul(strength);
  hdr = mix(hdr, tone.mul(luma), weight);

  // Jewel vibrance lift in midtones/highlights so crimson, gold, aurora emerald & violet stay rich
  const vibranceEnv = smoothstep(0.02, 0.22, luma).mul(smoothstep(0.85, 2.8, luma).oneMinus());
  hdr = mix(vec3(luma), hdr, vibranceEnv.mul(0.16).add(1.0)).max(0);

  // Hue-preserving highlight shoulder compression
  const shoulder = float(1).div(luma.mul(0.16).add(1));
  hdr = hdr.mul(mix(float(1), shoulder, smoothstep(0.52, 2.5, luma)));

  // Deep obsidian-velvet shadow toe (rich contrast in deep skies & water reflections)
  const velvetToe = smoothstep(0.0, 0.095, luma).mul(0.24).add(0.76);
  hdr = hdr.mul(velvetToe);

  // Subtle Cinema Split-Toning (midnight sapphire shadows × champagne-ivory highlights)
  const shadowWeight = smoothstep(0.01, 0.26, luma).oneMinus();
  const highlightWeight = smoothstep(0.45, 1.45, luma);
  const splitTint = vec3(1)
    .mul(mix(vec3(1), vec3(0.92, 0.965, 1.075), shadowWeight.mul(0.78)))
    .mul(mix(vec3(1), vec3(1.045, 1.01, 0.95), highlightWeight.mul(0.62)));
  hdr = hdr.mul(splitTint);

  // Elliptical optical cinema lens vignette
  const vignetteStrength = mix(float(0.35), float(0.46), u.cinemaBars);
  const vignette = smoothstep(0.18, 0.84, length(coords.mul(vec2(min(aspect, 1.18), 1))))
    .mul(vignetteStrength)
    .oneMinus();
  hdr = hdr.mul(vignette);

  // Stage 6: Luminance-Weighted Organic 35mm Film Grain
  const px = screenUV.mul(screenSize);
  const h1 = fract(sin(dot(px, vec2(12.9898, 78.233)).add(u.time.mul(47.3))).mul(43758.5453));
  const h2 = fract(sin(dot(px.add(17.1), vec2(39.346, 11.135)).sub(u.time.mul(61.7))).mul(24634.6345));
  const filmGrain = h1.add(h2).mul(0.5).sub(0.5);
  const grainEnv = smoothstep(0.014, 0.18, luma).mul(smoothstep(0.34, 1.30, luma).oneMinus());
  const grainAmp = mix(float(0.013), float(0.020), u.cinemaBars);
  hdr = hdr.add(vec3(filmGrain.mul(0.92), filmGrain, filmGrain.mul(1.10)).mul(grainEnv).mul(grainAmp));

  // 2.39:1 Anamorphic Cinema Letterbox Gate
  const edge = min(0.5, aspect.div(2 * 2.39));
  const bars = smoothstep(edge.sub(0.002), edge, abs(coords.y)).mul(u.cinemaBars).oneMinus();

  const post = new THREE.RenderPipeline(renderer);
  post.outputNode = vec4(hdr.max(0).mul(bars), 1);

  return {
    render: () => post.render(),
    quality: (preset: QualityPreset) => {
      coreBloom.setResolutionScale(Math.min(0.5, preset.bloomScale * 0.8));
    },
    dispose() {
      post.dispose();
      coreBloom.dispose();
      scenePass.dispose();
    },
  };
}
