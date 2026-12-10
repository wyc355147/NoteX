/*
 * @file MainActivity.kt
 * @description NoTeX 原生后端入口：托管 WebView，原样加载 assets/index.html，注入 webapp 兼容层。
 *              前端所有 UI/数据逻辑保持迁移前原样，本 Activity 只做容器与系统能力桥接。
 * @version 1.0.0
 */
package com.baiyunstudio.notex

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import com.baiyunstudio.notex.bridge.*

@SuppressLint("SetJavaScriptEnabled")
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private var bridge: WebAppBridge? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT

        webView = WebView(this).apply {
            layoutParams = android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true          // 前端 localStorage 双源存储
                databaseEnabled = true            // IndexedDB（yunji-notes）
                allowFileAccess = true
                allowContentAccess = true
                cacheMode = WebSettings.LOAD_DEFAULT
                // file:// 页面需要允许跨源读取 assets 内资源
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = true
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = true
                mediaPlaybackRequiresUserGesture = false
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString() ?: return false
                    if (url.startsWith("file:///android_asset/")) return false
                    // 外链交给系统浏览器，前端无可降级时由本容器兜底
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)))
                    } catch (_: Exception) {
                    }
                    return true
                }
            }
            setBackgroundColor(Color.parseColor("#F7F5F0"))
        }
        setContentView(webView)

        val env = BridgeEnv(this, webView)
        val files = FileBridge(env)
        val edge = EdgeBridge(env)
        val scope = kotlinx.coroutines.CoroutineScope(
            kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO
        )
        bridge = WebAppBridge(env, files, edge, HttpBridge(env, scope), DataBridge(env, scope), AlbumBridge(env, scope))
        webView.addJavascriptInterface(bridge as WebAppBridge, "webapp")

        // 通知点击：执行前端注册的 clickJs
        NotificationBridge.extractClickJs(intent)?.let { js ->
            webView.evaluateJavascript("try{$js}catch(e){console.error(e)}", null)
        }

        // 原样加载迁移前前端入口（前端内部相对引用天然以 assets 为根，一行都不用改）
        webView.loadUrl("file:///android_asset/index.html")
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        // pickfile 回调由 PickLauncher 处理（用 env 引用 reconstruct 不便，改由静态 bridge 提供 env）
        bridge?.let { PickLauncher.handleResult(this, requestCode, resultCode, data, it.envForResult()) }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            // revert 注册的 JS 拦截表达式优先；否则交给前端双击退出逻辑，最后才 finish
            val js = bridge?.backExpr() ?: ""
            if (js.isNotEmpty()) {
                webView.evaluateJavascript("try{$js}catch(e){}", null)
                return true
            }
            if (webView.canGoBack()) {
                webView.goBack()
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
