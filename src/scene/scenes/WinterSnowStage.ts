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
const labels = ['静谧微雪', '浪漫纷雪', '极夜暴风雪'];
const countByQuality = { low: 10000, medium: 14000, high: 19000, ultra: 24000 };
const atmosphere = `
  uniform float uTime,uSurge,uEnergy,uWeather,uSpan;
  uniform sampler2D uNoise;
  float n(vec2 p){ return texture2D(uNoise,p/256.0).r; }
`;
const surface = `
  varying vec3 vWorld;
  void main(){
    vec4 p = modelMatrix * vec4(position,1.0);
    vWorld = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;
// Integrate three folded curtains with a small, fixed number of depth
// samples. Long vertical filaments share the same moving horizontal warp.
const sky =
  atmosphere +
  `
  varying vec3 vWorld;
  uniform vec3 uA,uB;
  vec3 curtain(vec2 p,float layer){
    float t = uTime*(0.113+0.018*layer)+layer*3.81;
    float x = p.x+0.27*layer;
    float warp = 0.14*sin(5.2*x+t)+0.062*sin(9.7*x-t*1.32)+0.038*sin(17.0*x+t);
    float arc = -0.026+0.074*layer+0.068*sin(x*4.3+t)+0.27*warp;
    float h = (p.y-arc)*3.2;
    float a = x+warp+0.067*h+0.028*sin(t*2.3+6.0*x+h);
    vec3 color = vec3(0.0);
    for(int i=0;i<5;i++){
      float depth = float(i)*0.25;
      float u = a+0.055*depth;
      float height = h-0.16*depth-0.055*sin(21.0*u+2.0*t);
      float strands = n(vec2(164.0*u,17.0*layer+0.64*t));
      float fold = n(vec2(14.0*u-t,t*0.62));
      float density = smoothstep(-0.06,0.065,height)*exp(-3.9*abs(height));
      density *= (0.15+0.85*strands)*(0.14+1.5*fold*fold);
      vec3 green = mix(vec3(0.026,1.0,0.342),uA,0.12);
      vec3 cyan = vec3(0.07,0.768,1.0);
      vec3 violet = mix(vec3(0.456,0.112,1.0),uB,0.15);
      vec3 tint = mix(green,cyan,smoothstep(0.01,0.27,height));
      tint = mix(tint,violet,smoothstep(0.23,0.58,height));
      color += tint*density;
    }
    return color*(0.12+0.245*uSurge+0.034*uEnergy)/(1.0+0.4*layer);
  }
  void main(){
    vec3 ray = normalize(vWorld-cameraPosition);
    vec2 p = vec2(atan(ray.x,-ray.z),ray.y);
    float haze = exp(-abs(ray.y+0.12)*9.0);
    vec3 c = vec3(0.002,0.009,0.034)+vec3(0.06,0.11,0.18)*haze;
    vec2 grid = p*183.0;
    vec2 seed = texture2D(uNoise,(floor(grid)+0.5)/256.0).gb;
    vec2 star = fract(grid)-0.2-0.6*seed;
    float twinkle = 0.76+0.24*sin(seed.x*102.0+uTime*2.0);
    c += vec3(0.62,0.81,1.0)*exp(-dot(star,star)*49.0)*twinkle*step(0.955,seed.y);
    if(ray.y>-0.19){
      p.x /= 0.71+0.29*uSpan;
      c += curtain(p,0.0)+curtain(p,1.0)+curtain(p,2.0);
    }
    gl_FragColor=vec4(c,1.0);
  }
`;

function drift(x: number, z: number) {
  const f = smoothstep(Math.hypot(x, z + 4.5), 3, 10);
  return (
    -5.18 +
    f * (0.31 * sin(0.37 * x + 0.19 * z) + 0.23 * cos(0.52 * z - 0.09 * x) + 0.14 * sin(x * 0.76 - z * 0.41))
  );
}
const snowVertex = `
  varying vec3 vWorld,vNormal;
  void main(){
    vWorld=position;
    vNormal=normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0);
  }
