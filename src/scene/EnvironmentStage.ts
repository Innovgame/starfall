import * as THREE from 'three';
import type { AudioReactiveData, QualityPreset, ThemeColorSet } from '../types';

const tau = Math.PI * 2;
const shared = `
  uniform float time, intro, morph, energy, shock, pixels, gain, wideSpan;
  uniform vec3 skyTop, skyBottom, auroraA, auroraB, galaxyBase, star, primary, secondary;
`;
const noise = `
  float hash(vec2 v) {
    vec3 p = fract(v.xyx * vec3(.1031,.103,.0973));
    p += dot(p,p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float field(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  float fbm(vec2 p) {
    float f = 0., weight = .52;
    for(int i=0;i<4;i++) {
      f += field(p) * weight;
      p = mat2(1.62,1.26,-1.26,1.62)*p + 4.3;
      weight *= .51;
    }
    return f;
  }`;

const skyVertex = `
  varying vec3 ray;
  void main() {
    ray = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position,1.);
    gl_Position = clip.xyww;
  }`;
const skyFragment = `${shared}${noise}
  varying vec3 ray;
  void main() {
    vec3 d = normalize(ray);
    vec2 st = d.xy + d.z * vec2(.51,.27);
    float cloud = fbm(st*4.4 + vec2(.006*time,0.));
    float vein = fbm(14.*st + cloud*2.6);
    float latitude = dot(d,normalize(vec3(-.46,.91,.17))) + (cloud-.5)*.29;
    float milky = exp(-abs(latitude)*7.) * pow(.42*cloud+.58*vein,3.);
    vec3 base = mix(skyBottom, skyTop, smoothstep(-.12,.78,d.y));
    vec3 cloudTint = mix(vec3(.23,.27,.75),galaxyBase,smoothstep(.1,.75,cloud));
    base += cloudTint * (.018 + .04*morph) * pow(cloud,2.);
    base += mix(primary, vec3(.42,.57,1.), vein) * milky * (.14 + .34*morph);
    gl_FragColor = vec4(base,1.);
  }`;

const auroraVertex = `${shared}
  uniform float layer;
  varying vec2 curtain;
  void main() {
    float a = uv.x * 6.2831853;
    float v = uv.y;
    float phase = a*4. + time*.13 + layer*1.7;
    float roll = sin(phase) + .44*sin(phase*2. + .35*time);
    float r = 44. + 8.*layer + 2.5*roll + 1.4*sin(11.*a + time*.3 + 2.*v);
    float y = 5.8 + 2.5*layer + 24.*v + (1.7+energy)*roll + 2.*cos(3.*a-time*.23);
    vec3 p = vec3(cos(a)*r,y,sin(a)*r);
    curtain = vec2(a, v);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
  }`;
const auroraFragment = `${shared}${noise}
  uniform float layer;
  varying vec2 curtain;
  void main() {
    float a = curtain.x, v = curtain.y;
    float x = a + .017*time + 1.8*layer + .026*sin(v*4. + a*6. + time*.21);
    vec2 p = vec2(sin(x),cos(x));
    float folds = fbm(p * 18. + v*.45);
    float fine = field(p*162. + v*.76);
    float h = v - .11*folds;
    float fade = smoothstep(-.003,.09,h) * (1.-smoothstep(.12,.88,h));
    float curtainLight = fade * (.055 + .945*folds*folds) * (.5 + .5*fine);
    vec3 c = mix(auroraA,auroraB, .5+.45*sin(5.*a + 3.*v + layer*3. + time*.1));
    gl_FragColor = vec4(c * curtainLight * (.094 + .032*energy) * (1.-.68*morph),1.);
  }`;

