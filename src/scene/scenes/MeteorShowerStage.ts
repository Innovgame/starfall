import * as THREE from 'three';
import type { SoundEngineAPI } from '../../contracts';
import type { AudioReactiveData, QualityPreset, ThemeColorSet } from '../../types';

type Frame = {
  time: number;
  dt: number;
  colors: ThemeColorSet;
  audio: AudioReactiveData;
  wideSpan: number;
  camera: THREE.PerspectiveCamera;
};
const { random, sin, cos, exp } = Math;
const { clamp, smoothstep } = THREE.MathUtils;
const jitter = (r: number) => (random() * 2 - 1) * r;
const LAKE = -5.85;
const labels = ['静谧流星雨', '英仙座大爆发', '史诗流星暴雨'];

const surface = `
  varying vec3 vWorld;
  void main(){
    vec4 p = modelMatrix * vec4(position,1.0);
    vWorld = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;

// The same world-space sky and ridge are evaluated along both direct and
// reflected rays. Only the water normal changes, even during an orbit.
const panorama = `
  uniform sampler2D uNoise;
  uniform float uTime, uBolideFlash, uSpan;
  uniform vec3 uBolidePos, uTint;
  varying vec3 vWorld;
  float n(vec2 p){ return texture2D(uNoise,p/256.0).r; }
  float dust(vec2 p){
    mat2 m = mat2(1.72,1.24,-1.24,1.72);
    float f = 0.51*n(p);
    p = m*p; f += 0.26*n(p);
    p = m*p; f += 0.14*n(p);
    p = m*p; return f+0.065*n(p)+0.025*n(m*p);
  }
  vec3 mountains(vec3 origin, vec3 ray, vec3 c){
    // Project the two silhouettes onto the far shore; fold around its ends.
    vec3 bank = origin+ray*max(0.0,origin.z+46.0)/max(0.12,-ray.z);
    float x = bank.x;
    float mist = exp(-abs(bank.y+5.85)*0.75);
    for(int i=0;i<2;i++){
      float layer = float(i);
      float crest = dust(vec2(x*0.115,31.1+layer*17.0));
      float h = -5.85+(0.25+crest*crest*13.0+1.2*sin(x*0.19+layer*4.7))
        *(0.56+0.52*smoothstep(2.0,28.0,abs(x)))*(1.0-0.41*layer);
      vec3 rock = mix(vec3(0.022,0.029,0.068),vec3(0.004,0.009,0.026),layer);
      rock += vec3(0.056,0.062,0.11)*exp(-abs(h-bank.y)*2.3)*crest;
      c = mix(c,rock,1.0-smoothstep(h-0.045,h+0.045,bank.y));
    }
    return c+vec3(0.052,0.063,0.107)*mist;
  }
  vec3 galaxy(vec3 origin,vec3 ray){
    float a = atan(ray.x,-ray.z)/mix(1.0,uSpan,0.37);
    float y = ray.y-0.188+0.68*a*a+0.044*a;
    vec2 p = vec2(a*9.0,y*15.0);
    float cloud = dust(p+vec2(2.1,7.0));
    float knots = dust(p*3.8+cloud*2.6);
    float lane = y+0.092*(cloud-0.5)+0.028*sin(a*14.0);
    float density = exp(-abs(y)*10.2)*(0.18+1.9*cloud*knots);
    float shadow = smoothstep(0.31,0.67,knots)*exp(-abs(lane)*57.0);
    shadow += 0.45*exp(-abs(lane-0.054+0.038*knots)*95.0);
    float core = exp(-abs(a-0.23)*3.4-abs(y)*6.0);
    vec3 nebula = mix(vec3(0.048,0.117,0.31),vec3(0.21,0.062,0.31),cloud);
    nebula += vec3(0.65,0.38,0.146)*core;
    float grain = n(p*126.0);
    vec3 c = vec3(0.0035,0.006,0.023)+uTint*0.31;
    c += vec3(0.095,0.082,0.162)*exp(-abs(ray.y+0.129)*10.0);
    c += nebula*density*(0.44+grain*0.9)*(1.0-0.95*min(1.0,shadow));
    c += vec3(0.7,0.75,1.0)*density*pow(grain,19.0);
    vec3 d = ray-normalize(uBolidePos-origin);
    c += vec3(0.32,0.97,0.84)*uBolideFlash*(0.055+1.6/(1.0+dot(d,d)*58.0));
    vec2 field = vec2(a,ray.y)*151.0;
    vec2 seed = texture2D(uNoise,(floor(field)+0.5)/256.0).gb;
    vec2 local = fract(field)-0.25-0.5*seed;
    float star = exp(-dot(local,local)*38.0)*step(0.956,seed.x);
    c += vec3(0.68,0.86,1.0)*star*(0.51+0.18*sin(129.0*seed.y+1.3*uTime));
    if(ray.y<0.13) c = mountains(origin,ray,c);
    return c;
  }
