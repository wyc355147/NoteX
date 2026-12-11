/*
 * @file BridgeEnv.kt
 * @description webapp.* 兼容层的运行环境：持有 Activity 与 WebView，提供主线程 JS 回调与字符串转义工具。
 *              @JavascriptInterface 方法运行在 JavaBridge 线程，所有 evaluateJavascript 必须切回主线程。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.webkit.WebView

class BridgeEnv(
    val activity: Activity,
    /** 系统 WebView（火狐内核对系统 WebView 无依赖，可为空）；由 attachWebView 补挂 */
    @Volatile
    var webView: WebView?,
    /** 主线程 JS 执行器：系统引擎为 evaluateJavascript，火狐引擎为 javascript: URI */
    private val jsRunner: (String) -> Unit
) {

    private val mainHandler = Handler(Looper.getMainLooper())

    /** 系统引擎创建后补挂 WebView（部分桥能力仅系统 WebView 需要） */
    fun attachWebView(wv: WebView) {
        webView = wv
    }

    /** 页面销毁后置位，所有后续回调与 eval 直接丢弃，避免 WebView 已销毁时崩溃 */
    @Volatile
    private var destroyed = false

    /** 前端注册的返回键拦截表达式（webapp.revert），空串表示未注册 */
    @Volatile
    var backJsExpr: String = ""

    /** 前端注册的权限申请回调名（webapp.behold） */
    @Volatile
    var permCallbackName: String = ""

    fun markDestroyed() {
        destroyed = true
    }

    /** 在 WebView 主线程执行任意 JS；页面已销毁时静默丢弃 */
    fun eval(js: String) {
        if (destroyed) return
        mainHandler.post {
            if (destroyed) return@post
            try {
                jsRunner(js)
            } catch (_: Exception) {
            }
        }
    }

    /**
     * 回调 window[cbName](args...)。args 已是合法的 JS 表达式字面量（数字/字符串字面量/布尔）。
     * 用 try/catch 包裹，前端回调抛错不影响原生。
     */
    fun callback(cbName: String, vararg args: String) {
        if (cbName.isEmpty()) return
        val joined = args.joinToString(",")
        val safeName = cbName.replace("'", "")
        eval("try{var f=window['$safeName'];if(typeof f==='function'){f($joined);}}catch(e){}")
    }

    /** 把普通字符串转成安全的 JS 字符串字面量（含引号） */
    fun jsStr(s: String?): String {
        val v = s ?: ""
        val sb = StringBuilder(v.length + 2)
        sb.append('"')
        for (c in v) {
            when (c) {
                '\\' -> sb.append("\\\\")
                '"' -> sb.append("\\\"")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                '\u2028' -> sb.append("\\u2028")
                '\u2029' -> sb.append("\\u2029")
                '<' -> sb.append("\\u003c")   // 防止回调串里出现 </script 形态
                else -> sb.append(c)
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