const floorVertex = `
  varying vec2 ground;
  varying vec3 sight;
  void main() {
    vec4 world = modelMatrix * vec4(position,1.);
    ground = world.xz;
    sight = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const floorFragment = `${shared}${noise}
  varying vec2 ground;
  varying vec3 sight;
  void main() {
    float r = length(ground);
    float ice = field(ground*vec2(4.,16.));
    float ripple = pow(.5+.5*cos(9.*r - 1.5*time + ice*1.7), 8.);
    float front = abs(r - 19.*(1.-shock));
    float ring = exp(-front*4.) * shock + exp(-abs(r - intro*23.)*4.) * (1.-smoothstep(.46,.91,intro));
    vec3 reflection = reflect(-normalize(sight),vec3(0.,1.,0.));
    vec3 center = normalize(vec3(-ground.x,4.,-ground.y));
    float specular = pow(max(0.,dot(reflection,center)), 17.) * (.3+.7*ice);
    float pool = exp(-r*r*.05);
    vec3 color = galaxyBase * (.012 + .073*pool + ripple*.052*exp(-.13*r));
    color += secondary * (.058*specular + .092*exp(-r*.72) + .55*ring);
    color *= (1.-smoothstep(9.*wideSpan,21.9*wideSpan,r)) * (1.-.96*morph);
    gl_FragColor = vec4(color,1.);
  }`;

const clouds = ['pool', 'stars', 'snow'] as const;
type Cloud = typeof clouds[number];
const pointVertex = `${shared}
  varying vec3 glow;
  varying float bokeh;
  void main() {
    vec3 p = position;
    float seed = p.z;
    float phase = seed * 128. + time*(.53+fract(seed*91.));
    float twinkle = pow(.5+.5*sin(phase),5.);
    float diameter;
    bokeh = 0.;
    #ifdef POOL
      float r = .22 + 15.*wideSpan*pow(p.x,1.55);
      float a = p.y + 1.72*log(r) + .45*time/(1.+.17*r);
      p = vec3(r*cos(a),-6.+.08*seed+.07*sin(a*3.+time)*seed,r*sin(a));
      float fade = (1.-smoothstep(5.*wideSpan,15.*wideSpan,r)) * (1.-morph);
      glow = mix(galaxyBase,secondary,seed*seed) * (.135 + 1.1*twinkle) * gain * fade;
      diameter = .026 + .078*seed;
    #elif defined(STARS)
      float cy = p.y*2.-1.;
      float sy = sqrt(max(0.,1.-cy*cy));
      p = vec3(sy*cos(6.283185*p.x),cy,sy*sin(6.283185*p.x))*(77.+32.*seed);
      glow = mix(vec3(.46,.66,1.),star,fract(seed*15.)) * (.25+1.3*twinkle);
      diameter = .105 + .46*pow(seed,4.);
    #else
      float y = mod(34.*p.y - time*(.59 + fract(seed*17.)*.95),34.) - 8.;
      float r = 33.*wideSpan*sqrt(p.x);
      float a = seed*6.283185;
      p = vec3(cos(a)*r + 1.2*sin(time*.44+y*.34+a),y,sin(a)*r + .9*cos(phase*.41+y*.33));
      glow = mix(vec3(.68,.81,1.),star,seed) * (.115+.38*twinkle) * smoothstep(-7.,-5.8,y) * (1.-.79*morph);
      diameter = .038 + .084*fract(seed*43.);
    #endif
    vec4 mv = modelViewMatrix*vec4(p,1.);
    gl_Position = projectionMatrix*mv;
    float d = max(.25,-mv.z);
    #ifdef SNOW
      bokeh = 1.-smoothstep(3.,14.,d);
      glow *= smoothstep(.6,3.,d) * (1.-.91*bokeh);
      diameter *= 1.+2.6*bokeh;
    #endif
    float size = pixels * diameter / d;
    gl_PointSize = clamp(size,1.2,72.);
    glow *= min(1.,size/1.2);
  }`;
const pointFragment = `
  varying vec3 glow;
  varying float bokeh;
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    float r2 = dot(p,p);
    float lens = (1.-smoothstep(.57,1.,r2))*(.58+.47*r2);
    float core = exp(-7.*r2) + .1*exp(-2.8*r2);
    gl_FragColor = vec4(glow * mix(core,lens,bokeh),1.);
  }`;

const meteorVertex = `${shared}
  uniform float indexSeed;
  varying vec2 trail;
  varying float fade;
  void main() {
    float age = fract((time + indexSeed*4.41) / (9. + indexSeed*1.67)) * 5.;
    float azimuth = indexSeed*2.4 - 1.57;
    vec3 dir = vec3(cos(azimuth),0.,sin(azimuth));
    vec3 tangent = vec3(-dir.z,0.,dir.x);
    float t = age - (1.-uv.x)*.35;
    vec3 p = 53.*dir + (40.*t - 21.)*tangent;
    p.y = 24.-21.*t + sin(indexSeed*7.)*7. + position.y;
    trail = uv;
    fade = smoothstep(0.,.13,age)*(1.-smoothstep(.6,1.,age));
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;
const meteorFragment = `${shared}
  varying vec2 trail;
  varying float fade;
  void main() {
    float x = 1.-trail.x;
    float y = abs(trail.y-.5);
    float head = exp(-length(vec2(x*16.,y))*13.);
    float line = exp(-y*(22.+26.*x))*pow(trail.x,2.);
    gl_FragColor = vec4(mix(auroraB,star,trail.x) * (line*1.65+head*7.) * fade,1.);
  }`;

function seeds(count: number, spiral: boolean) {
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[3*i] = Math.random();
    data[3*i+1] = spiral ? (i % 4) * tau / 4 + (Math.random() + Math.random() - 1) * .79 : Math.random();
    data[3*i+2] = Math.random();
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3));
}