`;
const lake =
  panorama +
  `
  uniform vec3 uFlashPos[6], uTail[6];
  uniform vec4 uFlashColor[6], uLamp[12];
  uniform vec3 uRing[4];
  void main(){
    vec2 p = vWorld.xz;
    vec2 q = p*vec2(1.2,6.3);
    vec2 flow = vec2(0.43,-0.71)*uTime;
    vec2 slope = texture2D(uNoise,(q+flow)/256.0).rg-0.5;
    slope += (texture2D(uNoise,(q*2.8-flow)/256.0).rg-0.5)*0.45;
    float rings = 0.0;
    for(int i=0;i<4;i++){
      float age = uTime-uRing[i].z;
      if(age<3.5){
        vec2 offset = p-uRing[i].xy;
        float r = length(offset);
        float x = r-2.65*age;
        float wave = exp(-abs(x+0.55)*1.7)*(1.0-smoothstep(0.1,3.5,age));
        slope += offset/max(0.01,r)*wave*sin(x*11.0)*3.0;
        rings += wave*pow(0.5+0.5*cos(x*11.0),8.0);
      }
    }
    vec3 ray = reflect(normalize(vWorld-cameraPosition),normalize(vec3(slope.x*0.012,1.0,slope.y*0.017)));
    vec3 c = galaxy(vWorld,ray)*vec3(0.54,0.62,0.73)+vec3(0.003,0.006,0.012);
    float glint = smoothstep(-0.36,0.52,slope.y);
    for(int i=0;i<6;i++){
      vec3 head = normalize(uFlashPos[i]-vWorld);
      vec3 path = normalize(uTail[i]-vWorld)-head;
      float t = clamp(dot(ray-head,path)/max(0.00001,dot(path,path)),0.0,1.0);
      vec3 d = ray-head-path*t;
      float shine = 1.0/(1.0+dot(d,d)*18000.0);
      c += uFlashColor[i].rgb*uFlashColor[i].w*(1.0-t)*shine*(0.14+glint);
    }
    for(int i=0;i<12;i++){
      vec3 d = normalize(uLamp[i].xyz-vWorld)-ray;
      float lobe = 1.0/(1.0+dot(d.xz,d.xz)*6600.0+d.y*d.y*285.0);
      c += vec3(1.0,0.39,0.045)*uLamp[i].w*lobe*lobe*(0.25+1.6*glint);
    }
    c += vec3(0.53,0.78,1.0)*(rings+0.036*pow(glint,9.0));
    gl_FragColor = vec4(c,1.0);
  }
