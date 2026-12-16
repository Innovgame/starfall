import * as THREE from 'three';
import type { SoundEngineAPI } from '../../contracts';
import type { AudioReactiveData, BlessingConfig, QualityPreset, ThemeColorSet } from '../../types';

const BAY = -5.85;
const TAU = 2 * Math.PI;
const { sin, cos, random, exp, sqrt } = Math;
const { clamp, smoothstep } = THREE.MathUtils;
const jitter = (r: number) => (random() * 2 - 1) * r;
const gold = new THREE.Color(1, 0.52, 0.115);
const ivory = new THREE.Color(1, 0.85, 0.54);
const jewels = [0xff2459, 0x43dfff, 0xab64ff, 0x34ffac, 0xff689a, 0x538aff].map((c) => new THREE.Color(c));

type Frame = {
  time: number;
  dt: number;
  colors: ThemeColorSet;
  audio: AudioReactiveData;
  wideSpan: number;
  camera: THREE.PerspectiveCamera;
};

const lights = `
  uniform vec3 uFlashPos[6];
  uniform vec4 uFlashColor[6];
  uniform float uClock;
`;
const noise = `
  uniform sampler2D uNoise;
  float n(vec2 p) { return texture2D(uNoise,p/128.0).r; }
  float fbm(vec2 p) {
    mat2 rot = mat2(1.68,1.26,-1.26,1.68);
    float f = 0.54*n(p);
    p = rot*p;
    f += 0.27*n(p);
    p = rot*p;
    return f + 0.13*n(p) + 0.06*n(rot*p);
  }
`;
const surface = `
  varying vec3 vWorld;
  varying vec2 vUv;
  void main(){
    vUv = uv;
    vec4 world = modelMatrix*vec4(position,1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix*viewMatrix*world;
  }
`;
const sky =
  lights +
  noise +
  `
  varying vec3 vWorld;
  uniform vec3 uTint;
  float hash(vec2 p){
    vec3 q = fract(p.xyx * vec3(0.1031,0.103,0.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  void main(){
    vec3 ray = normalize(vWorld-cameraPosition);
    vec2 p = vec2(atan(ray.x,-ray.z),ray.y);
    float haze = exp(-abs(ray.y+0.12)*5.5);
    float cloud = smoothstep(0.29,0.81,fbm(p*vec2(7.0,19.0)-vec2(uClock*0.024,0.0)));
    vec3 c = vec3(0.003,0.005,0.024) + vec3(0.025,0.042,0.093)*haze;
    c += (uTint*0.23+vec3(0.018,0.012,0.035))*haze*cloud;
    vec2 cell = p*181.0;
    float id = hash(floor(cell));
    vec2 offset = fract(cell)-0.23-0.54*vec2(hash(floor(cell)+4.0),hash(floor(cell)+5.0));
    float star = exp(-dot(offset,offset)*68.0)*smoothstep(0.95,1.0,id);
    c += vec3(0.69,0.83,1.0)*star*(0.7+0.3*sin(1317.0*id+uClock*1.4))*(1.0-haze);
    for(int i=0;i<6;++i){
      vec3 d = ray-normalize(uFlashPos[i]-cameraPosition);
      float fall = 1.0/(1.0+dot(d,d)*62.0);
      c += uFlashColor[i].rgb*uFlashColor[i].a*fall*fall*(0.09+0.38*cloud);
    }
    gl_FragColor = vec4(c,1.0);
  }
`;

