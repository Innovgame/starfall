<h1 align="center">Starfall · 星落剧场</h1>

<p align="center">在浏览器里放一场烟花，把圣诞树变成照片星廊，或将一片星空做成送给朋友的贺卡。</p>

<p align="center">
  <a href="https://innovgame.github.io/starfall/"><strong>在线体验</strong></a> ·
  <a href="https://innovgame-starfall.innovgame.workers.dev/">Cloudflare 备用站</a> ·
  <a href="#制作与分享">制作与分享</a> ·
  <a href="#本地开发">本地开发</a> ·
  <a href="https://github.com/Innovgame/starfall/issues">反馈问题</a>
</p>

[![新年烟花：两束金色烟花在宫灯两侧绽放，倒映在湖面上](./docs/images/starfall-newyear.jpg)](https://innovgame.github.io/starfall/?scene=newyear)

**[新年烟花](https://innovgame.github.io/starfall/?scene=newyear)** 是开场剧目。轻点夜空放一束烟花，或按 `G` 看一轮齐射。点击下方图片，直接进入另一幕。

| [星穹圣诞](https://innovgame.github.io/starfall/?scene=christmas) | [冬夜雪境](https://innovgame.github.io/starfall/?scene=snow) | [流星雨](https://innovgame.github.io/starfall/?scene=meteor) |
| :---: | :---: | :---: |
| [![粉金色光带环绕的粒子圣诞树](./docs/images/starfall-christmas.jpg)](https://innovgame.github.io/starfall/?scene=christmas) | [![极光下的雪松和暖光木屋](./docs/images/starfall-snow.jpg)](https://innovgame.github.io/starfall/?scene=snow) | [![流星掠过银河与湖面](./docs/images/starfall-meteor.jpg)](https://innovgame.github.io/starfall/?scene=meteor) |
| 在圣诞树与照片星廊之间切换 | 从微雪切到暴雪，点亮极光 | 轻点湖面许愿，召唤火流星 |

## 制作与分享

1. 打开**创作定制 → 祝福**，填写收件人、寄语和署名。点「预览贺卡」查看效果，再点「保存祝福」。
2. 在**照片**里最多可添加 25 张图片。进入「星穹圣诞」的星云模式，点选照片即可拉近查看。
3. 打开**分享**，复制邀请链接、展示二维码，或生成 **1080 × 1920** 的 PNG 海报。

**分享链接不会发送你的照片。** 链接和二维码包含配色与祝福，照片只保存在当前浏览器中。想让朋友看到某张照片，可以先在星廊中选中它，再导出海报或按 `P` 保存剧照。

## 观赏与操作

点击左上角的场景名展开列表。拖动画面调整视角，滚轮或双指捏合缩放。每个场景有一套推荐色，手动选色后，切换场景会沿用你的选择。

新年烟花按宫灯（8 秒）→ 祝福（8 秒）→ 2027（12 秒）→ 英文祝福（8 秒）循环，时长包含变形。点「烟花齐射」从祝福开始，约第 8 秒切向 2027。想直接拍照，点阵型旁的箭头，手机上点底部「烟花齐射」展开面板。选中阵型后停留 15 秒，再选一次可续时。

想让画面铺满屏幕，点右上角的全屏按钮，再点闭眼图标隐藏界面。轻点画面即可恢复。

| 快捷键 | 操作 |
| --- | --- |
| `[` / `]` | 上一个 / 下一个场景 |
| `1` / `2` / `3` / `4` | 新年烟花：直达宫灯、祝福、2027、英文祝福 |
| `X` / `T` | 切换当前场景的阵型、树与星云、雪量或流星密度 |
| `G` | 触发当前场景的演出，如烟花齐射或极光爆发 |
| `Space` / `R` | 开关自动环绕 / 重置视角 |
| `M` / `N` | 开关音乐 / 下一首 |
| `I` / `P` | 重播开场 / 保存 PNG 剧照 |
| `C` / `F` / `H` | 电影模式 / 全屏 / 隐藏或恢复界面 |

<details>
<summary>设备适配与渲染模式</summary>

Starfall 优先使用 WebGPU；浏览器不支持或初始化失败时，自动使用 WebGL2 HDR。两种后端共用同一套场景、粒子动画和光效。点击右上角「更多信息」可查看当前模式。

- **画质**：启动时按设备能力分配粒子数量。播放时根据持续帧率调整渲染分辨率、粒子密度和光效精度，不重启演出。
- **构图**：窗口尺寸、方向或像素密度变化时自动调整。宽高比达到 2.1 时使用超宽构图；达到 2.75 且高度至少为 480 CSS 像素时，主景偏左，右侧显示可收起的副驾互动卡。相同比例的单块超宽屏也会触发这一布局。

</details>

## 本地开发

使用 Node.js 22 和 npm，与 [GitHub Pages 构建环境](./.github/workflows/deploy.yml) 保持一致。

```bash
git clone https://github.com/Innovgame/starfall.git
cd starfall
npm ci
npm run dev
```

打开终端输出的本地地址。可在地址末尾加上 `?scene=meteor` 等参数，直接调试指定场景。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 检查 TypeScript 类型 |
| `npm run check:newyear` | 检查跨年阵型轮播、手动续时与烟花齐射时序 |
| `npm run check:dls` | 检查界面样式与图标规范 |
| `npm run build` | 检查类型并构建到 `dist/` |
| `npm run preview` | 在本地预览构建产物 |
| `npm run check:ui-layout` | 构建后运行 Chrome 布局与交互检查，可用 `CHROME_PATH` 指定浏览器路径 |

### 从哪里开始改

- **场景与配色**：[场景配置](./src/config/scenes.ts) 定义名称、入口和推荐主题。[SceneTheme](./src/scene/SceneTheme.ts) 处理选色和过渡，[主题配置](./src/config/themes.ts) 定义色板与调色参数。
- **渲染与适配**：[渲染入口](./src/scene/RendererBackend.ts) 通过 Three.js WebGPURenderer 选择 WebGPU 或 WebGL2 后端。[共享场景](./src/scene/webgpu/WebGPUSceneNodes.ts) 按首次访问构建，使用统一的 [画面构图](./src/scene/Viewport.ts) 和 [自适应画质](./src/scene/AdaptiveQuality.ts)。
- **创作与分享**：[PhotoStore](./src/storage/PhotoStore.ts) 管理本地照片与祝福，[ShareService](./src/storage/ShareService.ts) 生成邀请链接、二维码和海报。

### 部署自己的剧场

将 `dist/` 中的文件发布到静态站点即可。使用 GitHub Pages 时，选择 GitHub Actions 作为发布来源，推送到 `main` 后由仓库工作流构建并发布。

#### Cloudflare 备用站

[Wrangler 配置](./wrangler.jsonc) 使用 Workers Static Assets，仅发布 `dist/`。首次部署前确认 `name` 在你的 Cloudflare 账户中未被其他项目使用。发布后可使用 Wrangler 输出的 `workers.dev` 地址，场景参数和分享链接会沿用当前站点域名。

```sh
npm ci
npm run build
npm run deploy:cloudflare -- --dry-run
npx wrangler@4.176.0 login
npm run deploy:cloudflare
```

要启用[独立的 Cloudflare 发布流程](./.github/workflows/cloudflare.yml)，在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中配置以下两项。

- 在 **Secrets** 中添加 `CLOUDFLARE_API_TOKEN`。使用 [Cloudflare API 令牌](https://dash.cloudflare.com/?to=/:account/api-tokens)，将 Workers Scripts 编辑权限限定到目标账户。
- 在 **Variables** 中添加 `CLOUDFLARE_ACCOUNT_ID`，填写目标账户的 [Account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)。

配置后可在 **Actions → Deploy to Cloudflare** 选择 `main` 手动运行。之后推送到 `main` 会同时触发两个站点的独立部署。缺少账户 ID 或令牌时，推送会跳过 Cloudflare 发布。两个地址独立访问，不自动切换。

**部署前请替换或删除 [public/qr/](./public/qr/) 中的原项目二维码。** `group-qr.png` 对应「社区」，`wechat-pay.png` 和 `alipay-pay.png` 对应「赞助」。群码加载成功才显示社区入口，任一收款码加载成功就显示赞助入口。换图后需重新构建；本地开发时需重启开发服务。

## 灵感与致谢

星落剧场从一棵粒子圣诞树开始，后来有了烟花、雪夜和流星雨。

- **圣诞场景灵感**：[zwxll 的 Galaxy Christmas Tree](https://github.com/zwxll/galaxy-christmas-tree)（抖音号 `Vvxxx1223`）。它把粒子圣诞树、照片画廊与节日祝福放进了同一个互动场景。
- **相关作品**：[ChristmasCard3D](https://christmascard3d.com/) 将立体剪纸贺卡与可旋转的 3D 圣诞树结合。另见 [Three.js Resources 作品页](https://threejsresources.com/showcase/christmascard3d)。

项目使用 [Three.js](https://threejs.org/)、[TypeScript](https://www.typescriptlang.org/)、[Vite](https://vite.dev/) 和 [node-qrcode](https://github.com/soldair/node-qrcode)。字体与图标的许可说明见 [Geist](./public/fonts/GEIST-OFL.txt) 和 [Lucide](./public/fonts/LUCIDE-LICENSE.txt)。

[MIT License](./LICENSE) · © 2026 Innovgame
