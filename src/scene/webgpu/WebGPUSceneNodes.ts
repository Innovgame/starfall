import * as THREE from 'three/webgpu';
import {
  abs, atan, cameraPosition, clamp, cos, dot, exp, float, fract, instancedBufferAttribute,
  length, max, min, mix, modelViewMatrix, mx_fractal_noise_float, normalView,
  positionLocal, positionViewDirection, positionWorld, pow, reference,
  sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4,
  type ShaderNodeObject,
} from 'three/tsl';
import { createCinemaOptics } from './WebGPUCinemaOptics';
import type { QualityPreset, ThemeColorSet, PhotoItem, SceneId } from '../../types';
import type { ExperienceCallbacks, SoundEngineAPI } from '../../contracts';
import { buildTree, bough } from '../TreeParticles';
import { PhotoGallery } from '../PhotoGallery';
import { FireworksShow } from '../FireworksShow';
import { SparkBurst } from '../SparkBurst';
import { createNewYearGala, type HarborGalaController } from './WebGPUNewYearGala';
import { createWinterSnowSanctuary, type WinterSnowController } from './WebGPUWinterSnow';
import { createPerseidMeteorShower, type MeteorShowerController } from './WebGPUMeteorShower';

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
  const halo = exp(r2.mul(-5.2)).mul(.22).add(exp(r2.mul(-22)).mul(.96));
  // Primary 4-point + delicate 45-degree secondary diffraction spikes on bright diamond stars
  const raysMain = exp(min(p.x, p.y).mul(-38)).mul(pow(max(p.x, p.y).oneMinus().max(0), 2));
  const d1 = abs(p.x.sub(p.y)).mul(0.7071);
  const d2 = p.x.add(p.y).mul(0.7071);
  const raysDiag = exp(d1.mul(-42)).mul(pow(d2.oneMinus().max(0), 2.4)).mul(0.38);
  const core = smoothstep(.035, .25, p.x.add(p.y)).oneMinus();
  const star = mix(halo, halo.mul(.34).add(core).add(raysMain.mul(.86)).add(raysDiag), diamond);
  // Real optical aperture bokeh disc with crisp Fresnel rim highlight
  const disc = smoothstep(.56, .96, r2).oneMinus().mul(0.78).add(gaussian(r2.sub(.80).mul(11)).mul(.62));
  return mix(star, disc.mul(.16), blur);
}

function controls(colors: ThemeColorSet) {
  return {
    transition: uniform(0), surge: uniform(0),
    uMetFlashPos: Array.from({ length: 4 }, () => uniform(new THREE.Vector3())),
    uMetFlashColor: Array.from({ length: 4 }, () => uniform(new THREE.Color(0))),
    wishes: Array.from({ length: 6 }, () => uniform(new THREE.Vector4(0, 0, 0, -100))),
    uNyFlashPos: Array.from({ length: 6 }, () => uniform(new THREE.Vector3())),
    uNyFlashColor: Array.from({ length: 6 }, () => uniform(new THREE.Color(0))),
    time: uniform(0), intro: uniform(0), morph: uniform(0), diskAngle: uniform(0), shock: uniform(0), flash: uniform(0),
    wideSpan: uniform(1), cinemaBars: uniform(0), shimmer: uniform(0), pointer: uniform(new THREE.Vector3()),
    bass: uniform(0), beat: uniform(0), energy: uniform(0), worldPerPixel: uniform(.001),
    primary: uniform(colors.primary), secondary: uniform(colors.secondary), accent: uniform(colors.accent),
    star: uniform(colors.star), ribbonA: uniform(colors.ribbonA), ribbonB: uniform(colors.ribbonB),
    skyTop: uniform(colors.skyTop), skyBottom: uniform(colors.skyBottom), galaxyBase: uniform(colors.galaxyBase),
    auroraA: uniform(colors.auroraA), auroraB: uniform(colors.auroraB), flareTint: uniform(colors.flareTint),
  };
}
type Controls = ReturnType<typeof controls>;

