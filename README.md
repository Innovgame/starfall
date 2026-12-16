# Celestial Noel · 星穹电影级粒子圣诞树

> Cinema-grade interactive 3D Galaxy Christmas Tree built from scratch with **Three.js (WebGL2)**, custom HDR post-processing shaders, volumetric aurora, ballistic & photo-morphing fireworks, procedural Web Audio orchestra, and MediaPipe hand gestures.

- **Live Demo (GitHub Pages)**: [https://innovgame.github.io/celestial-christmas-tree/](https://innovgame.github.io/celestial-christmas-tree/)
- **Inspiration**: Inspired by the open-source concept [zwxll/galaxy-christmas-tree](https://github.com/zwxll/galaxy-christmas-tree), completely re-architected with TypeScript and elevated to a movie-grade HDR cinematography pipeline.

---

## Visual Showcase · 电影级视觉实拍

| 粉金星河圣诞树 · Rose Gold Nebula | 星云散开与流金 3D 照片画廊 · Nebula Gallery |
| :---: | :---: |
| <img src="./docs/images/preview-rosegold-tree.jpg" alt="Rose Gold Nebula Christmas Tree" width="440" /> | <img src="./docs/images/preview-nebula-gallery.jpg" alt="Spiral Nebula & 3D Golden Halo Photo Gallery" width="440" /> |

| 物理弹道与光波烟花秀 · Cinematic Fireworks | 2.39:1 变形宽银幕电影模式 · Anamorphic Cinema Mode |
| :---: | :---: |
| <img src="./docs/images/preview-fireworks.jpg" alt="Cinematic 3D Fireworks & Shockwave" width="440" /> | <img src="./docs/images/preview-cinema-mode.jpg" alt="2.39:1 Anamorphic Cinema Mode" width="440" /> |

---

## Cinema-Grade Highlights · 核心电影级特效升级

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
