<h1 align="center">Starfall · 星落剧场</h1>

<p align="center"><strong>English</strong> · <a href="./README.zh-CN.md" lang="zh-CN">简体中文</a></p>

<p align="center">Light up the sky with fireworks, turn a Christmas tree into a photo gallery, or send a greeting written in stars. All four scenes run in your browser.</p>

<p align="center">
  <a href="https://innovgame.github.io/starfall/"><strong>Open Starfall</strong></a> ·
  <a href="./CHANGELOG.md">Changelog</a> ·
  <a href="./docs/releases/release-workflow.md">Release guide</a> ·
  <a href="#make-and-share-a-card">Make a card</a> ·
  <a href="#local-development">Local development</a> ·
  <a href="https://github.com/Innovgame/starfall/issues">Report an issue</a>
</p>

[![Golden drones spell out 2027 above a lake surrounded by fireworks and floating lanterns](./docs/images/starfall-newyear.jpg)](https://innovgame.github.io/starfall/?scene=newyear)

**[New Year Fireworks](https://innovgame.github.io/starfall/?scene=newyear)** opens the show. Tap the sky to launch a firework or press `G` for a full salvo. To capture the shot above, press `3`, wait for the drones to form **2027**, then press `P` to save a PNG. Select any image below to open another scene.

| [Christmas](https://innovgame.github.io/starfall/?scene=christmas) | [Winter Night](https://innovgame.github.io/starfall/?scene=snow) | [Meteor Shower](https://innovgame.github.io/starfall/?scene=meteor) |
| :---: | :---: | :---: |
| [![A bright star crowns a Christmas tree wrapped in golden ribbons of light](./docs/images/starfall-christmas.jpg)](https://innovgame.github.io/starfall/?scene=christmas) | [![A cabin glows beneath curtains of turquoise aurora](./docs/images/starfall-snow.jpg)](https://innovgame.github.io/starfall/?scene=snow) | [![Meteors streak over a lakeside pavilion beneath the Milky Way](./docs/images/starfall-meteor.jpg)](https://innovgame.github.io/starfall/?scene=meteor) |
| Turn the tree into a floating photo gallery. | Change the snowfall and light up the aurora. | Tap the lake to make a wish, or summon a fireball. |

## Make and share a card

The controls are in Chinese. Here are the labels to look for:

1. Open **创作定制 → 祝福** (Customize → Greeting). Add a recipient, message, and signature. Choose **预览贺卡** to preview your card and **保存祝福** to save it.
2. Under **照片** (Photos), add up to 25 images. Switch the Christmas scene to nebula mode and select a photo to zoom in.
3. Open **分享** (Share) to copy an invitation link, show a QR code, or export a **1080 × 1920** PNG poster.

**Your photos stay in your browser.** Links and QR codes carry the theme and greeting, but no photos. To share a particular photo, select it in the gallery and export a poster or press `P` to save the view.

## Controls

Select the scene name at the top left to switch scenes. Drag to change the view and scroll or pinch to zoom. Each scene has a suggested palette. Pick a color yourself and it stays selected across scenes.

The drone show cycles through a lantern (8 seconds), your greeting (8 seconds), **2027** (12 seconds), and an English greeting (8 seconds). Times include transitions. **烟花齐射** starts with your greeting and switches toward 2027 about eight seconds later. For a specific shot, use the arrow beside the formation name, or tap **烟花齐射** in the bottom bar on mobile. Each manual selection holds for 15 seconds. Select it again to extend the shot.

For an unobstructed view, enter full screen at the top right, then select the closed-eye icon. Tap the scene to bring the controls back.

| Key | Action |
| --- | --- |
| `[` / `]` | Previous / next scene |
| `1` / `2` / `3` / `4` | New Year: lantern / greeting / 2027 / English greeting |
| `X` / `T` | Cycle formations, switch between tree and nebula, or change snow or meteor density |
| `G` | Trigger the scene’s main event, such as a fireworks salvo or an aurora surge |
| `Space` / `R` | Toggle camera orbit / reset the view |
| `M` / `N` | Toggle music / next track |
| `I` / `P` | Replay the opening / save a PNG |
| `C` / `F` / `H` | Cinema mode / full screen / hide or show controls |

<details>
<summary>Rendering and display support</summary>

Starfall tries WebGPU first and falls back to WebGL2 HDR if WebGPU is unavailable or fails to initialize. Both backends share scenes, particle animations, and lighting. Open **更多信息** (More info) at the top right to check the renderer, app version, and build ID.

- **Quality:** Starfall sets an initial particle budget for your device, then adjusts resolution, particle density, and lighting quality based on sustained frame rate without restarting the show.
- **Framing:** The view responds to changes in size, orientation, and pixel density. An aspect ratio of 2.1 or wider activates ultrawide framing. At 2.75 or wider and at least 480 CSS pixels tall, the scene moves left and a collapsible passenger panel appears on the right. A single ultrawide display can also trigger this layout.

</details>

## Local development

Use Node.js 22.18+ and npm, as in the [GitHub Pages workflow](./.github/workflows/deploy.yml).

```bash
git clone https://github.com/Innovgame/starfall.git
cd starfall
npm ci
npm run dev
```

Open the local URL printed in the terminal. Append `?scene=meteor`, for example, to start in the meteor shower.

| Command | Purpose |
| --- | --- |
| `npm run check:release` | Test release rules and check the version, lockfile, and changelog |
| `npm run release:notes` | Preview the release notes without tagging or uploading anything |
| `npm run typecheck` | Check TypeScript types |
| `npm run check:newyear` | Check formation timing, manual extensions, and salvo transitions |
| `npm run check:dls` | Check interface styles and icons |
| `npm run build` | Check types and build the site into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run check:ui-layout` | Run layout and interaction checks in Chrome after building. Set `CHROME_PATH` to select a browser executable. |

### Where to start

- **Scenes and colors:** [Scene definitions](./src/config/scenes.ts) specify names, entry points, and recommended themes. [SceneTheme](./src/scene/SceneTheme.ts) handles selection and transitions using the [palette settings](./src/config/themes.ts).
- **Rendering and layout:** [RendererBackend](./src/scene/RendererBackend.ts) selects a Three.js WebGPURenderer backend. [Shared scene nodes](./src/scene/webgpu/WebGPUSceneNodes.ts) load on first visit and share [viewport framing](./src/scene/Viewport.ts) and [adaptive quality](./src/scene/AdaptiveQuality.ts).
- **Cards and sharing:** [PhotoStore](./src/storage/PhotoStore.ts) manages local photos and greetings. [ShareService](./src/storage/ShareService.ts) generates links, QR codes, and posters.

### Host your own copy

**Replace or remove the original QR codes in [public/qr/](./public/qr/) before deploying.** `group-qr.png` controls the community link. The support panel appears when either `wechat-pay.png` or `alipay-pay.png` loads. Rebuild after replacing files, or restart the dev server when working locally.

Publish the contents of `dist/` to a static host. For GitHub Pages, set the publishing source to GitHub Actions. Pushes to `main` build and deploy the site.

Each successful workflow build provides a downloadable `Starfall-AxureShow` ZIP. To publish a tagged GitHub Release with the same ZIP, manually run the workflow on `main` and specify the target version. The workflow verifies the Pages deployment before tagging. See the [release guide](./docs/releases/release-workflow.md) (in Chinese).

## Inspiration and credits

Starfall started with a Christmas tree made of particles. Fireworks, snowy nights, and meteor showers followed.

- **Christmas scene:** [Galaxy Christmas Tree by zwxll](https://github.com/zwxll/galaxy-christmas-tree) (Douyin: `Vvxxx1223`) inspired the combination of a particle tree, a photo gallery, and holiday greetings.
- **Related work:** [ChristmasCard3D](https://christmascard3d.com/) combines a pop-up paper card with a rotating 3D Christmas tree. See also the [Three.js Resources showcase](https://threejsresources.com/showcase/christmascard3d).

Built with [Three.js](https://threejs.org/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), and [node-qrcode](https://github.com/soldair/node-qrcode). See the licenses for [Geist](./public/fonts/GEIST-OFL.txt) and [Lucide](./public/fonts/LUCIDE-LICENSE.txt).

[MIT License](./LICENSE) · © 2026 Innovgame