// Bake both layers of buildings into one linear atlas. The bay samples the same
// windows by intersecting a perturbed, reflected camera ray with the quay.
function skylineAtlas() {
  const w = 4096,
    h = 336;
  const pixels = new Uint8Array(w * h * 4);
  const rect = (x: number, y: number, width: number, height: number, r: number, g: number, b: number) => {
    for (let j = y; j < Math.min(y + height, h); j++) {
      for (let i = Math.max(0, x); i < Math.min(x + width, w); i++) {
        const k = (j * w + i) * 4;
        pixels[k] = r;
        pixels[k + 1] = g;
        pixels[k + 2] = b;
        pixels[k + 3] = 255;
      }
    }
  };
  for (const back of [true, false]) {
    for (let x = 0; x < w;) {
      const width = 14 + Math.floor(random() * 42);
      const height = Math.floor(
        16 + (back ? 48 : 0) + random() ** 2 * (back ? 110 : 72) + (back && random() < 0.09 ? 112 : 0),
      );
      const sapphire = random() < 0.38;
      rect(x, 0, width, height, back ? 3 : 1, back ? 5 : 2, back ? 13 : 6);
      rect(x, 0, 4, height, 2, 4, 10);
      if (height > 130) {
        rect(x + 4, height, width - 8, 8, 3, 6, 14);
        const cx = x + (width >> 1);
        rect(cx, height + 8, 2, 15, 6, 10, 19);
        rect(cx - 1, height + 22, 4, 3, 255, 5, 8);
        rect(x + 1, 3, 1, height - 3, sapphire ? 7 : 72, 37, sapphire ? 136 : 13);
      }
      for (let j = 6; j < height - 4; j += 5) {
        const density = random() * 0.63;
        for (let i = x + 4; i < x + width - 3; i += 4) {
          if (random() > density) continue;
          const v = 26 + random() ** 2 * 195;
          if (sapphire) rect(i, j, 2, 2, v * 0.22, v * 0.53, v);
          else rect(i, j, 2, 2, v, v * 0.61, v * 0.25);
        }
      }
      x += width + Math.floor(random() * 6);
    }
  }
  rect(0, 0, w, 4, 7, 8, 17);
  rect(0, 3, w, 1, 169, 81, 26);
  for (let i = 0; i < w; i += 13) rect(i, 3, 3, 3, 255, 197, 112);
  const map = new THREE.DataTexture(pixels, w, h);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
const city = `
  uniform sampler2D uCity;
  uniform float uClock;
  varying vec2 vUv;
  void main(){
    vec4 c = texture2D(uCity,vUv);
    if(c.a < 0.25) discard;
    float blink = smoothstep(0.55,0.98,sin(uClock*3.4+vUv.x*81.0));
    if(c.r>c.g*4.0) c.rgb *= 0.25+blink*3.0;
    c.rgb += vec3(1.2,0.53,0.18)*exp(-abs(vUv.y-0.012)*255.0);
    gl_FragColor = vec4(c.rgb,1.0);
  }
`;
const water =
  lights +
  noise +
  `
  varying vec3 vWorld;
  uniform sampler2D uCity;
  uniform float uFalls, uSpan, uPulse;
  uniform vec3 uDroneColor;
  void main(){
    vec2 p = vWorld.xz;
    vec2 flow = vec2(0.31,-0.78)*uClock;
    vec2 uv = p*vec2(0.82,4.3);
    vec2 slope = texture2D(uNoise,(uv+flow)/128.0).rg-0.5;
    slope += 0.57*(texture2D(uNoise,(uv*2.7-flow*1.8)/128.0).rg-0.5);
    slope += 0.26*(texture2D(uNoise,(uv*6.2+flow.yx*2.1)/128.0).rg-0.5);
    vec3 normalW = normalize(vec3(slope.x*0.15,1.0,slope.y*0.16));
    vec3 viewRay = normalize(vWorld-cameraPosition);
    vec3 mirror = reflect(viewRay,normalW);
    vec3 flatRay = reflect(viewRay,vec3(0.0,1.0,0.0));
    vec3 quay = vWorld+mirror*max(0.0,(34.0+p.y)/max(0.08,-mirror.z));
    vec2 st = vec2(quay.x/112.0+0.5,(quay.y+5.85)/9.2);
    float glint = smoothstep(-0.24,0.49,slope.y);
    vec3 c = vec3(0.003,0.008,0.025)*(1.0+glint);
    c += texture2D(uCity,clamp(st,0.0,1.0)).rgb*(0.24+glint*0.66)*step(0.0,st.y);
    c += vec3(0.068,0.043,0.021)*exp(-max(0.0,st.y)*2.8)*glint;
    for(int i=0;i<6;++i){
      vec3 d = normalize(uFlashPos[i]-vWorld);
      float along = dot(d.xz,flatRay.xz);
      float across = d.x*flatRay.z-d.z*flatRay.x+slope.x*0.136;
      float rise = d.y-mirror.y;
      float streak = 1.0/(1.0+across*across*175.0+rise*rise*7.0);
      float column = exp(-abs(across)*19.0)*(0.025+0.23*glint*glint);
      c += uFlashColor[i].rgb*uFlashColor[i].a*(streak*streak*(0.16+1.4*glint)+column)*smoothstep(0.0,0.34,along);
    }
    float x = p.x+mirror.x*(p.y+12.0)/max(0.08,-mirror.z);
    c += uDroneColor*(0.021+0.042*uPulse)*exp(-0.024*x*x)*glint;
    c += vec3(1.0,0.51,0.095)*uFalls*(0.04+0.31*glint*glint)*n(vec2(x*6.0,uClock))*
         (1.0-smoothstep(0.8,1.04,abs(x)/uSpan));
    float fog = smoothstep(31.0,34.0,-p.y);
    float fade = max(smoothstep(53.0,69.5,abs(p.x)),smoothstep(34.0,41.0,-p.y));
    gl_FragColor = vec4(mix(c,vec3(0.038,0.048,0.099),fog*0.44),1.0-fade);
  }
`;

// Each instance stores a launch state. Evaluate the same trajectory at earlier
// times down the strip, so a long exposure stays continuous even at low FPS.
const sparkVertex = `
  uniform float uClock, uPixels;
  attribute vec4 originTime, velocityLife, tintSize, physics;
  varying vec3 vColor, vCoord;
  varying float vSeed;
  void main(){
    float age = uClock-originTime.w;
    if(age<0.0 || age>=velocityLife.w){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
    float seed = fract(dot(velocityLife.xyz,vec3(13.71,31.48,17.59)));
    float life = age/velocityLife.w;
    float tail = position.z>0.5 ? 0.0 : position.y;
    float t = age-min(physics.z,age)*tail;
    float drag = physics.x;
    float decay = exp(-t*drag);
    vec3 p = originTime.xyz+velocityLife.xyz*((1.0-decay)/drag);
    p.y -= physics.y*t*t*0.5;
    float wind = step(0.0,physics.w)*t*t*0.043;
    p.xz += wind*vec2(1.0+sin(seed*43.0+t*3.0),cos(t*2.8+seed*37.0));
    vec4 eye = modelViewMatrix*vec4(p,1.0);
    vec3 velocity = velocityLife.xyz*decay-vec3(0.0,t*physics.y,0.0);
    vec2 dir = (modelViewMatrix*vec4(velocity,0.0)).xy;
    vec2 side = vec2(-dir.y,dir.x)/max(length(dir),0.001);
    float pixel = max(0.0,-eye.z)/uPixels;
    float size = max(tintSize.a,1.65*pixel);
    if(position.z>0.5) eye.xy += position.xy*size;
    else eye.xy += side*position.x*max(0.88*pixel,0.28*size)*(1.0-0.57*tail);
    float shimmer = sin(t*39.0+seed*92.0);
    float glitter = mix(1.0,0.28+1.14*pow(0.5+0.5*shimmer,3.0),smoothstep(0.26,0.8,life));
    if(physics.w>1.5) glitter = mix(1.0,0.025+1.52*step(0.5,shimmer),smoothstep(0.18,0.48,life));
    if(physics.w<0.0) glitter = 1.0;
    float fade = 1.0-smoothstep(0.62,1.0,life);
    if(physics.w<0.0) fade = 1.0;
    vColor = mix(tintSize.rgb,vec3(1.0,0.88,0.66),0.76*exp(-age*8.0));
    vColor *= glitter*fade*smoothstep(-5.85,-5.68,p.y);
    vCoord = position;
    vSeed = seed + uClock*0.9;
    gl_Position = projectionMatrix*eye;
  }
`;
const sparkFragment = `
  varying vec3 vColor, vCoord;
  varying float vSeed;
  void main(){
    float intensity;
    if(vCoord.z>0.5){
      float r2 = dot(vCoord.xy,vCoord.xy);
      intensity = 2.35*exp(-r2*8.0)+0.39*exp(-r2*3.6);
    }else{
      float grain = 0.8+0.2*sin(137.0*vCoord.y+vSeed*51.0);
      intensity = 0.97*grain*(1.0-vCoord.x*vCoord.x)*pow(max(0.0,1.0-vCoord.y),1.6);
    }
    gl_FragColor = vec4(vColor*intensity,1.0);
  }
`;
const smokeVertex =
  lights +
  `
  attribute vec4 originTime, velocityLife;
  varying vec2 vP;
  varying vec4 vScatter;
  varying float vPhase;
  void main(){
    float t = uClock-originTime.w;
    float life = t/velocityLife.w;
    if(t<0.0 || life>=1.0){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
    vec3 p = originTime.xyz + velocityLife.xyz*(1.0-exp(-t*1.28)) + vec3(0.32,0.086,0.03)*t;
    vec3 radiance = vec3(0.033,0.036,0.056);
    for(int i=0;i<6;++i){
      vec3 d = uFlashPos[i]-p;
      radiance += uFlashColor[i].rgb*uFlashColor[i].a*1.45/(1.0+dot(d,d)*0.082);
    }
    float a = t*0.085+velocityLife.x*8.0;
    vP = mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy;
    vPhase = velocityLife.z*17.0+t*0.18;
    vScatter = vec4(radiance,0.185*smoothstep(0.0,0.24,t)*(1.0-smoothstep(0.12,1.0,life)));
    vec4 eye = modelViewMatrix*vec4(p,1.0);
    eye.xy += position.xy*(0.68+sqrt(t)*0.94);
    gl_Position = projectionMatrix*eye;
  }
`;
const smokeFragment =
  noise +
  `
  varying vec2 vP;
  varying vec4 vScatter;
  varying float vPhase;
  void main(){
    float shape = max(0.0,1.0-dot(vP,vP));
    float f = fbm(vP*3.4+vec2(vPhase,0.43*vPhase));
    gl_FragColor = vec4(vScatter.rgb,vScatter.a*shape*shape*smoothstep(0.2,0.82,f));
  }
`;

class Emitter {
  readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data: THREE.InstancedInterleavedBuffer;
  private cursor = 0;
  private dirty = 0;

  constructor(
    private capacity: number,
    segments: number,
  ) {
    const xyz = [-1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1];
    const indices = [0, 1, 2, 2, 1, 3];
    if (segments) {
      for (let i = 0; i <= segments; i++) {
        const k = xyz.length / 3;
        xyz.push(-1, i / segments, 0, 1, i / segments, 0);
        if (i < segments) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    this.geometry.setIndex(indices);
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    this.geometry.instanceCount = 0;
    const stride = segments ? 16 : 8;
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * stride), stride, 1);
    this.data.setUsage(THREE.DynamicDrawUsage);
    const names = ['originTime', 'velocityLife', 'tintSize', 'physics'];
    for (let i = 0; i < stride / 4; i++) {
      this.geometry.setAttribute(names[i], new THREE.InterleavedBufferAttribute(this.data, 4, i * 4));
    }
  }

  emit(
    p: THREE.Vector3,
    birth: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    tint?: THREE.Color,
    size = 0.07,
    drag = 1.2,
    gravity = 2.4,
    trail = 0.35,
    style = 0,
  ) {
    const a = this.data.array,
      k = this.cursor * this.data.stride;
    a[k] = p.x;
    a[k + 1] = p.y;
    a[k + 2] = p.z;
    a[k + 3] = birth;
    a[k + 4] = vx;
    a[k + 5] = vy;
    a[k + 6] = vz;
    a[k + 7] = life;
    if (tint) {
      a[k + 8] = tint.r;
      a[k + 9] = tint.g;
      a[k + 10] = tint.b;
      a[k + 11] = size;
      a[k + 12] = drag;
      a[k + 13] = gravity;
      a[k + 14] = trail;
      a[k + 15] = style;
    }
    this.cursor = (this.cursor + 1) % this.capacity;
    this.dirty++;
    this.geometry.instanceCount = Math.min(this.capacity, this.geometry.instanceCount + 1);
  }

  flush() {
    if (!this.dirty) return;
    const stride = this.data.stride;
    const count = Math.min(this.capacity, this.dirty);
    const head = Math.min(this.cursor, count);
    if (head) this.data.addUpdateRange((this.cursor - head) * stride, head * stride);
    if (count > head)
      this.data.addUpdateRange((this.capacity - count + head) * stride, (count - head) * stride);
    this.data.needsUpdate = true;
    this.dirty = 0;
  }

  clear() {
    this.geometry.instanceCount = this.dirty = this.cursor = 0;
    this.data.clearUpdateRanges();
  }
}

const droneVertex = `
  attribute float seed;
  uniform float uClock, uPixels, uPulse, uWave, uReveal, uLantern;
  uniform vec3 uDroneColor;
  varying vec3 vColor;
  void main(){
    float t = seed*38.0+uClock;
    vec3 p = position + 0.034*vec3(sin(t),cos(t*1.34),sin(t*0.72));
    float sweep = exp(-pow(abs(p.x-uWave)*0.77,2.0));
    float blink = pow(max(0.0,sin(5.1*t+seed*56.0)),12.0);
    vec3 base = mix(uDroneColor,vec3(1.0,0.85,0.49),smoothstep(-2.4,2.4,p.y));
    float silk = (1.0-smoothstep(1.1,1.38,abs(p.y)))*(1.0-smoothstep(1.4,1.7,abs(p.x)));
    base = mix(base,vec3(1.0,0.055,0.012),silk*uLantern);
    vColor = mix(base,vec3(1.0,0.7,0.2),sweep)*(1.08+0.38*uPulse+0.72*blink+1.12*sweep)*uReveal;
    vec4 mv = modelViewMatrix*vec4(p,1.0);
    gl_Position = projectionMatrix*mv;
    gl_PointSize = max(2.0, (0.132+0.04*blink+0.046*sweep)*uPixels/max(1.0,-mv.z));
  }
`;
const droneFragment = `
  varying vec3 vColor;
  void main(){
    vec2 d = gl_PointCoord*2.0-1.0;
    float r = dot(d,d);
    gl_FragColor = vec4(vColor*(1.3*exp(-7.0*r)+0.12*exp(-3.0*r)),1.0);
  }
`;

function lantern(count: number) {
  const points = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = TAU * random(),
      f = i / count;
    if (f < 0.54) {
      const t = jitter(1.22),
        theta = (TAU * (i % 24)) / 24;
      points.set([1.52 * cos(t) * sin(theta), 1.41 * sin(t), 1.52 * cos(t) * cos(theta)], i * 3);
    } else if (f < 0.69) {
      points.set([0.62 * cos(a), (i % 2 ? -1 : 1) * (1.37 + jitter(0.1)), 0.62 * sin(a)], i * 3);
    } else if (f < 0.76) {
      points.set([0.15 * cos(a), -1.47 - random() * 0.86, 0.15 * sin(a)], i * 3);
    } else {
      const r = i % 2 ? 2.41 : 2.26;
      points.set([r * cos(a), r * sin(a), 0.53 * cos(a)], i * 3);
    }
  }
  return points;
}

