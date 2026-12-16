import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, clamp, cos, dot, exp, float, fract, instancedBufferAttribute,
  length, max, min, mix, modelViewMatrix, mx_fractal_noise_float, normalView, pass,
  positionLocal, positionViewDirection, positionWorld, pow, reference, screenSize, screenUV,
  sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4,
  type ShaderNodeObject,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { anamorphic } from 'three/addons/tsl/display/AnamorphicNode.js';
import type { QualityPreset, ThemeColorSet, PhotoItem, SceneId } from '../../types';
import type { ExperienceCallbacks, SoundEngineAPI } from '../../contracts';
import { TreeParticles, bough } from '../TreeParticles';
import { PhotoGallery } from '../PhotoGallery';
import { FireworksShow } from '../FireworksShow';
import { SparkBurst } from '../SparkBurst';

type Expr = ShaderNodeObject<THREE.Node>;
const tau = Math.PI * 2;
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const pulse = (phase: Expr) => sin(phase).mul(.5).add(.5);
const gaussian = (x: Expr) => exp(x.mul(x).negate());
const turn = (p: Expr, a: Expr) => vec3(
  p.x.mul(cos(a)).sub(p.z.mul(sin(a))), p.y, p.x.mul(sin(a)).add(p.z.mul(cos(a)))
);
const polar = (a: Expr, r: Expr, y: Expr) => vec3(cos(a).mul(r), y, sin(a).mul(r));
const fresnel = () => pow(clamp(abs(dot(normalView, positionViewDirection))).oneMinus(), 2.5);
const data = (array: THREE.TypedArray, size: number) =>
  instancedBufferAttribute(new THREE.InstancedBufferAttribute(array, size));
function seeds(count: number) {
  const values = new Float32Array(count * 4);
  for (let i = 0; i < values.length; i++) values[i] = Math.random();
  return data(values, 4);
}

// Each batch owns its quad so disposing it also releases its node attributes in r174.
function sprites(name: string, count: number, position: Expr, size: Expr, color: Expr, shape: Expr) {
  const material = new THREE.SpriteNodeMaterial(additive);
  material.positionNode = position;
  material.scaleNode = size;
  material.colorNode = varying(color).mul(shape);
  const sprite = Object.assign(new THREE.Sprite(material), { count, material });
  sprite.geometry = sprite.geometry.clone();
  sprite.name = name;
  sprite.frustumCulled = false;
  return sprite;
}

function starlight(diamond: Expr = float(0), blur: Expr = float(0)) {
  const p = abs(uv().mul(2).sub(1));
  const r2 = dot(p, p);
  const halo = exp(r2.mul(-5)).mul(.2).add(exp(r2.mul(-20)).mul(.94));
  const rays = exp(min(p.x, p.y).mul(-36)).mul(pow(max(p.x, p.y).oneMinus().max(0), 2));
  const core = smoothstep(.035, .26, p.x.add(p.y)).oneMinus();
  const star = mix(halo, halo.mul(.35).add(core).add(rays.mul(.82)), diamond);
  const disc = smoothstep(.52, .98, r2).oneMinus().add(gaussian(r2.sub(.78).mul(9)).mul(.42));
  return mix(star, disc.mul(.14), blur);
}

function controls(colors: ThemeColorSet) {
  return {
    transition: uniform(0), surge: uniform(0),
    uMetFlashPos: Array.from({ length: 4 }, () => uniform(new THREE.Vector3())),
    uMetFlashColor: Array.from({ length: 4 }, () => uniform(new THREE.Color(0))),
    wishes: Array.from({ length: 6 }, () => uniform(new THREE.Vector4(0, 0, 0, -100))),
    uNyFlashPos: Array.from({ length: 4 }, () => uniform(new THREE.Vector3())),
    uNyFlashColor: Array.from({ length: 4 }, () => uniform(new THREE.Color(0))),
    time: uniform(0), intro: uniform(0), morph: uniform(0), shock: uniform(0), flash: uniform(0),
    wideSpan: uniform(1), cinemaBars: uniform(0), shimmer: uniform(0), pointer: uniform(new THREE.Vector3()),
    bass: uniform(0), beat: uniform(0), energy: uniform(0), worldPerPixel: uniform(.001),
    primary: uniform(colors.primary), secondary: uniform(colors.secondary), accent: uniform(colors.accent),
    star: uniform(colors.star), ribbonA: uniform(colors.ribbonA), ribbonB: uniform(colors.ribbonB),
    skyTop: uniform(colors.skyTop), skyBottom: uniform(colors.skyBottom), galaxyBase: uniform(colors.galaxyBase),
    auroraA: uniform(colors.auroraA), auroraB: uniform(colors.auroraB), flareTint: uniform(colors.flareTint),
  };
}
type Controls = ReturnType<typeof controls>;

function tree(preset: QualityPreset, colors: ThemeColorSet, u: Controls) {
  // Borrow only the deterministic bough, swag and tilted four-arm galaxy data.
  const count = { low: 90000, medium: 110000, high: 135000, ultra: 160000 }[preset.id];
  const source = new TreeParticles({ ...preset, treeParticles: count }, colors);
  const geometry = (source.group.children[0] as THREE.Points).geometry;
  const attr = (key: string) => geometry.getAttribute(key).array;
  const branches = data(attr('aTreePos'), 3), galaxy = data(attr('aNebulaPos'), 3);
  const info = new Float32Array(count * 4);
  for (const [j, key] of ['aRandom', 'aSize', 'aRole', 'aPhase'].entries()) {
    const a = attr(key);
    for (let i = 0; i < count; i++) info[i * 4 + j] = a[i];
  }
  const h = data(attr('aHeightNorm'), 1);
  source.dispose();
  const packed = data(info, 4);
  const rnd = packed.x, size = packed.y, role = packed.z, phase = packed.w;
  const mask = (id: number) => abs(role.sub(id)).oneMinus().max(0);
  const core = mask(1), tinsel = mask(2), diamond = mask(3), dust = mask(4);
  const { time, morph, intro, star, bass, primary, secondary, accent } = u;
  const wave = time.mul(.95).add(phase);
  const life = fract(rnd.add(time.mul(size.mul(.03).add(.055))));
  const breath = sin(wave.add(h.mul(9))).mul(.008).add(bass.mul(.018)).add(1);
  const y = life.mul(1.4).sub(.7).mul(dust).add(sin(wave.mul(1.27)).mul(.025));
  const tips = turn(branches.mul(vec3(breath, 1, breath)), dust.mul(time.mul(.07).add(sin(wave).mul(.1))));
  const rising = smoothstep(0, .16, intro);
  const flight = smoothstep(0, .275, intro.sub(h.mul(.52)).sub(rnd.mul(.045)));
  const ignition = gaussian(intro.sub(h.mul(.52)).sub(.21).mul(18));
  const origin = polar(phase, rnd.mul(4.4).add(1).mul(rising), rising.mul(size).mul(.22).sub(5.96));
  const spiral = turn(mix(origin, tips.add(vec3(0, y, 0)), flight), flight.oneMinus().mul(time.mul(1.8).add(h.mul(5))));
  const burst = morph.mul(morph.oneMinus()).mul(4);
  const p = turn(mix(spiral, turn(galaxy, time.mul(.042)), morph), burst.mul(h.mul(4).add(sin(wave).mul(.43))));
  const drift = vec3(sin(p.y.add(wave)), cos(p.z.mul(.6).add(wave)), sin(p.x.add(wave))).mul(burst.mul(1.6));
  const delta = p.sub(u.pointer);
  const attraction = exp(dot(delta, delta).mul(-.65));
  const pos = p.add(drift).add(delta.mul(attraction.mul(.82))).mul(u.shock.mul(rnd.mul(.063).add(.028)).add(1));
  const d = modelViewMatrix.mul(vec4(pos, 1)).z.negate().max(.2);
  const blur = smoothstep(4, 17, abs(d.sub(20)));
  const sparkle = pow(pulse(u.shimmer.mul(rnd.add(.7)).add(phase)), 14);
  let tint = mix(primary, secondary, rnd.mul(.15));
  tint = mix(tint, mix(primary, secondary, sin(h.mul(31).sub(time)).mul(.25).add(.38)), core);
  tint = mix(tint, mix(secondary, star, .2), tinsel);
  tint = mix(tint, mix(accent, star, rnd), diamond);
  tint = mix(tint, mix(primary, accent, rnd), dust);
  tint = mix(tint, mix(primary, accent, pulse(phase.add(length(galaxy).mul(.6)))), morph.mul(.55));
  let gain: Expr = rnd.mul(.38).add(.11).mul(bass.mul(.35).add(1));
  gain = mix(gain, rnd.mul(.052).add(.038).mul(bass.mul(.7).add(1)), core);
  gain = mix(gain, sparkle.mul(.82).add(.22), tinsel);
  gain = mix(gain, sparkle.mul(pow(rnd, 3)).mul(3.6).add(.16), diamond);
  gain = mix(gain, sparkle.mul(.6).add(.15).mul(sin(life.mul(Math.PI))), dust);
  const hot = mix(tint, vec3(1, .96, .88), smoothstep(.7, 3.2, gain).mul(.67));
  const diameter = float(.099).sub(core.mul(.019)).sub(tinsel.mul(.023))
    .add(diamond.mul(sparkle.mul(pow(rnd, 5)).mul(.24).add(.006))).mul(size);
  const pixel = d.mul(u.worldPerPixel);
  const scale = clamp(diameter.mul(blur.mul(.85).add(1)), pixel.mul(1.8), pixel.mul(62));
  const glow = hot.mul(gain).add(vec3(1, .58, .19).mul(ignition.mul(.68))).add(star.mul(attraction.mul(.46)))
    .mul(sin(wave.mul(1.4)).mul(.18).add(1)).mul(morph.mul(1.35).add(1)).mul(.61 * (100000 / count) ** .75)
    .mul(rising).mul(mix(.045, 1, flight)).mul(smoothstep(.5, 4, d))
    .mul(min(1, pow(diameter.div(pixel.mul(1.8)), 2))).div(blur.mul(1.8).add(1));
  return sprites('Conifer • spiral nebula', count, pos, scale, glow, starlight(varying(diamond), varying(blur.mul(.72))));
}

