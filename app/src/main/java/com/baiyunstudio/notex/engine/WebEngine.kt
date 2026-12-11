/*
 * @file WebEngine.kt
 * @description WebEngine 抽象：系统 WebView 与火狐内核（GeckoView）统一接口。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.engine

import android.view.View

/** 引擎类型 */
enum class EngineType { SYSTEM, GECKO }

/**
 * 渲染引擎统一接口：MainActivity 只依赖本接口，不直接持有 WebView/GeckoView。
 */
interface WebEngine {
    /** 引擎根视图（可直接 setContentView / addView） */
    val view: View

    /** 是否系统 WebView（部分桥接能力仅其支持） */
    val isSystem: Boolean

    /** 加载页面地址（系统：file:///android_asset/...；火狐：resource://android/assets/...） */
    fun loadPage()

    /** 主线程执行任意 JS（fire-and-forget 语义与 evaluateJavascript 对齐） */
    fun evalJs(js: String)

    /** 历史栈 */
    fun canGoBack(): Boolean
    fun goBack()

    /** 停止加载（销毁前调用） */
    fun stop()

    /** 销毁引擎资源 */
    fun destroy()
}
