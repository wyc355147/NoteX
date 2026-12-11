// @file 顶层构建脚本：仅声明插件版本，模块配置见 app/build.gradle.kts
// @description NoTeX 原生后端 + WebView 前端工程的根构建脚本
// @version 1.0.0
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21" apply false
    id("com.google.devtools.ksp") version "2.0.21-1.0.25" apply false
}
