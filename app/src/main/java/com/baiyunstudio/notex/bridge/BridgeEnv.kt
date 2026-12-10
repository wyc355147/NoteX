/*
 * @file BridgeEnv.kt
 * @description webapp.* 兼容层的运行环境：持有 Activity 与 WebView，提供主线程 JS 回调与字符串转义工具。
 *              @JavascriptInterface 方法运行在 JavaBridge 线程，所有 evaluateJavascript 必须切回主线程。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.webkit.WebView

class BridgeEnv(val activity: Activity, val webView: WebView) {

    private val mainHandler = Handler(Looper.getMainLooper())

    /** 前端注册的返回键拦截表达式（webapp.revert），空串表示未注册 */
    @Volatile
    var backJsExpr: String = ""

    /** 前端注册的权限申请回调名（webapp.behold） */
    @Volatile
    var permCallbackName: String = ""

    /** 在 WebView 主线程执行任意 JS */
    fun eval(js: String) {
        mainHandler.post { webView.evaluateJavascript(js, null) }
    }

    /**
     * 回调 window[cbName](args...)。args 已是合法的 JS 表达式字面量（数字/字符串字面量/布尔）。
     * 用 try/catch 包裹，前端回调抛错不影响原生。
     */
    fun callback(cbName: String, vararg args: String) {
        val joined = args.joinToString(",")
        eval("try{var f=window['$cbName'];if(typeof f==='function'){f($joined);}}catch(e){console.error('[bridge]',e);}")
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
                else -> sb.append(c)
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