function ribbons(group: THREE.Object3D, preset: QualityPreset, u: Controls) {
  const { time, morph, intro } = u;
  for (const side of [-1, 1]) {
    const tint = side > 0 ? u.ribbonA : u.ribbonB;
    const path = (h: Expr, spread: Expr) => {
      const a = h.mul(side > 0 ? 20.6 : 16.1).add(1.3).add(time.mul(side > 0 ? .088 : .115))
        .add(morph.mul(h.mul(1.5).add(1))).mul(side);
      const twist = sin(h.mul(18)).mul(.55).add(.25);
      const r = pow(h.oneMinus().max(0), .94).mul(4.87).add(.29).add(spread.mul(sin(twist)));
      const y = h.mul(11.8).sub(5.6).add(spread.mul(cos(twist))).add(sin(h.mul(29).add(time).add(side)).mul(.12));
      return polar(a, r.mul(morph.mul(1.15).add(1)), y);
    };
    const reveal = (h: Expr) => smoothstep(.15, .26, intro.sub(h.mul(.53))).mul(smoothstep(.05, .91, morph).oneMinus());
    const h = uv().x, w = uv().y.mul(2).sub(1);
    const s = h.mul(128).sub(time.mul(2.5));
    const f = w.add(sin(s.add(w.mul(3))).mul(sin(s.mul(.27))).mul(.13));
    const threads = pow(pulse(f.mul(19).add(sin(s.mul(.4)))), 8);
    const seam = exp(abs(abs(w).sub(.86)).mul(-22));
    const flash = pow(pulse(s.mul(.51).add(f.mul(2))), 10);
    const silk = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.DoubleSide, forceSinglePass: true });
    silk.positionNode = path(h, w.mul(.16).mul(pow(sin(h.mul(Math.PI)).max(0), .43)));
    silk.colorNode = mix(tint, u.star, flash.mul(.42)).mul(threads.mul(.17).add(seam.mul(.88))
      .add(exp(abs(f).mul(-10)).mul(.48)).add(.08)).mul(flash.mul(.56).add(.75).add(u.energy.mul(.35)));
    silk.opacityNode = reveal(h).mul(smoothstep(.93, 1, abs(w)).oneMinus()).mul(side > 0 ? .92 : .58);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 512, 1), silk);
    band.frustumCulled = false;
    const count = preset.ribbonParticles / 2;
    const seed = seeds(count);
    const lift = fract(seed.x.add(time.mul(seed.y.mul(.011).add(.016))));
    const phase = seed.y.mul(512).add(time);
    const offset = vec3(sin(phase), cos(phase), sin(seed.x.mul(293))).mul(pow(seed.y, 3).mul(.35).add(.065));
    const dust = tint.mul(pow(pulse(phase.mul(2.1)), 8).mul(.78).add(.06)).mul(reveal(lift))
      .mul(7000 / count).mul(smoothstep(0, .075, min(lift, lift.oneMinus())));
    group.add(band, sprites('Ribbon sparks', count, path(lift, float(0)).add(offset), seed.z.mul(.065).add(.04), dust, starlight()));
  }
}

function ornaments(group: THREE.Object3D, preset: QualityPreset, u: Controls) {
  const dummy = new THREE.Object3D();
  const geometries = [new THREE.IcosahedronGeometry(.14, 1), new THREE.OctahedronGeometry(.16)];
  geometries.forEach((geometry, shape) => {
    const material = new THREE.MeshStandardNodeMaterial({ roughness: .18, metalness: .6, flatShading: true });
    const rise = smoothstep(.19, .76, u.intro);
    const nebulaFade = smoothstep(.04, .68, u.morph).oneMinus();
    material.positionNode = positionLocal.mul(rise.mul(nebulaFade));
    const ray = normalView.dot(vec3(-.45, .58, .68)).max(0);
    const glint = pow(ray, 14).mul(u.beat.add(3)).add(fresnel().mul(1.1));
    material.colorNode = shape ? u.ribbonA : u.accent;
    material.emissiveNode = u.star.mul(glint).add(mix(u.ribbonB, u.ribbonA, pulse(positionWorld.y.mul(3)))
      .mul(normalView.y.max(0).mul(.52).add(.14)));
    const mesh = new THREE.InstancedMesh(geometry, material, Math.floor((preset.ornamentCount + 1 - shape) / 2));
    mesh.frustumCulled = false;
    for (let i = 0; i < mesh.count; i++) {
      const index = i * 2 + shape, tier = index % 9;
      const arm = (Math.floor(index / 9) * 8.326 + tier * 1.73) % (21 - tier);
      const { radius, y, angle } = bough(tier, Math.floor(arm), .81 + .18 * (arm % 1));
      dummy.position.set(radius * Math.cos(angle), y - .13, radius * Math.sin(angle));
      dummy.rotation.set(index * .41, arm, .3 * Math.sin(index));
      dummy.scale.setScalar((.69 + .37 * (arm % 1)) * (1 - tier * .043));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    group.add(mesh);
  });
}

function bethlehem(group: THREE.Object3D, u: Controls) {
  const pivot = new THREE.Group();
  pivot.position.y = 6.85;
  const vertices: number[] = [];
  function edge(i: number) {
    const r = i % 2 ? .17 : i % 4 ? .42 : i % 8 ? .76 : .62;
    return [r * Math.cos(i * tau / 16), r * Math.sin(i * tau / 16), 0];
  }
  for (let i = 0; i < 16; i++) {
    vertices.push(0, 0, .26, ...edge(i), ...edge(i + 1), 0, 0, -.26, ...edge(i + 1), ...edge(i));
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  const gem = new THREE.MeshBasicNodeMaterial();
  const shine = dot(normalView, vec3(-.45, .65, .75)).max(0);
  const flare = gaussian(u.intro.sub(.844).div(.037));
  const fire = flare.mul(2).add(u.beat.mul(.4)).add(1);
  const gold = mix(vec3(1, .51, .13), u.ribbonA, .35);
  gem.colorNode = mix(gold, u.star, shine).mul(shine.mul(shine).mul(2.3).add(.58))
    .add(gold.mul(fresnel().mul(1.6))).add(u.star.mul(exp(length(positionLocal.xy).mul(-7)).mul(6))).mul(fire);
  pivot.add(new THREE.Mesh(geo, gem));
  const rings = [.69, .78].map(radius => {
    const metal = new THREE.MeshBasicNodeMaterial();
    metal.colorNode = gold.mul(shine.add(.55)).add(u.star.mul(fresnel()));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, .012, 8, 128), metal);
    pivot.add(ring);
    return ring;
  });
  const radial = length(uv().mul(2).sub(1));
  const corona = sprites('Corona', 1, vec3(0), float(5), u.star.mul(fire),
    starlight(float(1)).mul(.74).add(exp(radial.mul(-6)).mul(.18)).mul(smoothstep(.72, 1, radial).oneMinus()));
  corona.material.depthTest = false;
  pivot.add(corona);
  group.add(pivot);
  return (camera: THREE.PerspectiveCamera) => {
    const scale = THREE.MathUtils.smoothstep(u.intro.value, .78, .853) * (1 - u.morph.value);
    pivot.visible = scale > .001;
    pivot.scale.setScalar(scale * (1 + .038 * u.beat.value + .28 * u.flash.value));
    pivot.quaternion.copy(camera.quaternion);
    pivot.rotateY(.36 * Math.sin(u.time.value * .68));
    rings[0].rotation.set(.5, u.time.value * .51, .25);
    rings[1].rotation.set(-.72, -u.time.value * .42, -.4);
  };
}

function sky(group: THREE.Object3D, u: Controls) {
  const { time, wideSpan } = u;
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = positionWorld.sub(cameraPosition).normalize();
  const clouds = mx_fractal_noise_float(dir.mul(4).add(time.mul(.008)), 4, 2.05, .53);
  const band = gaussian(dir.y.sub(dir.x.mul(.38)).add(clouds.mul(.14)).mul(5));
  const nebula = pow(clouds.mul(.65).add(.48).max(0), 3).mul(band.mul(.15).add(.026));
  dome.colorNode = mix(u.skyBottom, u.skyTop, smoothstep(-.14, .64, abs(dir.y)))
    .add(mix(u.auroraA, u.auroraB, pulse(dir.x.mul(4).add(clouds))).mul(nebula));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24), dome);
  sky.renderOrder = -100;
  group.add(sky);
  for (let i = 0; i < 3; i++) {
    const curtain = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.BackSide });
    const a = uv().x.mul(tau).add(i * 2.3);
    const stream = a.mul(6).add(time.mul(.16)).add(sin(a.mul(11).sub(time.mul(.23))).mul(.47));
    const h = uv().y;
    const fold = sin(stream).mul(3.1).add(sin(a.mul(13).add(time.mul(.3))).mul(1.2));
    const distance = float(46 + i * 9).add(fold).mul(wideSpan.mul(.21).add(.79));
    curtain.positionNode = polar(a, distance, h.mul(23).add(fold).add(i * 2 - 1.5));
    const threads = pulse(a.mul(240).add(sin(stream).mul(12)).add(h.mul(3))).mul(.38).add(.62);
    curtain.colorNode = mix(u.auroraA, u.auroraB, pulse(stream.mul(.5).add(h.mul(5))));
    curtain.opacityNode = threads.mul(smoothstep(0, .12, h)).mul(exp(h.mul(-4.4)))
      .mul(smoothstep(.7, 1, h).oneMinus()).mul(pulse(stream).mul(.09).add(.025));
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 320, 4, true), curtain);
    mesh.frustumCulled = false;
    mesh.renderOrder = -20;
    group.add(mesh);
  }
}

function frozenLake(group: THREE.Object3D, preset: QualityPreset, u: Controls) {
  const { time, morph, wideSpan, shock, primary, secondary, star } = u;
  const floor = new THREE.MeshBasicNodeMaterial(additive);
  const p = positionWorld.xz, radius = length(p), r = radius.div(wideSpan);
  const noise = mx_fractal_noise_float(positionWorld.mul(vec3(.75, 1, 2.2)).add(time.mul(.13)), 3);
  const ripple = r.add(noise.mul(.15));
  const caustics = pow(pulse(ripple.mul(16).sub(time.mul(1.9))), 10);
  const wave = gaussian(ripple.sub(shock.oneMinus().mul(13)).mul(4)).mul(shock);
  // Intersect the reflected view ray with the axial plane through the conifer.
  const eye = cameraPosition.xz, forward = eye.normalize();
  const along = dot(p, forward);
  const lateral = abs(dot(p, vec2(forward.y, forward.x.negate())).add(noise.mul(.36)));
  const projection = length(eye).sub(along).max(.01);
  const mirrorH = along.mul(cameraPosition.y.add(6.05)).div(projection).div(12.9).add(noise.mul(.024));
  const width = mirrorH.oneMinus().max(0).mul(4.9).mul(projection).div(length(eye).max(.01)).add(.16);
  const silhouette = gaussian(lateral.div(width)).mul(smoothstep(-.1, .03, mirrorH))
    .mul(smoothstep(.96, 1.05, mirrorH).oneMinus()).mul(smoothstep(0, .22, u.intro.sub(mirrorH.mul(.52))))
    .mul(morph.oneMinus()).mul(pulse(mirrorH.mul(57)).mul(.055).add(.04)).mul(noise.add(.85).max(0));
  floor.colorNode = u.galaxyBase.mul(caustics.mul(.04).add(.024)).mul(exp(r.mul(-.115)))
    .add(mix(primary, secondary, caustics).mul(silhouette)).add(star.mul(wave.mul(.42)));
  floor.opacityNode = smoothstep(14, 31, r).oneMinus().mul(morph.mul(-.76).add(1));
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), floor);
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = -6.05;
  lake.renderOrder = -10;
  group.add(lake);
  const seed = seeds(preset.galaxyParticles);
  const poolR = pow(seed.x, 1.55).mul(15).add(.45);
  const a = seed.y.mul(4).floor().mul(tau / 4).add(poolR.mul(.85)).add(seed.z.mul(1.22))
    .add(time.mul(.85).div(poolR.add(.85)));
  const poolPos = polar(a, poolR.mul(wideSpan), seed.w.mul(.22).add(sin(a.mul(4)).mul(.04)).sub(6));
  const shine = pow(pulse(seed.z.mul(92).add(time.mul(2))), 6).mul(.65).add(.16);
  const glow = mix(u.galaxyBase, star, seed.w).mul(shine).mul(smoothstep(4, 16, poolR).oneMinus())
    .mul(morph.mul(-.77).add(1)).mul(26000 / preset.galaxyParticles).mul(wideSpan);
  group.add(sprites('Four-arm pool', preset.galaxyParticles, poolPos, seed.w.mul(.092).add(.04), glow, starlight()));
  const soft = exp(dot(uv().sub(.5), uv().sub(.5)).mul(-20));
  const plume = seeds(32);
  const plumePower = smoothstep(0, .24, u.intro.sub(plume.y.mul(.52))).mul(morph.oneMinus());
  group.add(sprites('Tree heart', 32, polar(plume.x.mul(tau), plume.w.mul(.55), plume.y.mul(11.5).sub(5.6)),
    vec2(plume.y.oneMinus().mul(5).add(1), 5), mix(primary, secondary, plume.z).mul(.015).mul(plumePower), soft));
  const mist = seeds(52);
  group.add(sprites('Ground mist', 52, polar(mist.x.mul(tau).add(time.mul(.024)), mist.z.mul(12).mul(wideSpan), mist.y.sub(6)),
    vec2(wideSpan.mul(8), 1.2), u.galaxyBase.mul(.017).mul(morph.oneMinus()), soft));
}

