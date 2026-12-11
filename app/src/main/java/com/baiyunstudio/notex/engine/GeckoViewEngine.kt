/*
 * @file GeckoViewEngine.kt
 * @description 火狐内核引擎（GeckoView 160）：GeckoRuntime 单例 + GeckoSession + GeckoView，
 *              加载 resource://android/assets/index.html，桥走 BridgePromptDelegate 同步 prompt。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.engine

import android.app.Activity
import android.content.Context
import android.view.ViewGroup
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView

class GeckoViewEngine(
    private val activity: Activity,
    private val bridge: Any,
    private val onPageFinished: () -> Unit
) : WebEngine {

    companion object {
        @Volatile private var runtime: GeckoRuntime? = null

        /** 进程级 GeckoRuntime（首次创建会解压内核，耗时数秒） */
        fun getRuntime(context: Context): GeckoRuntime {
            runtime?.let { return it }
            synchronized(Companion::class.java) {
                runtime?.let { return it }
                val settings = GeckoRuntimeSettings.Builder()
                    // debug 包开远程调试（Gecko 的 about:config 与 devtools），release 关闭
                    .remoteDebuggingEnabled(
                        (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
                    )
                    .build()
                val rt = GeckoRuntime.create(context, settings)
                runtime = rt
                return rt
            }
        }
    }

    private val session: GeckoSession = GeckoSession()

    private val localView: GeckoView = GeckoView(activity).apply {
        layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
    }

    init {
        session.promptDelegate = BridgePromptDelegate(bridge)
        session.open(getRuntime(activity))
        localView.setSession(session)
    }

    override val view: android.view.View get() = localView
    override val isSystem: Boolean get() = false

    override fun loadPage() {
        session.loadUri("resource://android/assets/index.html")
        // 页面首帧后补推一次 insets（与系统引擎 onPageFinished 行为对齐；1.5s 兜底）
        localView.postDelayed({
            try { onPageFinished() } catch (_: Exception) {}
        }, 1500)
    }

    override fun evalJs(js: String) {
        try {
            session.loadUri("javascript:" + js)
        } catch (_: Exception) {}
    }

    /** 火狐内核为单页应用，无页面历史栈：返回 false 让返回键走前端逻辑 */
    override fun canGoBack(): Boolean = false

    override fun goBack() {
        session.goBack()
    }

    override fun stop() {
        try { session.stop() } catch (_: Exception) {}
    }

    override fun destroy() {
        try {
            session.close()
        } catch (_: Exception) {}
    }
}
