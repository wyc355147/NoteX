<!--
  @file docs/zh-CN/development.md
  @description 代码与提交规范
  @version 1.0.0
-->
# 开发规范

本规范适用于 Note 𝗫 的全部代码与文档，所有提交（含 AI 辅助生成）必须遵守。

## 一、文件头注释

每个源码文件以块注释声明元信息，位于文件最顶端，`@file` 为首个字段：

```kotlin
/*
 * @file MainActivity.kt
 * @description WebView 容器入口
 * @version 1.1.0
 */
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `@file` | 是 | 相对仓库根的路径，如 `app/src/main/java/.../MainActivity.kt` |
| `@description` | 是 | 一句话说明职责，不超过 30 字 |
| `@version` | 是 | 语义化版本，内容实质性变更时递增 |

Markdown 文件使用 HTML 注释 `<!-- ... -->` 承载相同字段。

## 二、版本与变更

- 文件内容发生实质性变更时递增 `@version`（补丁位用于修正，次版本位用于功能）。
- 纯格式调整、注释措辞微调不递增版本。
- 每个提交只做一件事，提交信息说明"改了什么、为什么改"。

## 三、区域标记

复杂文件用 `/* @region 名称 */` 与 `/* @endregion */` 划分功能块，便于定位与局部修改。
是否划分由代码实际复杂度决定，不强制、不设行数上限。

## 四、命名

| 类型 | 约定 | 示例 |
|---|---|---|
| Kotlin 类 | 大驼峰 | `WebAppBridge` |
| Kotlin 函数/属性 | 小驼峰 | `openFile` |
| 常量 | 全大写 + 下划线 | `MAX_CHUNK_SIZE` |
| JS 私有变量 | 下划线前缀 | `_notesReadyPromise` |
| 资源文件 | 小写 + 下划线 | `ic_launcher` |

## 五、项目结构

前端统一放在 `app/src/main/assets/`，入口 `index.html`，`@file` 路径以 `app/src/main/assets/` 为前缀，
代码内部引用以 assets 为根、使用相对路径。原生代码位于 `app/src/main/java/com/baiyunstudio/notex/`。

## 六、技术栈约束

- 原生层只提供系统能力（文件 IO、通知、相册、更新检查等），**不承载业务数据层**。
- 数据由前端自管理（IndexedDB / localStorage），原生不引入 Room / DataStore。
- 不引入 Compose；UI 完全由 WebView 承载。
- 新增系统能力须先更新 [`bridge-contract.md`](bridge-contract.md)，再实现并同步前端调用点。

## 七、网络与离线

**默认离线**：代码中不得包含 CDN 引用、远程 API、外部字体或任何需要网络才能运行的依赖。

例外仅两种：用户明确要求；或实现确需网络且经用户确认。引入第三方资源时须同时补充
[`third-party.md`](third-party.md) 并保证许可兼容 GPL-3.0。

## 八、提交规范

提交信息采用 `类型(范围): 说明` 格式：

```
feat(bridge): 新增通知点击回调
fix(file): 修复分块读取越界
docs: 更新接口契约
chore: 清理构建脚本
```

## 九、注释与语言

- 注释语言为中文，面向维护者说明"为什么这么做"，不复述代码。
- 文档双语维护：`docs/zh-CN/` 与 `docs/en/` 同步更新，改一侧即改两侧。
- 公共函数与桥接方法须注明参数含义、返回形态与失败时的行为。
- 安全相关逻辑（加密、签名、路径拼接）必须有注释说明威胁与对策。
