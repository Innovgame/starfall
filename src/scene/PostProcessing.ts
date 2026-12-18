import { THEME_GRADE } from '../config/themes';
import * as THREE from 'three';
import type { QualityPreset, ThemeColorSet } from '../types';

type Target = THREE.WebGLRenderTarget;

function target(depthBuffer = false): Target {
  return new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RGBAFormat, type: THREE.HalfFloatType, depthBuffer,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
  });
}

function pass(fragment: string, uniforms: Record<string, THREE.IUniform> = {}) {
  return new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    uniforms: { source: { value: null }, texel: { value: new THREE.Vector2() }, ...uniforms },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `varying vec2 vUv;
      uniform sampler2D source;
      uniform vec2 texel;
      vec3 tap(vec2 offset) { return texture2D(source, vUv + offset * texel).rgb; }
      ${fragment}`,
  });
}

const extract = `
  vec3 bright(vec2 p) {
    vec3 c = min(tap(p), vec3(24.));
    float l = dot(c, vec3(.2126, .7152, .0722));
    float knee = clamp(l - .72 + .32, 0., .64);
    return c * (max(l - .72, knee * knee / 1.28) / max(l, .0001));
  }
  void main() {
    vec2 d = vec2(.47, .47);
    gl_FragColor = vec4(.25 * (bright(d) + bright(-d) + bright(vec2(d.x,-d.y)) + bright(vec2(-d.x,d.y))), 1.);
  }`;

const downsample = `
  void main() {
    vec3 c = 4. * tap(vec2(0.));
    c += tap(vec2(-1.,-1.)) + tap(vec2(1.,-1.)) + tap(vec2(1.,1.)) + tap(vec2(-1.,1.));
    gl_FragColor = vec4(c * .125, 1.);
  }`;

const upsample = `
  uniform sampler2D detail;
  void main() {
    vec3 c = tap(vec2(-1.,0.)) + tap(vec2(1.,0.)) + tap(vec2(0.,-1.)) + tap(vec2(0.,1.));
    c += 2. * (tap(vec2(-.5,.5)) + tap(vec2(.5,.5)) + tap(vec2(-.5,-.5)) + tap(vec2(.5,-.5)));
    gl_FragColor = vec4(mix(texture2D(detail,vUv).rgb, c / 12., .79), 1.);
  }`;

// Repeated separable horizontal gathers keep pin lights continuous along the streak.
const streak = `
  uniform float stridePx, coating;
  uniform vec3 tint;
  void main() {
    vec3 c = 5. * tap(vec2(0.)) * tint;
    for (int i=1; i<=4; ++i) {
      vec2 d = vec2(stridePx * float(i), 0.);
      // Color only the widest gather, using the same taps for both coatings.
      float edge = coating * smoothstep(1.,4.,float(i));
      vec3 cyan = mix(tint,vec3(.31,.83,1.28),edge);
      vec3 rose = mix(tint,vec3(1.2,.42,.68),edge);
      c += (5. - float(i)) * (tap(d)*cyan + tap(-d)*rose);
    }
    gl_FragColor = vec4(c / 25., 1.);
  }`;

