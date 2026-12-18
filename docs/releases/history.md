# Starfall 交付记录

这里区分站点部署和正式版本。后续发布按[模板](release-record.template.md)记录，并在本页按时间倒序补充链接。

## 2026-12-18 · [0.1.0 正式版](0.1.0.md)

[GitHub Release](https://github.com/Innovgame/starfall/releases/tag/v0.1.0) · [完整站点 ZIP](https://github.com/Innovgame/starfall/releases/download/v0.1.0/Starfall-AxureShow.zip) · 发布提交 `5939b57`。

## 2026-12-18 · 首次整理前的部署基线

| 交付 | 提交 | 核验结果 |
| --- | --- | --- |
| [跨年阵型更新](https://github.com/Innovgame/starfall/actions/runs/50263857915) | `4666f72c026cb01b4698525b31767fbb2a44096d` | Pages 发布成功，线上 JS、CSS 与本地构建一致；[问题 #1](https://github.com/Innovgame/starfall/issues/1) 已完成。 |
| [完整站点 ZIP](https://github.com/Innovgame/starfall/actions/runs/50233814289) | `81cfdc5558eabf983e9b7db5b79c0a7dda03d2e1` | 当次构建、部署与打包发布任务成功；历史标签 `site-50233814289-1` 指向该提交。 |

上述部署及[首次显示构建标识的部署](https://github.com/Innovgame/starfall/actions/runs/50266177093)误用了包版本 `1.0.0`，并未发布正式的 `v1.0.0`。版本序列从 `0.1.0` 开始，旧构建标识仅用于追溯。
