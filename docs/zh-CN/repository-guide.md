<!--
  @file repository-guide.md
  @description 双仓库模型的运作方式、语言策略与发布检查单
  @version 1.0.0
-->
# 仓库指南

本文档是**仓库如何组织**的唯一事实源。架构文档讲的是应用怎么构建，本文讲的是*仓库本身*怎么运转。

## 1. 双仓库，单一事实源

Note 𝗫 维护两种仓库形态，职责刻意不同：

| | 本地工作仓库 | GitHub 发布仓库 |
|---|---|---|
| 受众 | 开发中的维护者 | 贡献者与最终用户 |
| 内容 | 一切：本机路径、临时脚本、实验分支、分析产物 | 干净可复现的子集：源码、双语文档、构建文件、CI、许可证 |
| 编辑 | 自由编辑，这里是事实源 | **禁止手工改动**——它是生成物 |
| 路径敏感度 | 可以包含机器相关的绝对路径 | 必须零机器相关绝对路径 |

发布仓库由单向导出产生：

```sh
python3 scripts/export_release_repo.py --out /path/to/note-x-github --verify
```

`export_release_repo.py` 使用**白名单**约束顶层条目（`RELEASE_INCLUDE`），并用路径与后缀黑名单（`RELEASE_EXCLUDE`、`EXCLUDE_SUFFIXES`）排除杂物。因为是白名单，新出现的本地产物不可能意外泄漏进发布仓库。`--verify` 会在导出副本上重跑所有仓库检查，坏导出发布不出去。

规则：

1. 所有改动先落到本地工作仓库。
2. 每个需要同步到 GitHub 的改动之后，重新导出一次。
3. 绝不向发布仓库推送手工修改的提交；重新生成即可。

## 2. 语言策略（中文基线 + 四种译文）

**应用**支持五种语言，全部为一级语言：简体中文（`zh-CN`，基线）、English（`en`）、
日本語（`ja`）、Русский（`ru`）、繁體中文（`zh-TW`）。**文档**为中英双语。一个功能只有在
所有受支持的应用语言下都可用、且中英两份文档都更新，才算完成。

| 层 | 中文源 | 译文对应物 | 守门脚本 |
|---|---|---|---|
| 产品文档 | `README.zh-CN.md`、`docs/zh-CN/*.md` | `README.md`、`docs/en/*.md` | `scripts/check_docs.py`（配对） |
| 贡献与政策 | `*.zh-CN.md` | `*.md` | `scripts/check_docs.py`（配对） |
| 前端界面 | HTML/JS 中的中文字面量 | `i18n/{en,ja,ru,zh-TW}.json` → `i18n/{en,ja,ru,zh-TW}.js` | `scripts/i18n_build.py --check` |
| 前端硬编码文案 | — | 基线快照 | `scripts/i18n_audit.py --check` |
| 原生界面 | `res/values/strings.xml` | `res/values-{en,ja,ru,zh-TW}/strings.xml` | `scripts/check_native_i18n.py --check` |

由此带来的约束：

- 每一条面向用户的文案都必须放在资源文件里，不能内联在代码里。原生层直接禁止 Kotlin
  中的中文字面量；Web 层对照基线快照审计。
- `values` 与 `values-en`/`values-ja`/`values-ru`/`values-zh-TW` 必须有完全相同的
  `<string name>` 键。`check_native_i18n.py` 遇到缺失键即失败，避免译文构建静默回退中文。
- 语言选择为 `auto | zh-CN | en | ja | ru | zh-TW`，`auto` 跟随系统语言。`i18nBoot.js`
  从明文偏好（`yunji.lang`）解析首帧语言，避免先闪错语言再切换；权威值仍是
  `settings.language`（`js/core/i18n.js:setLanguage`）。
- 语言选择器始终显示各语言的自称（简体中文 / English / 日本語 / Русский / 繁體中文），
  无论当前界面是什么语言，用户都能找到自己的语言。编辑或新增语言的完整流程见
  `docs/zh-CN/development.md` 第十节。

## 3. 自检套件

所有检查在每次推送与 PR 的 CI 中运行，本地也可逐条执行：

```sh
python3 scripts/check_docs.py             # Markdown 链接、文档配对、文件头
python3 scripts/i18n_build.py --check     # 翻译覆盖率必须 100%
python3 scripts/i18n_audit.py --check     # 硬编码字符串与基线一致
python3 scripts/check_native_i18n.py --check  # Kotlin 字面量 + values/values-en 键对齐
./gradlew assembleDebug                   # Debug 构建
```

`scripts/export_release_repo.py --verify` 会在导出副本上跑这四项 Python 检查。CI 配置在 `.github/workflows/build.yml`（`docs` 与 `build` 两个 job）。

## 4. 新增功能——审查检查单

1. 同一个提交里更新**两种语言**的文档。
2. 每个新增的可见字符串都加入 i18n 资源（Web 层 `en.json`，原生层两个 `strings.xml`）。不内联字面量。
3. 跑完四项 Python 检查与 `./gradlew assembleDebug`。
4. 保持 diff 可审查；无关的清理拆到单独提交。
5. 重新导出发布仓库，确认 `--verify` 通过。

## 5. 发布仓库故意不包含的内容

- `app/build`、`.gradle`、`.kotlin` —— 构建产物。
- `local.properties`、机器相关的签名路径 —— 本地配置。
- Python 缓存（`__pycache__/`）、临时草稿、分析笔记 —— 工作产物。
- 签名材料。发布签名通过 `NOTEX_KEYSTORE`、`NOTEX_STOREPASS`、`NOTEX_KEYPASS` 环境变量配置；不提交任何 keystore。

`app/src/main/assets/asset/` 下的字体**会**包含：CSS 与 `webapp.json` 引用它们，全新克隆必须无需额外下载就能构建出可用 APK。