function tree(preset: QualityPreset, u: Controls) {
  // Use the same branch and galaxy coordinates at every quality level.
  const count = { low: 90000, medium: 110000, high: 135000, ultra: 160000 }[preset.id];
  const geometry = buildTree(count, 'flat');
  const attr = (key: string) => geometry.getAttribute(key).array;
  const branches = data(attr('aTreePos'), 3);
  const galaxy = data(attr('aNebulaPos'), 3);
  const info = new Float32Array(count * 4);
  for (const [j, key] of ['aRandom', 'aSize', 'aRole', 'aPhase'].entries()) {
    const a = attr(key);
    for (let i = 0; i < count; i++) info[i * 4 + j] = a[i];
  }
  // Carry branch reach, spiral ridge and radius with height in one vertex attribute.
  const height = attr('aHeightNorm'), profile = attr('aProfile');
  const shape = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    shape[i * 4] = height[i];
    for (let j = 0; j < 3; j++) shape[i * 4 + j + 1] = profile[i * 3 + j] / 255;
  }
  const coords = data(shape, 4);
  const h = coords.x, reach = coords.y, ridge = coords.z, radius = coords.w;
  geometry.dispose();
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
  // Rotate within the inclined disk so its arms stay legible while the camera orbits.
  const orbit = turn(galaxy, time.mul(.057));
  const inclined = vec3(orbit.x, orbit.y.mul(.52).sub(orbit.z.mul(.6)), orbit.z.mul(.8).add(orbit.y.mul(.39)));
  const disk = turn(inclined, float(u.diskAngle));
  const p = turn(mix(spiral, disk.mul(.68), morph), burst.mul(h.mul(4).add(sin(wave).mul(.43))));
  const drift = vec3(sin(p.y.add(wave)), cos(p.z.mul(.6).add(wave)), sin(p.x.add(wave))).mul(burst.mul(1.6));
  const delta = p.sub(u.pointer);
  const attraction = exp(dot(delta, delta).mul(-.65));
  const pos = p.add(drift).add(delta.mul(attraction.mul(.82))).mul(u.shock.mul(rnd.mul(.063).add(.028)).add(1));
  const d = modelViewMatrix.mul(vec4(pos, 1)).z.negate().max(.2);
  const blur = smoothstep(4, 17, abs(d.sub(20)));
  const sparkle = pow(pulse(u.shimmer.mul(rnd.add(.7)).add(phase)), 14);
  const tip = smoothstep(.67, .99, reach);
  const face = dot(branches.xz, cameraPosition.xz).div(length(branches.xz).mul(length(cameraPosition.xz)).max(.01));
  const front = smoothstep(-.72, .72, face);
  const champagne = mix(secondary, star, .36);
  const root = primary.mul(vec3(.36, .42, .64)).add(vec3(.008, .014, .055));
  let tint = mix(root, primary, smoothstep(.14, .68, reach));
  tint = mix(tint, champagne, tip.mul(rnd.mul(.46).add(.12)));
  const rise = pow(pulse(h.mul(23).sub(time.mul(1.7))), 5);
  tint = mix(tint, mix(primary, champagne, rise.mul(.6).add(.16)), core);
  tint = mix(tint, mix(secondary, star, .2), tinsel);
  tint = mix(tint, mix(accent, star, rnd), diamond);
  tint = mix(tint, mix(primary, accent, rnd), dust);
  const outer = mix(vec3(.095, .24, 1), vec3(.58, .10, 1), rnd);
  const arms = mix(mix(primary, accent, .24), outer, smoothstep(.24, .87, radius));
  const nebula = mix(champagne, arms, smoothstep(.045, .28, radius));
  tint = mix(tint, mix(nebula, star, diamond.mul(sparkle).mul(.52)), morph);
  let gain: Expr = rnd.mul(.38).add(.11).mul(bass.mul(.35).add(1));
  gain = gain.mul(reach.mul(.77).add(.54).add(tip.mul(.58)));
  gain = mix(gain, rnd.mul(.045).add(.027).add(rise.mul(.058)).mul(bass.mul(.7).add(1)), core);
  gain = mix(gain, sparkle.mul(.82).add(.22), tinsel);
  gain = mix(gain, sparkle.mul(pow(rnd, 3)).mul(3.6).add(.16), diamond);
  gain = mix(gain, sparkle.mul(.6).add(.15).mul(sin(life.mul(Math.PI))), dust);
  const canopy = front.mul(.87).add(.37);
  const armLight = ridge.mul(ridge).mul(1.36).add(.18).mul(smoothstep(.03, .42, radius).mul(.70).add(.30));
  gain = gain.mul(mix(canopy, armLight, morph));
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
      const twist = sin(h.mul(18).add(time.mul(.28))).mul(.95).add(.25);
      const r = pow(h.oneMinus().max(0), .94).mul(4.87).add(.29).add(spread.mul(sin(twist)));
      const y = h.mul(11.8).sub(5.6).add(spread.mul(cos(twist))).add(sin(h.mul(29).add(time).add(side)).mul(.12));
      return polar(a, r.mul(morph.mul(1.15).add(1)), y);
    };
    const facing = (p: Expr) => smoothstep(-.64, .46,
      dot(p.xz, cameraPosition.xz).div(length(p.xz).mul(length(cameraPosition.xz)).max(.01)));
    const reveal = (h: Expr) => smoothstep(.15, .26, intro.sub(h.mul(.53))).mul(smoothstep(.05, .91, morph).oneMinus());
    const h = uv().x, w = uv().y.mul(2).sub(1);
    const s = h.mul(128).sub(time.mul(2.5));
    const f = w.add(sin(s.add(w.mul(3))).mul(sin(s.mul(.27))).mul(.13));
    const threads = pow(pulse(f.mul(19).add(sin(s.mul(.4)))), 8);
    const seam = exp(abs(abs(w).sub(.86)).mul(-22));
    const flash = pow(pulse(s.mul(.15).add(f.mul(.6)).sub(time.mul(.72))), 12);
    const silk = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.DoubleSide, forceSinglePass: true });
    const point = path(h, w.mul(side > 0 ? .19 : .13).mul(pow(sin(h.mul(Math.PI)).max(0), .43)));
    silk.positionNode = point;
    silk.colorNode = mix(tint, u.star, flash.mul(.5)).mul(threads.mul(.18).add(seam.mul(.92))
      .add(exp(abs(f).mul(-10)).mul(.42)).add(.1)).mul(flash.mul(1.1).add(.78).add(u.energy.mul(.35)));
    silk.opacityNode = reveal(h).mul(smoothstep(.93, 1, abs(w)).oneMinus()).mul(side > 0 ? .96 : .7)
      .mul(varying(facing(point)).mul(.78).add(.22));
    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 512, 1), silk);
    band.frustumCulled = false;
    const count = preset.ribbonParticles / 2;
    const seed = seeds(count);
    const lift = fract(seed.x.add(time.mul(seed.y.mul(.011).add(.016))));
    const phase = seed.y.mul(512).add(time);
    const offset = vec3(sin(phase), cos(phase), sin(seed.x.mul(293))).mul(pow(seed.y, 3).mul(.35).add(.065));
    const center = path(lift, float(0));
    const dust = tint.mul(pow(pulse(phase.mul(2.1)), 8).mul(.78).add(.06)).mul(reveal(lift)).mul(facing(center).mul(.76).add(.24))
      .mul(7000 / count).mul(smoothstep(0, .075, min(lift, lift.oneMinus())));
    group.add(band, sprites('Ribbon sparks', count, center.add(offset), seed.z.mul(.065).add(.04), dust, starlight()));
  }
}