function atmosphere(group: THREE.Object3D, stars: THREE.Group, preset: QualityPreset, u: Controls) {
  const { time, wideSpan, star, accent } = u;
  const seed = seeds(preset.starfieldCount);
  const theta = seed.y.mul(Math.PI);
  const pos = polar(seed.x.mul(tau), sin(theta), cos(theta)).mul(seed.z.mul(42).add(65));
  const twinkle = pulse(seed.y.mul(977).add(time.mul(1.6))).mul(.7).add(.3);
  const glow = mix(vec3(.55, .75, 1), star, seed.z).mul(twinkle).mul(seed.w.mul(1.4).add(.25));
  stars.add(sprites('Deep stars', preset.starfieldCount, pos, seed.w.mul(.38).add(.17), glow, starlight()));
  const snow = seeds(preset.snowParticles);
  const wind = time.mul(.37).add(snow.w.mul(42));
  const snowY = fract(snow.y.sub(time.mul(snow.z.mul(.039).add(.018)))).mul(28).sub(7);
  const flakes = polar(snow.x.mul(tau), snow.z.sqrt().mul(33).mul(wideSpan.sqrt()), snowY)
    .add(vec3(sin(wind), 0, cos(wind.mul(.75))));
  const depth = modelViewMatrix.mul(vec4(flakes, 1)).z.negate();
  const blur = smoothstep(1.8, 10, depth).oneMinus();
  const scale = snow.w.mul(.089).add(.048).mul(blur.mul(2.4).add(1)).min(depth.max(.1).mul(.068));
  const light = mix(vec3(.75, .84, 1), accent, snow.x).mul(pulse(wind).mul(.45).add(.35))
    .mul(smoothstep(.8, 3, depth)).mul(smoothstep(-6.2, -4.8, snowY)).mul(blur.mul(-.62).add(1));
  group.add(sprites('Bokeh snow', preset.snowParticles, flakes, scale, light, starlight(float(0), varying(blur))));
  // Stagger short trails around the sky, keeping each wake on its head's trajectory.
  const trail = new Float32Array(8 * 72 * 2);
  for (let i = 0; i < 576; i++) { trail[2*i] = Math.floor(i / 72); trail[2*i+1] = (i % 72) / 72; }
  const meteor = data(trail, 2);
  const age = fract(time.mul(.047).add(meteor.x.mul(.38197))).mul(12);
  const progress = age.sub(meteor.y.mul(.19));
  const path = polar(meteor.x.mul(2.4).add(progress.mul(.63)), wideSpan.mul(38), progress.mul(-12).add(17));
  const visible = smoothstep(0, .12, progress).mul(smoothstep(.75, 1, age).oneMinus());
  group.add(sprites('Meteors', 576, path, meteor.y.oneMinus().mul(.32).add(.09),
    star.mul(pow(meteor.y.oneMinus(), 3)).mul(visible).mul(1.4), starlight()));
}

const WATER_Y = -5.85;
const gold = vec3(1, .51, .145), blue = vec3(.105, .38, 1);

function skyline(group: THREE.Group, u: Controls) {
  const blocks: THREE.Matrix4[] = [];
  const windows: number[] = [];
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    blocks.push(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y + h / 2, z));
  for (let left = -54; left < 54;) {
    const w = 1.1 + Math.random() * 2.1, x = left + w / 2;
    const h = 1.4 + Math.random() ** 2 * 9 * Math.min(1, .36 + Math.abs(x) / 20);
    const z = -34 - Math.random() * 1.5;
    block(x, WATER_Y, z, w, h, 1.5);
    const warm = Math.random() > .44;
    for (let row = .4; row < h - .22; row += .31) {
      const lit = Math.random() * .7;
      for (let col = .21; col < w - .16; col += .245) {
        if (Math.random() < lit) windows.push(left + col, WATER_Y + row, z + .77, Number(warm) + Math.random() * .8);
      }
    }
    if (h > 6) {
      block(x, WATER_Y + h, z, w * .62, .52, 1);
      block(x, WATER_Y + h, z, .065, 1.44, .065);
      windows.push(x, WATER_Y + h + 1.44, z, 2);
    }
    left += w + Math.random() * .3;
  }
  block(0, WATER_Y, -32, 112, .26, .75);
  const glass = new THREE.MeshBasicNodeMaterial();
  glass.colorNode = mix(vec3(.006, .012, .035), vec3(.001, .002, .009), uv().y);
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(), glass, blocks.length);
  blocks.forEach((matrix, i) => city.setMatrixAt(i, matrix));
  const pane = data(new Float32Array(windows), 4);
  const lights = mix(blue, gold, smoothstep(.8, 1, pane.w)).mul(fract(pane.w).mul(1.6).add(.2));
  const beacon = seeds(161);
  const x = data(Float32Array.from({ length: 161 }, (_, i) => (i - 80) * .68), 1);
  group.add(city, sprites('Glass towers • windows', windows.length / 4, pane.xyz, vec2(.16, .22), lights, float(1)),
    sprites('Promenade', 161, vec3(x, WATER_Y + .32, -31.58), beacon.x.mul(.54).add(.54),
      gold.mul(pulse(u.time.add(x)).add(2.6)), starlight(float(1))));
}

function harborWater(group: THREE.Group, u: Controls) {
  const water = new THREE.MeshBasicNodeMaterial();
  const p = positionWorld.xz, t = u.time;
  const waves = mx_fractal_noise_float(vec3(p.x.mul(.9), p.y.mul(3.5), t.mul(.43)), 4, 2.1, .49);
  const swell = sin(p.y.mul(8).add(p.x).sub(t.mul(1.4))).mul(.24)
    .add(sin(p.y.mul(17).sub(p.x.mul(.7)).add(t.mul(2.2))).mul(.16)).add(waves);
  const glint = pow(clamp(swell.mul(.8).add(.48)), 4);
  // Project a reflected eye ray onto the vertical plane of each light source.
  const view = p.sub(cameraPosition.xz).div(cameraPosition.z.sub(p.y).max(.01));
  const slope = cameraPosition.y.sub(WATER_Y).div(cameraPosition.z.sub(p.y).max(.01));
  const rayX = view.x.add(swell.mul(.034));
  const shoreX = rayX.mul(cameraPosition.z.add(32)).add(cameraPosition.x);
  const shore = exp(p.y.add(32).max(0).mul(-.115));
  const city = mix(blue, gold, pulse(shoreX.mul(2.6))).mul(shore).mul(glint.mul(1.1).add(.032));
  const moon = gaussian(rayX.add(.29).mul(10)).mul(glint).mul(vec3(.38, .56, .87));
  const drones = gaussian(rayX.mul(4.2)).mul(glint).mul(gold).mul(u.energy.mul(.3).add(.35));
  let reflection: Expr = vec3(.003, .009, .026).add(city).add(moon).add(drones);
  u.uNyFlashPos.forEach((pos, i) => {
    const depth = cameraPosition.z.sub(pos.z);
    const dx = rayX.mul(depth).add(cameraPosition.x).sub(pos.x);
    const dy = slope.mul(depth).sub(cameraPosition.y.sub(WATER_Y)).sub(pos.y.sub(WATER_Y));
    const streak = gaussian(dx.mul(.34)).mul(gaussian(dy.mul(.068))).mul(glint.mul(2.6).add(.055));
    reflection = reflection.add(u.uNyFlashColor[i].mul(streak));
  });
  water.colorNode = reflection;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(140, 78), water);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, WATER_Y, 7);
  group.add(plane);
}

function stream(count: number) {
  const buffer = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  return { buffer, node: instancedBufferAttribute(buffer) };
}

function smokeClouds(group: THREE.Group, u: Controls) {
  const count = 180, seed = seeds(count);
  const { node, buffer } = stream(count);
  buffer.array.fill(-100);
  let index = 0;
  const age = clamp(u.time.sub(node.w), 0, 7);
  const center = node.xyz.add(vec3(age.mul(.45).add(seed.x.mul(2)), age.mul(.38), seed.y));
  let tint: Expr = vec3(.013, .015, .025);
  u.uNyFlashPos.forEach((pos, i) => {
    const d = center.sub(pos);
    tint = tint.add(u.uNyFlashColor[i].mul(exp(dot(d, d).mul(-.037))).mul(.105));
  });
  const r = length(uv().sub(.5)).mul(2);
  const billow = mx_fractal_noise_float(vec3(uv().mul(4), varying(seed.z).mul(21).add(u.time.mul(.17))), 3);
  const soft = smoothstep(.12, 1, r).oneMinus().mul(billow.add(.54).max(0));
  group.add(sprites('Flash-lit smoke', count, center, age.mul(.65).add(3).mul(smoothstep(5, 7, age).oneMinus()),
    tint.mul(smoothstep(1, 7, age).oneMinus()), soft));
  return (x: number, y: number, z: number, birth: number) => {
    for (let i = 0; i < 9; i++) {
      buffer.setXYZW(index, x + Math.random() * 5 - 3.5, y + Math.random() * 4 - 2, z + Math.random() * 4 - 2, birth);
      index = (index + 1) % count;
    }
    buffer.needsUpdate = true;
  };
}

