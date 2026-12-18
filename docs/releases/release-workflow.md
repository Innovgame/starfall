# Starfall 版本发布

`package.json` 的 `version` 是应用版本的唯一来源。日常推送更新 GitHub Pages；需要一个可长期下载、引用的版本时，再从 `main` 手动发布 GitHub Release。两个入口都走[同一工作流](../../.github/workflows/deploy.yml)。

| 操作 | Pages | Actions 完整站点 ZIP | Git 标签与 GitHub Release |
| --- | --- | --- | --- |
| 推送 `main` 或手动运行时留空版本 | 更新 | `Starfall-AxureShow` | 不创建 |
| 在 `main` 手动填写 `release_version` | 更新并核验 | 复用本次构建 | `vX.Y.Z`，附说明和完整 ZIP |

## 1. 日常维护

在 [CHANGELOG.md](../../CHANGELOG.md) 的 `## [Unreleased]` 下记录使用者能感知的变化、重要修复和工程改动。按 `Added`、`Changed`、`Deprecated`、`Removed`、`Fixed`、`Security` 分类，使用 `###` 标题和 `- ` 条目，不留空分类。记录影响及必要的迁移操作，不逐行复制提交历史。

日常提交不自动递增版本或创建标签。同一版本的不同构建可在「更多信息」查看短提交号；站点根目录 `build-meta.json` 记录版本、完整提交和 `dirty`。本地修改或来源未知的构建不能当作正式发布凭据。

## 2. 准备候选

1. 首个正式版本从 `0.1.0` 开始。`0.x` 阶段修复递增补丁版本，新功能或不兼容变更递增次版本并注明迁移方式。进入稳定版后，不兼容变更递增主版本。用 `npm version patch --no-git-tag-version`（或 `minor`、`major`）同步包和锁文件。不要在源码里另写版本号。
2. 用 Node.js 22.18+ 和 npm 验证下列命令。Chrome 检查需安装 Google Chrome，必要时指定 `CHROME_PATH`。

   ```sh
   npm ci
   npm run check:release
   npm run release:notes
   npm run check:dls
   npm run check:newyear
   npm run build
   npm run check:ui-layout
   ```

3. 提交并推送后核对 `main` 上的完整 SHA、Actions 运行和线上效果。需要多轮验收时，按[模板](release-record.template.md)分别记录候选 SHA 和运行链接；可选附注标签 `vX.Y.Z-rc.N` 只标记经确认的提交，不修改包版本。代码变更后重新验收，不移动已共享标签。

## 3. 正式发布

在 **Actions → Deploy to GitHub Pages → Run workflow** 选择 `main`，填写纯数字版本（例如 `0.1.0`，不含 `v`）。旧的 `publish_zip` 开关已由 `release_version` 替代。也可以从干净的、与远端同步的 `main` 执行：

```sh
gh workflow run deploy.yml --ref main -f release_version="$(node -p 'require("./package.json").version')"
```

工作流核对包版本、锁文件、历史顺序和非空的待发说明，执行构建和 Chrome 检查。Pages 部署成功后，比较在线 `build-meta.json` 和本次 ZIP，确认版本、完整 SHA 及干净状态，再为该提交创建附注标签，使用 `Unreleased` 正文生成 GitHub Release。`Starfall-AxureShow.zip` 根目录直接包含 `index.html`，不需要二次构建。

## 4. 确认和归档

- 核对运行的 `deploy`、`release` 均成功，标签解引用到实际 SHA，公开 Release 的 ZIP 可解压且与线上标识一致。按模板记录实际日期、链接、摘要和遗留问题，添加到[历史记录](history.md)。
- 正式发布确认后，才把已发条目移到 `## [X.Y.Z] - YYYY-MM-DD`，日期使用实际发布日期（北京时间），保留顶部 `## [Unreleased]` 和其间新增的未发改动。按版本倒序排列，补上已存在的 Release 链接。归档提交不要重打标签。
- 如果 Pages 已更新但发版失败，分别记录结果。先排查线上缓存、权限或工作流日志。原标签存在时只能复用指向同一 SHA 的附注标签；若 GitHub 已生成草稿，先核对草稿和附件，不重复创建。不要覆盖已发布版本。需要回退主站时，提交还原变更并验证新部署，已发布标签保持原样。
