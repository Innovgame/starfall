import * as THREE from 'three/webgpu';
import {
  abs, dot, exp, float, instanceIndex, instancedBufferAttribute, ivec2, max, min, mix,
  pow, smoothstep, textureLoad, uniform, uv, varying, vertexIndex,
} from 'three/tsl';

type Expr = THREE.Node<'float'>;
const formats = { 1: 'float', 2: 'vec2', 3: 'vec3', 4: 'vec4' } as const;

export function data<N extends keyof typeof formats>(array: THREE.TypedArray, size: N) {
  return instancedBufferAttribute(new THREE.InstancedBufferAttribute(array, size), formats[size]);
}

function randomValues(count: number) {
  const values = new Float32Array(count * 4);
  for (let i = 0; i < values.length; i++) values[i] = Math.random();
  return values;
}

export function seeds(count: number) {
  return data(randomValues(count), 4);
}

export function seedRows(count: number, slots = 1) {
  const batch = particleRows(count, slots);
  return { batch, seed: batch.field(0, randomValues(count), 4) };
}

export function stream(count: number) {
  const buffer = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  return { buffer, node: instancedBufferAttribute(buffer, 'vec4' as const) };
}

// Builders emit complete landmarks one after another. Interleave samples by
// role so every prefix retains foreground, outlines, distant hills and water.
function progressiveOrder(count: number, info: Float32Array) {
  const ranks = new Uint32Array(8);
  const offsets = new Uint32Array(64);
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const role = info[4 * i + 2];
    const bucket = Math.floor(((++ranks[role] * 0.61803398875) % 1) * offsets.length);
    order[i] = bucket;
    offsets[bucket]++;
  }
  let start = 0;
  for (let i = 0; i < offsets.length; i++) {
    const length = offsets[i];
    offsets[i] = start;
    start += length;
  }
  for (let i = 0; i < count; i++) order[i] = offsets[order[i]]++;
  return order;
}

export interface ParticleBudget { fraction: number }

// Draw 256 billboards per instance. Four corners fetch the same record, so
// we don't duplicate per-particle attributes or submit thousands of tiny instances.
export function particleRows(count: number, slots: number, info?: Float32Array, budget?: ParticleBudget) {
  const order = info && progressiveOrder(count, info);
  const columns = 256;
  const rows = Math.ceil(count / columns);
  const width = columns * slots;
  const pixels = new Float32Array(rows * width * 4);
  const texture = new THREE.DataTexture(pixels, width, rows, THREE.RGBAFormat, THREE.FloatType);
  const geometry = new THREE.BufferGeometry();
  const corners = new Float32Array(columns * 12);
  const uv = new Float32Array(columns * 8);
  const indices = new Uint16Array(columns * 6);
  for (let i = 0; i < columns; i++) {
    const v = 4 * i;
    corners.set([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], i * 12);
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    indices.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.addEventListener('dispose', () => texture.dispose());

  function write(slot: number, values: THREE.TypedArray, size: 3 | 4) {
    for (let i = 0; i < count; i++) {
      const offset = ((order ? order[i] : i) * slots + slot) * 4;
      for (let j = 0; j < size; j++) pixels[offset + j] = values[i * size + j];
    }
    texture.needsUpdate = true;
  }
  function field(slot: number, values: THREE.TypedArray, size: 3 | 4) {
    write(slot, values, size);
    const x = vertexIndex.div(4).mul(slots).add(slot);
    return textureLoad(texture, ivec2(x.toInt(), instanceIndex.toInt()));
  }
  const index = instanceIndex.mul(columns).add(vertexIndex.div(4));
  const visible = index.lessThan(count).select(1, 0);
  function streamField(slot: number) {
    const buffer = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    const node = field(slot, buffer.array, 4);
    return { buffer, node, commit: () => write(slot, buffer.array, 4) };
  }
  return { rows, geometry, field, streamField, visible, budget };
}

export function sprites(
  name: string, batch: number | ReturnType<typeof particleRows>, position: THREE.Node<'vec3'>,
  size: Expr | THREE.Node<'vec2'>, color: THREE.Node<'vec3'>, shape: Expr | THREE.Node<'vec3'>,
) {
  const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const rows = typeof batch === 'number' ? undefined : batch;
  const count = typeof batch === 'number' ? batch : batch.rows;
  material.positionNode = position;
  const spread = uniform(1);
  const intensity = uniform(1);
  const scale = rows?.budget ? rows.visible.mul(spread) : rows?.visible;
  material.scaleNode = scale ? size.mul(scale) : size;
  material.colorNode = varying(rows?.budget ? color.mul(intensity) : color).mul(shape);
  const sprite = Object.assign(new THREE.Sprite(material), { count, material });
  sprite.geometry = rows?.geometry ?? sprite.geometry.clone();
  if (rows?.budget) {
    const budget = rows.budget;
    sprite.onBeforeRender = () => {
      const target = Math.ceil(count * budget.fraction);
      if (target === sprite.count) return;
      sprite.count = target;
      // Compensate for lost additive light with both footprint and intensity.
      spread.value = (count / target) ** .25;
      intensity.value = (count / target) ** .5;
    };
  }
  sprite.name = name;
  sprite.frustumCulled = false;
  return sprite;
}

export function starlight(diamond: Expr = float(0), blur: Expr = float(0)) {
  const p = abs(uv().mul(2).sub(1));
  const r2 = dot(p, p);
  const halo = exp(r2.mul(-5.2)).mul(0.22).add(exp(r2.mul(-22.0)).mul(0.96));
  const raysMain = exp(min(p.x, p.y).mul(-38.0)).mul(pow(max(p.x, p.y).oneMinus().max(0), 2));
  const d1 = abs(p.x.sub(p.y)).mul(0.7071);
  const d2 = p.x.add(p.y).mul(0.7071);
  const raysDiag = exp(d1.mul(-42.0)).mul(pow(d2.oneMinus().max(0), 2.4)).mul(0.36);
  const core = smoothstep(0.035, 0.25, p.x.add(p.y)).oneMinus();
  const star = mix(halo, halo.mul(0.34).add(core).add(raysMain.mul(0.86)).add(raysDiag), diamond);
  const disc = smoothstep(0.56, 0.96, r2).oneMinus().mul(0.78).add(exp(r2.sub(0.80).mul(r2.sub(0.80)).mul(-121)).mul(0.62));
  return mix(star, disc.mul(0.16), blur);
}