`;
const snowFragment =
  atmosphere +
  `
  varying vec3 vWorld,vNormal;
  void main(){
    vec2 p = vWorld.xz;
    vec3 eye = normalize(cameraPosition-vWorld);
    vec3 moon = normalize(vec3(-0.64,0.5,-0.78));
    vec3 halfDir = normalize(eye+moon);
    vec3 normalW = normalize(vNormal);
    float rim = pow(1.0-clamp(dot(normalW,eye),0.0,1.0),4.0);
    float fluff = n(p*8.0)+0.35*n(p*29.0);
    vec3 c = vec3(0.046,0.084,0.159)*(0.54+0.24*fluff+dot(normalW,moon));
    c += vec3(0.072,0.181,0.22)*rim*(0.65+uSurge);
    vec2 fromDoor = (p+vec2(0.0,2.3))*vec2(0.29,0.23);
    float fire = exp(-dot(fromDoor,fromDoor));
    vec2 fromLantern = vec2(abs(p.x)-2.18,p.y+1.27);
    fire += 0.93*exp(-dot(fromLantern,fromLantern)*1.42);
    c += vec3(0.58,0.237,0.058)*fire*(0.98+0.02*sin(uTime*4.2));
    // Random facet normals stay fixed to the snow, not the screen.
    vec2 cell=p*8.6;
    vec3 seed=texture2D(uNoise,(floor(cell)+0.5)/256.0).rgb;
    vec3 facet=normalize(normalW+vec3(seed.x-0.73,0.0,seed.y-0.47)*2.8);
    vec2 offset=abs(fract(cell)-0.5);
    float diamond=1.0-smoothstep(0.015,0.29,offset.x+offset.y*0.38);
    float sparkle=pow(max(0.0,dot(facet,halfDir)),129.0)*diamond;
    c += vec3(2.4,3.1,3.5)*sparkle*(0.64+0.36*sin(uTime*3.7+seed.z*70.0));
    float mist = n(p*vec2(0.46,2.1)-vec2(uTime*(0.52+uWeather),0.0));
    c += vec3(0.062,0.093,0.14)*smoothstep(0.6,1.0,mist)*(0.2+uWeather);
    gl_FragColor=vec4(c,1.0);
  }
`;

const flakeVertex =
  atmosphere +
  `
  attribute vec2 data;
  uniform float uFall,uWind,uPixels;
  uniform vec4 uGust;
  varying float vKind,vAngle,vAlpha;
  varying vec3 vTint;
  void main(){
    float s = data.x;
    float layer = data.y;
    float phase = 432.0*s+uTime*(0.87+1.17*s);
    float width = 48.0*uSpan;
    float z = mix(-30.0,16.0,position.z);
    float x = (fract(position.x+uWind*(0.68+s)/width)-0.5)*width;
    float y = 23.0*fract(position.y-uFall*(0.038+0.043*s))-5.7;
    if(layer>2.5){
      y=-5.0+position.y*0.93+0.21*sin(phase);
      x=(fract(position.x+uWind*2.5/width)-0.5)*width;
      z=position.z*19.0-10.0;
    }
    vec3 p=vec3(x,y,z);
    p += (0.23+0.25*s)*vec3(sin(phase),0.23*cos(2.0*phase),0.58*sin(2.0*phase));
    vec3 curl=vec3(sin(0.51*y+0.42*uTime)+cos(0.33*z+uTime),sin(0.49*x-uTime),cos(0.28*y+0.31*x));
    p += curl*(0.21+uWeather*0.64+uSurge*0.47);
    vec3 d=p-uGust.xyz;
    float swirl=exp(-0.051*dot(d,d))*uGust.w;
    float a=swirl*4.3;
    p.xz=uGust.xz+mat2(cos(a),sin(a),-sin(a),cos(a))*d.xz;
    p.y+=swirl*3.9;
    vec4 eye=viewMatrix*vec4(p,1.0);
    // The shallow-focus layer follows the lens through camera orbits.
    if(layer>1.5 && layer<2.5){
      float depth=1.8+position.z*5.5;
      eye=vec4((fract(position.x+uWind*0.038)-0.5)*2.4*depth/projectionMatrix[0][0]+0.21*sin(phase),
        (fract(position.y-uFall*0.096)-0.5)*1.2*depth+0.16*sin(phase*2.0),-depth,1.0);
    }
    float px=uPixels/max(0.5,-eye.z);
    float size=clamp((0.044+0.117*s*s)*px,1.6,18.0);
    if(layer<0.5) size*=0.58;
    if(layer>1.5) size=layer>2.5 ? min(55.0,px*0.49) : min(92.0,px*(0.12+0.15*s));
    gl_PointSize=max(1.45,size);
    gl_Position=projectionMatrix*eye;
    vAngle=phase+swirl*2.1;
    vKind=layer;
    vAlpha=(0.48+0.43*cos(phase)*cos(phase))*(0.34+0.36*uWeather+0.15*uSurge);
    vAlpha*=smoothstep(0.5,2.2,-eye.z)*(1.0-smoothstep(14.0,17.0,p.y));
    vTint=mix(vec3(0.64,0.86,1.0),vec3(1.0,0.57,0.23),exp(-0.071*dot(p-vec3(0.0,-3.0,-2.0),p-vec3(0.0,-3.0,-2.0))));
  }
