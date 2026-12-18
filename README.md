# Starfall · 星落剧场

> Cinema-grade interactive 3D Festive VFX Suite (Galaxy Christmas Tree · New Year Fireworks · Bokeh Snowfall · Volumetric Aurora) built with **Three.js WebGPU (TSL)** primary engine and automatic graceful fallback to a **20-shader Custom WebGL2 HDR** pipeline, featuring anamorphic flares, procedural Web Audio orchestra, and ultrawide/Li Auto dual-screen cockpit modes.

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
- Starfall automatically uses WebGPU when the browser can initialize a compatible adapter and render the scene. If the API is unavailable or initialization fails, Starfall starts the WebGL2 HDR pipeline.
- Open **更多信息 → 当前渲染模式** to check the active renderer. Older links with a `renderer` query parameter also use automatic selection.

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

### 6. Serverless QR Sharing & 1080×1920 Poster Export
- **Serverless Share Links & QR Code (`ShareService.ts`)**: Encodes custom theme + winter blessing into a compact `#share=` URL hash with a scannable champagne-gold QR code and one-click **1080×1920 Cinema Holiday Poster PNG** export.

### 跨场景光影主题

首次打开剧目时使用它的推荐配色。手动选色后，本次浏览中切换剧目会保留该颜色。分享链接中的主题也会保留，直到重新选色。

新增剧目时，在 `src/config/scenes.ts` 设置 `recommendedTheme`。`SceneTheme` 负责选色和渐变，WebGL2 与 WebGPU 在最终合成时统一为暗部和亮部调色。使用现有合成流程的剧目会自动响应色珠。若要单独控制粒子、天空或光带，可直接使用 `ThemeColorSet` 中的 `primary`、`secondary`、`skyBottom` 等颜色。

### 7. 带鱼屏 / 理想汽车双联屏适配、沉浸全屏、社区与赞助
- **切换场景**。点击左上角当前场景名展开列表，选择后自动收起。也可按 `[` 或 `]` 切换到上一个或下一个场景。
- **自动画质**。启动时根据逻辑核心数、浏览器提供的设备内存信息和触控能力分配粒子数量，根据画布尺寸和像素密度限制渲染分辨率。持续低帧率时会逐步降低分辨率和光效精度，帧率稳定回升后逐步恢复。切换场景和调整窗口后会重新采样，后台时间不计入。
- **自动适配画面**。进入剧场、旋转屏幕、调整窗口或切换全屏时，画面会根据实际可用宽高重新构图。渲染分辨率跟随设备像素比，并受当前画质上限约束。
  - 宽高比达到 2.1 时，启用带鱼屏全景构图，视场角调整为 `41.5°`。
  - 宽高比达到 2.75 且可用高度至少为 480 CSS 像素时，启用双联屏构图，主景偏左，右侧显示可收起的副驾互动卡。此判断依据窗口尺寸，无法区分相同比例的单块超宽屏和双联屏。
- **隐藏界面**。点右上角的闭眼图标或按 `H` 即可隐藏所有控件，拖动和双指缩放仍可用。轻点画面、按 `H` 或 `Esc` 恢复。
- **全屏沉浸显示（快捷键 `F` 或右上角全屏按钮）**：同时支持标准 Fullscreen API、Safari WebKit 全屏与车机/移动端 WebView 沉浸全屏兜底。
- **主界面左上角「社区」和「赞助」**。点击对应按钮即可查看二维码。访客只能查看和扫码，二维码由仓库维护者在 `public/qr/` 中添加或替换。
  - `group-qr.png` 用于加入交流群。
  - `wechat-pay.png` 用于微信赞赏，`alipay-pay.png` 用于支付宝。可只放其中一张。
  - 群码加载成功后显示「社区」；微信或支付宝任一赞助码加载成功后显示「赞助」。两者都没有时隐藏整个入口区。推送到 `main` 并完成 GitHub Pages 部署后，刷新页面即可看到新码。若本地开发服务正在运行，换图后需重启。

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
| `G` | Trigger the current scene’s finale |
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
- Built with [Three.js](https://threejs.org/), [Vite](https://vitejs.dev/), [TypeScript](https://www.typescriptlang.org/), and [qrcode](https://github.com/soldair/node-qrcode).
- Released under the MIT License.