function droneShow(group: THREE.Group, u: Controls) {
  const count = 3000, seed = seeds(count);
  const start = stream(count), end = stream(count), progress = uniform(1);
  const blend = smoothstep(0, 1, progress);
  const base = mix(start.node.xyz, end.node.xyz, blend);
  const phase = seed.x.mul(tau).add(u.time.mul(1.25));
  const lift = sin(u.time.mul(.8).add(base.x.mul(.29))).mul(.09);
  const arc = blend.mul(blend.oneMinus()).mul(4);
  const pos = base.add(vec3(cos(phase), sin(phase), cos(phase.mul(2))).mul(arc.mul(1.55).add(.023)))
    .add(vec3(0, lift.add(4.4), -4));
  const glow = mix(vec3(1, .21, .038), vec3(1, .94, .54), clamp(base.y.mul(.19).add(.54)))
    .mul(pulse(phase).mul(.63).add(1.75).add(u.beat).add(u.energy.mul(.6)));
  group.add(sprites('Celestial drones', count, pos, float(.182).add(u.bass.mul(.035)), glow, starlight()));
  const labels = ['2027', '新年快乐', '星穹花灯', 'HAPPY NEW YEAR'];
  let current = 0;
  function textSamples(label: string) {
    const canvas = document.createElement('canvas');
    const w = canvas.width = 1024, h = canvas.height = 224;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '900 178px "Arial Black", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const scale = Math.min(1, (w - 24) / Math.max(1, ctx.measureText(label).width));
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.fillText(label, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h).data, hits: number[] = [];
    for (let i = 0; i < w * h; i++) if (pixels[i * 4 + 3] > 100) hits.push(i);
    if (!hits.length && label !== '2027') return textSamples('2027');
    const unit = Math.min(13 / Math.max(1, ctx.measureText(label).width * scale), .032);
    for (let i = 0; i < count; i++) {
      const k = hits[Math.floor((i + Math.random()) * hits.length / count)] ?? 0;
      end.buffer.setXYZW(i, (k % w - w / 2) * unit, (h / 2 - Math.floor(k / w)) * unit, Math.random() * .3, 1);
    }
  }
  function lantern() {
    for (let i = 0; i < count; i++) {
      const a = (i % 40) * tau / 40, t = Math.floor(i / 40) / 74;
      const y = t * 6 - 3.5;
      const r = y < -1.6 ? .18 + .1 * Math.sin(a * 5) : y < -1.3 || y > 2.15 ? 1.2 :
        Math.sqrt(1 - ((y - .42) / 2.05) ** 2) * (2.38 + .12 * Math.cos(a * 10));
      end.buffer.setXYZW(i, r * Math.cos(a), y, r * Math.sin(a), 1);
    }
  }
  function select(index: number, reveal = false) {
    const fraction = THREE.MathUtils.smoothstep(progress.value, 0, 1);
    const from = start.buffer.array, to = end.buffer.array;
    for (let i = 0; i < from.length; i++) from[i] += (to[i] - from[i]) * fraction;
    current = index;
    if (index === 2) lantern();
    else textSamples(labels[index]);
    if (reveal) {
      for (let i = 0; i < count; i++) start.buffer.setXYZW(i, (Math.random() - .5) * 20, Math.random() * 9 - 6, -Math.random() * 6, 1);
    }
    start.buffer.needsUpdate = end.buffer.needsUpdate = true;
    progress.value = reveal ? .934 : 0;
    return labels[index];
  }
  return {
    opening: () => select(0, true), next: () => select((current + 1) % 4),
    blessing(text: string) { labels[1] = text.trim() || '新年快乐'; select(1); },
    update(dt: number) { progress.value = Math.min(1, progress.value + dt * (progress.value >= .934 ? .13 : .65)); },
  };
}

function niagara(group: THREE.Group, count: number, u: Controls) {
  const seed = seeds(count), strength = uniform(1);
  const age = fract(seed.y.add(u.time.mul(seed.z.mul(.16).add(.49))));
  const strand = seed.x.mul(155).floor().div(155).sub(.5);
  const x = strand.mul(41).mul(u.wideSpan).add(sin(seed.w.mul(tau)).mul(age).mul(.23));
  const y = age.mul(age).mul(-6.7).add(.92).add(sin(strand.mul(13)).mul(.42));
  const z = age.mul(2).add(seed.z).sub(18);
  const sweep = pulse(strand.mul(11).sub(u.time.mul(2))).mul(.68).add(.32);
  const light = gold.mul(strength).mul(age.oneMinus().sqrt()).mul(sweep).mul(seed.w.mul(3).add(.55));
  const curtain = sprites('Niagara • golden rain', count, vec3(x, y, z), vec2(.127, age.mul(.48).add(.27)), light, starlight());
  group.add(curtain);
  return (dt: number, active: boolean) => {
    strength.value = THREE.MathUtils.damp(strength.value, active ? 1 : 0, 3, dt);
    curtain.visible = strength.value > .008;
  };
}

const patterns = ['willow', 'brocade', 'mum', 'crossette', 'saturn', 'heart', 'star'] as const;
type Pattern = typeof patterns[number];
const palette = [0xffb039, 0xffda7c, 0xff3474, 0x68dfff, 0xad74ff, 0xff4462, 0x56ffe0].map(c => new THREE.Color(c));

