/*
 * @file WebAppBridge.kt
 * @description window.webapp 兼容层主入口：以 @JavascriptInterface 暴露前端所需的全部方法，
 *              零改前端代码。runJava 按脚本特征分派到等价 Kotlin 实现（不动态执行 BeanShell）。
 *              所有方法均为同步返回或主线程回调，形态严格对齐 docs/webapp接口契约.md。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.content.FileProvider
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
    private val ctx: Context get() = env.activity

    /** 供 MainActivity.onActivityResult 复用同一个 env 回调 */
    fun envForResult(): BridgeEnv = env

    /** 供 MainActivity.onKeyDown 取前端 revert 注册的返回键拦截表达式 */
    fun backExpr(): String = env.backJsExpr

    /** 供 MainActivity.onConfigurationChanged 重放系统栏状态 */
    fun replayBars(dark: Boolean, bg: String, gesture: Boolean) =
        edge.apply(true, dark, bg, gesture)

    // ---------- 目录与文件 IO ----------
    //
    // 契约要点：前端 backupIO 的 extWrite/extAppend/extDelete 只捕获异常、不检查返回值，
    // 因此写失败必须抛成 JS 异常（JavaBridge 会把 Kotlin 异常转成 JS throw），
    // 否则磁盘满/权限不足会被当成"备份成功"，直到恢复时才暴露文件已损坏。

    @JavascriptInterface fun getdira(): String = files.getdira()
    @JavascriptInterface fun getdirb(): String = files.getdirb()
    @JavascriptInterface fun getdirc(): String = files.getdirc()
    @JavascriptInterface fun gainfile(path: String): String = files.readBase64(path) ?: ""
    @JavascriptInterface fun getfile(path: String): String = files.readBase64(path) ?: ""
    @JavascriptInterface fun savefile(path: String, b64: String?): Boolean = files.savefile(path, b64)
    @JavascriptInterface fun addfile(path: String, b64: String): Boolean = files.addfile(path, b64)
    @JavascriptInterface fun awayfile(path: String) = files.awayfile(path)

    /** 路径不存在时返回 null（前端据此区分空目录与错误），@JavascriptInterface 允许返回 null */
    @JavascriptInterface fun listfile(path: String): String? = files.listfile(path)

    @JavascriptInterface fun stayfile(path: String): Boolean = files.stayfile(path)
    @JavascriptInterface fun gainsize(path: String): Long = files.gainsize(path)
    @JavascriptInterface fun readfileChunk(path: String, offset: Int, length: Int, cbName: String) =
        files.readfileChunk(path, offset, length, cbName)

    // ---------- 系统栏与主题 ----------

    @JavascriptInterface fun color(hex: String) = edge.color(hex)

    /** true=浅色 / false=深色（imageViewer.js 语义） */
    @JavascriptInterface fun night(): Boolean {
        val mask = ctx.resources.configuration.uiMode and 0x30 // UI_MODE_NIGHT_MASK
        return mask != 0x20                                    // UI_MODE_NIGHT_YES
    }

    @JavascriptInterface fun renew(arg: Boolean) = edge.noop(arg)
    @JavascriptInterface fun circle(arg: Boolean) = edge.noop(arg)

    // ---------- 交互 ----------

    @JavascriptInterface fun toast(msg: String) {
        env.activity.runOnUiThread {
            try {
                Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
            }
        }
    }

    @JavascriptInterface fun share(text: String): Boolean = try {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(Intent.createChooser(intent, "分享").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: Exception) {
        false
    }

    /**
     * 分享文件：先把文件复制到 FileProvider 可暴露的目录（应用外部 files 下的 share/），
     * 再以 content:// 交给系统，避免直接暴露任意路径导致 FileProvider 拒绝。
     */
    @JavascriptInterface fun givefile(path: String) {
        env.activity.runOnUiThread {
            try {
                val src = File(path)
                if (!src.exists() || !src.isFile) return@runOnUiThread
                val outDir = File(ctx.getExternalFilesDir(null), "share").apply { mkdirs() }
                val out = File(outDir, src.name)
                src.copyTo(out, overwrite = true)
                val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", out)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = guessMime(out.name)
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(Intent.createChooser(intent, "分享文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) {
            }
        }
    }

    @JavascriptInterface fun browse(url: String) {
        try {
            val u = Uri.parse(url)
            val scheme = u.scheme?.lowercase() ?: return
            // 只放行 http(s)/mailto，避免 file:// 或 intent:// 被前端任意构造
            if (scheme != "http" && scheme != "https" && scheme != "mailto") return
            ctx.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    /** 返回键拦截表达式：前端 revert 注册，MainActivity.onKeyDown 时执行 */
    @JavascriptInterface fun revert(jsExpr: String) {
        env.backJsExpr = jsExpr
    }

    @JavascriptInterface fun secede() {
        env.activity.runOnUiThread { env.activity.finish() }
    }

    // ---------- 通知 ----------

    @JavascriptInterface fun notify(id: Int, title: String, text: String, clickJs: String): Boolean =
        NotificationBridge.notify(ctx, id, title, text, clickJs)

    @JavascriptInterface fun remove(id: Int) = NotificationBridge.remove(ctx, id)

    // ---------- 权限 ----------

    /**
     * 存储权限状态：Android 10+ 走分区存储，备份目录写入不需要运行时权限，
     * 故仅在 Android 9 及以下检查真实授权状态，其余一律视为已授权。
     */
    @JavascriptInterface fun bestow(): Boolean {
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.P) return true
        return ctx.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
                PackageManager.PERMISSION_GRANTED
    }

    @JavascriptInterface fun behold(cbName: String) {
        env.permCallbackName = cbName
    }

    /** 申请存储权限并回调 window[cb](0/1/2)：0=允许 1=拒绝 2=拒绝且不再询问 -1=不支持 */
    @JavascriptInterface fun rights() {
        val cb = env.permCallbackName
        if (cb.isEmpty()) return
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.P) {
            env.callback(cb, "0")
            return
        }
        env.activity.runOnUiThread {
            try {
                val act = env.activity
                if (act.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
                    PackageManager.PERMISSION_GRANTED
                ) {
                    env.callback(cb, "0")
                } else {
                    PickLauncher.requestPermission(act, cb, env)
                }
            } catch (_: Exception) {
                env.callback(cb, "-1")
            }
        }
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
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
            PickLauncher.pick(env.activity, intent, cbName, env, defaultDir)
        }
    }

    /**
     * webapp.runJava(source) 兼容分派：识别脚本特征，转调等价 Kotlin；未知脚本静默忽略。
     * 注意：前端首次会下发"方法驻留定义"脚本（JAVA_BARS / JAVA_FILE_IO / _updJavaSource /
     * _dmJavaSource / albumPicker 脚本 / _lkEdge 定义），它们只包含方法体，
     * 不能当作调用执行，因此这里必须排除"定义体"而只匹配"调用行"。
     */
    @JavascriptInterface fun runJava(source: String) {
        if (source.isEmpty()) return
        try {
            when {
                // ---- 边到边：yunjiEdgeToEdge(enable,dark,"bg",gesture) ----
                CALL_EDGE.containsMatchIn(source) -> {
                    val m = CALL_EDGE.find(source) ?: return
                    val enable = m.groupValues[1].toBoolean()
                    val dark = m.groupValues[2].toBoolean()
                    val bg = unescape(m.groupValues[3])
                    val gesture = m.groupValues[4].toBoolean()
                    edge.apply(enable, dark, bg, gesture)
                }
                // ---- 锁屏页：_lkEdge(dark,"bg")，首参是"是否深色" ----
                CALL_LK_EDGE.containsMatchIn(source) -> {
                    val m = CALL_LK_EDGE.find(source) ?: return
                    edge.apply(true, m.groupValues[1].toBoolean(), unescape(m.groupValues[2]), true)
                }
                // ---- 分块读：yunjiReadFileChunk("path",offset,length,"cb") ----
                CALL_CHUNK.containsMatchIn(source) -> {
                    val m = CALL_CHUNK.find(source) ?: return
                    files.readfileChunk(
                        unescape(m.groupValues[1]),
                        m.groupValues[2].toIntOrNull() ?: 0,
                        m.groupValues[3].toIntOrNull() ?: 0,
                        m.groupValues[4]
                    )
                }
                // ---- 更新检查：yunjiHttpGet("url","cb") ----
                CALL_HTTP.containsMatchIn(source) -> {
                    val m = CALL_HTTP.find(source) ?: return
                    http.httpGet(unescape(m.groupValues[1]), m.groupValues[2])
                }
                // ---- 存储探测：dmScanSize("cb") ----
                CALL_DM.containsMatchIn(source) -> {
                    val m = CALL_DM.find(source) ?: return
                    data.scanSize(m.groupValues[1])
                }
                // ---- 相册扫描：脚本内含 BUCKET_DISPLAY_NAME 与 final String cbn="..." ----
                source.contains("BUCKET_DISPLAY_NAME") && source.contains("cbn") -> {
                    val m = Regex("""cbn\s*=\s*\\?"([^"\\]*)""").find(source) ?: return
                    val lim = Regex("""count\s*<\s*(\d+)""").find(source)
                    album.scan(m.groupValues[1], lim?.groupValues?.get(1)?.toIntOrNull() ?: 3000)
                }
                // ---- 打开外链：Intent ACTION_VIEW + Uri.parse("url") ----
                source.contains("ACTION_VIEW") && source.contains("Uri.parse") -> {
                    val m = Regex("""Uri\.parse\(\s*"([^"]*)"\s*\)""").find(source) ?: return
                    browse(unescape(m.groupValues[1]))
                }
                // 其余为"驻留方法定义"脚本，忽略即可
            }
        } catch (_: Exception) {
        }
    }

    private fun guessMime(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "md", "markdown" -> "text/markdown"
        "txt" -> "text/plain"
        "json" -> "application/json"
        "html", "htm" -> "text/html"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "pdf" -> "application/pdf"
        "zip" -> "application/zip"
        else -> "*/*"
    }

    /** 还原前端转义过的字符串（\\ → \，\" → "） */
    private fun unescape(s: String): String = s.replace("\\\"", "\"").replace("\\\\", "\\")

    private companion object {
        /** 只匹配调用行，不匹配 void yunjiEdgeToEdge( 这类定义体 */
        val CALL_EDGE = Regex(
            """(?<!void\s)yunjiEdgeToEdge\(\s*(true|false)\s*,\s*(true|false)\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*(true|false)\s*\)"""
        )
        val CALL_LK_EDGE = Regex(
            """(?<!void\s)_lkEdge\(\s*(true|false)\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)"""
        )
        val CALL_CHUNK = Regex(
            """(?<!void\s)yunjiReadFileChunk\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*"([^"]*)"\s*\)"""
        )
        val CALL_HTTP = Regex(
            """(?<!void\s)yunjiHttpGet\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"([^"]*)"\s*\)"""
        )
        val CALL_DM = Regex("""(?<!void\s)dmScanSize\(\s*"([^"]*)"\s*\)""")
    }
}
