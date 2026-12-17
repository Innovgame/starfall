import * as THREE from 'three';
import type { PhotoItem, ThemeColorSet } from '../types';

interface MedallionEntry {
  photo: PhotoItem;
  root: THREE.Group;
  discMesh: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.ShaderMaterial>;
  auraMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  texture: THREE.Texture;
  orbitAngle: number;
  orbitRadius: number;
  orbitHeight: number;
  bobPhase: number;
  focusAmount: number;
  currentScale: number;
  initializedPosition: boolean;
}

const DISC_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DISC_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uFocus;
  uniform float uTime;
  uniform vec3 uRimColor;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    vec4 tex = texture2D(uMap, vUv);
    vec3 col = tex.rgb;

    // Soft circular edge feathering
    float edgeMask = smoothstep(1.0, 0.93, r);

    // Subtle iridescent glass specular sheen sweeping diagonally
    float diag = p.x * 0.72 + p.y * 0.68;
    float sheenPos = sin(uTime * 0.75 + uFocus * 1.4) * 1.35;
    float sheen = exp(-pow((diag - sheenPos) / 0.24, 2.0)) * (0.14 + 0.08 * uFocus);
    vec3 irid = mix(vec3(1.0, 0.92, 0.76), vec3(0.76, 0.94, 1.0), 0.5 + 0.5 * sin(diag * 4.5 + uTime));

    // Delicate inner champagne-gold rim vignette
    float innerRim = smoothstep(0.78, 0.96, r) * 0.36;

    col = col * (0.94 + 0.14 * uFocus) + irid * sheen + uRimColor * innerRim;

    gl_FragColor = vec4(col, edgeMask * uOpacity);
  }
`;

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFocus;
  uniform vec3 uGoldBase;
  uniform vec3 uGoldHighlight;

  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.4);

    // Traveling metallic champagne-gold specular shimmer around the torus
    float angle = atan(vLocalPos.y, vLocalPos.x);
    float glintA = pow(0.5 + 0.5 * sin(angle * 2.0 - uTime * 2.1), 7.0);
    float glintB = pow(0.5 + 0.5 * sin(angle * 3.0 + uTime * 1.45), 10.0);

    vec3 lightDir = normalize(vec3(0.45, 0.75, 0.65));
    float spec = pow(max(dot(reflect(-lightDir, N), V), 0.0), 18.0);

    vec3 col = mix(uGoldBase * 0.72, uGoldHighlight, fresnel * 0.7 + spec * 0.55);
    col += uGoldHighlight * (glintA * 0.55 + glintB * 0.35) * (0.85 + 0.55 * uFocus);
    col *= (1.05 + 0.35 * uFocus);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

const AURA_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURA_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFocus;
  uniform vec3 uColorA;
  uniform vec3 uColorB;

  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);
    float rays = 0.78 + 0.22 * sin(angle * 12.0 + uTime * 1.4) * cos(angle * 6.0 - uTime * 0.9);

    // Crisp outer halo hugging the medallion border (r ~ 0.68 in plane space)
    float ringGlow = exp(-pow((r - 0.69) / (0.14 + 0.05 * uFocus), 2.0));
    float softBloom = exp(-pow(max(0.0, r - 0.62) / 0.28, 2.0)) * 0.45;
    float outerFade = smoothstep(1.0, 0.75, r);

    float intensity = (ringGlow * 0.85 + softBloom) * rays * outerFade * uOpacity * (0.55 + 0.75 * uFocus);
    vec3 col = mix(uColorA, uColorB, ringGlow) * (1.15 + 0.5 * uFocus);

    gl_FragColor = vec4(col, intensity);
  }
`;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface DefaultCardSpec {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function drawGoldenCardFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string
): void {
  const cx = w * 0.5;
  const cy = h * 0.5;

  // Delicate double golden circular filigree rings
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 224, 152, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.445, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 240, 198, 0.3)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.425, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Bottom warm vignette for crisp gold calligraphy readability
  const textGrad = ctx.createLinearGradient(0, h * 0.66, 0, h);
  textGrad.addColorStop(0, 'rgba(6, 5, 16, 0)');
  textGrad.addColorStop(0.65, 'rgba(6, 5, 16, 0.65)');
  textGrad.addColorStop(1, 'rgba(6, 5, 16, 0.88)');
  ctx.fillStyle = textGrad;
  ctx.fillRect(0, h * 0.64, w, h * 0.36);

  // Luxury gold typography
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255, 210, 120, 0.75)';
  ctx.shadowBlur = 12;

  const goldText = ctx.createLinearGradient(cx - 110, 0, cx + 110, 0);
  goldText.addColorStop(0, '#ffd485');
  goldText.addColorStop(0.5, '#fff6d8');
  goldText.addColorStop(1, '#f3b768');

  ctx.fillStyle = goldText;
  ctx.font = '600 28px Georgia, "Times New Roman", serif';
  ctx.fillText(title, cx, h * 0.79);

  ctx.shadowBlur = 6;
  ctx.fillStyle = 'rgba(255, 238, 200, 0.85)';
  ctx.font = '400 15px "PingFang SC", "Helvetica Neue", sans-serif';
  ctx.fillText(subtitle, cx, h * 0.855);
  ctx.restore();
}

