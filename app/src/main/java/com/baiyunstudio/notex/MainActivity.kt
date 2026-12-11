/*
 * @file MainActivity.kt
 * @description NoTeX 原生后端入口：托管渲染引擎（系统 WebView / 火狐 GeckoView 二选一），
 *              加载 assets/index.html，注入 webapp 兼容层。前端 UI/数据逻辑保持原样，本 Activity 只做容器与桥接。
 * @version 1.2.0
 */
package com.baiyunstudio.notex

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import com.baiyunstudio.notex.bridge.*
import com.baiyunstudio.notex.engine.EngineManager
import com.baiyunstudio.notex.engine.EngineType
import com.baiyunstudio.notex.engine.GeckoViewEngine
import com.baiyunstudio.notex.engine.SystemWebViewEngine
import com.baiyunstudio.notex.engine.WebEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel

@SuppressLint("SetJavaScriptEnabled")
class MainActivity : ComponentActivity() {

    private lateinit var engine: WebEngine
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
        // debug 包开启系统 WebView 远程调试；火狐内核由 GeckoRuntimeSettings 控制
        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            try { android.webkit.WebView.setWebContentsDebuggingEnabled(true) } catch (_: Exception) {}
        }
        applyEdgeToEdgeWindow()

        // 先建桥环境（jsRunner 引用 engine，引擎创建后生效）
        lateinit var env: BridgeEnv
        env = BridgeEnv(this, null) { js ->
            if (this::engine.isInitialized) engine.evalJs(js)
        }
        val files = FileBridge(env)
        val edge = EdgeBridge(env)
        edgeBridge = edge
        val download = DownloadBridge(env)
        downloadBridge = download
        val appBridge = WebAppBridge(
            env, files, edge,
            HttpBridge(env, ioScope), DataBridge(env, ioScope), AlbumBridge(env, ioScope),
            download, KeystoreBridge(env)
        )
        bridge = appBridge

        // 按用户选择创建引擎（切换内核需重启应用）
        val type = EngineManager.read(this)
        engine = when (type) {
            EngineType.GECKO -> GeckoViewEngine(this, appBridge, ::onEnginePageReady)
            EngineType.SYSTEM -> SystemWebViewEngine(this, appBridge, ::onEnginePageReady)
                .also { env.attachWebView(it.webView) }
        }
        setContentView(engine.view)

        // 通知点击：执行前端注册的 clickJs（延后到页面就绪后，避免 eval 落空）
        val clickJs = NotificationBridge.extractClickJs(intent)

        // 加载迁移前前端入口（前端内部相对引用以 assets 为根；火狐内核走 resource://android）
        engine.loadPage()

        if (!clickJs.isNullOrEmpty()) {
            engine.view.postDelayed({
                engine.evalJs("try{$clickJs}catch(e){}")
            }, 600)
        }
    }

    /** 页面完成首帧（两个引擎都会回调）：补推一次真实 insets */
    private fun onEnginePageReady() {
        edgeBridge?.requestInsets()
    }

    /**
     * 窗口级边到边基线：内容延伸到系统栏下方（消除底部黑条的前提）。
     * 前端首次 runJava 前若已处于边到边状态，避免出现"黑条闪一下"。
     */
    private fun applyEdgeToEdgeWindow() {
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        val ctrl = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
        ctrl.isAppearanceLightStatusBars = true
        ctrl.isAppearanceLightNavigationBars = true
    }

    /**
     * 配置变更（深色模式/旋转）：Activity 不重建。
     * 系统深浅色切换时，主动调用前端 ThemeBoot.recheck()，让 auto 偏好立即跟随到新值；
     * 显式选择 dark/light 的用户由 recheck 内部判定为"不必变化"。
     */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val night = (newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        if (night != lastSystemNight) {
            lastSystemNight = night
            engine.evalJs(
                "(function(){try{window.ThemeBoot&&ThemeBoot.recheck&&ThemeBoot.recheck();}catch(e){}})()"
            )
        }
        /* 系统栏取色交给前端：auto 偏好下 recheck 之后前端会回写 lastDark/lastBg；
           显式选择时用前端最近一次上报的状态重放，不按系统值改写。 */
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
        // 相册媒体权限的结果要驱动 AlbumBridge 续扫，不能只走 PickLauncher 的通用前端回调
        if (requestCode == PickLauncher.REQUEST_MEDIA) {
            val granted = grantResults.isNotEmpty() &&
                grantResults.all { it == android.content.pm.PackageManager.PERMISSION_GRANTED }
            bridge?.onMediaPermissionResult(granted)
            return
        }
        bridge?.let {
            PickLauncher.handlePermissionResult(this, requestCode, permissions, grantResults, it.envForResult())
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            // revert 注册的 JS 拦截表达式优先；否则交给前端双击退出逻辑，最后才 finish
            val js = bridge?.backExpr() ?: ""
            if (js.isNotEmpty()) {
                engine.evalJs("try{$js}catch(e){}")
                return true
            }
            if (engine.canGoBack()) {
                engine.goBack()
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
            engine.stop()
            engine.destroy()
        } catch (_: Exception) {
        }
        bridge = null
        super.onDestroy()
    }
}
