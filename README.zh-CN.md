<!--
  @file README.zh-CN.md
  @description 项目说明（中文）
  @version 1.0.0
-->
# Note 𝗫

**一款为个人记录而做的 Android 笔记应用。**

[English](README.md) | 简体中文

[![平台](https://img.shields.io/badge/平台-Android-3DDC84)](https://www.android.com)
[![最低版本](https://img.shields.io/badge/minSdk-24-blue)](https://developer.android.com)
[![目标版本](https://img.shields.io/badge/targetSdk-35-blue)](https://developer.android.com)
[![许可](https://img.shields.io/badge/许可-GPL--3.0-orange)](LICENSE)
[![构建](https://github.com/wyc355147/NoteX/actions/workflows/build.yml/badge.svg)](https://github.com/wyc355147/NoteX/actions/workflows/build.yml)

---

Note 𝗫 是一款面向个人的 Android 笔记应用：快速记录、按标签整理、即时查找、敏感内容保护，
以及可导出、可带走、可换设备的数据迁移。应用完全离线运行，你的内容只保存在设备本地。

## 下载

| 版本 | 说明 |
|---|---|
| `2.0.0-alpha01` | 当前预发布版本，见 [Releases](https://github.com/wyc355147/NoteX/releases) |

- **平台**：Android 7.0（API 24）及以上
- **安装**：下载 APK 直接安装；升级时覆盖安装，已有数据不受影响
- **签名**：所有发行包使用同一维护者证书，可相互覆盖升级

安装前请确认来源为上述发行页。升级前导出一份备份，永远是稳妥的习惯。

## 架构

采用 **原生 Kotlin 后端 + WebView 前端** 的混合架构：

| 层 | 技术 | 位置 |
|---|---|---|
| 前端（UI / 业务逻辑 / 数据） | HTML + CSS + JavaScript | [`app/src/main/assets/`](app/src/main/assets/) |
| 后端（容器 / 系统能力） | Kotlin + Android SDK | [`app/src/main/java/com/baiyunstudio/notex/`](app/src/main/java/com/baiyunstudio/notex/) |
| 桥接 | `@JavascriptInterface` 兼容层 | [`app/src/main/java/com/baiyunstudio/notex/bridge/`](app/src/main/java/com/baiyunstudio/notex/bridge/) |

前端沿用自 1.0 版本以来的界面与交互实现，原生层只提供系统能力（文件 IO、通知、相册、
边到边、更新检查等）。这样既保证 UI 一致，也让系统能力的实现脱离 Web App 平台私有函数的
版本与稳定性约束。

- 详细设计：[`docs/zh-CN/architecture.md`](docs/zh-CN/architecture.md)
- 原生层与前端的方法契约：[`docs/zh-CN/bridge-contract.md`](docs/zh-CN/bridge-contract.md)
- 代码与提交规范：[`docs/zh-CN/development.md`](docs/zh-CN/development.md)
- 第三方组件与许可证：[`docs/zh-CN/third-party.md`](docs/zh-CN/third-party.md)
- 双仓库模型、语言策略与发布检查单：[`docs/zh-CN/repository-guide.md`](docs/zh-CN/repository-guide.md)
- 文档总索引：[`docs/README.md`](docs/README.md)

## 语言

应用同时提供**简体中文与英文**，两种语言都是一等公民。在设置中可选择语言
（`auto | zh-CN | en`）；`auto` 跟随系统语言，首帧在渲染前即确定语言，绝不会先闪中文再切英文。
原生文案以键的形式放在 `res/values/` 与 `res/values-en/`，Web UI 通过 `i18n/en.json` 与
`i18n/en.js` 翻译。CI 会验证两层语言资源始终完整且保持同步。

## 构建

### 环境要求

- JDK 17 或更高
- Android SDK Platform 35 + Build-Tools 35.0.0
- 无需手动安装 Gradle，仓库自带 Wrapper

### 命令行

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX

./gradlew assembleDebug     # Linux / macOS
gradlew.bat assembleDebug   # Windows
```

产物：`app/build/outputs/apk/debug/app-debug.apk`。
也可以直接 `bash build.sh`（等价于 `./gradlew --no-daemon assembleDebug`）。

### Android Studio

`File → Open` 选择仓库根目录，Gradle 同步会自动完成。

### aarch64 环境（Termux 等）

官方 aapt2 仅有 x86-64 版本，aarch64 需指向本机 aapt2，且**不要**提交到仓库：

```bash
# 本机 ~/.gradle/gradle.properties
android.aapt2FromMavenOverride=/path/to/aapt2
```

### 发布签名（仅维护者）

日常开发和 PR 只需要 `assembleDebug`，**不需要任何签名配置**。发布包由维护者用工作室
签名签出，证书与密码均不在本仓库内：

```bash
./gradlew assembleRelease
python3 scripts/zipalign.py app/build/outputs/apk/release/app-release-unsigned.apk aligned.apk
bash /path/to/shared/signing/sign_apk.sh aligned.apk NoteX-signed.apk
```

`signingConfigs.shared` 仅在设置了 `NOTEX_STOREPASS` / `NOTEX_KEYPASS` 环境变量时生效；
未设置时 release 保持**未签名**产物，不会静默退回 debug 签名。

> `scripts/zipalign.py` 是纯 Python 的 4 字节对齐实现，供 aarch64 环境使用（Build-Tools
> 的 `zipalign` 只有 x86-64 版）。x86-64 环境直接用 `zipalign -f -p 4` 即可。

## 项目结构

```
.
├── app/
│   ├── build.gradle.kts          应用模块构建配置
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── assets/               前端（HTML/CSS/JS）
│       ├── java/com/baiyunstudio/notex/
│       │   ├── MainActivity.kt   WebView 容器入口
│       │   └── bridge/           webapp.* 兼容层
│       └── res/                  图标、文案、主题
├── docs/                         文档（README 索引、en/ 英文、zh-CN/ 中文）
├── scripts/                      构建辅助脚本（zipalign、仓库自检）
├── .github/                      CI 工作流、Issue 表单、PR 模板
├── build.sh                      便捷构建入口
├── gradle/wrapper/
├── build.gradle.kts / settings.gradle.kts / gradle.properties
├── README.md / README.zh-CN.md   项目说明（双语）
├── CONTRIBUTING.zh-CN.md         贡献流程与规范
├── CODE_OF_CONDUCT.zh-CN.md      社区行为准则
├── SECURITY.zh-CN.md             漏洞报告渠道
├── CHANGELOG.zh-CN.md            版本历史
└── LICENSE                       GPL-3.0
```

## 反馈与贡献

欢迎提交问题、建议与代码改进。提交前请阅读 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md) 与
[`docs/zh-CN/development.md`](docs/zh-CN/development.md)。

反馈渠道：

- 问题反馈：[GitHub Issues](https://github.com/wyc355147/NoteX/issues)
- 使用讨论：[GitHub Discussions](https://github.com/wyc355147/NoteX/discussions)
- 邮件联系：wyc_355147@petalmail.com

提交 Issue 时请说明：应用版本、Android 版本与机型、复现步骤、期望与实际结果；涉及数据的请先脱敏。

## 第三方组件

| 组件 | 用途 | 许可 |
|---|---|---|
| [markdown-it](https://github.com/markdown-it/markdown-it) | Markdown 渲染 | MIT |
| [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) | 正文字体 | SIL Open Font License 1.1 |
| [MiSans](https://hyperos.mi.com/font) | 界面字体 | MiSans 字体许可协议 |

完整清单见 [`docs/zh-CN/third-party.md`](docs/zh-CN/third-party.md) 与应用内「开源许可」页面。

## 项目文档

| 文档 | 用途 |
|---|---|
| [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md) | 工作流、规范与评审关注点 |
| [CODE_OF_CONDUCT.zh-CN.md](CODE_OF_CONDUCT.zh-CN.md) | 社区行为预期 |
| [SECURITY.zh-CN.md](SECURITY.zh-CN.md) | 私密漏洞报告与范围 |
| [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md) | 版本历史 |

## 许可与版权

本项目采用 **GNU General Public License v3.0** 许可，全文见 [LICENSE](LICENSE)。

你可以自由使用、修改、分发本项目，但**分发修改后的版本时必须同样以 GPL-3.0 开源**，
并保留版权声明。

```
Copyright (C) 2026 Baiyun Studio

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```

## 致谢

感谢所有为本项目提交问题、建议与代码的贡献者。