export class EnvironmentStage {
  readonly group = new THREE.Group();
  private readonly particles = new Map<Cloud, THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>();
  private readonly uniforms = {
    time: { value: 0 }, intro: { value: 0 }, morph: { value: 0 }, energy: { value: 0 }, shock: { value: 0 },
    pixels: { value: 720 }, gain: { value: 1 }, wideSpan: { value: 1 }, skyTop: { value: new THREE.Color() }, skyBottom: { value: new THREE.Color() },
    auroraA: { value: new THREE.Color() }, auroraB: { value: new THREE.Color() }, galaxyBase: { value: new THREE.Color() },
    star: { value: new THREE.Color() }, primary: { value: new THREE.Color() }, secondary: { value: new THREE.Color() },
  };

  constructor(preset: QualityPreset, colors: ThemeColorSet) {
    this.setColors(colors);
    const shader = (vertexShader: string, fragmentShader: string, extra: Record<string, THREE.IUniform> = {}) =>
      new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, ...extra }, vertexShader, fragmentShader, toneMapped: false,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
      });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(130, 48, 32), new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, toneMapped: false,
      vertexShader: skyVertex, fragmentShader: skyFragment,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -100;
    this.group.add(sky);
    for (const layer of [0, 1]) {
      const aurora = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 192, 16), shader(auroraVertex, auroraFragment, { layer: { value: layer } }));
      aurora.frustumCulled = false;
      this.group.add(aurora);
    }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(38, 128), shader(floorVertex, floorFragment));
    floor.position.y = -6.05;
    floor.rotation.x = -Math.PI / 2;
    this.group.add(floor);
    for (const name of clouds) {
      const material = shader(pointVertex, pointFragment);
      material.defines = { [name.toUpperCase()]: 1 };
      const points = new THREE.Points(new THREE.BufferGeometry(), material);
      points.frustumCulled = false;
      points.onBeforeRender = (renderer, _, camera) => {
        this.uniforms.pixels.value = (renderer.getRenderTarget()?.height ?? renderer.domElement.height) * .5 * camera.projectionMatrix.elements[5];
      };
      this.particles.set(name, points);
      this.group.add(points);
    }
    for (let i = 0; i < 5; i++) {
      const meteor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.6), shader(meteorVertex, meteorFragment, { indexSeed: { value: i } }));
      meteor.frustumCulled = false;
      this.group.add(meteor);
    }
    this.rebuild(preset);
  }

  private setColors(colors: ThemeColorSet) {
    for (const key of ['skyTop', 'skyBottom', 'auroraA', 'auroraB', 'galaxyBase', 'star', 'primary', 'secondary'] as const) {
      this.uniforms[key].value = colors[key];
    }
  }

  rebuild(preset: QualityPreset): void {
    const counts = { pool: preset.galaxyParticles, stars: preset.starfieldCount, snow: preset.snowParticles };
    this.uniforms.gain.value = 26000 / Math.max(1, counts.pool);
    for (const [name, points] of this.particles) {
      points.geometry.dispose();
      points.geometry = seeds(counts[name], name === 'pool');
    }
  }

  update(params: {
    time: number; dt: number; introProgress: number; morph: number; colors: ThemeColorSet; audio: AudioReactiveData; shockwave: number; wideSpan?: number;
  }): void {
    this.setColors(params.colors);
    const u = this.uniforms;
    u.time.value = params.time;
    u.intro.value = params.introProgress;
    u.morph.value = params.morph;
    u.energy.value = params.audio.energy;
    u.shock.value = params.shockwave;
    u.wideSpan.value = params.wideSpan ?? 1;
  }

  dispose(): void {
    this.group.traverse(child => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
    });
    this.particles.clear();
    this.group.clear();
  }
}
