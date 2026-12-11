/*
 * @file SystemWebViewEngine.kt
 * @description 系统 WebView 引擎：沿用迁移前容器行为（file:// 加载 assets、@JavascriptInterface 桥）。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.engine

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

@SuppressLint("SetJavaScriptEnabled")
class SystemWebViewEngine(
    private val activity: Activity,
    private val bridge: Any,
    private val onPageFinished: () -> Unit
) : WebEngine {

    val webView: WebView = WebView(activity).apply {
        layoutParams = android.view.ViewGroup.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
            android.view.ViewGroup.LayoutParams.MATCH_PARENT
        )
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = true
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = true
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
        }
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                if (url.startsWith("file:///android_asset/")) return false
                try {
                    activity.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)))
                } catch (_: Exception) {}
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                this@SystemWebViewEngine.onPageFinished()
            }
        }
        setBackgroundColor(Color.parseColor("#F7F5F0"))
    }.also { it.addJavascriptInterface(bridge, "webapp") }

    override val view: android.view.View get() = webView
    override val isSystem: Boolean get() = true

    override fun loadPage() {
        webView.loadUrl("file:///android_asset/index.html")
    }

    override fun evalJs(js: String) {
        webView.evaluateJavascript(js, null)
    }

    override fun canGoBack(): Boolean = webView.canGoBack()

    override fun goBack() {
        webView.goBack()
    }

    override fun stop() {
        try { webView.stopLoading() } catch (_: Exception) {}
    }

    override fun destroy() {
        try {
            webView.removeJavascriptInterface("webapp")
            webView.loadUrl("about:blank")
            webView.clearHistory()
            webView.destroy()
        } catch (_: Exception) {}
    }
}