function harborGala(group: THREE.Group, u: Controls, preset: QualityPreset, sound: SoundEngineAPI,
  onState?: ExperienceCallbacks['onFireworksStateChange']) {
  skyline(group, u);
  harborWater(group, u);
  const smoke = smokeClouds(group, u), drones = droneShow(group, u);
  const count = { low: 16000, medium: 20000, high: 24000, ultra: 28000 }[preset.id];
  const waterfall = niagara(group, count / 4, u);
  // Ring buffer: only new launches and bursts require a CPU upload. Each trail
  // samples the same damped trajectory at staggered times on the GPU.
  const capacity = count * .75;
  const origin = stream(capacity), motion = stream(capacity), light = stream(capacity);
  const elapsed = u.time.sub(origin.node.w);
  const age = clamp(elapsed, 0, 4);
  // A negative duration marks a rising shell. Keep its head bright until impact.
  const life = abs(motion.node.w);
  const fadeStart = mix(.25, .96, smoothstep(-.01, .01, motion.node.w).oneMinus());
  const distance = age.div(age.mul(.62).add(1));
  const pos = origin.node.xyz.add(motion.node.xyz.mul(distance)).sub(vec3(0, age.mul(age).mul(1.08), 0));
  const fade = smoothstep(-.001, 0, elapsed).mul(smoothstep(life.mul(fadeStart), life.max(.001), age).oneMinus())
    .mul(smoothstep(.001, .02, life))
    .mul(smoothstep(WATER_Y, WATER_Y + .4, pos.y));
  const twinkle = pulse(age.mul(26).add(motion.node.x.mul(7))).mul(.48).add(.62);
  const radius = max(light.node.w, u.worldPerPixel.mul(95)).mul(fade);
  group.add(sprites('Harbor • ballistic trails', capacity, pos, radius, light.node.xyz.mul(fade).mul(twinkle), starlight()));
  let cursor = 0, flash = 0, sequence = 0;
  function spark(x: number, y: number, z: number, birth: number, vx: number, vy: number, vz: number,
    duration: number, tint: THREE.Color, power: number, size: number) {
    origin.buffer.setXYZW(cursor, x, y, z, birth);
    motion.buffer.setXYZW(cursor, vx, vy, vz, duration);
    light.buffer.setXYZW(cursor, tint.r * power, tint.g * power, tint.b * power, size);
    cursor = (cursor + 1) % capacity;
  }
  function upload() {
    origin.buffer.needsUpdate = motion.buffer.needsUpdate = light.buffer.needsUpdate = true;
  }
  function burst(x: number, y: number, z: number, kind: Pattern, birth: number) {
    const color = palette[patterns.indexOf(kind)];
    const long = kind === 'willow' || kind === 'brocade';
    const spokes = kind === 'crossette' ? 32 : long ? 115 : 162;
    const trails = long ? 15 : 7;
    for (let i = 0; i < spokes; i++) {
      const a = tau * i / spokes, s = Math.sin(a), c = Math.cos(a);
      const depth = Math.random() * 2 - 1, r = Math.sqrt(1 - depth * depth);
      let vx = c * r, vy = s * r, vz = depth;
      let speed = 5.8 + Math.random() * 1.35;
      let tint = color;
      if (kind === 'heart') {
        vx = s ** 3; vy = (13 * c - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16;
        vz *= .075; speed = 5.4;
      } else if (kind === 'star') {
        const edge = i * 10 / spokes, k = Math.floor(edge), f = edge - k;
        const a0 = k * tau / 10, a1 = a0 + tau / 10;
        const p = (1 - f) * (k % 2 ? .45 : 1), q = f * (k % 2 ? 1 : .45);
        vx = Math.sin(a0) * p + Math.sin(a1) * q; vy = Math.cos(a0) * p + Math.cos(a1) * q;
        vz *= .05; speed = 7;
      } else if (kind === 'saturn') {
        if (i % 2) { vx = c; vy = .35 * c + .25 * s; vz = .87 * s; tint = palette[1]; }
        else speed *= .52;
      } else if (kind === 'willow') { vy = Math.abs(vy) * .8 + .24; speed *= 1.16; }
      else if (kind === 'brocade' && i % 3 === 0) { speed *= .57; tint = palette[2]; }
      vx *= speed; vy *= speed; vz *= speed;
      const duration = kind === 'crossette' ? .62 : (long ? 2.9 : 1.65) + Math.random() * .5;
      for (let j = 0; j < trails; j++) {
        const tail = j / trails;
        spark(x, y, z, birth + tail * (long ? .36 : .17), vx, vy, vz, duration, tint,
          j ? 2.4 * (1 - tail) : 6.5, j ? .16 : .28);
      }
      if (kind === 'crossette') {
        const d = duration / (1 + .62 * duration);
        for (let j = 0; j < 4; j++) {
          const angle = a + j * tau / 4;
          for (let k = 0; k < 6; k++) spark(x + vx * d, y + vy * d - 1.08 * duration ** 2, z + vz * d,
            birth + duration + .034 * k, vx * .34 + 2 * Math.cos(angle), vy * .34 + 2 * Math.sin(angle), vz * .34,
            1.12, tint, 3 - k * .43, .19);
        }
      }
    }
    smoke(x, y, z, birth);
    u.uNyFlashPos[flash].value.set(x, y, z);
    u.uNyFlashColor[flash].value.copy(color).multiplyScalar(1.6);
    flash = (flash + 1) % 4;
    u.flash.value = Math.max(u.flash.value, .42);
    upload();
  }

  const pending: { x: number; y: number; z: number; kind: Pattern; at: number }[] = [];
  function launch(x: number, y: number, z: number, kind = patterns[sequence++ % patterns.length], audible = true) {
    const duration = .84 + Math.random() * .26;
    const d = duration / (1 + .62 * duration);
    const ox = x * .74, oz = z - 4;
    for (let i = 0; i < 45; i++) {
      const f = i / 45;
      spark(ox, WATER_Y + .3, oz, u.time.value + f * .24, (x - ox) / d,
        (y - WATER_Y - .3 + 1.08 * duration ** 2) / d, (z - oz) / d, -duration,
        palette[1], (1 - f) * 4, .28 - f * .17);
    }
    upload();
    pending.push({ x, y, z, kind, at: u.time.value + duration });
    if (audible) sound.playFireworkLaunch();
  }
  let next = 0, end = 0, curtainUntil = 0, volley = 0;
  function salvo() {
    const span = u.wideSpan.value;
    for (let i = -2; i <= 2; i++) launch(i * 7.5 * span, i ? 5 + Math.random() * 6 : 12, -11 - Math.random() * 5,
      patterns[(i + 2 + volley) % patterns.length], i === 0);
    volley++;
  }
  function stopShow() {
    pending.length = 0;
    curtainUntil = 0;
    if (end) { end = 0; onState?.(false); }
  }
  function opening() {
    stopShow();
    motion.buffer.array.fill(0);
    light.buffer.array.fill(0);
    drones.opening();
    const t = u.time.value;
    const span = u.wideSpan.value;
    const portrait = THREE.MathUtils.smoothstep(1 - span, 0, .48);
    const top = THREE.MathUtils.lerp(11.7, 17, portrait);
    const outer = 19 * span - 2.45 * portrait;
    burst(-outer, 9.7 + 5 * portrait, -15, 'heart', t - .64);
    burst(outer, 9.8 + 5.6 * portrait, -15, 'star', t - .58);
    burst(0, top, -18, 'crossette', t - .81);
    burst(-12 * span, 5.4 + 3.6 * portrait, -10, 'willow', t - 1.04);
    burst(12 * span, 6.8 + 3.2 * portrait, -10, 'brocade', t - .85);
    burst(-5.8 * span, 10.4 + 2 * portrait, -16, 'mum', t - .47);
    burst(6 * span, 10 + 2 * portrait, -15, 'saturn', t - .54);
    curtainUntil = t + 5;
    next = t + .85;
    salvo();
  }
  return {
    opening, launch, nextFormation: drones.next, stopShow, isActive: () => !!end,
    startShow(text: string) {
      drones.blessing(text);
      const active = !!end;
      end = u.time.value + 13;
      curtainUntil = end;
      next = u.time.value + 1.35;
      salvo();
      if (!active) onState?.(true);
    },
    update(dt: number) {
      const t = u.time.value;
      drones.update(dt);
      waterfall(dt, t < curtainUntil);
      for (const color of u.uNyFlashColor) color.value.multiplyScalar(Math.exp(-1.83 * dt));
      if (end && t >= end) stopShow();
      if (t >= next) {
        if (end && end - t > 1.5) {
          salvo();
          next = t + (end - t < 5 ? .94 : 1.55);
        } else if (!end) {
          const side = sequence % 2 ? -1 : 1;
          launch(side * (6 + Math.random() * 12) * u.wideSpan.value, 4 + Math.random() * 7, -8 - Math.random() * 10);
          next = t + .58 + Math.random() * .62;
          if (sequence % 17 === 0) curtainUntil = t + 4.2;
        }
      }
      let audible = false;
      for (let i = pending.length - 1; i >= 0; i--) {
        const shell = pending[i];
        if (shell.at > t) continue;
        pending.splice(i, 1);
        burst(shell.x, shell.y, shell.z, shell.kind, shell.at);
        audible = true;
      }
      if (audible) sound.playFireworkBurst(.86);
    },
  };
}

// The lake and the dome sample the same directional sky, including its dark dust lane.
function milkyWay(dir: Expr, u: Controls) {
  const x = dir.x.div(u.wideSpan.mul(.37).add(.63));
  const latitude = dir.y.add(x.mul(x).mul(.59)).sub(.218).add(x.mul(.045));
  const clouds = mx_fractal_noise_float(dir.mul(11).add(u.time.mul(.002)), 5, 2.13, .54);
  const dust = mx_fractal_noise_float(dir.mul(47), 3, 2.2, .55);
  const offset = latitude.add(clouds.mul(.068));
  const band = gaussian(offset.mul(12)).mul(clamp(clouds.add(.55)).mul(1.6).add(.15));
  const lane = gaussian(offset.add(dust.mul(.023)).mul(53)).mul(.77).oneMinus();
  const core = gaussian(x.add(.21).mul(4.8)).mul(gaussian(latitude.mul(9)));
  const haze = gaussian(dir.y.mul(6));
  const nebula = mix(vec3(.085, .13, .39), vec3(.37, .13, .32), pulse(x.mul(8).add(clouds.mul(3))));
  return vec3(.002, .005, .023).add(vec3(.047, .059, .133).mul(haze))
    .add(nebula.mul(gaussian(latitude.mul(6))).mul(.23))
    .add(nebula.add(vec3(.71, .46, .23).mul(core)).mul(band).mul(lane).mul(dust.mul(.55).add(.67)));
}

function nightSky(group: THREE.Group, preset: QualityPreset, u: Controls, winter: boolean) {
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const dir = positionWorld.sub(cameraPosition).normalize();
  dome.colorNode = winter ? mix(vec3(.038, .11, .17), vec3(.002, .006, .036), smoothstep(-.12, .35, dir.y)) : milkyWay(dir, u);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(174, 48, 24), dome);
  sky.renderOrder = -100;
  group.add(sky);
  const count = preset.starfieldCount * (winter ? 1 : 3), s = seeds(count);
  const azimuth = s.x.sub(.5).mul(2.95);
  const dx = sin(azimuth), dz = cos(azimuth).negate();
  const arc = float(.218).sub(pow(abs(dx).div(u.wideSpan.mul(.37).add(.63)), 2).mul(.59));
  const y = winter ? s.y.sub(.14) : mix(s.y.sub(.14), arc.add(s.y.sub(.5).mul(.18)), smoothstep(.67, .68, s.z));
  const pos = cameraPosition.add(vec3(dx, y, dz).normalize().mul(115));
  const bright = pow(s.w, 12);
  const twinkle = pulse(u.shimmer.mul(s.z.add(.35)).add(s.x.mul(800))).mul(.68).add(.32);
  const kelvin = mix(vec3(.38, .62, 1), vec3(1, .64, .35), fract(s.z.mul(37)));
  const size = bright.mul(.64).add(.21).max(u.worldPerPixel.mul(230));
  group.add(sprites('Stellar nursery • color temperature', count, pos, size,
    kelvin.mul(twinkle).mul(bright.mul(3).add(.52)).mul(winter ? .56 : 1), starlight(varying(bright))));
}

function ridgeHeight(x: Expr) {
  const folded = abs(sin(x.mul(.19).add(sin(x.mul(.47)).mul(.38))));
  const crags = abs(sin(x.mul(1.16))).mul(.69).add(sin(x.mul(3.1)).mul(.27)).add(sin(x.mul(8)).mul(.14));
  return folded.mul(4.2).add(crags).add(1.4).mul(smoothstep(0, 23, abs(x)).mul(.63).add(.46));
}

function saltLake(group: THREE.Group, u: Controls) {
  const rock = new THREE.MeshBasicNodeMaterial();
  const x = positionLocal.x.mul(u.wideSpan.max(1));
  rock.positionNode = vec3(x, uv().y.mul(ridgeHeight(x)).add(WATER_Y - .02), -46);
  const scree = mx_fractal_noise_float(positionWorld.mul(vec3(1.4, .48, 1)), 3);
  const frost = smoothstep(.81, 1.12, uv().y.add(scree.mul(.34)));
  rock.colorNode = vec3(.006, .009, .027).add(vec3(.055, .067, .119).mul(frost))
    .add(vec3(.033, .038, .067).mul(gaussian(uv().y.mul(4))));
  const ridge = new THREE.Mesh(new THREE.PlaneGeometry(124, 1, 1024, 1), rock);
  ridge.frustumCulled = false;
  group.add(ridge);

  const water = new THREE.MeshBasicNodeMaterial();
  const p = positionWorld.xz, t = u.time;
  const chop = mx_fractal_noise_float(vec3(p.x.mul(.74), p.y.mul(3.9), t.mul(.38)), 3);
  const waves = chop.add(sin(p.y.mul(13).add(p.x).sub(t)).mul(.16));
  const eye = cameraPosition.y.sub(WATER_Y);
  const depth = cameraPosition.z.sub(p.y).max(.1);
  const ray = vec3(p.x.sub(cameraPosition.x).div(depth).add(waves.mul(.014)), eye.div(depth).add(chop.mul(.028)), -1);
  // Virtual image of each source in its vertical plane, perturbed by the normal of the water.
  const imageAt = (z: Expr) => ray.xy.mul(cameraPosition.z.sub(z)).add(vec2(cameraPosition.x, eye.negate()));
  const shore = imageAt(float(-46));
  const mountains = smoothstep(-.15, .18, shore.y.sub(ridgeHeight(shore.x)));
  const flicker = clamp(waves.add(.49));
  let light: Expr = mix(vec3(.009, .014, .036), milkyWay(ray.normalize(), u).mul(.66), mountains)
    .add(vec3(.025, .033, .061).mul(flicker));
  u.uMetFlashPos.forEach((pos, i) => {
    const d = imageAt(pos.z).sub(vec2(pos.x, pos.y.sub(WATER_Y)));
    const glint = gaussian(d.x.mul(.85)).mul(gaussian(d.y.mul(.17))).mul(flicker);
    light = light.add(u.uMetFlashColor[i].mul(glint));
  });
  for (const lamp of u.wishes) {
    const d = imageAt(lamp.z).sub(vec2(lamp.x, lamp.y.sub(WATER_Y)));
    const streak = gaussian(d.x.mul(2.1)).mul(gaussian(d.y.mul(.57))).mul(flicker.mul(1.65).add(.2));
    const age = t.sub(lamp.w).max(0);
    const ring = length(p.sub(lamp.xz)).sub(age.mul(1.65));
    const wave = gaussian(ring.mul(12)).add(gaussian(ring.add(.42).mul(17)).mul(.46)).mul(exp(age.mul(-1.06)));
    light = light.add(gold.mul(streak.add(wave)).mul(smoothstep(10, 14, age).oneMinus()));
  }
  water.colorNode = light;
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(310, 92), water);
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = WATER_Y;
  group.add(lake);
}

