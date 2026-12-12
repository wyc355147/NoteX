<!--
  @file CONTRIBUTING.zh-CN.md
  @description 贡献指南：工作流、规范与评审预期
  @version 1.0.0
-->
# 参与 Note 𝗫 开发

[English](CONTRIBUTING.md) | 简体中文

感谢你愿意投入时间。本文说明工作流、一次改动需要满足的规范，以及评审会关注什么。

## 开始之前

- **缺陷与小型修正**：直接开 Issue 或提 PR。
- **新功能与行为变更**：先开 Issue 达成设计共识，再写代码。这样可以避免写完却无法合并。
- **安全问题**：**不要**开公开 Issue，按 [SECURITY.md](SECURITY.md) 的渠道报告。

参与即表示你同意遵守[行为准则](CODE_OF_CONDUCT.md)。

## 开发环境

需要 JDK 17 或更高、Android SDK Platform 35 + Build-Tools 35.0.0。

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX
./gradlew assembleDebug
```

产物位于 `app/build/outputs/apk/debug/app-debug.apk`。日常开发**不需要任何签名配置**；
发布签名由维护者完成，密钥永不进仓库。

aarch64 环境（Termux 等）需在 `~/.gradle/gradle.properties` 里用
`android.aapt2FromMavenOverride` 指向本机 `aapt2`，该路径不得提交。

## 可以做什么

适合切入的入口：

- 标有 `good first issue` 的 Issue：范围小、上下文齐全。
- 标有 `help wanted` 的 Issue：已确认且无人认领。
- 文档缺口：中英文档必须同步，补一处缺失的翻译就是实打实的贡献。

动手前先在 Issue 里留言，避免两人做同一件事。

## 规范要求

提第一个 PR 之前请阅读 [`docs/zh-CN/development.md`](docs/zh-CN/development.md)。最常被要求修改的是：

1. **文件头注释**：每个源码文件以 `@file`、`@description`、`@version` 开头。
2. **默认离线**：不得包含 CDN、远程 API、外部字体或任何需要联网才能运行的依赖。
   例外只有两种：用户明确要求，或功能确需网络且已在 Issue 中确认。
3. **单一数据源**：原生层只提供系统能力，不持有业务数据。笔记、邮件、设置归前端所有。
4. **契约先行**：新增系统能力须先更新 [`docs/zh-CN/bridge-contract.md`](docs/zh-CN/bridge-contract.md)，
   再实现，再改前端调用点。
5. **文档双语**：改 `docs/zh-CN/` 必须同步改 `docs/en/`，反之亦然。
6. **注释讲原因**：源码注释用中文，解释意图而不是复述代码。
7. **UI 双语**：每个面向用户的字符串都必须放进资源文件——Web 文案放 `i18n/en.json`，
   原生文案同时放 `res/values/strings.xml` 与 `res/values-en/strings.xml`。绝不内联可见字面量。
   CI 遇到缺失翻译或键不对齐会失败，英文构建绝不会回退到中文。

## 提交 PR 前自检

开 PR 前在本地跑完整套检查——CI 执行的是同样的命令：

```bash
python3 scripts/check_docs.py                 # 链接、文档配对、文件头
python3 scripts/i18n_build.py --check         # Web 翻译 100% 完整
python3 scripts/i18n_audit.py --check         # 没有新增硬编码 UI 字符串
python3 scripts/check_native_i18n.py --check  # Kotlin 无字面量；values/values-en 键对齐
./gradlew assembleDebug
```

GitHub 仓库是生成的发布副本：由维护者用 `scripts/export_release_repo.py --verify` 重新生成，
贡献者绝不手工改动。完整模型见 [`docs/zh-CN/repository-guide.md`](docs/zh-CN/repository-guide.md)。

## 提交 PR

- 一个 PR 只做一件逻辑上的事；无关的清理拆开提交。
- 提交信息采用 `type(scope): 说明`，例如 `feat(bridge): 新增通知点击回调`。
  常用类型：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`。
- 说明"改了什么"与"为什么改"。有可见变化时附截图。
- 本地先跑通 `./gradlew assembleDebug`；CI 会在每个 PR 上执行同样的构建。
- 保持 diff 可读：把大规模格式化与行为修复混在一起会让评审无从下手。

维护者会评审每个 PR。你会看到关于上述规范的评论，而不是关于个人风格的偏好——
目标是让代码库在持续增长中保持一致。

## 文档

- 中文：[`docs/zh-CN/`](docs/zh-CN/) · 英文：[`docs/en/`](docs/en/)
- Markdown 文件在顶部用 HTML 注释承载元信息，字段与源码文件头一致。
- 文档描述代码时请标注路径与行号，便于读者核对；代码移动后要回改这些引用。

## 报告缺陷

请包含：

- 应用版本（设置 → 关于，或 APK 文件名）
- Android 版本与机型
- 复现步骤、期望结果、实际结果
- 视觉问题时附截图或录屏
- 崩溃时附 Logcat

附件前先脱敏——备份文件里可能有你的笔记内容。

## 许可

提交即表示你同意你的贡献以本项目的 **GPL-3.0** 许可发布。
