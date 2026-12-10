/*
 * @file MainActivity.kt
 * @description NoTeX 原生后端入口：托管 WebView，原样加载 assets/index.html，注入 webapp 兼容层。
 *              前端所有 UI/数据逻辑保持迁移前原样，本 Activity 只做容器与系统能力桥接。
 * @version 1.1.0
 */
package com.baiyunstudio.notex

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import com.baiyunstudio.notex.bridge.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel

@SuppressLint("SetJavaScriptEnabled")
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private var bridge: WebAppBridge? = null
    private var edgeBridge: EdgeBridge? = null
    private var downloadBridge: DownloadBridge? = null
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** 最近一次前端同步的暗色状态，供系统主题切换时重放系统栏 */
    private var lastDark = false
    private var lastBg = "#F7F5F0"
    private var lastGesture = true

    /** 最近一次系统深色状态：Activity 声明了 configChanges="uiMode" 不会重建，
     *  需要自己比较前后值，系统深浅色切换时主动通知前端重新校验主题 */
    private var lastSystemNight = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        lastSystemNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        // debug 包开启 WebView 远程调试，便于真机用 chrome://inspect 核对
        // prefers-color-scheme / webapp.night() / ThemeBoot 的实际状态。
        // 用 FLAG_DEBUGGABLE 判断而非 BuildConfig：AGP 8 默认不生成 BuildConfig。
        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        applyEdgeToEdgeWindow()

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
                textZoom = 100                    // 前端用 CSS 与 fontScale 自管字号，避免双重重缩放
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

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    // 页面切换（index → lock → privacy）后前端会重新下发系统栏状态；
                    // 这里不主动干预配色，只补推一次真实 insets：
                    // 原生首次 apply 早于页面脚本注册 window.__yunjiInsets 时推送会被丢弃，
                    // 导致 --sat 恒为 0px、顶部内容贴到状态栏下方。
                    edgeBridge?.requestInsets()
                }

                /** 未捕获的前端脚本错误只记录，不弹系统对话框影响体验 */
                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: android.webkit.WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                }

                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? = null
            }
            setBackgroundColor(Color.parseColor("#F7F5F0"))
        }
        setContentView(webView)

        val env = BridgeEnv(this, webView)
        val files = FileBridge(env)
        val edge = EdgeBridge(env)
        edgeBridge = edge
        val download = DownloadBridge(env)
        downloadBridge = download
        bridge = WebAppBridge(
            env, files, edge,
            HttpBridge(env, ioScope), DataBridge(env, ioScope), AlbumBridge(env, ioScope),
            download, KeystoreBridge(env)
        )
        webView.addJavascriptInterface(bridge as WebAppBridge, "webapp")

        // 通知点击：执行前端注册的 clickJs（延后到页面就绪后，避免 evaluateJavascript 落空）
        val clickJs = NotificationBridge.extractClickJs(intent)

        // 原样加载迁移前前端入口（前端内部相对引用天然以 assets 为根，一行都不用改）
        webView.loadUrl("file:///android_asset/index.html")

        // Android 13+ 通知权限：不申请则系统静默丢弃所有通知（备份完成提示/系统邮件全部失效）
        PickLauncher.requestNotificationPermission(this)
        if (!clickJs.isNullOrEmpty()) {
            webView.postDelayed({
                webView.evaluateJavascript("try{$clickJs}catch(e){}", null)
            }, 600)
        }
    }

    /**
     * 窗口级边到边基线：内容延伸到系统栏下方（消除底部黑条的前提）。
     * 前端首次 runJava 前若已处于边到边状态，避免出现"黑条闪一下"。
     */
    private fun applyEdgeToEdgeWindow() {
        // 统一采用非边到边布局：内容始终留在状态栏/导航栏之间。
        // 此前为了追求沉浸式，把内容延伸到系统栏下，再用 --sat/--sab 给 WebView
        // 打补丁；输入法弹出时又要临时取消边到边，两条链路互相干扰，出现顶部
        // 被状态栏压住、底部露黑条。改用原生 adjustResize 后，IME 避让由系统
        // 直接完成（AndroidManifest 已声明 windowSoftInputMode="adjustResize"），
        // 不再需要任何 WebView 侧的系统栏补偿。
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, true)
        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        val bg = Color.parseColor(if (dark) "#0F110F" else "#F7F5F0")
        window.statusBarColor = bg
        window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        val ctrl = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
        ctrl.isAppearanceLightStatusBars = !dark
        ctrl.isAppearanceLightNavigationBars = !dark
    }

    /**
     * 配置变更（深色模式/旋转）：Activity 不重建。
     * 系统深浅色切换时，WebView 的 prefers-color-scheme 不保证实时更新，
     * 因此主动调用前端的 ThemeBoot.recheck()，让 auto 偏好立即跟随到新值；
     * 显式选择 dark/light 的用户由 recheck 内部判定为"不必变化"，不会被打扰。
     */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val night = (newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        if (night != lastSystemNight) {
            lastSystemNight = night
            webView.evaluateJavascript(
                "(function(){try{window.ThemeBoot&&ThemeBoot.recheck&&ThemeBoot.recheck();}catch(e){}})()",
                null
            )
        }
        /* 系统栏的取色交给前端：auto 偏好下 recheck 之后前端会调用
           native.barsTransparent 回写 lastDark/lastBg；显式选择时不应跟随系统，
           所以这里只用前端最近一次上报的状态重放，不按系统值改写。 */
        bridge?.replayBars(lastDark, lastBg, lastGesture)
        edgeBridge?.replay()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        bridge?.let { PickLauncher.handleResult(this, requestCode, resultCode, data, it.envForResult()) }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        bridge?.let {
            PickLauncher.handlePermissionResult(this, requestCode, permissions, grantResults, it.envForResult())
        }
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
        ioScope.cancel()
        edgeBridge?.release()
        edgeBridge = null
        downloadBridge?.release()
        downloadBridge = null
        try {
            bridge?.envForResult()?.markDestroyed()
            webView.stopLoading()
            webView.removeJavascriptInterface("webapp")
            webView.loadUrl("about:blank")
            webView.clearHistory()
            webView.destroy()
        } catch (_: Exception) {
        }
        bridge = null
        super.onDestroy()
    }
}