function drawSprinkledStars(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, count: number): void {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.78;
    const r = 0.8 + rand() * 2.1;
    const alpha = 0.35 + rand() * 0.65;
    ctx.fillStyle = `rgba(255, 246, 220, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function buildDefaultCardSpecs(): DefaultCardSpec[] {
  return [
    {
      id: 'default-starry-night',
      name: 'Starry Night · 星夜圣光',
      title: 'STARRY NOEL',
      subtitle: '星夜圣光 · 璀璨圣诞',
      draw: (ctx, w, h) => {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.34, 24, w * 0.5, h * 0.5, w * 0.62);
        bg.addColorStop(0, '#3a2b78');
        bg.addColorStop(0.45, '#191445');
        bg.addColorStop(1, '#08061a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawSprinkledStars(ctx, w, h, 101, 95);

        // Swirling golden nebula vortex arcs
        ctx.save();
        for (let k = 0; k < 5; k++) {
          ctx.strokeStyle = k % 2 === 0 ? 'rgba(255, 212, 130, 0.38)' : 'rgba(130, 210, 255, 0.34)';
          ctx.lineWidth = 10 - k * 1.3;
          ctx.beginPath();
          ctx.arc(w * 0.48, h * 0.4, 52 + k * 24, 0.3 + k * 0.4, Math.PI * 1.45 + k * 0.2);
          ctx.stroke();
        }

        // Crescent moon
        ctx.fillStyle = '#ffebb5';
        ctx.shadowColor = '#ffd275';
        ctx.shadowBlur = 24;
        ctx.beginPath();
        ctx.arc(w * 0.68, h * 0.27, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1b1649';
        ctx.beginPath();
        ctx.arc(w * 0.72, h * 0.24, 31, 0, Math.PI * 2);
        ctx.fill();

        // Radiant Bethlehem star
        ctx.fillStyle = '#fff9df';
        ctx.shadowColor = '#ffdb85';
        ctx.shadowBlur = 28;
        drawStar(ctx, w * 0.34, h * 0.32, 34, 8, 4);
        ctx.restore();

        // Snowy alpine ridge silhouette
        ctx.fillStyle = '#0d0c28';
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, h * 0.66);
        ctx.lineTo(w * 0.25, h * 0.54);
        ctx.lineTo(w * 0.48, h * 0.64);
        ctx.lineTo(w * 0.72, h * 0.51);
        ctx.lineTo(w, h * 0.67);
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      },
    },
    {
      id: 'default-aurora-cabin',
      name: 'Aurora Cabin · 极光木屋',
      title: 'AURORA NIGHT',
      subtitle: '极光雪屋 · 冬日暖灯',
      draw: (ctx, w, h) => {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#041224');
        bg.addColorStop(0.52, '#0a293a');
        bg.addColorStop(1, '#08101c');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawSprinkledStars(ctx, w, h, 202, 80);

        // Luminous emerald & cyan aurora curtains
        ctx.save();
        for (let i = 0; i < 4; i++) {
          const grad = ctx.createLinearGradient(0, h * 0.12, 0, h * 0.58);
          grad.addColorStop(0, 'rgba(64, 255, 200, 0)');
          grad.addColorStop(0.42, i % 2 === 0 ? 'rgba(62, 248, 198, 0.52)' : 'rgba(92, 195, 255, 0.48)');
          grad.addColorStop(1, 'rgba(130, 120, 255, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, h * (0.28 + i * 0.05));
          ctx.bezierCurveTo(
            w * 0.28,
            h * (0.08 + i * 0.04),
            w * 0.65,
            h * (0.46 - i * 0.04),
            w,
            h * (0.2 + i * 0.05)
          );
          ctx.lineTo(w, h * 0.62);
          ctx.lineTo(0, h * 0.62);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // Snowy ground
        ctx.fillStyle = '#12273a';
        ctx.beginPath();
        ctx.ellipse(w * 0.5, h * 0.8, w * 0.68, h * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();

        // Pine tree silhouettes
        const pines = [
          { x: 0.19, y: 0.63, s: 1.0 },
          { x: 0.29, y: 0.65, s: 0.78 },
          { x: 0.75, y: 0.62, s: 1.05 },
          { x: 0.84, y: 0.66, s: 0.8 },
        ];
        ctx.fillStyle = '#071722';
        for (const p of pines) {
          const px = w * p.x;
          const py = h * p.y;
          ctx.beginPath();
          ctx.moveTo(px, py - 95 * p.s);
          ctx.lineTo(px - 36 * p.s, py + 14 * p.s);
          ctx.lineTo(px + 36 * p.s, py + 14 * p.s);
          ctx.closePath();
          ctx.fill();
        }

        // Cozy snow-roofed cabin with warm golden glowing windows
        const cx = w * 0.5;
        const cy = h * 0.64;
        ctx.fillStyle = '#1d1414';
        ctx.fillRect(cx - 56, cy - 42, 112, 66);
        ctx.fillStyle = '#d9f0ff';
        ctx.beginPath();
        ctx.moveTo(cx - 72, cy - 38);
        ctx.lineTo(cx, cy - 92);
        ctx.lineTo(cx + 72, cy - 38);
        ctx.closePath();
        ctx.fill();

        ctx.save();
        ctx.fillStyle = '#ffd16e';
        ctx.shadowColor = '#ffaa38';
        ctx.shadowBlur = 24;
        ctx.fillRect(cx - 34, cy - 22, 24, 24);
        ctx.fillRect(cx + 10, cy - 22, 24, 24);
        ctx.restore();
      },
    },
    {
      id: 'default-golden-snowflake',
      name: 'Golden Snowflake · 鎏金雪晶',
      title: 'WINTER CRYSTAL',
      subtitle: '鎏金雪晶 · 繁星凝华',
      draw: (ctx, w, h) => {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.58);
        bg.addColorStop(0, '#3e2d1a');
        bg.addColorStop(0.45, '#191a38');
        bg.addColorStop(1, '#070918');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawSprinkledStars(ctx, w, h, 303, 75);

        // Intricate 6-fold golden crystalline snowflake
        ctx.save();
        ctx.translate(w * 0.5, h * 0.44);
        ctx.strokeStyle = '#ffe5a3';
        ctx.shadowColor = '#ffc860';
        ctx.shadowBlur = 18;
        ctx.lineCap = 'round';

        for (let arm = 0; arm < 6; arm++) {
          ctx.save();
          ctx.rotate((arm * Math.PI) / 3);

          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -138);
          ctx.stroke();

          // Fractal chevron branches
          const branches = [
            { y: -48, len: 34, w: 4 },
            { y: -82, len: 46, w: 3.8 },
            { y: -112, len: 28, w: 3 },
          ];
          for (const b of branches) {
            ctx.lineWidth = b.w;
            ctx.beginPath();
            ctx.moveTo(0, b.y);
            ctx.lineTo(-b.len * 0.72, b.y - b.len * 0.68);
            ctx.moveTo(0, b.y);
            ctx.lineTo(b.len * 0.72, b.y - b.len * 0.68);
            ctx.stroke();
          }

          // Diamond tip
          ctx.fillStyle = '#fff8de';
          drawStar(ctx, 0, -142, 12, 4, 4);
          ctx.restore();
        }

        // Hexagonal jewel core
        ctx.fillStyle = '#fff6d4';
        drawStar(ctx, 0, 0, 28, 15, 6);
        ctx.restore();
      },
    },
    {
      id: 'default-cosmic-reindeer',
      name: 'Cosmic Reindeer · 星穹灵鹿',
      title: 'CELESTIAL DEER',
      subtitle: '星穹灵鹿 · 踏星而来',
      draw: (ctx, w, h) => {
        const bg = ctx.createRadialGradient(w * 0.52, h * 0.42, 20, w * 0.5, h * 0.5, w * 0.6);
        bg.addColorStop(0, '#5a2248');
        bg.addColorStop(0.5, '#251034');
        bg.addColorStop(1, '#090514');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawSprinkledStars(ctx, w, h, 404, 90);

        // Rose-gold galaxy arc
        ctx.save();
        const arcGrad = ctx.createLinearGradient(w * 0.1, h * 0.62, w * 0.9, h * 0.25);
        arcGrad.addColorStop(0, 'rgba(255, 130, 185, 0)');
        arcGrad.addColorStop(0.5, 'rgba(255, 198, 138, 0.52)');
        arcGrad.addColorStop(1, 'rgba(255, 150, 210, 0)');
        ctx.strokeStyle = arcGrad;
        ctx.lineWidth = 34;
        ctx.beginPath();
        ctx.arc(w * 0.52, h * 0.82, w * 0.46, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();

        // Stylized luminous golden constellation stag
        const nodes: Array<[number, number]> = [
          [0.34, 0.55], // hindquarters
          [0.44, 0.49], // back
          [0.56, 0.46], // chest
          [0.61, 0.35], // neck
          [0.66, 0.31], // head
          [0.71, 0.32], // muzzle
          [0.64, 0.23], // antler base
          [0.57, 0.16], // antler left
          [0.67, 0.15], // antler right
          [0.72, 0.19], // antler tip
          [0.3, 0.66], // back leg
          [0.39, 0.65], // back leg 2
          [0.55, 0.63], // front leg
          [0.63, 0.6], // front leg 2
        ];
        const edges: Array<[number, number]> = [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 5],
          [4, 6],
          [6, 7],
          [6, 8],
          [8, 9],
          [0, 10],
          [0, 11],
          [2, 12],
          [2, 13],
          [1, 3],
          [0, 2],
        ];

        ctx.strokeStyle = '#ffd996';
        ctx.lineWidth = 3.2;
        ctx.shadowColor = '#ffb464';
        ctx.shadowBlur = 16;
        for (const [a, b] of edges) {
          ctx.beginPath();
          ctx.moveTo(w * nodes[a][0], h * nodes[a][1]);
          ctx.lineTo(w * nodes[b][0], h * nodes[b][1]);
          ctx.stroke();
        }

        ctx.fillStyle = '#fff9e6';
        for (const [nx, ny] of nodes) {
          drawStar(ctx, w * nx, h * ny, 7, 2.5, 4);
        }
        ctx.restore();
      },
    },
    {
      id: 'default-winter-wishes',
      name: 'Winter Wishes · 暖冬花环',
      title: 'WINTER WISHES',
      subtitle: '岁岁欢愉 · 万事胜意',
      draw: (ctx, w, h) => {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 16, w * 0.5, h * 0.5, w * 0.6);
        bg.addColorStop(0, '#5c1828');
        bg.addColorStop(0.5, '#2b0b16');
        bg.addColorStop(1, '#100409');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // Warm golden bokeh orbs
        const bokeh: Array<[number, number, number, string]> = [
          [0.24, 0.28, 32, 'rgba(255, 206, 120, 0.22)'],
          [0.78, 0.3, 42, 'rgba(255, 160, 140, 0.18)'],
          [0.32, 0.62, 26, 'rgba(255, 226, 150, 0.24)'],
          [0.72, 0.58, 34, 'rgba(255, 190, 110, 0.2)'],
        ];
        for (const [bx, by, r, col] of bokeh) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(w * bx, h * by, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Festive golden & emerald holiday wreath
        const cx = w * 0.5;
        const cy = h * 0.44;
        const wr = 112;
        ctx.save();
        for (let i = 0; i < 36; i++) {
          const ang = (i / 36) * Math.PI * 2;
          const x = cx + Math.cos(ang) * wr;
          const y = cy + Math.sin(ang) * wr;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(ang + Math.PI * 0.35);
          ctx.fillStyle = i % 3 === 0 ? '#27a368' : i % 3 === 1 ? '#1c7c4e' : '#f2be63';
          ctx.beginPath();
          ctx.ellipse(0, 0, 20, 7, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Glowing golden & ruby ornaments on wreath
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          const x = cx + Math.cos(ang) * wr;
          const y = cy + Math.sin(ang) * wr;
          ctx.fillStyle = i % 2 === 0 ? '#ffe08a' : '#ff566e';
          ctx.shadowColor = i % 2 === 0 ? '#ffca62' : '#ff405c';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, Math.PI * 2);
          ctx.fill();
        }

        // Central star flame
        ctx.fillStyle = '#fff5d1';
        ctx.shadowColor = '#ffd068';
        ctx.shadowBlur = 30;
        drawStar(ctx, cx, cy, 40, 11, 8);
        ctx.restore();
      },
    },
    {
      id: 'default-celestial-comet',
      name: 'Celestial Comet · 许愿彗星',
      title: 'STARLIGHT WISH',
      subtitle: '流星许愿 · 星河璀璨',
      draw: (ctx, w, h) => {
        const bg = ctx.createRadialGradient(w * 0.65, h * 0.32, 24, w * 0.5, h * 0.5, w * 0.65);
        bg.addColorStop(0, '#322066');
        bg.addColorStop(0.5, '#130e36');
        bg.addColorStop(1, '#060414');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawSprinkledStars(ctx, w, h, 505, 110);

        // Ringed celestial planet
        ctx.save();
        const px = w * 0.32;
        const py = h * 0.54;
        const pGrad = ctx.createRadialGradient(px - 14, py - 14, 6, px, py, 44);
        pGrad.addColorStop(0, '#ffd49c');
        pGrad.addColorStop(0.65, '#8f5bc9');
        pGrad.addColorStop(1, '#2b1652');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, 42, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 224, 158, 0.72)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(px, py, 78, 20, -0.35, 0, Math.PI * 2);
        ctx.stroke();

        // Blazing comet tail streaking diagonally
        const tail = ctx.createLinearGradient(w * 0.16, h * 0.2, w * 0.76, h * 0.44);
        tail.addColorStop(0, 'rgba(105, 225, 255, 0)');
        tail.addColorStop(0.55, 'rgba(130, 230, 255, 0.55)');
        tail.addColorStop(0.85, 'rgba(255, 225, 145, 0.88)');
        tail.addColorStop(1, '#ffffff');

        ctx.fillStyle = tail;
        ctx.beginPath();
        ctx.moveTo(w * 0.75, h * 0.42);
        ctx.lineTo(w * 0.15, h * 0.16);
        ctx.lineTo(w * 0.22, h * 0.29);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fffef0';
        ctx.shadowColor = '#ffd57a';
        ctx.shadowBlur = 32;
        drawStar(ctx, w * 0.75, h * 0.42, 34, 9, 4);
        ctx.restore();
      },
    },
  ];
}

function generateDefaultCardTextureAndDataUrl(spec: DefaultCardSpec): {
  dataUrl: string;
  texture: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    spec.draw(ctx, size, size);
    drawGoldenCardFrame(ctx, size, size, spec.title, spec.subtitle);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch {
    dataUrl = '';
  }

  return { dataUrl, texture };
}

function createPlaceholderTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, '#3e2d52');
    grad.addColorStop(1, '#120d22');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PhotoGallery {
  public readonly group = new THREE.Group();

  private readonly onFocusChange?: (photo: PhotoItem | null) => void;
  private readonly defaultPhotos: PhotoItem[] = [];
  private readonly defaultTextures = new Map<string, THREE.CanvasTexture>();

  private readonly discGeo: THREE.CircleGeometry;
  private readonly ringGeo: THREE.TorusGeometry;
  private readonly auraGeo: THREE.PlaneGeometry;

  private readonly entries: MedallionEntry[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();

  // Reusable scratch math objects (zero per-frame GC)
  private readonly tmpCamForward = new THREE.Vector3();
  private readonly tmpViewPos = new THREE.Vector3();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpOrbitPos = new THREE.Vector3();
  private readonly tmpTiltEuler = new THREE.Euler(0.24, 0, 0.14);
  private readonly tmpTiltQuat = new THREE.Quaternion();
  private readonly tmpTargetQuat = new THREE.Quaternion();
  private readonly tmpGoldBase = new THREE.Color('#d8aa5c');
  private readonly tmpGoldHighlight = new THREE.Color('#fff4d4');

  private userMode = false;
  private focusedId: string | null = null;
  private lastMorph = 0;
  private disposed = false;

  constructor(onFocusChange?: (photo: PhotoItem | null) => void) {
    this.group.name = 'PhotoGallery';
    this.onFocusChange = onFocusChange;
    this.tmpTiltQuat.setFromEuler(this.tmpTiltEuler);

    this.discGeo = new THREE.CircleGeometry(1.0, 64);
    this.ringGeo = new THREE.TorusGeometry(1.035, 0.052, 20, 72);
    this.auraGeo = new THREE.PlaneGeometry(2.9, 2.9);

    this.initDefaultCards();
    this.rebuildEntries(this.defaultPhotos);
  }

  public setPhotos(photos: PhotoItem[]): void {
    if (this.disposed) return;

    const validPhotos = photos.filter((p) => p && typeof p.dataUrl === 'string' && p.dataUrl.length > 0);
    const hasCustom = validPhotos.some((p) => !p.isDefault);

    if (validPhotos.length === 0) {
      this.userMode = false;
      this.unfocus();
      this.rebuildEntries(this.defaultPhotos);
      return;
    }

    this.userMode = hasCustom;
    if (this.focusedId && !validPhotos.some((p) => p.id === this.focusedId)) {
      this.unfocus();
    }
    this.rebuildEntries(validPhotos);
  }

  public getPhotos(): PhotoItem[] {
    return this.entries.map((e) => e.photo);
  }

  public hasUserPhotos(): boolean {
    return this.userMode;
  }

  public update(params: {
    time: number;
    dt: number;
    morph: number;
    colors: ThemeColorSet;
    camera: THREE.PerspectiveCamera;
  }): void {
    const { time, dt, morph, colors, camera } = params;
    const safeDt = Math.min(dt, 0.05);
    this.lastMorph = morph;

    const reveal = smoothstep(0.24, 0.86, morph);

    if (morph < 0.25 && this.focusedId !== null) {
      this.unfocus();
    }

    if (reveal <= 0.002) {
      for (let i = 0; i < this.entries.length; i++) {
        this.entries[i].root.visible = false;
      }
      return;
    }

    camera.getWorldDirection(this.tmpCamForward);
    this.tmpTargetQuat.copy(camera.quaternion);

    // Blend champagne gold gently with active theme secondary/star tint
    this.tmpGoldBase.set('#d9ab5b').lerp(colors.secondary, 0.28);
    this.tmpGoldHighlight.set('#fff5d6').lerp(colors.star, 0.45);

    const posAlpha = 1 - Math.exp(-8.2 * safeDt);
    const rotAlpha = 1 - Math.exp(-10.0 * safeDt);
    const focusAlpha = 1 - Math.exp(-9.0 * safeDt);
    const hasAnyFocus = this.focusedId !== null;

    // Responsive focus inspection scale so medallion never clips on portrait mobile screens
    const aspectFit = Math.min(1, camera.aspect * 0.92);
    const halfWidthPerDepth = 1 / camera.projectionMatrix.elements[0];
    const heroScale = Math.min(1.48 * Math.max(0.68, aspectFit), 5.2 * halfWidthPerDepth * .8);
    const narrow = 1 - smoothstep(.86, 1.40, camera.aspect);

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      const isFocused = entry.photo.id === this.focusedId;

      entry.root.visible = true;
      entry.focusAmount += ((isFocused ? 1 : 0) - entry.focusAmount) * focusAlpha;

      // Tilted 3D golden orbital ring centered at (0, 0.2, 0)
      const angle = entry.orbitAngle + time * 0.125;
      const expandOffset = hasAnyFocus && !isFocused ? 2.1 : 0;
      const radius = (entry.orbitRadius + expandOffset) * (0.45 + 0.55 * reveal);
      const bob = Math.sin(time * 1.15 + entry.bobPhase) * 0.36;

      this.tmpOrbitPos.set(
        Math.cos(angle) * radius,
        entry.orbitHeight + bob,
        Math.sin(angle) * radius
      );
      this.tmpOrbitPos.applyQuaternion(this.tmpTiltQuat);
      this.tmpOrbitPos.y += 0.2;

      if (isFocused) {
        this.tmpTargetPos
          .copy(camera.position)
          .addScaledVector(this.tmpCamForward, 5.2);
        this.tmpTargetPos.y += Math.sin(time * 1.4) * 0.045;
      } else {
        this.tmpTargetPos.copy(this.tmpOrbitPos);
        if (narrow > 0) {
          // Fit the orbit to the frustum at each photo's depth. Lift the far side on phones.
          const view = this.tmpViewPos.copy(this.tmpOrbitPos).applyMatrix4(camera.matrixWorldInverse);
          const room = Math.max(0, -view.z * halfWidthPerDepth * .94 - 1.2);
          const farSide = -view.z - camera.position.length();
          view.x *= Math.min(1, room / radius);
          view.y += farSide * .27;
          this.tmpTargetPos.lerp(view.applyMatrix4(camera.matrixWorld), narrow);
        }
      }

      if (!entry.initializedPosition) {
        entry.root.position.copy(this.tmpTargetPos);
        entry.root.quaternion.copy(this.tmpTargetQuat);
        entry.initializedPosition = true;
      } else {
        entry.root.position.lerp(this.tmpTargetPos, posAlpha);
        entry.root.quaternion.slerp(this.tmpTargetQuat, rotAlpha);
      }

      const baseScale = (0.94 + 0.14 * Math.sin(entry.bobPhase + time * 0.7)) * reveal;
      const targetScale = THREE.MathUtils.lerp(baseScale, heroScale, entry.focusAmount);
      entry.currentScale += (targetScale - entry.currentScale) * posAlpha;
      entry.root.scale.setScalar(Math.max(0.001, entry.currentScale));

      const dimFactor = hasAnyFocus && !isFocused ? 0.34 : 1.0;
      const opacity = reveal * dimFactor;

      // Update shaders
      const discU = entry.discMesh.material.uniforms;
      discU.uOpacity.value = opacity;
      discU.uFocus.value = entry.focusAmount;
      discU.uTime.value = time;
      discU.uRimColor.value.copy(this.tmpGoldHighlight);

      const ringU = entry.ringMesh.material.uniforms;
      ringU.uTime.value = time;
      ringU.uOpacity.value = opacity;
      ringU.uFocus.value = entry.focusAmount;
      ringU.uGoldBase.value.copy(this.tmpGoldBase);
      ringU.uGoldHighlight.value.copy(this.tmpGoldHighlight);

      const auraU = entry.auraMesh.material.uniforms;
      auraU.uTime.value = time;
      auraU.uOpacity.value = opacity;
      auraU.uFocus.value = entry.focusAmount;
      auraU.uColorA.value.copy(colors.secondary);
      auraU.uColorB.value.copy(colors.star);
    }
  }

  public pickAtNdc(ndcX: number, ndcY: number, camera: THREE.PerspectiveCamera): PhotoItem | null {
    if (this.lastMorph < 0.28 || this.entries.length === 0) {
      return null;
    }

    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    const targets: THREE.Object3D[] = [];
    for (let i = 0; i < this.entries.length; i++) {
      if (this.entries[i].root.visible) {
        targets.push(this.entries[i].discMesh);
      }
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hitObj = hits[0].object;
    const found = this.entries.find((e) => e.discMesh === hitObj);
    return found ? found.photo : null;
  }

  public focusPhotoById(id: string): boolean {
    const target = this.entries.find((e) => e.photo.id === id);
    if (!target) return false;

    if (this.focusedId !== id) {
      this.focusedId = id;
      this.onFocusChange?.(target.photo);
    }
    return true;
  }

  public focusNearestToCamera(camera: THREE.PerspectiveCamera): boolean {
    if (this.entries.length === 0) return false;

    let best: MedallionEntry | null = null;
    let bestDistSq = Infinity;

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (entry.photo.id === this.focusedId && this.entries.length > 1) {
        continue;
      }
      const distSq = entry.root.position.distanceToSquared(camera.position);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = entry;
      }
    }

    if (!best) {
      best = this.entries[0];
    }

    return this.focusPhotoById(best.photo.id);
  }

  public unfocus(): void {
    if (this.focusedId === null) return;
    this.focusedId = null;
    this.onFocusChange?.(null);
  }

  public getFocusedPhoto(): PhotoItem | null {
    if (!this.focusedId) return null;
    const entry = this.entries.find((e) => e.photo.id === this.focusedId);
    return entry ? entry.photo : null;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearEntries();
    this.discGeo.dispose();
    this.ringGeo.dispose();
    this.auraGeo.dispose();

    for (const tex of this.defaultTextures.values()) {
      tex.dispose();
    }
    this.defaultTextures.clear();
    this.group.clear();
  }

  private initDefaultCards(): void {
    if (typeof document === 'undefined') return;
    const specs = buildDefaultCardSpecs();
    const now = Date.now();

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const { dataUrl, texture } = generateDefaultCardTextureAndDataUrl(spec);
      this.defaultTextures.set(spec.id, texture);
      this.defaultPhotos.push({
        id: spec.id,
        name: spec.name,
        dataUrl,
        createdAt: now - (specs.length - i) * 1000,
        isDefault: true,
      });
    }
  }

  private clearEntries(): void {
    for (const entry of this.entries) {
      entry.discMesh.material.dispose();
      entry.ringMesh.material.dispose();
      entry.auraMesh.material.dispose();
      if (!this.defaultTextures.has(entry.photo.id)) {
        entry.texture.dispose();
      }
      this.group.remove(entry.root);
    }
    this.entries.length = 0;
  }

  private rebuildEntries(photos: PhotoItem[]): void {
    this.clearEntries();
    const count = photos.length;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const photo = photos[i];
      const cachedDefault = this.defaultTextures.get(photo.id);
      const texture = cachedDefault ?? createPlaceholderTexture();

      if (!cachedDefault) {
        this.loadPhotoTextureInto(photo, texture);
      }

      const root = new THREE.Group();
      root.visible = false;

      const discMat = new THREE.ShaderMaterial({
        vertexShader: DISC_VERTEX_SHADER,
        fragmentShader: DISC_FRAGMENT_SHADER,
        uniforms: {
          uMap: { value: texture },
          uOpacity: { value: 0 },
          uFocus: { value: 0 },
          uTime: { value: 0 },
          uRimColor: { value: new THREE.Color('#fff2cc') },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const discMesh = new THREE.Mesh(this.discGeo, discMat);
      discMesh.renderOrder = 2;

      const ringMat = new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX_SHADER,
        fragmentShader: RING_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uFocus: { value: 0 },
          uGoldBase: { value: new THREE.Color('#d8aa5c') },
          uGoldHighlight: { value: new THREE.Color('#fff5d6') },
        },
        transparent: true,
        depthWrite: false,
      });

      const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
      ringMesh.renderOrder = 3;

      const auraMat = new THREE.ShaderMaterial({
        vertexShader: AURA_VERTEX_SHADER,
        fragmentShader: AURA_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uFocus: { value: 0 },
          uColorA: { value: new THREE.Color('#ffd48a') },
          uColorB: { value: new THREE.Color('#fff7de') },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });

      const auraMesh = new THREE.Mesh(this.auraGeo, auraMat);
      auraMesh.position.z = -0.05;
      auraMesh.renderOrder = 1;

      root.add(auraMesh, discMesh, ringMesh);
      this.group.add(root);

      const angle = (i / count) * Math.PI * 2;
      const radiusTier = i % 2 === 0 ? 9.1 : 10.9;
      const heightTier = ((i % 3) - 1) * 1.15;

      this.entries.push({
        photo,
        root,
        discMesh,
        ringMesh,
        auraMesh,
        texture,
        orbitAngle: angle,
        orbitRadius: radiusTier,
        orbitHeight: heightTier,
        bobPhase: i * 1.37,
        focusAmount: 0,
        currentScale: 0.01,
        initializedPosition: false,
      });
    }
  }

  private loadPhotoTextureInto(photo: PhotoItem, targetTex: THREE.CanvasTexture): void {
    if (typeof Image === 'undefined') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (this.disposed) return;
      const entry = this.entries.find((e) => e.photo.id === photo.id);
      if (!entry) return;

      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Center-crop square so portrait & landscape photos fill the circular medallion cleanly
      const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const sx = ((img.naturalWidth || img.width) - side) * 0.5;
      const sy = ((img.naturalHeight || img.height) - side) * 0.5;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

      targetTex.image = canvas;
      targetTex.colorSpace = THREE.SRGBColorSpace;
      targetTex.anisotropy = 4;
      targetTex.needsUpdate = true;
    };
    img.src = photo.dataUrl;
  }
}
