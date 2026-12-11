# Note 𝗫

**一款为个人记录而做的 Android 笔记应用。**

[![平台](https://img.shields.io/badge/平台-Android-3DDC84)](https://www.android.com)
[![最低版本](https://img.shields.io/badge/minSdk-24-blue)](https://developer.android.com)
[![目标版本](https://img.shields.io/badge/targetSdk-35-blue)](https://developer.android.com)
[![许可](https://img.shields.io/badge/许可-GPL--3.0-orange)](LICENSE)
[![构建](https://github.com/wyc355147/NoteX/actions/workflows/build.yml/badge.svg)](https://github.com/wyc355147/NoteX/actions/workflows/build.yml)

---

> 本文件只描述**长期稳定**的信息：这是什么、从哪获取、如何构建、如何参与、许可与版权。
> 功能、界面与行为会随版本演进，一律以应用内说明与[发行说明](https://github.com/wyc355147/NoteX/releases)为准，本文不逐条罗列。

## 这是什么

Note 𝗫 是一款面向个人的笔记应用，面向 Android 平台。

产品的取舍与能力会持续调整：这一版强调的方向，下一版可能被更合适的做法取代。因此本文件不承诺任何具体功能、交互或数据处理方式，只承诺一件事——**你的内容属于你**：应用会以清晰、可预期的方式对待你的记录，具体做法写在应用内的《用户协议》与《隐私协议》里，并随版本同步更新。

## 架构

本项目采用 **原生 Kotlin 后端 + WebView 前端** 的混合架构：

| 层 | 技术 | 位置 |
|---|---|---|
| 前端（UI / 业务逻辑 / 数据） | HTML + CSS + JavaScript | [`app/src/main/assets/`](app/src/main/assets/) |
| 后端（容器 / 系统能力） | Kotlin + Android SDK | [`app/src/main/java/com/baiyunstudio/notex/`](app/src/main/java/com/baiyunstudio/notex/) |
| 桥接 | `@JavascriptInterface` 兼容层 | [`app/src/main/java/com/baiyunstudio/notex/bridge/`](app/src/main/java/com/baiyunstudio/notex/bridge/) |

**为什么这样设计**：前端保留了自 1.0 版本以来的全部界面与交互实现，原生层只负责提供系统能力（文件 IO、通知、相册、边到边、更新检查等）。这样既保证了 UI 的一致性，也让系统能力的实现彻底脱离 Web App 平台私有函数的限制，不再受其 SDK 版本与私有 API 稳定性约束。

详细设计见 [`docs/架构方案.md`](docs/架构方案.md)，原生层与前端之间的方法契约见 [`docs/webapp接口契约.md`](docs/webapp接口契约.md)，代码与提交规范见 [`docs/开发规范.md`](docs/开发规范.md)。

## 获取与更新

- **平台**：Android 7.0（API 24）及以上
- **分发**：仅通过 [GitHub Releases](https://github.com/wyc355147/NoteX/releases)
- **升级**：下载新版安装包直接覆盖安装，已有数据不随之清除

安装前请确认来源为上述发行页。升级前导出一份备份，永远是稳妥的习惯。

## 构建

### 环境要求

- JDK 17 或更高
- Android SDK Platform 35 + Build-Tools 35.0.0
- 无需手动安装 Gradle，仓库自带 Wrapper

### 命令行构建

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX

# Linux / macOS
./gradlew assembleDebug

# Windows
gradlew.bat assembleDebug
```

产物：`app/build/outputs/apk/debug/app-debug.apk`

### 在 Android Studio 中打开

直接 `File → Open` 选择仓库根目录即可，Gradle 同步会自动完成。

### 发布签名（仅维护者）

日常开发和 PR 只需要 `assembleDebug`，**不需要任何签名配置**。

发布包由维护者用工作室公有签名签出，证书与密码都不在本仓库内：

```bash
# 1. 构建未签名 release 包
./gradlew assembleRelease

# 2. 4 字节对齐（aarch64/无 Build-Tools 环境用自带脚本，见下）
python3 scripts/zipalign.py app/build/outputs/apk/release/app-release-unsigned.apk aligned.apk

# 3. 用工作室公有签名签出
bash /path/to/shared/签名/sign_apk.sh aligned.apk NoteX-signed.apk
```

`app/build.gradle.kts` 的 `signingConfigs.shared` 只在设置了 `NOTEX_STOREPASS` /
`NOTEX_KEYPASS` 环境变量时才生效；未设置时 release 保持**未签名**产物，
**不会**静默退回 debug 签名。

> **为什么需要 `scripts/zipalign.py`**：Android SDK Build-Tools 的 `zipalign`
> 只有 x86-64 版本，在 aarch64 环境（如 Termux 原生编译）无法执行。
> 该脚本用纯 Python 重写 ZIP 的 extra 字段完成同样的 4 字节对齐，
> 保证 `classes*.dex` 等 STORED 条目可被 ART 直接 mmap。
> x86-64 环境直接用 Build-Tools 自带的 `zipalign -f -p 4` 即可。

### 项目结构

```
.
├── app/
│   ├── build.gradle.kts          应用模块构建配置
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── assets/               前端（HTML/CSS/JS，与 1.0 版一致）
│       ├── java/com/baiyunstudio/notex/
│       │   ├── MainActivity.kt   WebView 容器入口
│       │   └── bridge/           webapp.* 兼容层
│       └── res/                  图标、文案、主题
├── docs/
│   ├── 架构方案.md
│   ├── webapp接口契约.md
│   └── 开发规范.md
├── .github/                      Issue / PR 模板与 CI
├── gradle/wrapper/
├── build.gradle.kts
├── settings.gradle.kts
├── gradle.properties
├── CHANGELOG.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE
```

## 能力概览

Note 𝗫 围绕五件事构造，具体形式会随版本变化：

- **记录**——把想法尽快写下来；
- **整理**——让条目在变多之后仍然找得到；
- **查找**——需要时能立刻翻出旧内容；
- **保护**——敏感内容与访问权限由你自己控制；
- **迁移**——数据能导出、能带走、能换设备。

各能力当前的具体形态、入口与限制，见应用内引导与[发行说明](https://github.com/wyc355147/NoteX/releases)。

## 参与贡献

欢迎参与！请先阅读：

- [贡献指南](CONTRIBUTING.md) —— 环境搭建、代码约定、提交流程
- [行为准则](CODE_OF_CONDUCT.md) —— 社区交流的基本约定
- [安全策略](SECURITY.md) —— 如何私密报告安全问题

### 反馈渠道

- **问题反馈**：[GitHub Issues](https://github.com/wyc355147/NoteX/issues)
- **使用讨论**：[GitHub Discussions](https://github.com/wyc355147/NoteX/discussions)
- **邮件联系**：wyc_355147@petalmail.com

提交 Issue 时，请尽量说明：应用版本、Android 版本与机型、复现步骤、期望结果与实际结果。涉及数据的请先脱敏。

## 第三方组件

| 组件 | 用途 | 许可 |
|---|---|---|
| [markdown-it](https://github.com/markdown-it/markdown-it) | Markdown 渲染 | MIT |
| [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) | 正文字体 | SIL Open Font License 1.1 |
| [MiSans](https://hyperos.mi.com/font) | 界面字体 | MiSans 字体许可协议 |

各组件的完整许可文本见应用内「开源许可」页面与 [`app/src/main/assets/libs/`](app/src/main/assets/libs/)。

## 许可与版权

本项目采用 **GNU General Public License v3.0** 许可，全文见 [LICENSE](LICENSE)。

这意味着你可以自由地使用、修改、分发本项目，但**分发修改后的版本时必须同样以 GPL-3.0 开源**，并保留版权声明。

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
