# Starfall · 星落剧场

> Cinema-grade interactive 3D Festive VFX Suite (Galaxy Christmas Tree · New Year Fireworks · Bokeh Snowfall · Volumetric Aurora) built with **Three.js WebGPU (TSL)** primary engine and automatic graceful fallback to a **20-shader Custom WebGL2 HDR** pipeline, featuring anamorphic flares, procedural Web Audio orchestra, ultrawide/Li Auto dual-screen cockpit modes, and MediaPipe hand gestures.

- **Live Demo (GitHub Pages)**: [https://innovgame.github.io/starfall/](https://innovgame.github.io/starfall/)
- **Inspiration**: First scene (*Celestial Noel*) inspired by [zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree), completely re-architected in TypeScript with WebGPU/TSL + WebGL2 HDR cinematography, built to grow into a multi-scene festive 3D VFX theater (Christmas Tree, New Year Fireworks, Winter Snowfall & more).

---

## Visual Showcase · 电影级视觉实拍

| 新年盛典烟花 · Grand New Year Gala (默认首屏) | 璀璨流星雨 · Perseid Meteor Shower |
| :---: | :---: |
| <img src="./docs/images/preview-newyear-gala.jpg" alt="Grand New Year Fireworks Harbor Gala" width="440" /> | <img src="./docs/images/preview-meteor-shower.jpg" alt="Perseid Meteor Shower & Sky Mirror Salt Lake" width="440" /> |

| 冬夜雪境 · Winter Snow Sanctuary | 粉金星河圣诞树 · Celestial Noel |
| :---: | :---: |
| <img src="./docs/images/preview-winter-snow.jpg" alt="Winter Snow Sanctuary & Aurora Cabin" width="440" /> | <img src="./docs/images/preview-rosegold-tree.jpg" alt="Rose Gold Nebula Christmas Tree" width="440" /> |

| 32:9 带鱼屏全景居中 · 英仙座银河拱桥与火流星 |
| :---: |
| <img src="./docs/images/preview-meteor-32x9.jpg" alt="32:9 Ultrawide Centered Meteor Shower" width="880" /> |

| 32:9 带鱼屏全景居中 · 新年海湾烟花大秀 |
| :---: |
| <img src="./docs/images/preview-newyear-32x9.jpg" alt="32:9 Ultrawide Centered New Year Fireworks" width="880" /> |

| 理想汽车 32:9 双联屏 · 冬夜雪境与四剧目副驾面板 |
| :---: |
| <img src="./docs/images/preview-snow-liauto.jpg" alt="Li Auto 32:9 Dual-Screen Winter Snow Sanctuary" width="880" /> |

| 星云散开与流金 3D 照片画廊 · Nebula Gallery | 2.39:1 变形宽银幕电影模式 · Anamorphic Cinema Mode |
| :---: | :---: |
| <img src="./docs/images/preview-nebula-gallery.jpg" alt="Spiral Nebula & 3D Golden Halo Photo Gallery" width="440" /> | <img src="./docs/images/preview-cinema-mode.jpg" alt="2.39:1 Anamorphic Cinema Mode" width="440" /> |

---

## Cinema-Grade Highlights · 核心电影级特效升级

### 0. Native WebGPU + TSL Primary Engine & Graceful WebGL2 HDR Fallback (`RendererBackend.ts`, `WebGPUExperience.ts`)
- Automatically probes `navigator.gpu.requestAdapter()` on startup and lazy-loads the code-split **Three.js `WebGPURenderer` + TSL (`three/tsl`)** engine (`SpriteNodeMaterial` multi-pixel starlight particles, `BloomNode`, `AnamorphicNode`, WGSL post-processing).
- On browsers/in-car WebViews without WebGPU support (or via `?renderer=webgl2` / clicking the top-left GPU engine badge), **gracefully and seamlessly falls back** to the full 20-shader custom **WebGL2 HDR** cinema pipeline with zero feature loss.

### 1. Full HDR Multi-Stage Post-Processing (`PostProcessing.ts`)
- **Half-Float HDR Pipeline** with 4–6 level **Dual-Kawase Mip-Chain Bloom** for buttery, wide-radius filmic halos.
- **Anamorphic Horizontal Lens Flare** — dynamic horizontal light streaks tinted to the active theme, radiating from the Bethlehem Star, crystal ornaments, and firework detonations.
- **Screen-Space Volumetric God-Rays** — 16-tap animated radial light shafts projecting from the tree-top star.
- **ACES Filmic Tone Mapping**, dynamic radial **Chromatic Aberration** surging on shockwaves, optical vignette, subtle animated film grain, and **2.39:1 Anamorphic Letterbox Cinema Mode**.

### 2. 185,000+ GPU-Driven Multi-Layer 3D Scene
- **Sculpted 9-Tier Conifer Tree (`TreeParticles.ts`)**: Layered pine-bough spiral fronds, luminous starlight core, swagged tinsel garlands, 4-point diffraction diamond stars, and floating aura dust — smoothly morphing via GPU curl turbulence into a **4-arm 3D Spiral Nebula Galaxy**.
- **Twin Counter-Rotating Volumetric Energy Ribbons & Instanced Crystal Ornaments (`RibbonAndOrnaments.ts`)**: Flowing iridescent plasma filigree ribbons, trailing stardust, faceted 3D diamond/crystal baubles, and an **8-pointed Crystalline Bethlehem Star** encircled by counter-rotating golden astrolabe rings.
- **Volumetric Atmospheric Stage (`EnvironmentStage.ts`)**: Procedural deep-space Milky Way dome, undulating **3D Volumetric Aurora Borealis** curtains, **Reflective Frozen Mirror Galaxy Floor** with expanding light shockwaves, **3D Shallow-DoF Bokeh Snowfall**, and periodic plasma-tail **Shooting Stars**.

### 3. 4-Phase Cinematic Fireworks & Photo Particle Show (`FireworksShow.ts`)
- **3 → 2 → 1 3D Particle Countdown** suspended in mid-air with radial shockwaves.
- **Ballistic 3D Fireworks Salvo**: Golden Chrysanthemum, Weeping Willow, Double Concentric Ring, Spiral Galaxy Palm, Heart Burst, and delayed Crackle Sub-Sparks with screen-space flash illumination & shockwave dispersion.
- **3D Photo Particle Morphing Fireworks**: Rockets detonate and morph into luminous 3D color-sampled particle mosaics of your photos (or built-in luxury winter art cards), then dissolve into drifting embers.
- **Custom 3D Particle Text Finale**: Renders your personalized holiday message and sender name as a glowing 3D constellation.

### 4. 3D Golden Halo Photo Gallery & Built-In Luxury Art Cards (`PhotoGallery.ts`)
- Upload up to **25 personal photos** (persisted locally via IndexedDB, auto-cropped to crisp 768×768 textures), or enjoy **6 built-in procedural celestial winter art cards** immediately out of the box.
- Hidden cleanly in Tree mode; smoothly orbits in **Nebula mode** as circular champagne-gold halo medallions with hero focus flight.

### 5. Procedural Web Audio Cinema Orchestra & FFT Reactivity (`SoundEngine.ts`)
- Zero external audio asset dependencies: real-time Web Audio synthesizer with **Starlight Celesta**, **Detuned Cinema Strings Pad**, **2.8s Algorithmic Stereo Concert-Hall Convolution Reverb**, **Deep Sub-Bass**, **Sleigh Bells**, and physically synthesized firework launches, sub-booms & crackle cascades.
- **4 Holiday Arrangements**: *Jingle Bells Cinema*, *Silent Night Ethereal*, *We Wish You Orchestral*, *Carol of the Bells Cosmic*.
- **Live FFT Spectrum Reactivity**: Tree shimmer, aurora intensity, star corona, and exposure subtly breathe with the music.

### 6. MediaPipe Hand Gestures, Serverless QR Sharing & 1080×1920 Poster Export
- **Hand Gestures (`HandController.ts`)**: Lazy-loaded MediaPipe Hands supporting Fist (Tree), Open Palm (Nebula), Pinch (Grab Photo / Scatter Sparks), 3-2-1 Countdown (Fireworks Show), and hand-motion orbit/zoom.
- **Serverless Share Links & QR Code (`ShareService.ts`)**: Encodes custom theme + winter blessing into a compact `#share=` URL hash with a scannable champagne-gold QR code and one-click **1080×1920 Cinema Holiday Poster PNG** export.

### 7. 带鱼屏 / 理想汽车双联屏适配、沉浸全屏与社群赞赏二维码
- **智能多屏视口适配（快捷键 `W` 或右上角切换）**：
  - **21:9 带鱼屏全景模式**：自动优化镜头 FOV（`41.5°` 消除边缘拉伸）、动态扩展极光/雪花/冰镜星盘横向视野并柔化水平暗角。
  - **理想汽车双联带鱼屏专属模式（32:9 / 3.55:1 自动激活）**：通过 Three.js 真实透视视锥偏移（`setViewOffset`）将圣诞树与底部 Dock 精准居中于**左侧中控屏**，彻底避开中控与副驾屏幕中缝；**右侧副驾屏**优雅浮现《副驾星穹礼遇》祝福诗笺与大尺寸触控快捷操作卡（可一键收起/展开）。
- **全屏沉浸显示（快捷键 `F` 或右上角/底部全屏按钮）**：同时支持标准 Fullscreen API、Safari WebKit 全屏与车机/移动端 WebView 沉浸全屏兜底。
- **群二维码与打赏二维码（底部「群码」/「打赏」）**：
  - 支持展示**交流群二维码**与**微信赞赏 / 支付宝打赏双通道二维码**，支持浏览器内一键上传自定义预览；
  - 仓库部署时，只需将你的真实二维码图片放入 `public/qr/group-qr.png`、`public/qr/wechat-pay.png`、`public/qr/alipay-pay.png`（或在 `src/config/community.ts` 修改文案与链接）即可全站自动生效。

---

## Controls & Shortcuts · 交互与快捷键

| Action / Key | Effect |
| --- | --- |
| Drag / Swipe | Smooth damped 3D orbital camera |
| Scroll / Pinch | Zoom in & out |
| Click / Tap Canvas | Scatter 3D starlight burst & chime (or pick photo in Nebula mode) |
| `Space` | Pause / Resume auto-rotation |
| `I` | Replay 3-Act cinematic opening sequence |
| `X` / `2` | Toggle **Tree ↔ Spiral Nebula** morph |
| `T` / `1` | Return to Tree mode |
| `G` | Grab nearest photo medallion (or open Photo Manager) |
| `C` | Toggle **2.39:1 Cinema Mode** + Director's Camera Choreography |
| `P` | Capture & download crisp PNG screenshot |
| `M` / `N` | Toggle orchestral music / Next holiday track |
| `R` / `F` / `H` | Reset camera / Fullscreen / Hide or show HUD |
| `Esc` | Unfocus photo / Stop fireworks / Close modal |

---

## Development · 本地开发

```bash
npm install
npm run dev
```

Build & typecheck:

```bash
npm run build
npm run preview
```

---

## Credits & License

- Concept inspired by [zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree).
- Built with [Three.js](https://threejs.org/), [Vite](https://vitejs.dev/), [TypeScript](https://www.typescriptlang.org/), [@mediapipe/tasks-vision](https://developers.google.com/mediapipe), and [qrcode](https://github.com/soldair/node-qrcode).
- Released under the MIT License.
