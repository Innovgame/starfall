import * as THREE from 'three';
import type { AudioReactiveData, QualityPreset, ThemeColorSet } from '../types';
import { bough } from './TreeParticles';

const tau = Math.PI * 2;
const additive = {
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
};

// Use the vertical parameter throughout so the dust and the draw-on front stay registered.
function strip(side: number) {
  const segments = 512;
  const path = new THREE.CatmullRomCurve3(Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments;
    const angle = side * (t * (side > 0 ? 20.6 : 16.1) + 1.3);
    const r = .29 + 4.87 * (1 - t) ** .94;
    return new THREE.Vector3(r * Math.cos(angle), -5.6 + 11.8 * t, r * Math.sin(angle));
  }));
  path.arcLengthDivisions = segments * 2;
  const frames = path.computeFrenetFrames(segments, false);
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const axis = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const p = path.getPointAt(i / segments);
    const t = THREE.MathUtils.clamp((p.y + 5.6) / 11.8, 0, 1);
    const twist = .55 * Math.sin(t * 18) + .25;
    axis.crossVectors(frames.tangents[i], new THREE.Vector3(p.x, 0, p.z)).normalize();
    axis.applyAxisAngle(frames.tangents[i], twist).multiplyScalar(.16 * Math.sin(t * Math.PI) ** .43);
    for (const sign of [-1, 1]) {
      positions.push(p.x + sign * axis.x, p.y + sign * axis.y, p.z + sign * axis.z);
      uv.push(t, sign);
    }
    const v = 2 * i;
    if (i) indices.push(v-2, v-1, v, v, v-1, v+1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const motion = `
  uniform float time, morph, intro, beat, energy;
  uniform vec3 ribbonA, ribbonB, star, accent, primary;
  vec3 wind(vec3 p, float side, float h) {
    float a = side * (time * (side > 0. ? .088 : .115) + morph * (1. + h * 1.5));
    p.xz = mat2(cos(a),sin(a),-sin(a),cos(a)) * p.xz * (1. + morph * 1.15);
    p.y += .12 * sin(29. * h + time + side);
    return p;
  }
  float reveal(float h) {
    return smoothstep(.15 + .53 * h, .26 + .53 * h, intro) * (1. - smoothstep(.05,.91,morph));
  }`;

const ribbonVertex = `${motion}
  uniform float side;
  varying vec2 st;
  varying float edge;
  void main() {
    st = uv;
    vec4 mv = modelViewMatrix * vec4(wind(position,side,uv.x),1.);
    vec3 n = wind(position + normal,side,uv.x) - wind(position,side,uv.x);
    edge = pow(max(0., 1. - abs(dot(normalize(normalMatrix*n), normalize(-mv.xyz)))), 2.);
    gl_Position = projectionMatrix * mv;
  }`;
const ribbonFragment = `${motion}
  uniform float side;
  varying vec2 st;
  varying float edge;
  void main() {
    float s = st.x * 128. - time * 2.5;
    float f = st.y + .13 * sin(s + 3. * st.y) * sin(s*.27);
    float threads = pow(.5+.5*cos(f * 24. + sin(s*.4)), 6.);
    float braid = abs(st.y - .49*sin(s*.36 + side));
    float wire = exp(-24.*braid) + .55*exp(-35.*abs(braid-.14));
    float flash = pow(.5+.5*cos(s*.51 + 2.*f), 10.);
    float seam = exp(-abs(abs(st.y)-.77)*21.);
    float spark = pow(.5+.5*cos(1370.*st.x+sin(61.*st.x)*16.-time*3.),12.);
    float filigree = .062 + .17*threads + .78*seam + .4*exp(-abs(f)*9.);
    filigree *= (.71 + .55*flash + .32*edge + .35*energy);
    vec3 tint = mix(side > 0. ? ribbonA : ribbonB, star, .16 * edge + .32*flash);
    vec3 gold = mix(star,vec3(1.,.58,.15),.68);
    vec3 silk = tint*filigree + gold*(.21*wire + spark*(.94*wire+.62*seam));
    float fade = reveal(st.x) * (1. - smoothstep(.69,1.,abs(st.y))) * smoothstep(0.,.048,min(st.x,1.-st.x));
    gl_FragColor = vec4(silk * fade * (side > 0. ? .92 : .58), 1.);
  }`;

const dustVertex = `${motion}
  uniform float pixels, dustGain;
  varying vec3 glow;
  void main() {
    float side = position.z < .5 ? -1. : 1.;
    float h = fract(position.x + time * (.016 + .011 * position.y));
    float a = side * (h * (side > 0. ? 20.6 : 16.1) + 1.3);
    float r = .29 + 4.87 * pow(1. - h, .94);
    vec3 p = vec3(r*cos(a), -5.6 + 11.8*h, r*sin(a));
    float phase = 512. * position.y + time;
    p += (vec3(sin(phase),cos(phase),sin(293.*position.x)) * (.065 + .35*pow(position.y,3.)));
    vec4 mv = modelViewMatrix * vec4(wind(p,side,h),1.);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(pixels * (.032 + .065 * position.z) / max(1.,-mv.z),1.,12.);
    float sparkle = .06 + .78 * pow(.5+.5*sin(2.1*phase),8.);
    glow = (side > 0. ? ribbonA : ribbonB) * sparkle * reveal(h) * dustGain * smoothstep(0.,.075,min(h,1.-h));
  }`;
const dustFragment = `
  varying vec3 glow;
  void main() {
    vec2 d = gl_PointCoord - .5;
    gl_FragColor = vec4(glow * exp(-22.*dot(d,d)),1.);
  }`;

const crystalVertex = `${motion}
  varying vec3 eyePos, facet;
  varying float seed;
  void main() {
    vec3 center = instanceMatrix[3].xyz;
    seed = fract(dot(center,vec3(.571,.391,1.179)));
    float h = (center.y + 6.) / 12.8;
    float scale = smoothstep(.19 + .54*h, .29 + .54*h, intro) * (1. - .38 * morph);
    vec3 jewel = mat3(instanceMatrix) * position * scale;
    float spin = seed * 12. + time * (.25 + seed * .4);
    mat2 rotation = mat2(cos(spin),sin(spin),-sin(spin),cos(spin));
    jewel.xz = rotation * jewel.xz;
    vec3 n = mat3(instanceMatrix) * normal;
    n.xz = rotation * n.xz;
    facet = normalMatrix * n;
    center += morph * vec3(1.9*center.x + sin(spin)*3., 4.*sin(seed*39.+time*.22), center.z*1.9);
    eyePos = (modelViewMatrix * vec4(center+jewel,1.)).xyz;
    gl_Position = projectionMatrix * vec4(eyePos,1.);
  }`;
const crystalFragment = `${motion}
  varying vec3 eyePos, facet;
  varying float seed;
  void main() {
    vec3 n = normalize(facet);
    vec3 v = normalize(-eyePos);
    vec3 ray = reflect(-v,n);
    float fresnel = pow(1. - clamp(dot(n,v),0.,1.), 3.);
    float key = pow(max(0., dot(ray,normalize(vec3(-.65,.58,.72)))), 28.);
    float left = pow(max(0.,dot(ray,normalize(vec3(-.91,.42,-.51)))),16.);
    float right = pow(max(0.,dot(ray,normalize(vec3(.8,.17,-.64)))),22.);
    vec3 prism = .76+.24*cos(9.*dot(n,v)+seed*6.28+vec3(0.,2.09,4.19));
    float band = pow(.5+.5*cos(ray.y * 8. + sin(time + 7.*seed)),8.);
    vec3 base = seed < .33 ? accent : (seed < .64 ? ribbonA : ribbonB);
    vec3 c = base * (.068 + .45 * max(0.,n.y) + .24*band);
    c += prism * fresnel * 1.35 + star * (.19*band + key * (3.5 + beat));
    c += vec3(.38,.75,1.)*left*1.7 + vec3(1.,.61,.25)*right*2.1;
    gl_FragColor = vec4(c,1.);
  }`;

function starLayer(size: number, depth: number) {
  const vertices: number[] = [];
  const edge = (i: number, face = 0) => {
    const r = (i % 2 ? size * .31 : size * (i % 4 ? 1.17 : 1)) * (face ? .77 : 1);
    return [r * Math.cos(i * tau / 8), r * Math.sin(i * tau / 8), face * depth * .4];
  };
  // Cut a beveled girdle around both crowns. Each triangle has its own normal.
  for (const face of [-1, 1]) {
    for (let i = 0; i < 8; ++i) {
      const j = i + face;
      const a = edge(i, face), b = edge(j, face);
      vertices.push(0,0,face*depth, ...a, ...b, ...a, ...edge(i), ...edge(j), ...a, ...edge(j), ...b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

const starVertex = `
  uniform float time, ring;
  varying vec3 facet, eyePos;
  varying vec2 local;
  varying float bead;
  void main() {
    vec3 p = position;
    bead = 0.;
    if (abs(ring) > .5) {
      float phase = uv.x*6.2831853 - time*ring*1.14;
      bead = exp(-108.*(1.-cos(phase*2.)));
      p += normal * (.026*bead);
    }
    facet = normalMatrix * normal;
    local = position.xy;
    eyePos = (modelViewMatrix * vec4(p,1.)).xyz;
    gl_Position = projectionMatrix * vec4(eyePos,1.);
  }`;
const starFragment = `
  uniform vec3 star, ribbonA;
  uniform float beat, flash, ring;
  varying vec3 facet, eyePos;
  varying vec2 local;
  varying float bead;
  void main() {
    vec3 n = normalize(facet), viewDir = normalize(-eyePos);
    vec3 ray = reflect(-viewDir,n);
    float rim = pow(1.-clamp(dot(n,viewDir),0.,1.),2.);
    float key = max(0.,dot(n,normalize(vec3(-.48,.73,.42))));
    float glint = pow(max(0.,dot(ray,normalize(vec3(.83,-.43,-.25)))),12.);
    vec3 gold = mix(vec3(1.,.49,.095),ribbonA,.24);
    vec3 c = gold*(.15+.82*key*key+.49*rim);
    c += star*(1.8*glint+.31*key*rim+5.6*exp(-dot(local,local)*248.));
    if (abs(ring) > .5) c = gold*(.32+.67*key) + star*(3.8*bead+.36*glint);
    gl_FragColor = vec4(c*(1.+beat*.24+flash*1.3),1.);
  }`;
const coronaVertex = `
  varying vec2 p;
  void main() {
    p = uv * 2. - 1.;
    vec4 view = modelViewMatrix * vec4(0.,0.,0.,1.);
    view.xy += position.xy * length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * view;
  }`;
const coronaFragment = `
  uniform vec3 star, ribbonA;
  uniform float time, beat, flash;
  varying vec2 p;
  void main() {
    float r = length(p);
    vec2 q = abs(p);
    float axes = exp(-q.y*198.-q.x*3.1) + .79*exp(-q.x*234.-q.y*4.3);
    float blades = exp(-abs(q.x-q.y)*155.-r*5.8) * (.53+.09*sin(time*.9));
    float fire = 1.45*exp(-r*54.) + .093*exp(-r*5.7) + (axes+blades)*.54;
    vec3 band = (r-vec3(.439,.424,.41))*43.;
    vec3 prism = .018*exp(-band*band) * (.56+.44*cos(7.*p.y+time*.4));
    vec3 light = mix(star,ribbonA,smoothstep(.05,.6,r))*fire + prism;
    gl_FragColor = vec4(light*(1.+beat*.44+3.*flash)*(1.-smoothstep(.72,1.,r)),1.);
  }`;

export class RibbonAndOrnaments {
  readonly group = new THREE.Group();
  private readonly topper = new THREE.Group();
  private readonly halo: THREE.Mesh[] = [];
  private readonly jewels: THREE.InstancedMesh[] = [];
  private readonly dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly crystal: THREE.ShaderMaterial;
  private readonly uniforms = {
    time: { value: 0 }, morph: { value: 0 }, intro: { value: 0 }, beat: { value: 0 }, energy: { value: 0 },
    flash: { value: 0 }, pixels: { value: 720 }, dustGain: { value: 1 },
    star: { value: new THREE.Color() }, accent: { value: new THREE.Color() },
    ribbonA: { value: new THREE.Color() }, ribbonB: { value: new THREE.Color() }, primary: { value: new THREE.Color() },
  };

  constructor(preset: QualityPreset, colors: ThemeColorSet) {
    const u = this.uniforms;
    this.setColors(colors);
    for (const side of [-1, 1]) {
      const shader = new THREE.ShaderMaterial({ ...additive, side: THREE.DoubleSide, forceSinglePass: true,
        uniforms: { ...u, side: { value: side } }, vertexShader: ribbonVertex, fragmentShader: ribbonFragment });
      const ribbon = new THREE.Mesh(strip(side), shader);
      ribbon.frustumCulled = false;
      this.group.add(ribbon);
    }
    this.dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      ...additive, uniforms: u, vertexShader: dustVertex, fragmentShader: dustFragment,
    }));
    this.dust.frustumCulled = false;
    this.dust.onBeforeRender = (renderer, _, camera) => {
      u.pixels.value = (renderer.getRenderTarget()?.height ?? renderer.domElement.height) * .5 * camera.projectionMatrix.elements[5];
    };
    this.crystal = new THREE.ShaderMaterial({ uniforms: u, vertexShader: crystalVertex, fragmentShader: crystalFragment, toneMapped: false });
    this.group.add(this.dust, this.topper);
    this.topper.position.set(0, 6.85, 0);
    const starShader = (ring: number) => new THREE.ShaderMaterial({
      uniforms: { ...u, ring: { value: ring } }, vertexShader: starVertex, fragmentShader: starFragment, toneMapped: false,
    });
    const gem = starShader(0);
    const secondary = new THREE.Mesh(starLayer(.43, .22), gem);
    secondary.rotation.z = Math.PI / 4;
    this.topper.add(new THREE.Mesh(starLayer(.62, .26), gem), secondary);
    for (const [i, radius] of [.69,.78].entries()) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius,.012,6,192), starShader(i ? -1 : 1));
      this.topper.add(ring);
      this.halo.push(ring);
    }
    this.topper.add(new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.ShaderMaterial({
      ...additive, depthTest: false, vertexShader: coronaVertex, fragmentShader: coronaFragment, uniforms: u,
    })));
    this.rebuild(preset);
  }

  private setColors(colors: ThemeColorSet) {
    for (const tint of ['ribbonA', 'ribbonB', 'primary', 'star', 'accent'] as const) this.uniforms[tint].value = colors[tint];
  }

  getStarWorldPosition(out: THREE.Vector3): THREE.Vector3 { return this.topper.getWorldPosition(out); }

  rebuild(preset: QualityPreset): void {
    for (const mesh of this.jewels.splice(0)) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.dust.geometry.dispose();
    const count = preset.ribbonParticles;
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    this.dust.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    this.uniforms.dustGain.value = 14000 / Math.max(1, count);
    const dummy = new THREE.Object3D();
    const geometries = [new THREE.IcosahedronGeometry(.14, 1), new THREE.OctahedronGeometry(.16, 0)];
    geometries.forEach((geometry, shape) => {
      // Non-indexed faces keep a single optical normal across each cut.
      geometry.computeVertexNormals();
      const mesh = new THREE.InstancedMesh(geometry, this.crystal, Math.floor((preset.ornamentCount + 1 - shape) / 2));
      mesh.frustumCulled = false;
      for (let i = 0; i < mesh.count; i++) {
        const index = i * 2 + shape;
        const tier = index % 9;
        const arm = (Math.floor(index / 9) * 8.326 + tier * 1.73) % (21 - tier);
        const { radius, y, angle } = bough(tier, Math.floor(arm), .81 + .18 * (arm % 1));
        dummy.position.set(radius * Math.cos(angle), y - .13, radius * Math.sin(angle));
        dummy.rotation.set(index * .41, arm, .3 * Math.sin(index));
        dummy.scale.setScalar((.69 + .37 * (arm % 1)) * (1 - tier * .043));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      this.jewels.push(mesh);
      this.group.add(mesh);
    });
  }

  update(params: { time: number; dt: number; introProgress: number; morph: number; colors: ThemeColorSet; audio: AudioReactiveData }): void {
    const { time, introProgress, morph, colors, audio } = params;
    this.setColors(colors);
    const u = this.uniforms;
    u.time.value = time;
    u.intro.value = introProgress;
    u.morph.value = morph;
    u.energy.value = audio.energy;
    u.beat.value = audio.beat;
    u.flash.value = Math.exp(-(((introProgress - .844) / .037) ** 2));
    const scale = THREE.MathUtils.smoothstep(introProgress, .78, .853) * (1 - morph);
    this.topper.visible = scale > .001;
    this.topper.scale.setScalar(scale * (1 + .24 * u.flash.value + .038 * audio.beat));
    this.topper.rotation.y = .34 * Math.sin(time * .68);
    this.halo[0].rotation.set(.5, time * .51, .25);
    this.halo[1].rotation.set(-.72, -time * .42, -.4);
  }

  dispose(): void {
    const materials = new Set<THREE.Material>();
    this.group.traverse(child => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose();
        materials.add(child.material);
        if (child instanceof THREE.InstancedMesh) child.dispose();
      }
    });
    for (const material of materials) material.dispose();
    this.jewels.length = this.halo.length = 0;
    this.topper.clear();
    this.group.clear();
  }
}