function meteorShower(group: THREE.Group, preset: QualityPreset, u: Controls, sound: SoundEngineAPI) {
  nightSky(group, preset, u, false);
  saltLake(group, u);
  const t = u.time;
  const q = uv().sub(.5).mul(2), r2 = dot(q, q);
  const paper = max(abs(q.x).mul(5.2).sub(q.y.mul(.42)), abs(q.y).mul(3.7));
  const flame = gaussian(q.x.mul(11)).mul(gaussian(q.y.add(.13).mul(9)));
  const shade = vec3(1, .26, .027).mul(exp(r2.mul(-6)).mul(.52).add(smoothstep(.88, 1.04, paper).oneMinus().mul(2.4)))
    .add(vec3(1, .69, .2).mul(flame.mul(6)));
  for (const lamp of u.wishes) {
    const age = t.sub(lamp.w);
    const life = smoothstep(0, .39, age).mul(smoothstep(10, 14, age).oneMinus());
    const lantern = sprites('Golden wish • rice paper', 1, lamp.xyz, life.mul(2.1), vec3(pulse(age.mul(8)).mul(.16).add(.91)), shade);
    lantern.material.rotationNode = sin(age.mul(1.6)).mul(.12);
    group.add(lantern);
  }

  // One oriented quad for each plasma wake. The tail catches up after the head burns out.
  const capacity = 80, start = stream(capacity), end = stream(capacity);
  const a = start.node, b = end.node;
  const age = t.sub(a.w), flight = abs(b.w).max(.01);
  const big = smoothstep(1.1, 1.3, flight), wish = smoothstep(-.5, -.1, b.w).oneMinus();
  const head = mix(a.xyz, b.xyz, clamp(age.div(flight)));
  const tail = mix(a.xyz, b.xyz, clamp(age.sub(flight.mul(.78)).div(flight)));
  const line = modelViewMatrix.mul(vec4(head.sub(tail), 0)).xy;
  const fade = smoothstep(0, .11, age).mul(smoothstep(flight, flight.mul(1.78), age).oneMinus());
  const width = big.mul(1.13).add(wish.mul(.33)).add(.45).mul(fade);
  const extent = length(line).add(width.mul(3.2));
  const along = uv().x.sub(.5).mul(varying(extent)).add(varying(length(line)).mul(.5));
  const s = clamp(along.div(varying(length(line)).max(.001)));
  const cross = abs(q.y).mul(3.2).div(s.mul(.54).add(.46));
  const localX = along.sub(varying(length(line))).div(varying(width).max(.001).mul(1.6));
  const headUV = vec2(localX, q.y);
  const core = exp(dot(headUV, headUV).mul(-12)).mul(9).add(gaussian(localX.mul(47)).mul(gaussian(q.y.mul(2))));
  const fire = smoothstep(.91, 1.03, age.div(flight)).oneMinus();
  const plasma = mix(vec3(1, .37, .09), mix(vec3(.48, .17, 1), vec3(.06, 1, .77), s), smoothstep(.1, .45, s));
  const hue = mix(plasma, gold, varying(wish));
  const strand = hue.mul(gaussian(cross.mul(2.55)).mul(.75))
    .add(mix(hue, vec3(.72, .92, 1), s).mul(gaussian(cross.mul(9)).mul(4))).mul(s.mul(s));
  const glow = mix(vec3(.43, .85, 1), gold, varying(wish)).mul(core.mul(varying(fire)));
  const trail = sprites('Perseids • ion trails', capacity, head.add(tail).mul(.5), vec2(extent, width.mul(3.2)),
    vec3(fade.mul(big.mul(1.5).add(1))), strand.mul(smoothstep(-.04, .02, localX).oneMinus()).add(glow));
  trail.material.rotationNode = atan(line.y, line.x.add(.00001));
  // r174 frees node attributes with their geometry. Keep the heads and wakes
  // on one quad so rebuilding quality can never free the same buffer twice.
  group.add(trail);

  const impact = uniform(new THREE.Vector4(0, 0, 0, -100));
  const seed = seeds(1000), elapsed = clamp(t.sub(impact.w), 0, 4);
  const flightTime = elapsed.div(elapsed.mul(.79).add(1));
  const debris = polar(seed.x.mul(tau), seed.y.mul(13), seed.z.sub(.52).mul(16));
  const burst = impact.xyz.add(debris.mul(flightTime)).sub(vec3(0, elapsed.mul(elapsed), 0));
  const burn = smoothstep(0, .055, elapsed).mul(smoothstep(.16, seed.w.mul(2.4).add(.5), elapsed).oneMinus());
  group.add(sprites('Bolide • fragmentation', 1000, burst, burn.mul(.46),
    mix(gold, vec3(.57, .91, 1), seed.w).mul(burn.mul(5)), starlight()));

  const target = new THREE.Vector3();
  let cursor = 0, lampCursor = 0, next = 0, waveUntil = 0, pending = false;
  function shoot(x: number, y: number, z: number, ox: number, oy: number, duration: number, at: number) {
    start.buffer.setXYZW(cursor, ox, oy, z, at);
    end.buffer.setXYZW(cursor, x, y, z, duration);
    start.buffer.needsUpdate = end.buffer.needsUpdate = true;
    cursor = (cursor + 1) % capacity;
  }
  function perseid(at: number) {
    const x = (Math.random() - .5) * 64 * u.wideSpan.value, y = Math.random() * 10 + 1;
    const k = Math.random() * .48 + .14;
    shoot(x, y, -24 - Math.random() * 13, x * k - 3 * (1 - k), 19 - (19 - y) * k, .52 + Math.random() * .48, at);
  }
  function bolide(delay: number) {
    const at = t.value + delay, x = 8 * u.wideSpan.value;
    shoot(x, 4, -17, -28 * u.wideSpan.value, 14, 1.52, at);
    impact.value.set(x, 4, -17, at + 1.52);
    pending = true;
    waveUntil = at + 3.6;
    next = t.value;
  }
  function stop() {
    pending = false;
    impact.value.w = -100;
    waveUntil = 0;
    end.buffer.array.fill(0);
    end.buffer.needsUpdate = true;
    for (const light of u.uMetFlashColor) light.value.setScalar(0);
  }
  return {
    stop,
    opening() {
      stop();
      for (let i = 0; i < 9; i++) perseid(t.value - Math.random() * .81);
      bolide(.67);
    },
    action() { bolide(0); sound.playFireworkLaunch(); },
    tap(p: THREE.Vector3) {
      const lamp = u.wishes[lampCursor++ % u.wishes.length];
      lamp.value.set(p.x, WATER_Y + .15, Math.min(p.z, 0), t.value);
      shoot(p.x, Math.max(.6, p.y), p.z, p.x + (p.x < 0 ? 10 : -10), Math.max(6, p.y + 5), -.98, t.value);
    },
    update(dt: number, level: number) {
      const now = t.value;
      if (now >= next) {
        perseid(now);
        next = now + (.62 + Math.random() * .76) * (now < waveUntil ? .068 : [.67, .19, .059][level]);
      }
      for (const lamp of u.wishes) lamp.value.y = WATER_Y + .16 + Math.min(14, now - lamp.value.w) * .99;
      for (const light of u.uMetFlashColor) light.value.multiplyScalar(Math.exp(-dt * 3));
      // Reserve the first reflection for the bolide, then follow the most recent heads.
      const pendingAge = now - impact.value.w;
      if (pending && pendingAge >= -1.52) {
        const k = Math.min(1, 1 + pendingAge / 1.52);
        u.uMetFlashPos[0].value.set(THREE.MathUtils.lerp(-28 * u.wideSpan.value, impact.value.x, k), 14 - 10 * k, -17);
        u.uMetFlashColor[0].value.setRGB(.65, 1.25, 2.1);
        if (pendingAge >= 0) {
          pending = false;
          u.flash.value = u.shock.value = u.transition.value = 1;
          u.uMetFlashColor[0].value.setRGB(5, 3, 1.6);
          sound.playFireworkBurst(1);
        }
      }
      for (let i = 1; i < u.uMetFlashPos.length; i++) {
        const j = (cursor + capacity - i) % capacity;
        const duration = end.buffer.getW(j), age = now - start.buffer.getW(j);
        if (!duration || age < 0 || age > Math.abs(duration)) continue;
        u.uMetFlashPos[i].value.fromBufferAttribute(start.buffer, j).lerp(
          target.fromBufferAttribute(end.buffer, j), age / Math.abs(duration));
        u.uMetFlashColor[i].value.setHex(duration < 0 ? 0xffba44 : 0x79dfff).multiplyScalar(.64);
      }
    },
  };
}

// Layered light sheets: integrate several warped strips at increasing depths.
function aurora(group: THREE.Group, u: Controls) {
  const material = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.BackSide });
  const dir = positionWorld.sub(cameraPosition).normalize();
  const az = atan(dir.x, dir.z.negate()), t = u.time.mul(.21);
  let sum: Expr = vec3(0);
  for (let i = 0; i < 5; i++) {
    const a = az.add(i * .71).add(dir.y.mul(.19));
    const fold = a.mul(7).add(sin(a.mul(4).add(t)).mul(1.8)).add(t.mul(.6));
    const waviness = sin(fold).mul(.062).add(sin(a.mul(17).sub(t)).mul(.022));
    const h = dir.y.sub(.011 + i * .031).sub(waviness);
    const rays = a.mul(227).add(sin(fold).mul(28)).add(t.mul(6));
    const striae = pulse(rays).mul(pulse(rays.mul(.41))).mul(.46).add(.54);
    const veil = smoothstep(-.012, .032, h).mul(exp(h.max(0).mul(-10)))
      .mul(pulse(fold.mul(.63)).mul(.91).add(.09)).mul(striae);
    const lower = mix(vec3(.015, 1, .46), vec3(.031, .75, 1), smoothstep(.015, .13, h));
    const spectrum = mix(lower, vec3(.86, .09, 1), smoothstep(.09, .24, h));
    sum = sum.add(spectrum.mul(veil).mul(.45 - .047 * i));
  }
  material.colorNode = sum.mul(u.surge.mul(2.45).add(.81)).mul(smoothstep(-.08, .14, u.intro));
  const sheet = new THREE.Mesh(new THREE.SphereGeometry(124, 48, 24), material);
  sheet.renderOrder = -40;
  group.add(sheet);
}

// Sample the same layered height field for the drifts and the foot of each tree.
function snowHeight(x: number, z: number) {
  let y = 0;
  for (let i = 0, f = .26, amp = .34; i < 5; i++, f *= 2.07, amp *= .49) {
    y += Math.sin(x * f + Math.sin(z * f)) * Math.cos(z * f * .84 + i) * amp;
  }
  return -5.28 + y * THREE.MathUtils.smoothstep(Math.hypot(x, z + 4.5), 2, 7);
}

