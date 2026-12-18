# 更新日志

记录 Starfall 对使用者和维护者有影响的变化。采用 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 分类和[语义化版本](https://semver.org/lang/zh-CN/)，版本以 `package.json` 为准。

Pages 持续部署与正式发版分别记录。尚未纳入正式版本的变化归入 `Unreleased`。参见[交付记录](docs/releases/history.md)和[发布流程](docs/releases/release-workflow.md)。

## [Unreleased]

## [0.1.0] - 2026-12-18

### Added

- 在新年烟花、星穹圣诞、冬夜雪境和流星雨四个场景中观赏、定制并分享祝福，支持本地照片星廊和 PNG 剧照。
- 新年烟花可以直接选择宫灯、祝福、2027 或英文祝福。按 `3` 直达 2027，手动选阵后停留 15 秒，重复选择可续时。
- 「更多信息」展示版本与构建来源，站点包内提供 `build-meta.json`，便于核对线上与下载版本。

### Changed

- 仓库 README 默认使用英文，提供独立的简体中文版，并更新四个场景的实拍预览。
- 烟花齐射从祝福开始，第 8 秒切向 2027，年份阵型持续 12 秒，时长包含变形。无需再等英文祝福和宫灯轮播一圈。
- WebGPU 与 WebGL2 共用场景，按设备表现调节画质，适配手机、超宽屏与双屏布局。
- 正式发布使用版本标签和本节整理的说明，附带与 GitHub Pages 同一次构建的完整站点 ZIP。

### Removed

- 移除备用站入口和独立部署任务，保留 GitHub Pages 主站及可下载的静态站点包。

### Fixed

- 修复自动轮播后阵型指示不同步、旧版默认祝福未更新、同名阵型难以区分和手机选阵时焦点丢失的问题。

[0.1.0]: https://github.com/Innovgame/starfall/releases/tag/v0.1.0