`;

const stars = `
  attribute float seed;
  uniform float uTime, uPixels, uPulse;
  varying vec3 vColor;
  void main(){
    vec3 dir = normalize(position);
    float f = fract(seed*391.0);
    vec3 tint = mix(vec3(0.42,0.69,1.0),vec3(1.0,0.91,0.71),smoothstep(0.2,0.68,f));
    tint = mix(tint,vec3(1.0,0.46,0.13),smoothstep(0.82,1.0,f));
    float bright = pow(seed,8.0);
    vColor = tint*(0.43+bright*3.3)*(0.81+0.19*sin(uTime*(1.0+f*3.0)+219.0*seed)+0.1*uPulse);
    vColor *= smoothstep(-0.064,0.012,dir.y);
    gl_Position = projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.0);
    gl_PointSize = max(1.65,uPixels*(0.0021+bright*0.0044));
  }
`;
const dotShader = `
  varying vec3 vColor;
  void main(){
    vec2 uv = gl_PointCoord*2.0-1.0;
    float d = dot(uv,uv);
    gl_FragColor = vec4(vColor*(exp(-d*9.0)+0.12*exp(-d*3.7)),1.0);
  }
`;
const lampVertex = `
  attribute float power;
  uniform float uPixels;
  varying float vPower;
  void main(){
    vec4 p = viewMatrix*vec4(position,1.0);
    vPower = power;
    gl_Position = projectionMatrix*p;
    gl_PointSize = clamp((1.1+power*0.91)*uPixels/max(1.0,-p.z),6.0,192.0);
  }
`;
const lampFragment = `
  varying float vPower;
  void main(){
    vec2 p = (gl_PointCoord-0.5)*6.0;
    float paper = 1.0-smoothstep(0.64,0.81,max(abs(p.x)*1.45+0.21*p.y*p.y,abs(p.y)));
    float flame = exp(-dot(p-vec2(0.0,0.31),p-vec2(0.0,0.31))*9.0);
    vec3 c = vec3(1.0,0.26,0.024)*(paper*(1.3-0.55*p.y)+0.58*exp(-dot(p,p)*0.52));
    gl_FragColor = vec4((c+vec3(3.7,2.3,0.56)*flame)*vPower,1.0);
  }
`;

// Each strip carries its head quad. Sample earlier points of the parabola
// down the strip, projecting its tangent before extruding in the eye plane.
const ribbonVertex = `
  attribute vec4 startAge, deltaSize, huePower;
  uniform float uPixels;
  varying vec3 vUv, vHue;
  varying float vPower;
  void main(){
    float tail = position.z>0.5 ? 0.0 : position.y;
    float t = max(0.0,startAge.w-tail*0.55);
    vec3 p = startAge.xyz+deltaSize.xyz*t;
    p.y += 1.1*t*(1.0-t);
    vec4 eye = viewMatrix*vec4(p,1.0);
    vec3 tangent = mat3(viewMatrix)*(deltaSize.xyz+vec3(0.0,1.1-2.2*t,0.0));
    vec2 dir = tangent.xy-eye.xy*tangent.z/min(-0.01,eye.z);
    vec2 side = vec2(-dir.y,dir.x)/max(0.001,length(dir));
    float w = max(deltaSize.w,-eye.z*1.75/uPixels);
    if(position.z>0.5) eye.xy += position.xy*w*4.2;
    else eye.xy += position.x*side*w*(1.0-0.58*tail);
    vUv = position;
    vHue = huePower.rgb;
    vPower = huePower.w*smoothstep(0.0,0.09,t);
    gl_Position = projectionMatrix*eye;
  }
`;
const ribbonFragment = `
  varying vec3 vUv, vHue;
  varying float vPower;
  void main(){
    float t = vUv.y;
    vec3 white = mix(vec3(0.58,0.86,1.0),vec3(1.0,0.83,0.36),step(0.83,vHue.r));
    vec3 c;
    if(vUv.z>0.5){
      float d = dot(vUv.xy,vUv.xy);
      c = white*7.0*exp(-d*44.0)+vHue*1.45*exp(-d*5.8);
    }else{
      vec3 wake = mix(vHue,vec3(0.48,0.28,1.0),smoothstep(0.2,0.62,t)*step(vHue.r,0.82));
      wake = mix(wake,vec3(1.0,0.44,0.075),smoothstep(0.52,0.8,t));
      float d = vUv.x*vUv.x;
      c = (wake*exp(-d*4.1)+white*exp(-d*17.0-t*8.0)*3.2)*(1.0-t);
    }
    gl_FragColor = vec4(c*vPower,1.0);
  }
