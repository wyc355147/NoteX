/*
 * @file WebAppBridge.kt
 * @description window.webapp 兼容层主入口：以 @JavascriptInterface 暴露前端所需的全部 32 个方法，
 *              零改前端代码。runJava 按脚本特征分派到等价 Kotlin 实现（不动态执行 BeanShell）。
 *              所有方法均为同步返回或主线程回调，形态严格对齐 dev_work/research/webapp-api-contract.md。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.File

@SuppressLint("UnsafeOptInUsageError")
class WebAppBridge(
    private val env: BridgeEnv,
    private val files: FileBridge,
    private val edge: EdgeBridge,
    private val http: HttpBridge,
    private val data: DataBridge,
    private val album: AlbumBridge
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val ctx: Context get() = env.activity

    /** 供 MainActivity.onActivityResult 复用同一个 env 回调 */
    fun envForResult(): BridgeEnv = env

    /** 供 MainActivity.onKeyDown 取前端 revert 注册的返回键拦截表达式 */
    fun backExpr(): String = env.backJsExpr

    // ---------- 目录与文件 IO ----------

    @JavascriptInterface fun getdira(): String = files.getdira()
    @JavascriptInterface fun getdirb(): String = files.getdirb()
    @JavascriptInterface fun getdirc(): String = files.getdirc()
    @JavascriptInterface fun gainfile(path: String): String = files.readBase64(path) ?: ""
    @JavascriptInterface fun getfile(path: String): String = files.readBase64(path) ?: ""
    @JavascriptInterface fun savefile(path: String, b64: String?): Boolean = files.savefile(path, b64)
    @JavascriptInterface fun addfile(path: String, b64: String): Boolean = files.addfile(path, b64)
    @JavascriptInterface fun awayfile(path: String) = files.awayfile(path)
    @JavascriptInterface fun listfile(path: String): String = files.listfile(path)
    @JavascriptInterface fun stayfile(path: String): Boolean = files.stayfile(path)
    @JavascriptInterface fun gainsize(path: String): Long = files.gainsize(path)
    @JavascriptInterface fun readfileChunk(path: String, offset: Int, length: Int, cbName: String) =
        files.readfileChunk(path, offset, length, cbName)

    // ---------- 系统栏与主题 ----------

    @JavascriptInterface fun color(hex: String) = edge.color(hex)
    @JavascriptInterface fun night(): Boolean {
        // true=浅色 / false=深色（imageViewer.js 语义）
        val cfg = android.content.res.Configuration()
        ctx.resources.updateConfiguration(cfg, ctx.resources.displayMetrics)
        val mode = ctx.resources.configuration.uiMode and 0x30 // UI_NIGHT_MASK
        return mode != 0x20 // UI_NIGHT_YES
    }
    @JavascriptInterface fun renew(arg: Boolean) = edge.noop(arg)
    @JavascriptInterface fun circle(arg: Boolean) = edge.noop(arg)

    // ---------- 交互 ----------

    @JavascriptInterface fun toast(msg: String) {
        env.activity.runOnUiThread { Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show() }
    }

    @JavascriptInterface fun share(text: String): Boolean {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            ctx.startActivity(Intent.createChooser(intent, "分享").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface fun givefile(path: String) {
        val f = File(path)
        if (!f.exists()) return
        try {
            val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", f)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "*/*"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(Intent.createChooser(intent, "分享文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface fun browse(url: String) {
        try {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    /** 返回键拦截表达式：前端 revert 注册，MainActivity.onBackPressed 时执行 */
    @JavascriptInterface fun revert(jsExpr: String) {
        env.backJsExpr = jsExpr
    }

    @JavascriptInterface fun secede() {
        env.activity.runOnUiThread { env.activity.finish() }
    }

    // ---------- 通知 ----------

    @JavascriptInterface fun notify(id: Int, title: String, text: String, clickJs: String): Boolean {
        return NotificationBridge.notify(ctx, id, title, text, clickJs)
    }

    @JavascriptInterface fun remove(id: Int) = NotificationBridge.remove(ctx, id)

    // ---------- 权限 ----------

    @JavascriptInterface fun bestow(): Boolean {
        // 外部存储权限：targetSdk35 下 SAF/MediaStore 无需 READ_EXTERNAL_STORAGE，直接放行
        return true
    }

    @JavascriptInterface fun behold(cbName: String) {
        env.permCallbackName = cbName
    }

    @JavascriptInterface fun rights() {
        val cb = env.permCallbackName
        if (cb.isEmpty()) return
        // Android 10+ 分区存储无需申请；直接回调"允许"(0)
        env.callback(cb, "0")
    }

    @JavascriptInterface fun details() {
        try {
            ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${ctx.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            })
        } catch (_: Exception) {
        }
    }

    // ---------- 应用信息 ----------

    @JavascriptInterface fun getpage(): String = try {
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: ""
    } catch (_: Exception) {
        ""
    }

    @JavascriptInterface fun getcode(): String = try {
        val info = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            info.longVersionCode.toString()
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toString()
        }
    } catch (_: Exception) {
        ""
    }

    /** 系统选择器选文件 → 回调 window[cb](selectedPath) */
    @JavascriptInterface fun pickfile(defaultDir: String, cbName: String) {
        env.activity.runOnUiThread {
            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                type = "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            PickLauncher.pick(env.activity, intent, cbName, env)
        }
    }

    /**
     * webapp.runJava(source) 兼容分派：识别 8 类脚本特征，转调等价 Kotlin；未知脚本静默忽略。
     * 前端传来的形如 'yunjiEdgeToEdge(true,false,"#F7F5F0",true);' 或
     * 'yunjiHttpGet("url","cb");' / 'dmScanSize("cb");' / 'yunjiReadFileChunk("p",0,1,"cb");'
     */
    @JavascriptInterface fun runJava(source: String) {
        when {
            source.contains("yunjiEdgeToEdge") -> {
                // 形如 yunjiEdgeToEdge(true,false,"#F7F5F0",true)
                val m = Regex("""yunjiEdgeToEdge\(\s*(true|false)\s*,\s*(true|false)\s*,\s*"([^"]*)"\s*,\s*(true|false)\s*\)""").find(source)
                if (m != null) {
                    edge.apply(m.groupValues[1].toBoolean(), m.groupValues[2].toBoolean(),
                        m.groupValues[3], m.groupValues[4].toBoolean())
                }
            }
            source.contains("_lkEdge(") && !source.contains("void _lkEdge") -> {
                // lock.html: _lkEdge(dark, bg) —— 首个参数是"是否深色"，与 yunjiEdgeToEdge 语义相反
                val m = Regex("""_lkEdge\(\s*(true|false)\s*,\s*"([^"]*)"\s*\)""").find(source)
                if (m != null) {
                    val dark = m.groupValues[1].toBoolean()
                    edge.apply(true, dark, m.groupValues[2], true)
                }
            }
            source.contains("yunjiReadFileChunk(") && !source.contains("void yunjiReadFileChunk") -> {
                val m = Regex("""yunjiReadFileChunk\(\s*"([^"]*)"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"([^"]*)"\s*\)""").find(source)
                if (m != null) {
                    files.readfileChunk(unescape(m.groupValues[1]), m.groupValues[2].toInt(),
                        m.groupValues[3].toInt(), m.groupValues[4])
                }
            }
            source.contains("yunjiHttpGet(") && !source.contains("void yunjiHttpGet") -> {
                val m = Regex("""yunjiHttpGet\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)""").find(source)
                if (m != null) http.httpGet(unescape(m.groupValues[1]), m.groupValues[2])
            }
            source.contains("dmScanSize(") && !source.contains("void dmScanSize") -> {
                val m = Regex("""dmScanSize\(\s*"([^"]*)"\s*\)""").find(source)
                if (m != null) data.scanSize(m.groupValues[1])
            }
            source.contains("BUCKET_DISPLAY_NAME") -> {
                // albumPicker.js 脚本内 final String cbn = "gN_xxxxxx";
                val m = Regex("""cbn\s*=\s*"([^"]*)"""").find(source)
                val lim = Regex("""count\s*<\s*(\d+)""").find(source)
                if (m != null) album.scan(m.groupValues[1], lim?.groupValues?.get(1)?.toInt() ?: 3000)
            }
            source.contains("ACTION_VIEW") && source.contains("Uri.parse") -> {
                // 协议/更新打开外链：从脚本中解析 URL 并交给系统
                val m = Regex("""Uri\.parse\(\s*"([^"]*)"\s*\)""").find(source)
                if (m != null) browse(unescape(m.groupValues[1]))
            }
            // JAVA_BARS / JAVA_FILE_IO / _updJavaSource / _dmJavaSource 为"驻留方法定义"脚本，无需动态编译，忽略即可
        }
    }

    private fun unescape(s: String): String = s.replace("\\\"", "\"").replace("\\\\", "\\")
}
