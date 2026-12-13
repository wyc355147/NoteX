/*
 * @file EdgeBridge.kt
 * @description 系统栏 / 边到边兼容实现，等价替代 bridge.js 的 JAVA_BARS 与 lock.html 的 _lkEdge 脚本。
 *              回调 window.__yunjiInsets(top,bottom,edge) 与前端 CSS 变量 --sat/--sab 语义一致。
 * @version 2.0.0
 */
package com.baiyunstudio.notex.bridge

import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class EdgeBridge(private val env: BridgeEnv) {

    /** 记录最近一次状态，供配置变更（深色/旋转）时重放 */
    private var lastEnable = true
    private var lastDark = false
    private var lastBg = "#F7F5F0"
    private var lastGesture = true

    /**
     * 等价 yunjiEdgeToEdge(enable,dark,bg,gesture) 与 _lkEdge(dark,bg)。
     *
     * 边到边的正确做法（Android 11+ 与旧版本统一走 AndroidX 兼容层）：
     * 1. WindowCompat.setDecorFitsSystemWindows(false) —— 让内容真正延伸到系统栏下方，
     *    这是消除底部黑条的关键；仅设 translucent 标志只会让导航栏半透明，内容区仍被限制。
     * 2. 系统栏设为透明色。
     * 3. 用 WindowInsetsControllerCompat 控制图标明暗（isAppearanceLightStatusBars）。
     * 4. 把真实 insets 回调给前端，由前端决定是否留内边距（--sat/--sab）。
     */
    fun apply(enable: Boolean, dark: Boolean, bg: String, gesture: Boolean) {
        // 边到边常驻：不再响应"取消边到边"。原先输入框聚焦时前端会调
        // setEdgeToEdge(false)，原生把 decorFits 切回 true —— 这本身就是一次
        // 布局重排，紧接着系统又为键盘缩小窗口，两次重排时间不同步，
        // 于是出现"抖一下"；同时状态栏被填成不透明色，顶部失去沉浸。
        // 现在窗口恒为边到边，键盘避让完全交给系统 resize + Chromium 的
        // visualViewport，只保留一次连续变化。
        lastEnable = true
        lastDark = dark
        lastBg = bg
        lastGesture = gesture
        env.activity.runOnUiThread {
            try {
                val act = env.activity
                val w = act.window
                val color = parseColor(bg)

                // 内容始终延伸到系统栏下方
                WindowCompat.setDecorFitsSystemWindows(w, false)

                run {
                    // 系统栏透明，内容从屏幕边缘开始绘制
                    w.statusBarColor = Color.TRANSPARENT
                    w.navigationBarColor = Color.TRANSPARENT
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        // 关闭导航栏对比度遮罩，否则手势条区域会出现一条灰/黑渐变
                        w.isStatusBarContrastEnforced = false
                        w.isNavigationBarContrastEnforced = false
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        w.attributes = w.attributes.apply {
                            layoutInDisplayCutoutMode =
                                android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                        }
                    }
                    // 旧式 flags 兜底：部分 ROM 的 WebView 需要它们才真正延伸
                    @Suppress("DEPRECATION")
                    w.decorView.systemUiVisibility =
                        (View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
                }

                // 图标明暗放在 systemUiVisibility 之后设置，避免被清除
                val ctrl = WindowCompat.getInsetsController(w, w.decorView)
                ctrl.isAppearanceLightStatusBars = !dark
                ctrl.isAppearanceLightNavigationBars = !dark

                env.webView.overScrollMode = View.OVER_SCROLL_NEVER
                env.webView.setBackgroundColor(color)

                // 键盘显隐/高度变化时重推 insets，让前端 --sab 与键盘状态同步。
                // 返回原样 insets、不消费，保证 Chromium 仍能自行处理键盘避让
                // （手动给 WebView 加 IME padding 会逐帧改变视口尺寸，
                //  fixed 定位与视口单位的布局每帧 reflow，表现为可见跳动）。
                ViewCompat.setOnApplyWindowInsetsListener(w.decorView) { _, insets ->
                    w.decorView.post { pushInsets(true) }
                    insets
                }

                // 布局完成后取真实 insets（立即取值在边到边刚切换时可能为旧值）
                w.decorView.post { pushInsets(true) }
            } catch (_: Exception) {
            }
        }
    }

    /** 等价 _yjAnimate：状态栏/导航栏颜色 240ms 过渡，避免边到边切换时色块跳变 */
    private fun animateBars(from: Int, to: Int) {
        anim?.cancel()
        if (from == to) {
            applyBarColor(to)
            return
        }
        val argb = android.animation.ArgbEvaluator()
        val a = android.animation.ValueAnimator.ofFloat(0f, 1f)
        a.duration = 240
        a.interpolator = android.view.animation.DecelerateInterpolator()
        a.addUpdateListener { v ->
            val f = v.animatedValue as Float
            applyBarColor(argb.evaluate(f, from, to) as Int)
        }
        anim = a
        a.start()
    }

    private fun applyBarColor(c: Int) {
        try {
            env.activity.window.statusBarColor = c
            env.activity.window.navigationBarColor = c
        } catch (_: Exception) {
        }
    }

    /**
     * 等价 _yjPushInsets：把状态栏/导航栏真实像素高度回调给前端。
     *
     * 重要：不再按 gesture 过滤底部高度。前端 bridge.js 已用 _navMode 自行决定
     * 是否把 --sab 应用于布局（手势模式恒为 0px，三键模式才留白），
     * 原生二次过滤会导致三键导航时底部内容被系统栏遮挡。
     */
    private fun pushInsets(enable: Boolean) {
        try {
            val decor = env.activity.window.decorView
            val insets = ViewCompat.getRootWindowInsets(decor)
            var top = 0
            var bottom = 0
            var imeVisible = false
            var imeBottom = 0
            if (insets != null) {
                top = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
                imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
                // edge-to-edge 下 WebView 不会随键盘缩小（adjustResize 失效），
                // 把 IME 实际高度推给前端做自定义避让
                if (imeVisible) imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
                // 键盘可见时底部导航栏被键盘覆盖，--sab 必须是 0；
                // 否则 WebView 已被系统缩小，底部还会额外留一条空白
                if (!imeVisible) {
                    bottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
                    // 部分 ROM 手势模式下 navigationBars 为 0，用系统栏合并值兜底
                    if (bottom == 0) {
                        bottom = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
                    }
                }
            }
            // 兜底：部分 ROM 在 setDecorFitsSystemWindows(false) 后把 statusBars() 报成 0，
            // 但状态栏仍然可见，前端 --sat 就会是 0px 导致顶部内容被盖住。
            // 资源值在绝大多数设备上准确，取不到 insets 时用它保证至少不遮挡。
            if (top <= 0) top = dimen("status_bar_height")
            if (!imeVisible && bottom <= 0) bottom = dimen("navigation_bar_height")
            android.util.Log.i("NotexInsets", "push top=$top bottom=$bottom ime=$imeVisible enable=$enable")
            env.eval("window.__yunjiInsets&&window.__yunjiInsets($top,$bottom,${enable});")
            // edge-to-edge 下 WebView 不随键盘缩小（adjustResize 失效）。
            // 不能只给 WebView 设 padding：padding 不改变 Chromium 的视口尺寸，
            // 页面内容不会重排。正确做法是缩小 WebView 的可用高度——
            // 对 android.R.id.content（FrameLayout）设 paddingBottom，
            // WebView 作为 MATCH_PARENT 子视图被重新测量，视口变矮，
            // 页面自动滚动到聚焦输入框（等价标准 adjustResize 行为）。
            env.activity.runOnUiThread {
                try {
                    val content = env.activity.findViewById<android.view.View>(android.R.id.content)
                    if (content != null && content.paddingBottom != imeBottom) {
                        content.setPadding(0, 0, 0, imeBottom)
                    }
                } catch (_: Exception) {
                }
            }
            // 同时把键盘高度推给前端（滚动补偿等场景用，弹窗避让以 padding 为准）
            env.eval("window.__notexIme&&window.__notexIme($imeBottom);")
        } catch (_: Exception) {
        }
    }

    private fun dimen(name: String): Int {
        val id = env.activity.resources.getIdentifier(name, "dimen", "android")
        return if (id > 0) env.activity.resources.getDimensionPixelSize(id) else 0
    }

    /** webapp.color(hex) → 系统栏着色（锁定阶段只着色不改布局） */
    fun color(hex: String) {
        env.activity.runOnUiThread {
            try {
                val c = parseColor(hex)
                lastBg = hex
                env.activity.window.statusBarColor = c
                env.activity.window.navigationBarColor = c
                env.webView.setBackgroundColor(c)
            } catch (_: Exception) {
            }
        }
    }

    /** 配置变更（深色切换/旋转）后重放，保持系统栏与内容区一致 */
    fun replay() = apply(lastEnable, lastDark, lastBg, lastGesture)

    /**
     * 主动补推一次真实 insets。
     *
     * apply() 里的首次推送可能早于页面脚本注册 `window.__yunjiInsets`
     * （WebView 加载顺序：原生 create → loadUrl → 页面 JS 执行），
     * 推送被 `&&` 短路丢弃后 `--sat` 会恒为 0px，顶部内容贴到状态栏下方。
     * 页面 JS 注册完回调后，或在 onPageFinished 时调用本方法补推，保证布局留白正确。
     */
    fun requestInsets() {
        env.activity.runOnUiThread {
            try {
                pushInsets(lastEnable)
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

    private fun parseColor(hex: String): Int = try {
        Color.parseColor(hex)
    } catch (_: Exception) {
        Color.TRANSPARENT
    }

    private var anim: android.animation.ValueAnimator? = null
}