function snowfield(group: THREE.Group, u: Controls) {
  const terrain = new THREE.PlaneGeometry(154, 75, 320, 192);
  terrain.rotateX(-Math.PI / 2).translate(0, 0, -11);
  const v = terrain.getAttribute('position');
  for (let i = 0; i < v.count; i++) v.setY(i, snowHeight(v.getX(i), v.getZ(i)));
  terrain.computeVertexNormals();
  const snow = new THREE.MeshBasicNodeMaterial();
  const p = positionWorld.xz;
  const pool = gaussian(length(p.add(vec2(0, 1.8)).mul(vec2(.27, .21))));
  const crystal = fract(sin(dot(p.mul(48).floor(), vec2(37.2, 91.7))).mul(17283.7));
  const sparkle = smoothstep(.973, 1, crystal).mul(pow(pulse(positionViewDirection.x.mul(83)
    .add(positionViewDirection.y.mul(63)).add(crystal.mul(891))), 28));
  const moon = clamp(dot(normalView, vec3(-.49, .67, .55))).pow(3);
  snow.colorNode = vec3(.05, .093, .185).add(vec3(.16, .32, .42).mul(moon))
    .add(vec3(.42, 1, .89).mul(u.surge.mul(.052))).add(vec3(1, .34, .068).mul(pool.mul(.86)))
    .add(vec3(.67, .89, 1).mul(sparkle.mul(3.2)));
  group.add(new THREE.Mesh(terrain, snow));
  const pine = new THREE.MeshBasicNodeMaterial();
  const distance = smoothstep(8, 46, positionWorld.z.negate());
  const cap = smoothstep(.11, .21, uv().y.add(sin(positionWorld.x.mul(6)).mul(.065)));
  const needles = mix(vec3(.003, .019, .032), vec3(.083, .172, .252), cap);
  pine.colorNode = mix(needles.mul(normalView.y.mul(.64).add(.62)), vec3(.035, .078, .13), distance.mul(.86));
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 9), pine, 420 * 5);
  const dummy = new THREE.Object3D();
  const random = (n: number) => (Math.sin(n * 172.18) * 2921.33 % 1 + 1) % 1;
  for (let i = 0; i < 420; i++) {
    const near = i < 68;
    const x = (i % 2 ? -1 : 1) * (near ? 6.4 + random(i) * 25 : random(i) * 74);
    const z = near ? 5 - random(i + 422) * 17 : -13 - random(i + 422) * 29;
    const h = (near ? 3.9 : 2) + random(i + 887) * 5.2;
    const base = snowHeight(x, z);
    for (let j = 0; j < 5; j++) {
      const r = h * (.235 - j * .035);
      dummy.position.set(x, base + h * (.19 + j * .146), z);
      dummy.scale.set(r, h * .433, r);
      dummy.rotation.y = i + j * .45;
      dummy.updateMatrix();
      trees.setMatrixAt(i * 5 + j, dummy.matrix);
    }
  }
  group.add(trees);
}

function cabin(group: THREE.Group, u: Controls) {
  const lodge = new THREE.Group();
  lodge.position.set(0, -5, -4.5);
  lodge.rotation.y = -.18;
  group.add(lodge);
  const wood = new THREE.MeshBasicNodeMaterial({ color: 0x482729 });
  const roof = new THREE.MeshBasicNodeMaterial({ color: 0xa3c7dd });
  const glass = new THREE.MeshBasicNodeMaterial();
  glass.colorNode = mix(vec3(2.4, .95, .21), vec3(.73, .154, .025), uv().y)
    .mul(pulse(positionWorld.x.mul(7)).mul(.22).add(.78));
  function beam(m: THREE.MeshBasicNodeMaterial, x: number, y: number, z: number, w: number, h: number, depth: number, angle = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = angle;
    lodge.add(mesh);
  }
  const gable = new THREE.Shape();
  gable.moveTo(-3, 0); gable.lineTo(3, 0); gable.lineTo(0, 5.4); gable.closePath();
  const panes = new THREE.Mesh(new THREE.ShapeGeometry(gable), glass);
  panes.position.z = 2.2;
  panes.geometry.getAttribute('uv').array.forEach((n, i, a) => { a[i] = n / 5.4; });
  lodge.add(panes);
  beam(wood, 0, -.18, 0, 6.7, .48, 5.8);
  for (const side of [-1, 1]) {
    const angle = side * Math.atan(3 / 5.4);
    beam(wood, side * 1.5, 2.7, 0, .31, 6.75, 5.15, angle);
    beam(roof, side * 1.71, 2.82, 0, .22, 6.85, 5.19, angle);
    beam(wood, side * 2.68, .62, 2.68, .11, 1.24, .11);
    beam(glass, side * 2.68, 1.33, 2.68, .22, .33, .22);
    lodge.add(sprites('Porch lantern', 1, vec3(side * 2.68, 1.33, 2.81), float(2.36),
      gold.mul(pulse(u.time.mul(3)).mul(.12).add(.7)), starlight()));
  }
  for (let i = -3; i <= 3; i++) {
    const h = 5.4 - 1.35 * Math.abs(i);
    beam(wood, i * .75, h / 2, 2.24, .087, h, .1);
  }
  for (const y of [1.1, 2.24, 3.53]) beam(wood, 0, y, 2.27, 6 - y / .9, .105, .1);
  beam(wood, 1.37, 4.14, -.8, .5, 3.1, .57);
  beam(roof, 1.37, 5.7, -.8, .62, .13, .67);
  const seed = seeds(78), age = fract(seed.x.add(u.time.mul(seed.w.mul(.12).add(.24))));
  const pos = vec3(age.mul(1.6).add(sin(age.mul(9).add(seed.y.mul(4))).mul(age)).add(1.37),
    age.mul(4).add(5.74), seed.z.sub(1.3));
  lodge.add(sprites('Chimney cinders', 78, pos, age.oneMinus().mul(.126), gold.mul(age.oneMinus().mul(3)), starlight()));
}

function sanctuary(group: THREE.Group, preset: QualityPreset, u: Controls, sound: SoundEngineAPI) {
  nightSky(group, preset, u, true);
  aurora(group, u);
  snowfield(group, u);
  cabin(group, u);
  const count = preset.snowParticles, seed = seeds(count);
  const weather = uniform(0), clock = uniform(0), wind = uniform(0);
  const vortex = uniform(new THREE.Vector4(0, 0, 0, -100));
  const phase = clock.mul(seed.w.add(.65)).add(seed.z.mul(97));
  const width = u.wideSpan.max(1).mul(42);
  const x = fract(seed.x.add(wind.mul(seed.w.add(.63)).div(width))).sub(.5).mul(width);
  const y = fract(seed.y.sub(clock.mul(seed.w.mul(.046).add(.034)))).mul(23).sub(6);
  const z = seed.z.mul(47).sub(21);
  const flake = vec3(x.add(sin(phase).mul(.67)), y.add(sin(phase.mul(2)).mul(.19)), z.add(cos(phase).mul(.33)));
  const age = clamp(u.time.sub(vortex.w), 0, 4);
  const lift = smoothstep(0, .38, age).mul(smoothstep(.5, 3.2, age).oneMinus());
  const delta = flake.sub(vortex.xyz);
  const local = gaussian(length(delta).mul(.17)).mul(lift);
  const pos = turn(delta, local.mul(age).mul(4)).add(vortex.xyz).add(vec3(0, local.mul(4), 0));
  const depth = modelViewMatrix.mul(vec4(pos, 1)).z.negate();
  const bokeh = smoothstep(2, 10, depth).oneMinus();
  const active = smoothstep(-.05, .04, weather.mul(.38).add(.28).sub(fract(seed.w.mul(31))));
  const gain = active.mul(smoothstep(.85, 3, depth)).mul(smoothstep(-5.4, -4, y))
    .mul(pulse(phase.mul(2)).mul(.65).add(.43)).add(local.mul(1.4));
  const size = seed.w.mul(.097).add(.062).mul(bokeh.mul(2.5).add(1)).min(depth.max(.1).mul(.069));
  group.add(sprites('Figure-eight flurries', count, pos, vec2(size, size.mul(weather.mul(.35).add(1))),
    vec3(.69, .87, 1).mul(gain), starlight(float(.24), varying(bokeh))));
  const ember = seeds(720), power = uniform(1);
  const radius = age.mul(ember.y.mul(1.6).add(.5)).add(.15).mul(power);
  const angle = ember.x.mul(tau).add(age.mul(ember.w.mul(3).add(2)));
  const spiral = polar(angle, radius, age.mul(ember.z.mul(3).add(.6)).mul(power).sub(.35));
  const spark = mix(vec3(.63, .91, 1), gold, clamp(ember.y.add(power).sub(1)));
  group.add(sprites('Whirlwind • gilded snow', 720, vortex.xyz.add(spiral), lift.mul(ember.w.mul(.22).add(.04)),
    spark.mul(lift.mul(2.5)).mul(pulse(angle.mul(3)).add(.12)), starlight(float(.7))));
  let pulseAt = -100;
  return {
    opening() { pulseAt = u.time.value + 1.6; vortex.value.w = -100; },
    stop() { pulseAt = vortex.value.w = -100; u.surge.value = 0; },
    action() {
      pulseAt = u.time.value + .86;
      vortex.value.set(0, -4.8, 1, u.time.value);
      power.value = 2.1;
      sound.playIntroSwell();
    },
    tap(p: THREE.Vector3) { vortex.value.set(p.x, p.y, p.z + 1, u.time.value); power.value = 1; },
    update(dt: number, level: number) {
      weather.value = THREE.MathUtils.damp(weather.value, level, 2.6, dt);
      clock.value += dt * (1 + weather.value * .68);
      wind.value += dt * (.18 + weather.value ** 3 * .94);
      const seconds = u.time.value - pulseAt;
      u.surge.value = Math.exp(-((seconds / (seconds < 0 ? .63 : 2.25)) ** 2));
    },
  };
}

// Keep the original gallery's Canvas2D art, texture ownership, focus flight and
// picking meshes. The controllers continue to write into their uniform records.
function adaptMeshes(group: THREE.Object3D, u: Controls) {
  group.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !mesh.material.uniforms) return;
    const source = mesh.material;
    const uniforms: Record<string, { value: THREE.Texture | number }> = source.uniforms;
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, blending: source.blending, side: source.side,
    });
    const opacity = reference('value', 'float', uniforms.uOpacity);
    const p = uv().mul(2).sub(1), r = length(p);
    material.opacityNode = opacity;
    if (uniforms.uProgress) {
      const progress = reference('value', 'float', uniforms.uProgress);
      const ring = gaussian(r.sub(.82).div(.085)).add(gaussian(r.sub(.64).div(.11)).mul(.42));
      const shimmer = sin(atan(p.y, p.x).mul(10).add(progress.mul(12))).mul(.15).add(.85);
      material.colorNode = mix(u.secondary, u.star, progress).mul(ring).mul(shimmer);
    } else {
      const focus = reference('value', 'float', uniforms.uFocus);
      const gold = mix(vec3(1, .61, .2), u.secondary, .28);
      if (uniforms.uMap) {
        const diag = dot(p, vec2(.72, .68));
        const sweep = sin(u.time.mul(.75).add(focus.mul(1.4))).mul(1.35);
        const sheen = gaussian(diag.sub(sweep).div(.24)).mul(focus.mul(.08).add(.1));
        material.colorNode = texture(uniforms.uMap.value as THREE.Texture).rgb.mul(focus.mul(.14).add(.94))
          .add(u.star.mul(sheen)).add(gold.mul(smoothstep(.78, .96, r).mul(.36)));
        material.opacityNode = opacity.mul(smoothstep(.93, 1, r).oneMinus());
      } else if (uniforms.uGoldBase) {
        const angle = atan(positionLocal.y, positionLocal.x);
        const glint = pow(pulse(angle.mul(3).add(u.time.mul(1.45))), 10);
        material.colorNode = gold.mul(.7).add(u.star.mul(fresnel().mul(.58).add(glint.mul(.67)).add(focus.mul(.12))));
      } else {
        const halo = gaussian(r.sub(.69).div(focus.mul(.05).add(.14)));
        material.colorNode = mix(gold, u.star, halo).mul(halo).mul(focus.mul(.16).add(.28));
      }
    }
    mesh.material = Object.assign(material, { uniforms });
    source.dispose();
  });
}

