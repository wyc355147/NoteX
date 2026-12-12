<!--
  @file CHANGELOG.zh-CN.md
  @description 版本历史，最新在前
  @version 1.0.0
-->
# 更新日志

[English](CHANGELOG.md) | 简体中文

本文件记录项目的所有重要变更。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

2.0 以原生宿主替换了此前的 Web App 平台运行时，界面虽未改变，但底层已换，因此按大版本递增。

## [未发布]

暂无。

## [2.0.0-alpha01] — 2026-12-12

首个开源预发布版本。界面沿用 1.x，运行时重建。

### 新增

- 原生 Kotlin 宿主 + WebView 前端，替代 Web App 平台运行时。
- `window.webapp` 桥接，提供 32 个方法，覆盖文件 IO、通知、权限、相册、边到边、存储探测与版本查询。
  契约见 [`docs/zh-CN/bridge-contract.md`](docs/zh-CN/bridge-contract.md)。
- 笔记：标签整理、即时搜索、笔记配色、带保留期提醒的回收站。
- 邮件模块：独立存储与删除记录。
- 版本化的 NDJSON 备份导出与导入。图片资源随备份一起迁移，换设备恢复后图片仍可显示。
- 应用锁：PIN、恢复机制与会话状态；隐私笔记与普通笔记分离存放。
- 相册选择器（MediaStore）、带内置目录浏览的文件选择器、跟随主题的全屏图片查看器。
- 主题选择（浅色 / 深色 / 跟随系统）与过渡动画，个性化支持圆角与动效调整。
- 应用内更新检查与开源许可页。
- 双语文档：英文 `docs/en/`，中文 `docs/zh-CN/`。

### 变更

- 备份文件写入公共 Downloads 的子目录，而非应用私有目录，卸载后不丢失，文件管理器可达。
- 边到边常驻；insets 推送到 CSS 变量，内容可穿入状态栏下方且不抖动。
- 应用锁与隐私功能的设备绑定密钥改由 Android Keystore 托管。

### 修复

- 相册访问适配 Android 13 及以上的分区存储。
- 文件 IO 失败时返回明确错误，不再向 JavaScript 抛异常。
- insets 返回 0 导致的状态栏遮挡。
- 关闭边到边后残留的全屏标志。

### 已知限制

- 预发布阶段：备份格式兼容性在 2.0 线内保证，不承诺与 1.x 互通。
- 内置字体使 APK 增加约 68 MB，子集化仍在评估。
- 发布签名需要维护者凭据；CI 只产出 debug 构建。

[未发布]: https://github.com/wyc355147/NoteX/compare/v2.0.0-alpha01...HEAD
[2.0.0-alpha01]: https://github.com/wyc355147/NoteX/releases/tag/v2.0.0-alpha01