`;
const debris = `
  attribute vec4 motion;
  attribute float born;
  uniform float uTime, uPixels;
  varying vec3 vColor;
  void main(){
    float age = uTime-born;
    float life = age/motion.w;
    if(life>=1.0 || life<0.0){ gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=1.0; return; }
    vec3 p = position+motion.xyz*(1.0-exp(-age*2.4))*0.41667;
    p.y -= 1.61*age*age;
    vec4 eye = viewMatrix*vec4(p,1.0);
    gl_Position = projectionMatrix*eye;
    gl_PointSize = clamp(0.16*uPixels/max(1.0,-eye.z),2.0,12.0);
    vColor = mix(vec3(0.32,1.0,0.86),vec3(1.0,0.28,0.037),smoothstep(0.0,0.46,life));
    vColor *= (2.3+sin(age*30.0+motion.x))*(1.0-life);
  }
`;

type Meteor = {
  start: THREE.Vector3;
  delta: THREE.Vector3;
  tint: THREE.Color;
  age: number;
  duration: number;
  size: number;
  burst: boolean;
  bolide: boolean;
};
const MAX_METEORS = 64;
function ribbonGeometry() {
  const g = new THREE.InstancedBufferGeometry();
  const verts = [-1, -1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1];
  const indices = [0, 1, 2, 2, 1, 3];
  for (let i = 0; i <= 18; i++) {
    const k = verts.length / 3;
    verts.push(-1, i / 18, 0, 1, i / 18, 0);
    if (i < 18) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  for (const name of ['startAge', 'deltaSize', 'huePower'])
    g.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(new Float32Array(MAX_METEORS * 4), 4).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
  return g;
}

export class MeteorShowerStage {
  readonly group = new THREE.Group();
  private readonly viewport = new THREE.Vector4();
  private clock = 0;
  private mode = 0;
  private shock = 0;
  private readonly focus = new THREE.Vector3();
  private readonly noise = new THREE.DataTexture(
    Uint8Array.from({ length: 256 * 256 * 4 }, () => random() * 256),
    256,
    256,
  );
  private readonly meteors: Meteor[] = [];
  private readonly lamps = Array.from({ length: 12 }, () => ({ x: 0, z: 0, born: 0, rate: 1, wish: false }));
  private readonly u = {
    uNoise: { value: this.noise },
    uTime: { value: 0 },
    uSpan: { value: 1 },
    uPixels: { value: 1000 },
    uPulse: { value: 0 },
    uBolideFlash: { value: 0 },
    uBolidePos: { value: new THREE.Vector3(0, 6, -8) },
    uTint: { value: new THREE.Color() },
    uFlashPos: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
    uTail: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
    uFlashColor: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uLamp: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uRing: { value: Array.from({ length: 4 }, () => new THREE.Vector3(0, 0, -10)) },
  };
  private ribbons!: THREE.InstancedBufferGeometry;
  private lanterns!: THREE.BufferGeometry;
  private sparks!: THREE.BufferGeometry;
  private nextBolide = 0;
  private sparkIndex = 0;
  private wishIndex = 0;
  private sequence = 0;
  private readonly head = new THREE.Vector3();
  private readonly ember = new THREE.Vector3();
  constructor(
    preset: QualityPreset,
    colors: ThemeColorSet,
    private readonly sound: SoundEngineAPI,
  ) {
    this.group.name = '璀璨流星雨';
    this.u.uTint.value.copy(colors.skyBottom);
    this.noise.wrapS = this.noise.wrapT = THREE.RepeatWrapping;
    this.noise.minFilter = this.noise.magFilter = THREE.LinearFilter;
    this.noise.needsUpdate = true;
    this.rebuild(preset);
  }
  private shader(vertexShader: string, fragmentShader: string, additive = false) {
    return new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader,
      fragmentShader,
      toneMapped: false,
      transparent: additive,
      depthWrite: !additive,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
  }
  private add(name: string, object: THREE.Mesh | THREE.Points, order = 0) {
    object.name = name;
    object.renderOrder = order;
    object.frustumCulled = false;
    this.group.add(object);
  }
  private dome(fragment: string) {
    const mat = this.shader(surface, fragment);
    mat.side = THREE.BackSide;
    mat.depthWrite = mat.depthTest = false;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(145, 48, 32), mat);
    dome.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getCurrentViewport(this.viewport);
      this.u.uPixels.value = 0.5 * this.viewport.w * camera.projectionMatrix.elements[5];
    };
    this.add('Firmament', dome, -100);
  }
  rebuild(preset: QualityPreset): void {
    this.release();
    this.dome(
      panorama +
        `void main(){gl_FragColor=vec4(galaxy(cameraPosition,normalize(vWorld-cameraPosition)),1.0);}`,
    );
    const water = new THREE.Mesh(new THREE.PlaneGeometry(150, 82), this.shader(surface, lake));
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, LAKE, -5);
    this.add('天空之镜', water, -80);
    const coords = [];
    for (let i = 0; i < preset.starfieldCount; i++) {
      const a = i % 4 ? jitter(1.48) : jitter(Math.PI);
      const h = i % 4 ? jitter(0.33) + 0.24 : random() * 1.54;
      coords.push(131 * sin(a) * cos(h), 131 * sin(h), -131 * cos(a) * cos(h));
    }
    const skyPoints = new THREE.BufferGeometry();
    skyPoints.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    skyPoints.setAttribute(
      'seed',
      new THREE.Float32BufferAttribute(Float32Array.from({ length: preset.starfieldCount }, random), 1),
    );
    this.add('Stellar temperatures', new THREE.Points(skyPoints, this.shader(stars, dotShader, true)), -60);
    this.lanterns = new THREE.BufferGeometry();
    this.lanterns.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36), 3));
    this.lanterns.setAttribute('power', new THREE.BufferAttribute(new Float32Array(12), 1));
    this.add('许愿星灯', new THREE.Points(this.lanterns, this.shader(lampVertex, lampFragment, true)), 1);
    this.ribbons = ribbonGeometry();
    const mat = this.shader(ribbonVertex, ribbonFragment, true);
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    this.add('Perseids', new THREE.Mesh(this.ribbons, mat), 2);
    const count = Math.min(4096, Math.floor(preset.fireworkMaxParticles / 8));
    this.sparks = new THREE.BufferGeometry();
    for (const [name, size] of Object.entries({ position: 3, motion: 4, born: 1 }))
      this.sparks.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage),
      );
    this.add('Ablation', new THREE.Points(this.sparks, this.shader(debris, dotShader, true)), 3);
    this.replayOpening();
  }
  cycleShowerIntensity(): string {
    this.mode = (this.mode + 1) % 3;
    return labels[this.mode];
  }
  private launch(
    start: THREE.Vector3,
    delta: THREE.Vector3,
    duration: number,
    size: number,
    age = 0,
    bolide = false,
    tint = new THREE.Color(0.065, 1, 0.67),
  ) {
    if (this.meteors.length >= MAX_METEORS) this.meteors.shift();
    this.meteors.push({ start, delta, duration, size, age, bolide, tint, burst: false });
  }
  private perseid(age = 0) {
    const span = this.u.uSpan.value;
    const depth = 11 + random() * 25;
    const x = (((this.sequence++ * 0.618034) % 1) - 0.5) * 1.07 * span;
    const y = 0.06 + random() * 0.19;
    const start = new THREE.Vector3(x * (22 + depth), 2.6 + y * (22 + depth), -depth);
    const radiant = new THREE.Vector3(-0.43 * span, 0.41, -1)
      .multiplyScalar(22 + depth)
      .add(new THREE.Vector3(0, 2.6, 22));
    const delta = start
      .clone()
      .sub(radiant)
      .normalize()
      .multiplyScalar(7 + random() * 7);
    delta.z = 4 + random() * 7;
    this.launch(start, delta, 1.15 + random() * 1.22, 0.049 + random() ** 2 * 0.083, age);
  }
  triggerSuperBolide(): void {
    const s = this.u.uSpan.value;
    this.launch(
      new THREE.Vector3(-16 * s, 12, -17),
      new THREE.Vector3(29 * s, -10, 10),
      1.84,
      0.32,
      0.045,
      true,
    );
    this.nextBolide = this.clock + 12 + random() * 9 - this.mode * 3;
  }
  summonWishAtWorld(worldPos: THREE.Vector3, colors: ThemeColorSet): void {
    const start = worldPos.clone().add(new THREE.Vector3(-3, 1.2, -0.8));
    this.launch(
      start,
      new THREE.Vector3(7, -3.45, 1.86),
      1.56,
      0.14,
      0.08,
      false,
      new THREE.Color(1, 0.5, 0.045).lerp(colors.star, 0.14),
    );
    const i = this.wishIndex++ % 4;
    const z = clamp(worldPos.z, -28, 2);
    this.u.uRing.value[i].set(worldPos.x, z, this.clock);
    Object.assign(this.lamps[i], { x: worldPos.x, z, born: this.clock, rate: 0.92, wish: true });
    this.sound.playSparkChime(0.16);
  }
  private ambient(i: number, age: number) {
    Object.assign(this.lamps[i], {
      x: jitter(19),
      z: -9 - random() * 23,
      born: this.clock - age,
      rate: 0.32 + random() * 0.27,
      wish: false,
    });
  }
  replayOpening(): void {
    this.meteors.length = 0;
    this.shock =
      this.clock =
      this.sequence =
      this.sparkIndex =
      this.wishIndex =
      this.u.uBolideFlash.value =
        0;
    this.focus.set(0, 6, -12);
    for (const ring of this.u.uRing.value) ring.z = -10;
    const born = this.sparks.getAttribute('born');
    born.array.fill(-10);
    born.needsUpdate = true;
    for (let i = 0; i < 12; i++) this.ambient(i, 1 + random() * 18);
    this.triggerSuperBolide();
    this.meteors[0].age = 0.36;
    for (let i = 0; i < 9; i++) this.perseid(0.13 + (0.64 * ((i * 5) % 9)) / 9);
    this.animate(0);
  }
  private scatter(m: Meteor, count: number, burst: boolean) {
    const g = this.sparks.attributes;
    for (let j = 0; j < count; j++) {
      const k = this.sparkIndex++ % g.born.count;
      const spread = burst ? 7 : 0.72;
      const speed = burst ? random() * 0.97 : 0.045;
      this.ember.copy(m.delta).multiplyScalar(speed);
      g.position.setXYZ(k, this.head.x, this.head.y, this.head.z);
      g.motion.setXYZW(
        k,
        this.ember.x + jitter(spread),
        this.ember.y + jitter(spread),
        this.ember.z + jitter(spread),
        burst ? 0.62 + random() * 1.3 : 0.27 + random() * 0.5,
      );
      g.born.setX(k, this.clock);
    }
    if (count) g.position.needsUpdate = g.motion.needsUpdate = g.born.needsUpdate = true;
  }
  private animate(dt: number) {
    const u = this.u;
    u.uTime.value = this.clock;
    const lights = this.lanterns.attributes;
    this.lamps.forEach((lamp, i) => {
      const h = (this.clock - lamp.born) * lamp.rate;
      const phase = this.clock * 0.87 + i * 713.2;
      const x =
        (lamp.wish ? lamp.x : lamp.x * u.uSpan.value) +
        0.44 * (sin(phase) - sin(lamp.born * 0.87 + i * 713.2));
      const y = LAKE + 0.46 + h + 0.085 * sin(phase * 1.3);
      const power =
        (lamp.wish ? 1.6 : 0.67) *
        (0.95 + 0.05 * sin(phase * 6)) *
        (1 - smoothstep(h, 10, 16)) *
        smoothstep(h, 0, 0.31);
      lights.position.setXYZ(i, x, y, lamp.z);
      lights.power.setX(i, power);
      u.uLamp.value[i].set(x, y, lamp.z, power);
      if (h >= 16) this.ambient(i, 0);
    });
    lights.position.needsUpdate = lights.power.needsUpdate = true;
    for (const light of u.uFlashColor.value) light.w = 0;
    const { startAge, deltaSize, huePower } = this.ribbons.attributes;
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      if ((m.age += dt / m.duration) >= 1) this.meteors.splice(i, 1);
    }
    let slot = 0;
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      const a = m.age;
      this.head.copy(m.start).addScaledVector(m.delta, a);
      this.head.y += 1.1 * a * (1 - a);
      if (m.bolide && !m.burst && a >= 0.67) {
        m.burst = true;
        this.scatter(m, 256, true);
        u.uBolideFlash.value = 1;
        u.uBolidePos.value.copy(this.head);
        this.shock = 0.83;
        this.sound.playFireworkBurst(0.72);
      }
      if (m.bolide || m.tint.r > 0.83) this.focus.copy(this.head);
      const rate = m.bolide ? 224 : 31;
      this.scatter(m, Math.floor(this.clock * rate) - Math.floor((this.clock - dt) * rate), false);
      const power = (m.bolide ? 3.6 : 0.7 + 3 * m.size) * (1 - smoothstep(a, m.bolide ? 0.69 : 0.75, 1));
      startAge.setXYZW(i, m.start.x, m.start.y, m.start.z, a);
      deltaSize.setXYZW(i, m.delta.x, m.delta.y, m.delta.z, m.size);
      huePower.setXYZW(i, m.tint.r, m.tint.g, m.tint.b, power);
      if (slot < 6 || m.bolide) {
        const s = Math.min(slot++, 5);
        u.uFlashPos.value[s].copy(this.head);
        u.uTail.value[s].copy(this.head).addScaledVector(m.delta, -Math.min(a, 0.55));
        u.uFlashColor.value[s].set(m.tint.r, m.tint.g, m.tint.b, power * smoothstep(a, 0, 0.11));
      }
    }
    this.ribbons.instanceCount = this.meteors.length;
    startAge.needsUpdate = deltaSize.needsUpdate = huePower.needsUpdate = true;
  }
  update({ dt, colors, audio, wideSpan, camera }: Frame) {
    dt = Math.min(dt, 0.15);
    this.clock += dt;
    const u = this.u;
    u.uPulse.value = audio.treble + audio.beat;
    u.uTint.value.copy(colors.skyBottom);
    u.uSpan.value = clamp(Math.min(wideSpan, camera.aspect * 0.78), 0.32, 1.95);
    u.uBolideFlash.value *= exp(-dt * 4.9);
    this.shock *= exp(-dt * 8.5);
    if (this.clock >= this.nextBolide) this.triggerSuperBolide();
    const target = Math.round([8, 17, 33][this.mode] * Math.sqrt(Math.max(1, u.uSpan.value)));
    while (this.meteors.length < target) this.perseid(random() * 0.2);
    this.animate(dt);
    return { flashIntensity: u.uBolideFlash.value, shockwaveImpulse: this.shock, focalWorldPos: this.focus };
  }
  private release() {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        if (object instanceof THREE.InstancedMesh) object.dispose();
        object.geometry.dispose();
        object.material.dispose();
      }
    });
    this.group.clear();
  }
  dispose(): void {
    this.release();
    this.noise.dispose();
    this.group.removeFromParent();
  }
}