// The show and spark simulators own these arrays. Only instanced quads are
// attached to the GPU scene. Forward changed versions without copying the pool.
function pool(geometry: THREE.BufferGeometry, u: Controls) {
  const bindings: Array<{ src: THREE.BufferAttribute; dst: THREE.InstancedBufferAttribute; version: number }> = [];
  function bind(name: string) {
    const src = geometry.getAttribute(name) as THREE.BufferAttribute;
    const dst = new THREE.InstancedBufferAttribute(src.array, src.itemSize);
    bindings.push({ src, dst, version: -1 });
    return instancedBufferAttribute(dst);
  }
  const formation = geometry.hasAttribute('aAlpha');
  const lifeKey = formation ? 'aAlpha' : 'aLife';
  const life = bind(lifeKey), pos = bind('position'), size = bind('aSize'), color = bind('aColor');
  const seed = bind('aSeed');
  const flicker = pulse(u.time.mul(formation ? 9.5 : 22).add(seed.mul(52))).mul(.4).add(.6);
  const fade = formation ? life : smoothstep(0, .32, life);
  const heat = formation ? color : mix(color, vec3(1, .97, .88), life.mul(life).mul(.4));
  const spr = sprites(formation ? 'Photo and text formations' : 'Embers', geometry.getAttribute('position').count,
    pos, size.mul(formation ? .19 : .28).mul(smoothstep(0, .04, life)),
    heat.mul(fade).mul(flicker).mul(formation ? 1.8 : 2.4), starlight(float(formation ? 0 : .45)));
  spr.visible = false;
  return { spr, update() {
    const alpha = bindings[0];
    if (alpha.src.version !== alpha.version) spr.visible = alpha.src.array.some(v => v > .001);
    for (const binding of bindings) {
      if (binding.src.version !== binding.version) {
        binding.dst.needsUpdate = true;
        binding.version = binding.src.version;
      }
    }
  } };
}

function release(group: THREE.Object3D) {
  group.traverse(obj => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Sprite) {
      obj.geometry.dispose();
      obj.material.dispose();
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
    }
  });
  group.clear();
}

function optics(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, u: Controls) {
  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(sceneColor, .54, .48, 1.12);
  const flarePass = anamorphic(sceneColor, 1.25, 3, 32);
  // r174 exposes the flare color at runtime but omits it from the declarations.
  Object.assign(flarePass, { colorNode: u.flareTint });
  const coords = screenUV.sub(.5);
  const aspect = screenSize.x.div(screenSize.y);
  const vignette = smoothstep(.13, .75, length(coords.mul(vec2(min(aspect, 1.13), 1)))).mul(.34).oneMinus();
  const hash = dot(screenUV.mul(screenSize), vec2(12.9898, 78.233)).add(u.time.mul(52));
  const grain = fract(sin(hash).mul(43758.54)).sub(.5).mul(.003);
  const edge = min(.5, aspect.div(2 * 2.39));
  const bars = smoothstep(edge.sub(.002), edge, abs(coords.y)).mul(u.cinemaBars).oneMinus();
  const power = u.flash.mul(.24).add(u.beat.mul(.05)).add(1);
  const hdr = sceneColor.rgb.add(bloomPass.rgb).add(flarePass.rgb.mul(.0018).min(.35));
  const post = new THREE.PostProcessing(renderer);
  const radius = length(coords.mul(vec2(aspect, 1)));
  const wave = gaussian(radius.sub(u.transition.oneMinus().mul(.96)).mul(20)).mul(u.transition);
  const veil = u.star.mul(wave.mul(.26).add(pow(u.transition, 4).mul(.54)));
  post.outputNode = vec4(hdr.add(veil).mul(vignette).mul(power).add(grain).max(0).mul(bars), 1);
  return {
    render: () => post.render(),
    quality: (preset: QualityPreset) => flarePass.resolution.setScalar(preset.bloomScale),
    dispose() { post.dispose(); flarePass.dispose(); bloomPass.dispose(); scenePass.dispose(); },
  };
}

export class WebGPUSceneNodes {
  readonly scene = new THREE.Scene();
  readonly gallery: PhotoGallery;
  readonly fireworks: FireworksShow;
  readonly sparks = new SparkBurst();
  readonly u: Controls;
  private readonly post: ReturnType<typeof optics>;
  private readonly christmasGroup = new THREE.Group();
  private readonly newYearGroup = new THREE.Group();
  private readonly meteorGroup = new THREE.Group();
  private readonly snowGroup = new THREE.Group();
  private readonly festiveSky = new THREE.Group();
  meteor!: ReturnType<typeof meteorShower>;
  snow!: ReturnType<typeof sanctuary>;
  private readonly stars = new THREE.Group();
  gala!: ReturnType<typeof harborGala>;
  private readonly batches = new THREE.Group();
  private readonly rings = new THREE.Group();
  private readonly pools: ReturnType<typeof pool>[] = [];
  private readonly updateStar: ReturnType<typeof bethlehem>;

  constructor(renderer: THREE.WebGPURenderer, private camera: THREE.PerspectiveCamera,
    private colors: ThemeColorSet, preset: QualityPreset, private sound: SoundEngineAPI, private callbacks: ExperienceCallbacks) {
    this.u = controls(colors);
    this.gallery = new PhotoGallery(photo => {
      callbacks.onFocusedPhotoChange?.(photo);
      if (photo) sound.playPhotoFlip(true);
    });
    adaptMeshes(this.gallery.group, this.u);
    this.fireworks = new FireworksShow(preset, sound, callbacks.onFireworksStateChange);
    adaptMeshes(this.sparks.group, this.u);
    this.newYearGroup.visible = false;
    this.snowGroup.visible = this.meteorGroup.visible = false;
    this.scene.add(this.christmasGroup, this.newYearGroup, this.festiveSky, this.snowGroup, this.meteorGroup);
    this.festiveSky.add(this.stars);
    this.christmasGroup.add(this.batches, this.gallery.group, this.rings);
    // The spark controller retains references to the rings and owns their disposal.
    for (const obj of [...this.sparks.group.children]) if (obj instanceof THREE.Mesh) this.rings.add(obj);
    sky(this.festiveSky, this.u);
    this.updateStar = bethlehem(this.christmasGroup, this.u);
    this.post = optics(renderer, this.scene, camera, this.u);
    this.build(preset);
  }

  private build(preset: QualityPreset) {
    this.post.quality(preset);
    this.batches.add(tree(preset, this.colors, this.u));
    ribbons(this.batches, preset, this.u);
    ornaments(this.batches, preset, this.u);
    frozenLake(this.batches, preset, this.u);
    atmosphere(this.batches, this.stars, preset, this.u);
    this.meteor = meteorShower(this.meteorGroup, preset, this.u, this.sound);
    this.snow = sanctuary(this.snowGroup, preset, this.u, this.sound);
    this.gala = harborGala(this.newYearGroup, this.u, preset, this.sound, this.callbacks.onFireworksStateChange);
    if (this.newYearGroup.visible) this.gala.opening();
    for (const source of [this.sparks.group, this.fireworks.group]) {
      for (const obj of source.children) {
        if (!(obj instanceof THREE.Points)) continue;
        const batch = pool(obj.geometry, this.u);
        this.pools.push(batch);
        this.batches.add(batch.spr);
      }
    }
  }

  setScene(scene: SceneId) {
    this.newYearGroup.visible = scene === 'newyear';
    this.christmasGroup.visible = scene === 'christmas';
    this.festiveSky.visible = this.newYearGroup.visible || this.christmasGroup.visible;
    this.meteorGroup.visible = scene === 'meteor';
    this.snowGroup.visible = scene === 'snow';
    if (this.meteorGroup.visible) this.meteor.opening();
    if (this.snowGroup.visible) this.snow.opening();
    if (this.newYearGroup.visible) this.gala.opening();
  }

  rebuild(preset: QualityPreset) {
    this.gala.stopShow();
    release(this.meteorGroup);
    release(this.snowGroup);
    release(this.newYearGroup);
    release(this.stars);
    release(this.batches);
    this.pools.length = 0;
    this.fireworks.stopShow();
    this.fireworks.rebuild(preset);
    this.build(preset);
  }

  setPhotos(photos: PhotoItem[]) {
    this.gallery.setPhotos(photos);
    adaptMeshes(this.gallery.group, this.u);
  }

  update(dt: number, level = 0) {
    if (this.meteorGroup.visible) return this.meteor.update(dt, level);
    if (this.snowGroup.visible) return this.snow.update(dt, level);
    if (this.newYearGroup.visible) {
      this.gala.update(dt);
      return;
    }
    const { camera, colors, u } = this;
    const frame = { dt, time: u.time.value, camera, colors };
    // During a direct tree-to-photo flight the gallery must retain its selection
    // until the reveal passes the controller's .25 unfocus threshold.
    const morph = this.gallery.getFocusedPhoto() ? Math.max(.25, u.morph.value) : u.morph.value;
    this.gallery.update({ ...frame, morph });
    // Sort each medallion as a unit so distant rims never cross the focused photo.
    if (morph > .24) {
      for (const card of this.gallery.group.children) {
        card.renderOrder = 1000 / (1 + card.position.distanceToSquared(camera.position));
      }
    }
    this.sparks.update(dt, frame.time);
    const fx = this.fireworks.update(frame);
    u.flash.value = Math.max(u.flash.value, fx.flashIntensity);
    u.shock.value = Math.max(u.shock.value, fx.shockwaveImpulse);
    this.updateStar(camera);
    for (const batch of this.pools) batch.update();
  }

  render() { this.post.render(); }

  dispose() {
    this.gala.stopShow();
    this.post.dispose();
    this.gallery.dispose();
    this.fireworks.dispose();
    this.rings.clear();
    this.sparks.dispose();
    this.pools.length = 0;
    release(this.scene);
  }
}