function lettering(text: string, count: number) {
  if (typeof document === 'undefined') return lantern(count);
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 320;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return lantern(count);
  ctx.font = 'bold 240px "PingFang SC", "Microsoft YaHei", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 768, 160, 1490);
  const pixels = ctx.getImageData(0, 0, 1536, 320).data;
  const ink: number[] = [];
  let left = 1536,
    right = 0,
    top = 320,
    bottom = 0;
  for (let x = 0; x < 1536; x += 2)
    for (let y = 0; y < 320; y += 2) {
      if (pixels[(y * 1536 + x) * 4 + 3] < 120) continue;
      ink.push(x, y);
      left = Math.min(x, left);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  if (!ink.length) return lantern(count);
  const scale = Math.min(18.5 / (right - left + 2), 4.52 / (bottom - top + 2));
  const target = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = 2 * Math.floor(((i + random()) * ink.length) / (2 * count));
    const x = (ink[k] - (left + right) * 0.5) * scale;
    target.set([x, ((top + bottom) * 0.5 - ink[k + 1]) * scale, jitter(0.088) - x * x * 0.009], i * 3);
  }
  return target;
}

const kinds = [
  'willow',
  'brocade',
  'jewel',
  'crossette',
  'saturn',
  'strobe',
  'heart',
  'star',
  'palm',
  'dahlia',
] as const;
type Kind = (typeof kinds)[number];
type Shell = { pos: THREE.Vector3; kind: Kind; color: THREE.Color; power: number; at: number };