`;
const flakeFragment = `
  varying float vKind,vAngle,vAlpha;
  varying vec3 vTint;
  float branch(vec2 p,vec2 dir){
    return length(p-dir*clamp(dot(p,dir)/dot(dir,dir),0.0,1.0));
  }
  void main(){
    vec2 p=gl_PointCoord*2.0-1.0;
    float r=dot(p,p);
    float f=exp(-5.0*r);
    if(vKind>2.5) f=0.057*exp(-r*5.7);
    else if(vKind>1.5) f=0.118*(1.0-smoothstep(0.45,1.0,r))*(0.68+0.42*r);
    else if(vKind>0.5){
      float a=abs(mod(atan(p.y,p.x+0.00001)+vAngle+0.523599,1.047198)-0.523599);
      vec2 q=sqrt(r)*vec2(cos(a),sin(a));
      float d=branch(q,vec2(0.87,0.0));
      d=min(d,branch(q-vec2(0.31,0.0),vec2(0.19,0.22)));
      d=min(d,branch(q-vec2(0.54,0.0),vec2(0.15,0.17)));
      f=0.38*f+0.85*(1.0-smoothstep(0.014,0.094,d));
    }
    gl_FragColor=vec4(vTint*f*vAlpha,1.0);
  }
`;
const wispVertex =
  atmosphere +
  `
  uniform vec4 uGust;
  uniform vec3 uEmber;
  uniform float uPixels,uSweep;
  attribute float kind;
  varying float vKind;
  varying vec3 vColor;
  void main(){
    float s=position.x;
    float t=fract(position.y+uTime*(0.15+0.12*s));
    float phase=position.z*6.283185+t*5.0;
    vec3 p=vec3(1.32,0.81,-4.8)+vec3(t*t*3.2+0.42*t*sin(phase),t*4.8,0.46*t*cos(phase));
    float size=0.082;
    float fade=sin(3.14159*t);
    vec3 c=vec3(2.7,0.81,0.094)*fade;
    if(kind<0.5){
      size=0.65+2.3*t;
      c=vec3(0.008,0.012,0.017)*fade;
    }else if(kind>2.5){
      float f=uSweep-0.35*s;
      float angle=position.y*6.283185+f*11.0;
      p=vec3((f-0.5)*44.0*uSpan,-3.8+f*5.4+sin(angle)*(0.41+s),cos(angle)*2.1+position.z*4.0);
      c=mix(vec3(0.21,1.0,1.0),vec3(1.0,0.59,0.083),step(0.5,position.z))*uSurge*2.5;
    }else if(kind>1.5){
      float f=1.0-uGust.w;
      float a=position.z*6.283185+f*8.8;
      p=vec3(uGust.x,-5.0,uGust.z)+vec3(cos(a)*(0.23+s*2.1),f*(4.0+position.y*6.5),sin(a)*(0.23+s*2.1));
      c=uEmber*2.6*uGust.w;
    }
    vec4 eye=viewMatrix*vec4(p,1.0);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp(uPixels*size/max(1.0,-eye.z),1.6,154.0);
    vColor=c;
    vKind=kind;
  }
`;
const wispFragment =
  atmosphere +
  `
  varying float vKind;
  varying vec3 vColor;
  void main(){
    vec2 p=gl_PointCoord*2.0-1.0;
    float f=exp(-dot(p,p)*6.3);
    if(vKind<0.5) f*=0.38+n(p*4.2-uTime*0.61);
    gl_FragColor=vec4(vColor*f,1.0);
  }
