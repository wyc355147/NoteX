/*
 * @file EdgeBridge.kt
 * @description 系统栏 / 边到边兼容实现，等价替代 bridge.js 的 JAVA_BARS 与 lock.html 的 _lkEdge 脚本。
 *              回调 window.__yunjiInsets(top,bottom,edge) 与前端 CSS 变量 --sat/--sab 语义一致。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.WindowManager

class EdgeBridge(private val env: BridgeEnv) {

    /**
     * 等价 yunjiEdgeToEdge(enable,dark,bg,gesture) 与 _lkEdge(dark,bg)。
     * 全在 Activity 主线程执行。
     */
    fun apply(enable: Boolean, dark: Boolean, bg: String, gesture: Boolean) {
        env.activity.runOnUiThread {
            try {
                val w = env.activity.window
                val decor = w.decorView
                var vis = decor.systemUiVisibility
                vis = vis and View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN.inv()
                vis = vis and View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION.inv()
                vis = vis and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
                vis = vis and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
                if (enable) {
                    env.webView.fitsSystemWindows = false
                    vis = vis or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                } else {
                    env.webView.fitsSystemWindows = true
                }
                if (!dark && Build.VERSION.SDK_INT >= 23) {
                    vis = vis or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                }
                if (!dark && Build.VERSION.SDK_INT >= 26) {
                    vis = vis or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                }
                decor.systemUiVisibility = vis
                val color = try {
                    Color.parseColor(bg)
                } catch (_: Exception) {
                    Color.TRANSPARENT
                }
                val target = if (enable) Color.TRANSPARENT else color
                // 等价 _yjAnimate：240ms DecelerateInterpolator 状态栏/导航栏色值过渡
                animateBars(w.statusBarColor, target)
                env.webView.overScrollMode = View.OVER_SCROLL_NEVER
                pushInsets(enable, gesture)
            } catch (_: Exception) {
            }
        }
    }

    /** 等价 _yjAnimate：状态栏/导航栏颜色 240ms 过渡，避免边到边切换时色块跳变 */
    private fun animateBars(from: Int, to: Int) {
        anim?.cancel()
        if (from == to) {
            env.activity.window.statusBarColor = to
            env.activity.window.navigationBarColor = to
            return
        }
        val argb = android.animation.ArgbEvaluator()
        val a = android.animation.ValueAnimator.ofFloat(0f, 1f)
        a.duration = 240
        a.interpolator = android.view.animation.DecelerateInterpolator()
        a.addUpdateListener { v ->
            val f = v.animatedValue as Float
            val c = argb.evaluate(f, from, to) as Int
            try {
                env.activity.window.statusBarColor = c
                env.activity.window.navigationBarColor = c
            } catch (_: Exception) {
            }
        }
        anim = a
        a.start()
    }

    /** 等价 _yjPushInsets：把状态栏/导航栏像素高度回调给前端 */
    private fun pushInsets(enable: Boolean, gesture: Boolean) {
        try {
            val c = env.activity
            var top = 0
            var nav = 0
            val tid = c.resources.getIdentifier("status_bar_height", "dimen", "android")
            if (tid > 0) top = c.resources.getDimensionPixelSize(tid)
            val nid = c.resources.getIdentifier("navigation_bar_height", "dimen", "android")
            if (nid > 0) nav = c.resources.getDimensionPixelSize(nid)
            val bot = if (enable && !gesture) nav else 0
            env.eval("window.__yunjiInsets&&window.__yunjiInsets($top,$bot,${enable});")
        } catch (_: Exception) {
        }
    }

    /** webapp.color(hex) → 系统栏着色（锁定阶段只着色不改布局） */
    fun color(hex: String) {
        env.activity.runOnUiThread {
            try {
                val c = Color.parseColor(hex)
                env.activity.window.statusBarColor = c
                env.activity.window.navigationBarColor = c
            } catch (_: Exception) {
            }
        }
    }

    /** 全屏（webapp.json 脚本 webapp.renew(false) 平台的占位，空实现避免 TypeError） */
    fun noop(@Suppress("UNUSED_PARAMETER") arg: Boolean) = Unit

    /**
     * 页面销毁前的收尾：取消进行中的色值动画，避免 ValueAnimator 持有已销毁 Window。
     */
    fun release() {
        try {
            anim?.cancel()
            anim = null
        } catch (_: Exception) {
        }
    }

    private var anim: android.animation.ValueAnimator? = null
}