const composite = `
  uniform sampler2D bloom, flare;
  uniform vec2 star;
  uniform vec3 tint;
  uniform vec3 gradeShadows, gradeLights;
  uniform float time, visibility, shock, strength, exposure, bars, gallery;
  float grain(vec2 p) {
    return fract(52.982 * fract(dot(p + fract(time * 17.37) * 127., vec2(.06711056, .00583715))));
  }
  vec3 shafts(float noise) {
    if (visibility <= .001) return vec3(0.);
    vec2 delta = star - vUv;
    float aspect = texel.y / max(texel.x, .00001);
    vec2 dir = delta * vec2(aspect, 1.);
    float angle = atan(dir.y, dir.x + .00001);
    float rays = .72 + .16 * sin(angle * 19. + time * .38) + .12 * cos(31. * angle - time * .21);
    vec3 sum = vec3(0.);
    for (int i=0; i<16; ++i) {
      float t = (float(i) + noise) / 16.;
      vec2 sampleUv = vUv + delta * (1. - (1. - t) * (1. - t));
      sum += texture2D(bloom, sampleUv).rgb * (.35 + .65 * t);
    }
    return sum * tint * visibility * rays * exp(-length(dir) * 6.4) * .014;
  }
  vec3 aces(vec3 c) {
    float peak = max(c.r,max(c.g,c.b));
    float shoulder = smoothstep(.34,2.4,peak);
    vec3 shadows = mix(vec3(.72,.79,.97),vec3(1.),smoothstep(.0,.096,peak));
    c *= mix(shadows,vec3(1.046,1.01,.954),smoothstep(.14,1.7,peak));
    vec3 film = clamp((c * (2.51*c + .03)) / (c * (2.43*c + .59) + .14), 0., 1.);
    // Fade in a shared shoulder to retain channel ratios through bright bloom.
    vec3 hue = c / max(.0001,max(c.r,max(c.g,c.b)));
    return mix(film,hue*max(film.r,max(film.g,film.b)),.39*shoulder);
  }
  void main() {
    vec2 p = vUv - .5;
    float aspect = texel.y / max(texel.x, .00001);
    vec2 vp = vec2(p.x * min(1., 2.05 / max(aspect, 1.)), p.y);
    float r2 = dot(vp, vp);
    vec2 offset = vp * (min(.001,texel.y*.76) + .013 * shock) * (1. + r2);
    vec3 c = vec3(texture2D(source,vUv+offset).r, texture2D(source,vUv).g, texture2D(source,vUv-offset).b);
    float noise = grain(gl_FragCoord.xy);
    c += texture2D(bloom,vUv).rgb * strength + texture2D(flare,vUv).rgb * .37 + shafts(noise);
    c *= exposure * (1. - .48 * smoothstep(.05,.58,r2));
    c = max(c, vec3(0.));
    float luma = dot(c, vec3(.2126, .7152, .0722));
    vec3 tone = mix(gradeShadows, gradeLights, smoothstep(0., ${THEME_GRADE.midtones}, luma));
    float weight = ${THEME_GRADE.strength} * (1. - gallery) * (1. - smoothstep(${THEME_GRADE.midtones}, ${THEME_GRADE.highlights}, luma));
    c = aces(mix(c, tone * luma, weight));
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1./2.4)) - .055, step(vec3(.0031308), c));
    c += (noise - .5) * .018;
    float border = bars * max(0., .5 - .5 * texel.y / (2.39 * texel.x));
    c *= smoothstep(border - texel.y * .5, border + texel.y * .5, min(vUv.y,1.-vUv.y));
    gl_FragColor = vec4(c,1.);
  }`;

