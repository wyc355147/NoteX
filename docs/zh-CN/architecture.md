<!--
  @file docs/zh-CN/architecture.md
  @description 架构方案：原生 Kotlin 后端 + WebView 前端的分层与约束
  @version 1.0.0
-->
# 架构方案

Note 𝗫 采用 **原生 Kotlin 后端 + WebView 前端** 的混合架构。本文说明分层职责、
桥接设计与关键约束；接口细节见 [`bridge-contract.md`](bridge-contract.md)。

> 本文档的英文版见 [`../en/architecture.md`](../en/architecture.md)。

## 一、设计目标

1. **UI 与交互不变**：前端沿用 1.0 版本以来的实现，视觉与操作体验保持一致。
2. **系统能力原生化**：文件 IO、通知、相册、边到边、更新检查等由 Kotlin 实现，
   不再依赖 Web App 平台的私有函数与 SDK 版本。
3. **数据留在前端**：笔记、邮件、设置由前端自管理（IndexedDB / localStorage），
   原生层不持有业务数据，避免双份数据源与迁移风险。

## 二、分层

| 层 | 职责 | 位置 |
|---|---|---|
| 前端 | UI、业务逻辑、数据存储 | `app/src/main/assets/` |
| 桥接 | `window.webapp` 兼容层，`@JavascriptInterface` 注入 | `app/src/main/java/com/baiyunstudio/notex/bridge/` |
| 宿主 | WebView 容器、权限、生命周期 | `MainActivity.kt` |

调用方向：前端同步调用桥接方法 → 桥接在 Kotlin 侧完成能力实现 → 结果同步返回，
或经主线程 `evaluateJavascript` 回调前端注册的回调函数。

## 三、桥接设计原则

- **形态对齐**：方法名、参数、返回结构严格按前端既有调用点实现，不修改前端代码。
- **线程一致**：所有 `@JavascriptInterface` 方法在主线程之外执行耗时逻辑时，
  回调统一切回主线程，保证前端回调时序可预期。
- **失败可预期**：文件不存在、权限缺失、系统不支持等情形返回空值或明确错误，
  不抛异常穿透到 JS。
- **路径安全**：所有文件操作限定在应用私有目录或公共 Downloads 子目录内，
  拒绝 `..` 越界与非法文件名。

## 四、仓库结构

```
仓库/
├── README.md
├── LICENSE                        GPL-3.0
├── build.gradle.kts               根构建
├── settings.gradle.kts            单模块 :app
├── gradle.properties
├── gradle/wrapper/
├── app/
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/baiyunstudio/notex/
│       │   ├── MainActivity.kt    WebView 宿主
│       │   └── bridge/            webapp.* 兼容层
│       ├── res/                   图标 / 应用名 / 主题
│       └── assets/                前端（HTML / CSS / JS / 字体 / 第三方库）
├── docs/
│   ├── en/                       英文文档
│   └── zh-CN/                    中文文档
│       ├── architecture.md       本文件
│       ├── bridge-contract.md    桥接方法契约
│       ├── development.md        代码与提交规范
│       └── third-party.md        第三方组件与许可证
├── scripts/zipalign.py            aarch64 环境的 4 字节对齐工具
└── .github/workflows/build.yml    CI：构建 Debug APK
```

## 五、构建环境

标准环境：JDK 17+、Android SDK Platform 35 + Build-Tools 35.0.0，命令 `./gradlew assembleDebug`。

aarch64（Termux 等）无官方 x86-64 aapt2，需在本机 `~/.gradle/gradle.properties` 或命令行
以 `-Pandroid.aapt2FromMavenOverride=/path/to/aapt2` 指定；仓库不内置本机绝对路径。

## 六、关键风险与对策

| 风险 | 说明 | 对策 |
|---|---|---|
| IndexedDB on `file://` | WebView 加载本地页面时 IndexedDB 稳定性 | 开启 `databaseEnabled` / `domStorageEnabled`；必要时改用 `WebViewAssetLoader` 虚拟域 |
| 桥接覆盖度 | 前端对系统能力的调用面广 | 契约文档逐项列出方法，未覆盖项评估降级影响 |
| 回调线程 | JS 回调与 Kotlin 线程模型差异 | 统一主线程分发 + `evaluateJavascript` 回传 |
| 字体体积 | 前端内置 68 MB 字体 | 评估子集化；当前优先保证功能正确 |
| 备份兼容 | 版本间备份格式必须可互导 | 格式版本化，旧版本数据必须能被新版本导入 |

## 七、已知取舍

- 不使用 Compose：UI 由 WebView 承载，避免重写带来的界面偏差与双份维护成本。
- 原生不引入 Room / DataStore：数据源单一，由前端管理，降低迁移复杂度。
- 搜索在 JS 侧完成：前端内存过滤，原生不重复实现检索逻辑。