// Fine scalloped chains sit just outside the branches. Each low point holds a pendulous star.
function garlands(group: THREE.Object3D, u: Controls) {
  const beads: number[] = [];
  for (let tier = 0; tier < 8; tier++) {
    const spans = 11 - tier;
    for (let section = 0; section < spans; section++) {
      for (let j = 0; j < 32; j++) {
        const step = j / 32;
        const angle = (section + step) * tau / spans + tier * 1.73;
        const sag = 4 * step * (1 - step);
        const y = -4.76 + tier * 1.345 - sag * (.53 - tier * .032);
        const radius = 4.68 * (1 - tier / 9) ** .94 + sag * .16;
        beads.push(angle, radius, y, j % 8 ? 0 : 1);
        if (j === 16 && (section + tier) % 2 === 0) {
          for (let k = 1; k <= 4; k++) beads.push(angle, radius, y - .055 * k, k === 4 ? 2 : 0);
        }
      }
    }
  }
  const bead = data(new Float32Array(beads), 4);
  const sway = sin(u.time.mul(1.15).add(bead.x.mul(3))).mul(.035);
  const pos = polar(bead.x, bead.y, bead.z.add(sway));
  const front = smoothstep(-.08, .56, dot(pos.xz, cameraPosition.xz).div(bead.y.mul(length(cameraPosition.xz)).max(.01)));
  const light = pow(pulse(bead.x.mul(3).sub(u.time.mul(2.1)).add(bead.z.mul(1.4))), 7);
  const visible = smoothstep(.25, .44, u.intro.sub(bead.z.add(5.4).mul(.038)))
    .mul(smoothstep(.02, .45, u.morph).oneMinus());
  const drop = bead.w.sub(1).max(0);
  const size = bead.w.mul(.078).add(.085).add(drop.mul(light.mul(.36).add(.22))).mul(visible);
  const color = mix(u.secondary, u.star, bead.w.mul(.43)).mul(light.mul(.84).add(.50).add(drop))
    .mul(front.mul(.93).add(.07)).mul(visible);
  group.add(sprites('Starlight garlands', beads.length / 4, pos, size, color, starlight(varying(drop))));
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
  gem.colorNode = mix(gold, u.star, shine).mul(shine.mul(shine).mul(1.9).add(.31))
    .add(gold.mul(fresnel().mul(.75))).add(u.star.mul(exp(length(positionLocal.xy).mul(-10)).mul(4))).mul(fire);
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
    starlight(float(1)).mul(.38).add(exp(radial.mul(-6)).mul(.10)).mul(smoothstep(.72, 1, radial).oneMinus()));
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
  const horizon = gaussian(dir.y.add(.14).add(clouds.mul(.055)).mul(7.5)).mul(u.morph.oneMinus());
  dome.colorNode = mix(u.skyBottom, u.skyTop, smoothstep(-.14, .64, abs(dir.y)))
    .add(mix(u.auroraA, u.auroraB, pulse(dir.x.mul(4).add(clouds))).mul(nebula).mul(.72))
    .add(vec3(.006, .014, .046).mul(horizon));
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
  const lateral = abs(dot(p, vec2(forward.y, forward.x.negate())).add(noise.mul(.52)));
  const projection = length(eye).sub(along).max(.01);
  const mirrorH = along.mul(cameraPosition.y.add(6.05)).div(projection).div(12.9).add(noise.mul(.024));
  const width = mirrorH.oneMinus().max(0).mul(4.9).mul(projection).div(length(eye).max(.01)).add(.16);
  const silhouette = gaussian(lateral.div(width)).mul(smoothstep(-.1, .03, mirrorH))
    .mul(smoothstep(.96, 1.05, mirrorH).oneMinus()).mul(smoothstep(0, .22, u.intro.sub(mirrorH.mul(.52))))
    .mul(morph.oneMinus()).mul(pulse(mirrorH.mul(57)).mul(.055).add(.04)).mul(noise.add(.85).max(0));
  // Crystalline ice micro-facets catching grazing reflection sparkles
  const iceMicro = mx_fractal_noise_float(positionWorld.mul(vec3(2.8, 1, 5.6)).add(time.mul(.09)), 2);
  const iceSparkle = pow(clamp(iceMicro.mul(0.85).add(0.45)), 12).mul(0.32);
  const crest = pow(clamp(iceMicro.mul(.56).add(noise).add(.40)), 4);
  const ice = mix(vec3(.015, .055, .16), u.galaxyBase, .16);
  const reflections = mix(primary, secondary, caustics).mul(silhouette).mul(crest.mul(4.6).add(.5));
  const centerGlint = gaussian(lateral.mul(1.25)).mul(crest).mul(smoothstep(.02, .24, mirrorH));
  floor.colorNode = ice.mul(caustics.mul(.19).add(.14)).mul(exp(r.mul(-.075)))
    .add(reflections).add(star.mul(centerGlint.mul(.24).mul(u.intro)))
    .add(star.mul(wave.mul(.46)).add(star.mul(iceSparkle.mul(silhouette.mul(1.6)))));
  floor.opacityNode = smoothstep(14, 31, r).oneMinus().mul(morph.oneMinus());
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
    .mul(morph.oneMinus()).mul(19000 / preset.galaxyParticles).mul(wideSpan);
  group.add(sprites('Four-arm pool', preset.galaxyParticles, poolPos, seed.w.mul(.092).add(.04), glow, starlight()));
  const soft = exp(dot(uv().sub(.5), uv().sub(.5)).mul(-20));
  // Repurpose the pool's light at the end of the transition as a diffuse galactic nucleus.
  const nucleus = smoothstep(.46, .99, morph).mul(u.beat.mul(.24).add(1));
  group.add(sprites('Galactic nucleus', 1, vec3(0), float(8.6), mix(secondary, star, .22).mul(nucleus),
    soft.mul(.095).add(pow(soft, 10).mul(.34)).add(starlight(float(1)).mul(.52))));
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
        const rim = pow(normalView.z.abs(), 5);
        material.colorNode = gold.mul(rim.mul(.46).add(.24))
          .add(u.star.mul(fresnel().mul(.45).add(glint.mul(.84)).add(focus.mul(.12))));
      } else {
        const halo = gaussian(r.sub(.69).div(focus.mul(.05).add(.14)));
        material.colorNode = mix(gold, u.star, halo).mul(halo).mul(focus.mul(.16).add(.14));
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
  return createCinemaOptics(renderer, scene, camera, u);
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
  meteor!: MeteorShowerController;
  snow!: WinterSnowController;
  private readonly stars = new THREE.Group();
  gala!: HarborGalaController;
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
    this.batches.add(tree(preset, this.u));
    ribbons(this.batches, preset, this.u);
    garlands(this.batches, this.u);
    ornaments(this.batches, preset, this.u);
    frozenLake(this.batches, preset, this.u);
    atmosphere(this.batches, this.stars, preset, this.u);
    this.meteor = createPerseidMeteorShower(this.meteorGroup, preset, this.u, this.sound);
    this.snow = createWinterSnowSanctuary(this.snowGroup, preset, this.u, this.sound);
    this.gala = createNewYearGala(this.newYearGroup, this.u, preset, this.sound, this.callbacks.onFireworksStateChange);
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
    this.festiveSky.visible = this.christmasGroup.visible;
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
