# 贡献指南

感谢你愿意为 Note 𝗫 做出贡献。本文说明参与方式与需要遵守的约定。

---

## 行为准则

参与本项目即表示你同意遵守 [行为准则](CODE_OF_CONDUCT.md)。请保持友善、尊重与耐心。

## 我可以做什么

| 类型 | 说明 |
|---|---|
| 报告问题 | 通过 [Issues](https://github.com/wyc355147/NoteX/issues) 提交，请使用问题模板 |
| 提出建议 | 通过 Issues 的「功能建议」模板提交 |
| 修复缺陷 | 从 Issues 中挑选标记为 `good first issue` 或 `bug` 的条目，先在 Issue 下留言认领 |
| 改进文档 | 文档纠错与补充无需事先认领，直接提交 PR |
| 翻译 | 见下方「多语言」章节 |

**不建议在未沟通的情况下**提交大型重构或新功能 PR——可能与你未看到的规划冲突。请先开 Issue 讨论。

## 开发环境

### 环境要求

- JDK 17 或更高
- Android SDK Platform 35 + Build-Tools 35.0.0
- 无需手动安装 Gradle，仓库自带 wrapper

### 构建

```bash
git clone https://github.com/wyc355147/NoteX.git
cd NoteX
./gradlew assembleDebug
```

产物：`app/build/outputs/apk/debug/app-debug.apk`

### 项目结构

```
app/src/main/
├── assets/            前端（HTML/CSS/JS）
├── java/.../notex/    原生后端
│   ├── MainActivity.kt
│   └── bridge/        webapp.* 兼容层
└── res/               资源
```

## 代码约定

### 通用

- **先思考后编码**：理解现状再动手，不要基于猜测修改
- **简单至上**：能简单解决就不要引入复杂度
- **手术式修改**：只改必要的地方，不做顺手重构
- **目标驱动**：每个改动都应能回答「为了达成什么目标」

### 文件头注释（强制）

所有源文件必须带头部注释：

```kotlin
/*
 * @file WebAppBridge.kt
 * @description 一句话说明这个文件做什么
 * @version 1.0.0
 */
```

```javascript
/* @file bridge.js
 * @description 一句话说明
 * @version 1.0.0
 */
```

```html
<!-- @file index.html
     @description 一句话说明
     @version 1.0.0 -->
```

### 命名

- 类名：`UpperCamelCase`
- 函数/变量：`lowerCamelCase`
- 常量：`UPPER_SNAKE_CASE`
- 文件名：与主类同名，或短横线小写

### Kotlin

- 4 空格缩进
- 显式分号非必需，但同一行多条语句需加分号
- 注释用中文，说明「为什么」而非「是什么」

### 前端（assets/）

**前端代码原则上不接受修改。** UI 与交互需与 1.0 版本保持一致，这是本项目的架构决策。如确需修改，请先开 Issue 说明理由。

### 禁止事项

- 禁止引入可选链操作符 `?.`（前端需兼容旧内核）
- 禁止硬编码密钥、Token、密码
- 禁止提交构建产物（`build/`、`.gradle/`、`*.apk`）
- 禁止在未脱敏的情况下提交真实用户数据

## 提交信息

采用 [Conventional Commits](https://www.conventionalcommits.org/)：

```
<类型>(<范围>): <简述>

<详细说明（可选）>

<关联 Issue（可选）>
```

类型：`feat` / `fix` / `docs` / `style` / `refactor` / `perf` / `test` / `chore`

示例：

```
fix(bridge): 修正 listfile 目录项缺少尾部斜杠

文件选择器返回的目录项未以 / 结尾，导致前端判定为文件。
关联 #42
```

## 版本号

采用 [语义化版本](https://semver.org/lang/zh-CN/)：

- **主版本**：不兼容的 API 变更
- **次版本**：向下兼容的功能新增
- **修订号**：向下兼容的问题修复

预发布版本附加后缀，如 `2.0.0-alpha01`、`2.0.0-beta02`。

## 多语言

当前界面为中文。规划中的语言：英语、俄语、日语、繁体中文。

翻译贡献请：
1. 先在 Issue 中说明你要贡献的语言
2. 提交时保持术语一致性（参考 `app/src/main/res/values/strings.xml`）
3. 不修改原有中文文案，新增对应语言目录

## Pull Request

1. Fork 本仓库
2. 从 `main` 创建分支，命名如 `fix/listfile-slash`、`feat/export-progress`
3. 提交前确认 `./gradlew assembleDebug` 通过
4. PR 描述中说明：改了什么、为什么改、如何验证
5. 关联相关 Issue

PR 合并前会经过审查，可能需要你调整。

## 许可

提交贡献即表示你同意你的代码以 [GPL-3.0](LICENSE) 许可发布。
