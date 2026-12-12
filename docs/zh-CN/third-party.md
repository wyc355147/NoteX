<!--
  @file docs/zh-CN/third-party.md
  @description 第三方组件与许可证
  @version 1.0.0
-->
# 第三方组件与许可证

本项目整体以 **GPL-3.0** 发布。以下为运行与构建依赖，均为 GPL-3.0 兼容许可证。

## 运行依赖（Android）

| 组件 | 版本 | 许可证 |
|---|---|---|
| AndroidX Core KTX | 1.15.0 | Apache-2.0 |
| AndroidX Activity KTX | 1.9.3 | Apache-2.0 |
| Kotlin Standard Library | 2.0.x | Apache-2.0 |
| Android SDK（android.jar / WebView） | 编译 API 35，minSdk 24 | Apache-2.0（AOSP） |

## 前端依赖

| 组件 | 位置 | 许可证 |
|---|---|---|
| markdown-it（UMD 打包） | `app/src/main/assets/libs/markdown-it/` | MIT |

## 字体资产

| 资产 | 位置 | 许可证 |
|---|---|---|
| MiSans | `app/src/main/assets/asset/font/Misans/` | MiSans 字体许可协议（小米） |
| 霞鹜文楷 LXGW WenKai | `app/src/main/assets/asset/font/lxgw-wenkai-v1.522/` | SIL Open Font License 1.1 |

字体为独立作品，随应用分发时须保留各自的许可声明。霞鹜文楷采用 OFL 1.1，与 GPL-3.0 兼容；
MiSans 采用小米自有字体许可（非 OFL），分发时必须同时附带其许可文本与署名。

## 构建工具

| 组件 | 版本 | 许可证 |
|---|---|---|
| Gradle | 8.11.1 | Apache-2.0 |
| Android Gradle Plugin | 8.7.3 | Apache-2.0 |

## 维护约定

新增依赖须同时更新本清单并确认许可兼容（Apache-2.0 / MIT / BSD / OFL 兼容；GPL 系注意传染边界）。
应用内「开源许可」页面展示同一份清单，数据源为 `js/resources/licenses.js`。