export class NewYearFireworksStage {
  readonly group = new THREE.Group();
  private readonly positions = Array.from({ length: 6 }, () => new THREE.Vector3());
  private readonly flashes = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0));
  private readonly atlas = skylineAtlas();
  private readonly noiseMap = new THREE.DataTexture(
    Uint8Array.from({ length: 128 * 128 * 4 }, () => random() * 256),
    128,
    128,
  );
  private readonly uniforms = {
    uClock: { value: 0 },
    uPixels: { value: 1000 },
    uSpan: { value: 16 },
    uFalls: { value: 0 },
    uFlashPos: { value: this.positions },
    uFlashColor: { value: this.flashes },
    uNoise: { value: this.noiseMap },
    uCity: { value: this.atlas },
    uTint: { value: new THREE.Color() },
    uPulse: { value: 0 },
    uWave: { value: -14 },
    uReveal: { value: 1 },
    uLantern: { value: 0 },
    uDroneColor: { value: new THREE.Color() },
  };
  private readonly focus = new THREE.Vector3(0, 6, -12);
  private readonly viewport = new THREE.Vector4();
  private readonly launches: Shell[] = [];
  private readonly bursts: Shell[] = [];
  private sparks!: Emitter;
  private smoke!: Emitter;
  private drones!: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private from!: Float32Array;
  private target!: Float32Array;
  private text = '新年快乐';
  private formation = 0;
  private morph = 0;
  private wave = 0;
  private clock = 0;
  private nextLaunch = 0;
  private nextFalls = 0;
  private falls = -10;
  private sequence = 0;
  private span = 1;
  private density = 1;
  private flash = 0;
  private shock = 0;
  private colors: ThemeColorSet;
  private readonly sound: SoundEngineAPI;

  constructor(preset: QualityPreset, colors: ThemeColorSet, sound: SoundEngineAPI) {
    this.colors = colors;
    this.sound = sound;
    this.group.name = '新年盛典烟花';
    this.noiseMap.wrapS = this.noiseMap.wrapT = THREE.RepeatWrapping;
    this.noiseMap.magFilter = this.noiseMap.minFilter = THREE.LinearFilter;
    this.noiseMap.needsUpdate = true;
    this.rebuild(preset);
  }

  private layer(
    name: string,
    geometry: THREE.BufferGeometry,
    vertexShader: string,
    fragmentShader: string,
    order: number,
    options: THREE.ShaderMaterialParameters = {},
  ) {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      toneMapped: false,
      depthWrite: false,
      ...options,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  rebuild(preset: QualityPreset): void {
    this.releaseLayers();
    const level = (['low', 'medium', 'high', 'ultra'] as const).indexOf(preset.id);
    this.density = [0.62, 0.8, 1, 1.18][level];
    const dome = this.layer('Midnight', new THREE.SphereGeometry(140, 48, 32), surface, sky, -100, {
      side: THREE.BackSide,
      depthTest: false,
    });
    dome.onBeforeRender = (renderer) => {
      renderer.getCurrentViewport(this.viewport);
      this.uniforms.uPixels.value = this.viewport.w * this.focalLength;
    };
    this.layer('Waterfront', new THREE.PlaneGeometry(112, 9.2), surface, city, -90, {
      depthWrite: true,
    }).position.set(0, BAY + 4.6, -34);
    const bay = this.layer('Victoria Bay', new THREE.PlaneGeometry(140, 78), surface, water, -60, {
      transparent: true,
      depthWrite: true,
    });
    bay.rotation.x = -Math.PI / 2;
    bay.position.set(0, BAY, -2);
    this.smoke = new Emitter([260, 310, 365, 420][level], 0);
    this.sparks = new Emitter(
      Math.min(preset.fireworkMaxParticles, Math.round(12500 * this.density)),
      [5, 7, 9, 11][level],
    );
    const additive = { transparent: true, blending: THREE.AdditiveBlending };
    this.layer('Drifting smoke', this.smoke.geometry, smokeVertex, smokeFragment, -30, additive);
    this.layer('Pyrotechnics', this.sparks.geometry, sparkVertex, sparkFragment, 10, {
      ...additive,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const count = [3200, 3600, 4100, 4500][level];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    geo.setAttribute('seed', new THREE.BufferAttribute(Float32Array.from({ length: count }, random), 1));
    this.drones = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: droneVertex,
        fragmentShader: droneFragment,
        depthWrite: false,
        toneMapped: false,
        ...additive,
      }),
    );
    this.drones.name = '祈福星灯';
    this.drones.position.set(0, 6.28, -12);
    this.drones.frustumCulled = false;
    this.drones.renderOrder = 5;
    this.group.add(this.drones);
    this.replayOpening();
  }

  private focalLength = 1.2;

  setBlessing(blessing: BlessingConfig): void {
    const value = blessing.fireworkText.trim() || '新年快乐';
    if (this.text === value) return;
    this.text = value;
    if (this.formation === 1) this.arrange(1);
  }

  private arrange(index: number, opening = false) {
    const pos = this.drones.geometry.getAttribute('position');
    this.formation = index;
    this.morph = this.wave = this.clock;
    this.target =
      index === 2
        ? lantern(pos.count)
        : lettering(['2027', this.text, '', 'HAPPY NEW YEAR'][index], pos.count);
    this.from = new Float32Array(opening ? this.target : pos.array);
    if (opening) {
      for (let i = 0; i < this.from.length; i += 3) {
        this.from[i + 1] += jitter(0.85);
        this.from[i + 2] += jitter(1.4);
      }
      pos.array.set(this.from);
      pos.needsUpdate = true;
    }
  }

  cycleDroneFormation(): string {
    this.arrange((this.formation + 1) % 4);
    return ['迎新 2027', this.text, '祈福星灯', '新年快乐 · HAPPY NEW YEAR'][this.formation];
  }

  private updateDrones(dt: number) {
    if (this.clock - this.morph >= 14) this.cycleDroneFormation();
    const t = this.clock - this.morph;
    const u = this.uniforms;
    u.uReveal.value = 0.26 + 0.74 * smoothstep(this.clock, 0, 1.3);
    u.uLantern.value = THREE.MathUtils.damp(u.uLantern.value, Number(this.formation === 2), 3, dt);
    const waveAge = this.clock - this.wave;
    u.uWave.value = -13 + 26 * (waveAge < 2.4 ? (waveAge % 1.2) / 1.2 : 1);
    if (t - dt > 2.4) return;
    const attr = this.drones.geometry.getAttribute('position');
    for (let i = 0; i < this.target.length; i += 3) {
      const f = smoothstep(t, 0.38 + this.target[i] * 0.036, 1.94 + this.target[i] * 0.036);
      const arc = 4 * f * (1 - f);
      for (let j = i; j < i + 3; j++) attr.array[j] = this.from[j] * (1 - f) + this.target[j] * f;
      attr.array[i + 1] += arc * sin(i * 17.3) * 0.86;
      attr.array[i + 2] += arc * cos(i * 8.3) * 2.7;
    }
    attr.needsUpdate = true;
  }

  private queue(delay: number, x: number, y: number, kind: Kind, color: THREE.Color, power = 1) {
    this.launches.push({
      at: this.clock + delay,
      pos: new THREE.Vector3(x, y, -4 + jitter(3)),
      kind,
      color,
      power,
    });
  }

  replayOpening(): void {
    this.sparks.clear();
    this.smoke.clear();
    this.launches.length = this.bursts.length = 0;
    this.clock = this.sequence = this.flash = this.shock = 0;
    this.falls = -10;
    this.nextFalls = 8;
    this.nextLaunch = 1.65;
    for (const f of this.flashes) f.w = 0;
    this.focus.set(0, 6, -12);
    this.arrange(0, true);
    this.queue(0, -8.4, 4.9, 'brocade', gold, 1.14);
    this.queue(0.16, 8.4, 4.3, 'jewel', jewels[0]);
    this.queue(0.55, -4.3, 1.2, 'saturn', jewels[1], 0.78);
    this.queue(0.92, 5.2, 1.8, 'willow', gold, 0.93);
  }

  triggerGrandSalvo(blessing?: BlessingConfig): void {
    if (blessing) {
      this.setBlessing(blessing);
      if (this.formation !== 1 || this.morph !== this.clock) this.arrange(1);
    }
    this.falls = this.wave = this.clock;
    this.nextFalls = this.clock + 22;
    this.nextLaunch = this.clock + 2.9;
    for (const side of [-1, 1]) {
      this.queue(0, side * 11, 2, 'willow', gold, 0.93);
      this.queue(0.24, side * 7, 4.4, 'jewel', side < 0 ? jewels[1] : this.colors.primary, 1.05);
      this.queue(0.56, side * 3.8, 0.42, 'strobe', ivory, 0.68);
      this.queue(1.18, side * 10, 6.1, 'brocade', gold, 1.16);
      this.queue(1.67, side * 6.5, 2.2, 'crossette', jewels[2], 0.86);
    }
    this.queue(1.88, 0, 2.5, 'heart', jewels[0], 1.14);
  }

  launchShellToward(worldPos: THREE.Vector3, colors: ThemeColorSet): void {
    const pos = worldPos.clone();
    pos.y = Math.max(BAY + 0.3, pos.y);
    this.rise({
      at: this.clock,
      pos,
      power: 1,
      kind: kinds[this.sequence++ % kinds.length],
      color: colors.primary.clone(),
    });
  }

  private rise(shell: Shell) {
    const { pos, at } = shell;
    const base = new THREE.Vector3(pos.x * 0.58, BAY + 0.12, -6);
    const duration = clamp(0.69 + 0.031 * (pos.y - BAY), 0.58, 1.25);
    const drag = 0.82,
      gravity = 3.6;
    // Invert the vertex trajectory so the last rocket sample lands at the tap.
    const v = pos.clone().sub(base);
    v.y += 0.5 * gravity * duration * duration;
    v.multiplyScalar(drag / (1 - exp(-drag * duration)));
    this.sparks.emit(base, at, v.x, v.y, v.z, duration, ivory, 0.142, drag, gravity, 0.36, -1);
    const point = new THREE.Vector3();
    for (let i = 0; i < 78 * this.density; i++) {
      const t = random() * duration;
      point.copy(base).addScaledVector(v, (1 - exp(-drag * t)) / drag);
      point.y -= 0.5 * gravity * t * t;
      this.sparks.emit(
        point,
        at + t,
        jitter(0.6),
        jitter(0.85),
        jitter(0.42),
        0.33 + random() * 0.39,
        gold,
        0.048,
        1.4,
        3,
        0.12,
      );
    }
    shell.at = at + duration;
    this.bursts.push(shell);
    this.sound.playFireworkLaunch();
  }

  private burst({ pos, kind, color, power, at }: Shell) {
    const willow = kind === 'willow',
      crown = kind === 'brocade',
      palm = kind === 'palm';
    const split = kind === 'crossette',
      strobe = kind === 'strobe';
    const tint = willow || crown || palm ? gold : color;
    let slot = 0;
    for (let i = 1; i < 6; i++) if (this.flashes[i].w < this.flashes[slot].w) slot = i;
    this.positions[slot].copy(pos);
    this.flashes[slot].set(tint.r, tint.g, tint.b, power);
    this.flash = Math.min(1, this.flash + power * 0.84);
    this.shock = Math.max(this.shock, Math.min(1, power * 0.68));
    this.focus.copy(pos);
    this.sound.playFireworkBurst(Math.min(1, power));
    for (let i = 0; i < 18 * this.density; i++) {
      this.smoke.emit(pos, at, jitter(2.4), jitter(1.85), jitter(2), 6 + random() * 5);
    }
    const count = Math.floor((split ? 42 : crown ? 420 : palm ? 116 : 245) * this.density * power);
    const drag = crown ? 1.94 : willow ? 1.02 : 1.36;
    const gravity = willow ? 2.38 : palm ? 2.8 : 1.45;
    const trail = willow ? 0.97 : palm ? 0.85 : strobe ? 0.12 : crown ? 0.66 : 0.38;
    const rotation = jitter(0.48);
    const child = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const f = i / count,
        angle = i * 2.39996323;
      let y = 1 - (2 * (i + 0.5)) / count;
      const r = sqrt(1 - y * y);
      let x = cos(angle) * r,
        z = sin(angle) * r;
      let speed = (crown ? 9.1 : willow ? 5.8 : 6.6) * power * (1 + jitter(0.085));
      let life = (willow ? 3.55 : palm ? 2.95 : strobe ? 2.63 : 2.08) + jitter(0.36);
      let hue = random() < 0.13 ? ivory : tint;
      switch (kind) {
        case 'willow':
          y = y * 0.8 + 0.29;
          break;
        case 'brocade':
          if (i % 4 === 0) speed *= 0.63;
          break;
        case 'jewel':
          if (i % 3 === 0) {
            speed *= 0.58;
            hue = this.colors.secondary;
          }
          break;
        case 'crossette':
          life = 0.65 + random() * 0.23;
          break;
        case 'saturn': {
          if (i % 3 === 0) {
            speed *= 0.47;
            hue = gold;
            break;
          }
          const a = TAU * f,
            tilt = i % 2 ? 0.31 : 0.52;
          x = cos(a) * cos(rotation) - sin(a) * tilt * sin(rotation);
          y = cos(a) * sin(rotation) + sin(a) * tilt * cos(rotation);
          z = sin(a) * sqrt(1 - tilt * tilt);
          speed = power * (i % 2 ? 7.4 : 6.42);
          break;
        }
        case 'heart': {
          const a = TAU * f;
          x = sin(a) ** 3;
          y = (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 16;
          z = jitter(0.11);
          speed = power * 6.1;
          break;
        }
        case 'star': {
          const k = Math.floor(f * 10),
            frac = f * 10 - k;
          const a = (k * TAU) / 10,
            b = ((k + 1) * TAU) / 10;
          const u = (k % 2 ? 0.44 : 1) * (1 - frac),
            v = (k % 2 ? 1 : 0.44) * frac;
          x = u * sin(a) + v * sin(b);
          y = u * cos(a) + v * cos(b);
          z = jitter(0.1);
          speed = power * 7.2;
          break;
        }
        case 'palm': {
          const a = ((i % 12) * TAU) / 12 + rotation + jitter(0.023);
          x = sin(a);
          y = 0.46 + 0.67 * cos(3 * a) + jitter(0.04);
          z = cos(a);
          break;
        }
        case 'dahlia':
          speed *= 0.73 + 0.26 * cos(angle * 7);
          hue = i % 2 ? tint : this.colors.accent;
          break;
        case 'strobe':
          if (i % 3 === 0) hue = ivory;
          break;
      }
      x *= speed;
      y *= speed;
      z *= speed;
      this.sparks.emit(
        pos,
        at,
        x,
        y,
        z,
        life,
        hue,
        split ? 0.127 : palm ? 0.105 : 0.078,
        drag,
        gravity,
        trail,
        strobe ? 2 : 0,
      );
      if (split || (strobe && i % 5 === 0)) {
        const t = split ? life * 0.87 : life * 0.56;
        const d = (1 - exp(-drag * t)) / drag;
        child.set(pos.x + x * d, pos.y + y * d - 0.5 * gravity * t * t, pos.z + z * d);
        for (let j = 0; j < 4; j++) {
          const a = angle + (j * TAU) / 4,
            s = split ? 2.58 : 0.96;
          this.sparks.emit(
            child,
            at + t,
            s * cos(a),
            s * sin(a),
            jitter(0.75),
            split ? 0.91 : 0.47,
            split ? tint : ivory,
            0.069,
            1.6,
            2.6,
            0.28,
            strobe ? 2 : 0,
          );
        }
      }
    }
  }

  private waterfall(dt: number) {
    if (this.clock >= this.nextFalls) {
      this.falls = this.clock;
      this.nextFalls = this.clock + 20 + random() * 8;
    }
    const age = this.clock - this.falls;
    this.uniforms.uFalls.value = smoothstep(age, 0, 1.1) * (1 - smoothstep(age, 3.3, 5));
    if (age >= 3.4) return;
    const rate = 585 * this.density * this.span;
    const point = new THREE.Vector3();
    for (let i = Math.floor(Math.max(0, age - dt) * rate); i < Math.floor(age * rate); i++) {
      const u = jitter(1);
      point.set(u * this.uniforms.uSpan.value, -0.68 - 1.15 * u * u, -12 + jitter(0.26));
      this.sparks.emit(
        point,
        this.falls + i / rate,
        jitter(0.32),
        jitter(0.43),
        jitter(0.18),
        1.89 + jitter(0.25),
        i % 5 ? gold : ivory,
        0.052,
        1,
        4.38,
        0.45 + jitter(0.19),
      );
    }
  }

  update({ dt, colors, audio, wideSpan, camera }: Frame): {
    flashIntensity: number;
    shockwaveImpulse: number;
    focalWorldPos: THREE.Vector3;
  } {
    this.clock += dt;
    this.colors = colors;
    this.focalLength = 0.5 * camera.projectionMatrix.elements[5];
    this.span = clamp(Math.min(wideSpan, camera.aspect * 0.78), 0.32, 1.85);
    this.drones.scale.x = Math.min(1, camera.aspect * 1.16);
    const u = this.uniforms;
    u.uClock.value = this.clock;
    u.uTint.value.copy(colors.skyBottom);
    u.uSpan.value = 16 * this.span;
    u.uPulse.value = audio.energy + 0.6 * audio.beat + 0.22 * audio.treble;
    u.uDroneColor.value.copy(gold).lerp(colors.secondary, 0.35);
    this.flash *= exp(-dt * 5.4);
    this.shock *= exp(-dt * 9.5);
    for (const f of this.flashes) f.w *= exp(-dt * 1.48);
    if (this.clock >= this.nextLaunch) {
      const i = this.sequence++,
        side = i % 2 ? 1 : -1;
      const x = side * (5.7 + random() * 5.8);
      const tint = i % 4 === 0 ? colors.primary.clone() : jewels[i % jewels.length];
      this.queue(0, x, 1.2 + random() * 4.1, kinds[i % kinds.length], tint, 0.84 + random() * 0.27);
      if (random() < 0.46) this.queue(0.18, -x, 1 + random() * 3.6, 'jewel', jewels[(i + 3) % 6], 0.81);
      this.nextLaunch = this.clock + 0.91 + random() * 0.58;
    }
    for (let i = this.launches.length - 1; i >= 0; i--) {
      const shot = this.launches[i];
      if (shot.at > this.clock) continue;
      this.launches.splice(i, 1);
      shot.pos.x *= this.span;
      this.rise(shot);
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      if (this.bursts[i].at <= this.clock) this.burst(this.bursts.splice(i, 1)[0]);
    }
    this.waterfall(dt);
    this.updateDrones(dt);
    this.smoke.flush();
    this.sparks.flush();
    return { flashIntensity: this.flash, shockwaveImpulse: this.shock, focalWorldPos: this.focus };
  }

  private releaseLayers() {
    for (const layer of this.group.children) {
      if (layer instanceof THREE.Mesh || layer instanceof THREE.Points) {
        layer.geometry.dispose();
        layer.material.dispose();
      }
    }
    this.group.clear();
  }

  dispose(): void {
    this.releaseLayers();
    this.launches.length = this.bursts.length = 0;
    this.noiseMap.dispose();
    this.atlas.dispose();
    this.group.removeFromParent();
  }
}