`;

const pineVertex = `
  varying vec3 vColor;
  void main(){
    vec3 branchPos = position;
    float tooth = 0.5+0.5*cos(9.0*atan(position.z,position.x+0.0001));
    branchPos.xz *= 0.84+0.26*tooth;
    branchPos.y -= 0.15*tooth*length(position.xz);
    vec4 p=instanceMatrix*vec4(branchPos,1.0);
    vec3 dir=normalize(mat3(instanceMatrix)*normal);
    float light=0.72+0.32*dot(dir,normalize(vec3(-0.6,0.58,0.41)));
    float mist=smoothstep(12.0,61.0,distance(cameraPosition,p.xyz));
    vColor=mix(instanceColor*light,vec3(0.047,0.079,0.14),mist*mist*0.9);
    gl_Position=projectionMatrix*viewMatrix*p;
  }
`;
const windowFragment = `
  uniform float uTime;
  varying vec3 vWorld;
  void main(){
    vec3 view=normalize(vWorld-cameraPosition);
    vec2 room=vWorld.xy+view.xy*1.25;
    float light=exp(-length((room+vec2(0.81,3.76))*vec2(1.2,0.91)));
    float curtain=0.81+0.19*sin(12.0*room.x+0.05*sin(1.54*uTime));
    vec3 tint=mix(vec3(1.0,0.34,0.057),vec3(1.0,0.65,0.22),light);
    gl_FragColor=vec4(tint*(0.57+2.62*light+0.49*curtain)*(1.0-0.48*smoothstep(-2.75,0.42,vWorld.y)),1.0);
  }
