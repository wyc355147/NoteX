# 更新日志

本文件记录 Note 𝗫 的所有重要变更。

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

---

## [未发布]

### 计划中

- 多语言支持（英语、俄语、日语、繁体中文）
- 内置下载器（替换跳转浏览器的更新流程）
- 协议与公告的网络化
- 本地 AI 能力探索
- 邮箱系统的深度开发

---

## [2.0.0-alpha01] - 2026-12-10

架构重构首个测试版本。

### 变更

- **架构转型**：由 Web App 平台打包改为「原生 Kotlin 后端 + WebView 前端」混合架构
  - 前端保留 1.0 版本全部界面与交互，视觉与操作体验保持一致
  - 原生层负责系统能力，摆脱平台私有函数依赖
- **最低系统版本**降至 Android 7.0（API 24），目标版本提升至 API 35
- **边到边**改为系统原生实现，状态栏/导航栏色值过渡对齐原动画（240ms）

### 新增

- `webapp.*` 兼容层：32 个方法全部以原生实现
  - 文件 IO：读写、追加、删除、目录列举、分块读取
  - 系统交互：Toast、分享、外链、文件选择器
  - 通知：创建与移除，支持点击回调
  - 相册：MediaStore 扫描
  - 更新检查：GitHub Releases API
  - 存储占用探测
- Gradle Wrapper，克隆后可直接构建

### 修复

- 修复 1.0 版本受平台 SDK 限制无法使用高版本系统特性的问题
- 修复边到边在部分机型上的视觉缺陷

### 已知问题

- 命令行为空时部分前端回调可能不触发
- 应用锁的失败计数日志尚未迁移

---

## [1.0.24_Beta] - 2026-11-19

迁移前最后一个版本，运行于 Web App 平台。

### 说明

该版本以平台打包形式分发，源码结构为根目录 `index.html` + 相对引用。
本仓库 2.0.0 起将其完整保留于 `app/src/main/assets/`，代码未作改动。

---

[未发布]: https://github.com/wyc355147/NoteX/compare/v2.0.0-alpha01...HEAD
[2.0.0-alpha01]: https://github.com/wyc355147/NoteX/releases/tag/v2.0.0-alpha01
[1.0.24_Beta]: https://github.com/wyc355147/NoteX/releases/tag/v1.0.24_Beta