export class CinematicPostProcessing {
  private readonly hdr = target(true);
  private readonly down: Target[] = [];
  private readonly up: Target[] = [];
  private readonly streaks = [target(), target()];
  private readonly highlight = pass(extract);
  private readonly shrink = pass(downsample);
  private readonly expand = pass(upsample, { detail: { value: null } });
  private readonly horizontal = pass(streak, {
    stridePx: { value: 1 }, tint: { value: new THREE.Color() }, coating: { value: 0 },
  });
  private readonly final = pass(composite, {
    gradeShadows: { value: null }, gradeLights: { value: null }, gallery: { value: 0 },
    bloom: { value: null }, flare: { value: null }, star: { value: new THREE.Vector2() },
    tint: { value: new THREE.Color() }, time: { value: 0 }, visibility: { value: 0 },
    shock: { value: 0 }, strength: { value: 1 }, exposure: { value: 1 }, bars: { value: 0 },
  });
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.highlight);
  private lastTime?: number;

  constructor(private readonly renderer: THREE.WebGLRenderer, width: number, height: number, private preset: QualityPreset) {
    this.quad.frustumCulled = false;
    this.resize(width, height);
  }

  getRenderTarget(): Target { return this.hdr; }

  resize(width: number, height: number, preset = this.preset): void {
    this.preset = preset;
    this.hdr.setSize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
    const levels = THREE.MathUtils.clamp(Math.round(preset.bloomMipLevels), 4, 6);
    for (const rt of [...this.down.splice(levels), ...this.up.splice(levels - 1)]) rt.dispose();
    for (let i = 0; i < levels; i++) {
      const scale = preset.bloomScale / (2 ** i);
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      (this.down[i] ??= target()).setSize(w, h);
      if (i < levels - 1) (this.up[i] ??= target()).setSize(w, h);
    }
    for (const rt of this.streaks) rt.setSize(this.down[1].width, this.down[0].height);
  }

  private draw(material: THREE.ShaderMaterial, input: Target, output: Target | null) {
    material.uniforms.source.value = input.texture;
    material.uniforms.texel.value.set(1 / input.width, 1 / input.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(output);
    this.renderer.render(this.quad, this.camera);
  }

  render(params: {
    time: number; colors: ThemeColorSet; gallery: number; starScreenPos: THREE.Vector2; starVisibility: number;
    shockwave: number; cinemaMode: boolean; bloomStrength?: number; exposure?: number; audioEnergy?: number;
  }): void {
    this.draw(this.highlight, this.hdr, this.down[0]);
    for (let i = 1; i < this.down.length; i++) this.draw(this.shrink, this.down[i - 1], this.down[i]);
    let blurred = this.down[this.down.length - 1];
    for (let i = this.up.length - 1; i >= 0; i--) {
      this.expand.uniforms.detail.value = this.down[i].texture;
      this.draw(this.expand, blurred, this.up[i]);
      blurred = this.up[i];
    }
    let light = this.down[0];
    const streakUniforms = this.horizontal.uniforms;
    streakUniforms.tint.value.setRGB(1, 1, 1);
    streakUniforms.coating.value = 0;
    for (let i = 0; i < 4; i++) {
      streakUniforms.stridePx.value = i === 3 ? Math.min(28, light.width * .038) : i * i + 1;
      if (i === 3) {
        streakUniforms.tint.value.setRGB(1, .73, .42).lerp(params.colors.flareTint, .38);
        streakUniforms.coating.value = .68;
      }
      this.draw(this.horizontal, light, this.streaks[i % 2]);
      light = this.streaks[i % 2];
    }
    const u = this.final.uniforms;
    u.bloom.value = blurred.texture;
    u.flare.value = light.texture;
    u.time.value = params.time;
    u.gradeShadows.value = params.colors.gradeShadows;
    u.gradeLights.value = params.colors.gradeLights;
    u.gallery.value = params.gallery;
    u.star.value.copy(params.starScreenPos);
    u.visibility.value = params.starVisibility;
    u.tint.value.copy(params.colors.flareTint);
    u.shock.value = params.shockwave;
    u.strength.value = (params.bloomStrength ?? 1.15) * (1 + .12 * (params.audioEnergy ?? 0));
    u.exposure.value = params.exposure ?? 1;
    const dt = this.lastTime === undefined ? 1 : Math.max(0, params.time - this.lastTime);
    this.lastTime = params.time;
    u.bars.value = THREE.MathUtils.damp(u.bars.value, Number(params.cinemaMode), 7, dt);
    this.draw(this.final, this.hdr, null);
  }

  dispose(): void {
    for (const rt of [this.hdr, ...this.down, ...this.up, ...this.streaks]) rt.dispose();
    for (const shader of [this.highlight, this.shrink, this.expand, this.horizontal, this.final]) shader.dispose();
    this.quad.geometry.dispose();
  }
}