`;

export class WinterSnowStage {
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
  private readonly u = {
    uNoise: { value: this.noise },
    uTime: { value: 0 },
    uSpan: { value: 1 },
    uPixels: { value: 1000 },
    uWeather: { value: 0 },
    uSurge: { value: 0 },
    uEnergy: { value: 0 },
    uSweep: { value: 0 },
    uA: { value: new THREE.Color() },
    uB: { value: new THREE.Color() },
    uEmber: { value: new THREE.Color() },
    uFall: { value: 0 },
    uWind: { value: 0 },
    uGust: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  private surgeAt = -10;
  private gustAt = -10;

  constructor(
    preset: QualityPreset,
    colors: ThemeColorSet,
    private readonly sound: SoundEngineAPI,
  ) {
    this.group.name = '冬夜雪境';
    this.u.uA.value.copy(colors.auroraA);
    this.u.uB.value.copy(colors.auroraB);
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
  private grove() {
    const trees = [];
    for (let i = 0; i < 420; i++) {
      const distant = i < 320;
      const x = distant ? jitter(48) : (i % 2 ? 1 : -1) * (6.4 + random() * 31);
      const z = distant ? -40 + random() * 21 : -18 + random() * 24;
      const h = distant
        ? (3.5 + random() * 7.5) * (0.48 + 0.52 * smoothstep(Math.abs(x), 2, 18))
        : 3.3 + random() * 6;
      trees.push({ x, z, h });
    }
    const pine = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1, 1, 18, 2),
      this.shader(pineVertex, `varying vec3 vColor; void main(){gl_FragColor=vec4(vColor,1.0);}`),
      trees.length * 9,
    );
    const obj = new THREE.Object3D();
    let index = 0;
    for (const { x, z, h } of trees) {
      const base = drift(x, z) - 0.18;
      const tier = (y: number, r: number, height: number, tint: THREE.Color) => {
        obj.position.set(x, base + h * y, z);
        obj.scale.set(r * h, height * h, r * h);
        obj.rotation.y = random() * Math.PI;
        obj.updateMatrix();
        pine.setMatrixAt(index, obj.matrix);
        pine.setColorAt(index++, tint);
      };
      tier(0.21, 0.032, 0.49, new THREE.Color(0.021, 0.013, 0.014));
      const snow = new THREE.Color(0.087, 0.142, 0.216).multiplyScalar(0.37 + 0.67 * random());
      const spruce = new THREE.Color(0.004, 0.017, 0.029);
      for (let i = 0; i < 4; i++) {
        const y = 0.32 + i * 0.157,
          r = 0.204 - i * 0.031;
        tier(y, r, 0.371, spruce);
        tier(y + 0.034, r * 0.94, 0.337, snow);
      }
    }
    this.add('Frosted spruce ridges', pine);
  }
  private cabin() {
    const cabin = new THREE.Group();
    cabin.name = '北境玻璃暖屋';
    cabin.position.set(0, -5, -4.5);
    this.group.add(cabin);
    // Batch beams, roof slabs, porch and fixtures as one timber assembly.
    const blocks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      110,
    );
    const obj = new THREE.Object3D();
    const timber = 0x362329,
      edge = 0x885139,
      frost = 0x91b3d3;
    let k = 0;
    const box = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      color: number | THREE.Color,
      angle = 0,
    ) => {
      obj.position.set(x, y, z);
      obj.scale.set(w, h, d);
      obj.rotation.z = angle;
      obj.updateMatrix();
      blocks.setMatrixAt(k, obj.matrix);
      blocks.setColorAt(k++, new THREE.Color(color));
    };
    box(0, -0.1, 0, 5.85, 0.46, 6.45, timber);
    box(0, 0.125, 0, 5.9, 0.049, 6.49, edge);
    box(0, -0.12, 3.44, 2.1, 0.25, 0.44, edge);
    const pitch = Math.atan2(2.97, 5.46);
    for (const side of [-1, 1]) {
      const angle = side * pitch;
      box(side * 1.485, 2.73, 0, 0.32, 6.35, 5.45, timber, angle);
      box(side * 1.68, 2.85, 0, 0.26, 6.57, 5.62, frost, angle);
      box(side * 1.49, 2.72, 2.74, 0.19, 6.32, 0.12, edge, angle);
      box(side * 1.39, 2.68, 2.53, 0.048, 5.82, 0.059, new THREE.Color(1.6, 0.55, 0.107), angle);
      for (let i = 1; i <= 3; i++) {
        const x = i * 0.645,
          height = 5.35 - 1.84 * x;
        box(x * side, height / 2, 2.22, 0.089, height, 0.18, timber);
      }
      const x = 2.18 * side;
      box(x, 0.51, 3.12, 0.119, 0.89, 0.118, timber);
      box(x, 1.08, 3.12, 0.26, 0.39, 0.26, new THREE.Color(4.3, 1.75, 0.32));
      for (const y of [0.86, 1.31]) box(x, y, 3.12, 0.36, 0.08, 0.36, timber);
      box(x, 1.38, 3.12, 0.38, 0.081, 0.38, frost);
      for (let i = 0; i < 7; i++) box(side * (0.34 + i * 0.347), 0.184, 3.06, 0.31, 0.08, 0.34, edge);
    }
    box(0, 2.68, 2.22, 0.12, 5.36, 0.18, timber);
    for (const y of [0.29, 1.28, 2.38, 3.58, 4.51]) box(0, y, 2.24, 5.77 - 1.08 * y, 0.107, 0.2, timber);
    box(1.32, 3.89, -0.3, 0.56, 3.66, 0.61, 0x443942);
    box(1.32, 5.7, -0.3, 0.73, 0.17, 0.79, 0x201d28);
    box(1.32, 5.81, -0.3, 0.79, 0.09, 0.83, frost);
    blocks.count = k;
    cabin.add(blocks);
    const shape = new THREE.Shape();
    shape.moveTo(-2.86, 0);
    shape.lineTo(2.86, 0);
    shape.lineTo(0, 5.35);
    shape.closePath();
    for (const side of [-1, 1]) {
      const glass = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.shader(surface, windowFragment));
      glass.position.z = side * 2.13;
      glass.rotation.y = side < 0 ? Math.PI : 0;
      cabin.add(glass);
    }
  }
  rebuild(preset: QualityPreset): void {
    this.release();
    this.dome(sky);
    const field = new THREE.PlaneGeometry(140, 88, 96, 64).rotateX(-Math.PI / 2).translate(0, 0, -8);
    const p = field.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, drift(p.getX(i), p.getZ(i)));
    field.computeVertexNormals();
    this.add('Moonlit drifts', new THREE.Mesh(field, this.shader(snowVertex, snowFragment)), -10);
    this.grove();
    this.cabin();
    const count = countByQuality[preset.id];
    const flakes = new THREE.BufferGeometry();
    const coords = new Float32Array(3 * count),
      data = new Float32Array(2 * count);
    for (let i = 0; i < count; i++) {
      const roll = random();
      const kind = roll < 0.003 ? 2 : roll < 0.061 ? 3 : roll < 0.38 ? 1 : 0;
      coords.set([random(), random(), kind === 0 ? random() * 0.54 : 0.54 + 0.46 * random()], 3 * i);
      data.set([random(), kind], 2 * i);
    }
    flakes.setAttribute('position', new THREE.BufferAttribute(coords, 3));
    flakes.setAttribute('data', new THREE.BufferAttribute(data, 2));
    this.add(
      'Four planes of snowfall',
      new THREE.Points(flakes, this.shader(flakeVertex, flakeFragment, true)),
      4,
    );
    const wisps = new THREE.BufferGeometry();
    wisps.setAttribute(
      'position',
      new THREE.BufferAttribute(Float32Array.from({ length: 3 * 960 }, random), 3),
    );
    wisps.setAttribute(
      'kind',
      new THREE.BufferAttribute(
        Float32Array.from({ length: 960 }, (_, i) => (i < 49 ? 0 : i < 111 ? 1 : i < 340 ? 2 : 3)),
        1,
      ),
    );
    this.add(
      'Chimney and fireflies',
      new THREE.Points(wisps, this.shader(wispVertex, wispFragment, true)),
      3,
    );
    this.replayOpening();
  }
  cycleWeatherMode(): string {
    this.mode = (this.mode + 1) % 3;
    return labels[this.mode];
  }
  triggerAuroraSurge(): void {
    this.surgeAt = this.clock;
    this.focus.set(0, 5, -13);
    this.shock = 0.26;
    this.sound.playIntroSwell();
  }
  stirWindAtWorld(worldPos: THREE.Vector3, colors: ThemeColorSet): void {
    this.gustAt = this.clock;
    this.u.uGust.value.set(worldPos.x, worldPos.y, worldPos.z, 1);
    this.u.uEmber.value.setRGB(1, 0.38, 0.069).lerp(colors.secondary, 0.23);
    this.focus.copy(worldPos);
    this.shock = 0.11;
    this.sound.playSparkChime(0.08);
  }
  replayOpening(): void {
    this.clock = this.shock = this.u.uFall.value = this.u.uWind.value = this.u.uTime.value = 0;
    this.u.uGust.value.w = 0;
    this.u.uSurge.value = 0.56;
    this.u.uSweep.value = 0.12;
    this.surgeAt = -0.36;
    this.gustAt = -10;
    this.focus.set(0, 4, -12);
  }
  update({ dt, colors, audio, wideSpan, camera }: Frame) {
    const u = this.u;
    this.clock += dt;
    this.shock *= exp(-dt * 6);
    const age = this.clock - this.surgeAt;
    u.uTime.value = this.clock;
    u.uEnergy.value = audio.energy + 0.41 * audio.beat + 0.2 * audio.treble;
    u.uA.value.copy(colors.auroraA);
    u.uB.value.copy(colors.auroraB);
    u.uSpan.value = clamp(Math.max(wideSpan, camera.aspect / 1.88), 0.69, 2.25);
    u.uSurge.value = smoothstep(age, 0, 0.65) * (1 - smoothstep(age, 1.3, 4.7));
    u.uSweep.value = Math.min(2, age / 3);
    u.uGust.value.w = 1 - smoothstep(this.clock - this.gustAt, 0, 2.6);
    const weather = (u.uWeather.value = THREE.MathUtils.damp(
      u.uWeather.value,
      [0, 0.39, 1][this.mode],
      1.75,
      dt,
    ));
    // Integrate both velocities so changing the weather never teleports flakes.
    u.uFall.value += dt * (0.59 + 1.83 * weather);
    u.uWind.value +=
      dt * (0.29 + 5.7 * weather * weather + 0.31 * sin(this.clock * 0.83) + 1.82 * u.uSurge.value);

    return {
      flashIntensity: 0.31 * u.uSurge.value + 0.1 * u.uGust.value.w,
      shockwaveImpulse: this.shock,
      focalWorldPos: this.focus,
    };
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
