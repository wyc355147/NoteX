/*
 * @file UpdateDownloader.kt
 * @description 应用内更新包下载器：断点续传、暂停/继续/取消、进度查询、下载源测速。
 *              与系统 DownloadManager 不同，这里自带 .part 文件与 Range 续传，
 *              因此可以真正"暂停后继续"，而不必从头下载 40 MB 的安装包。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

object UpdateDownloader {

    const val STATUS_IDLE = 0        // 未开始
    const val STATUS_DOWNLOADING = 1 // 下载中
    const val STATUS_PAUSED = 2      // 已暂停（.part 保留，可续传）
    const val STATUS_DONE = 3        // 下载完成
    const val STATUS_ERROR = 4       // 失败
    const val STATUS_CANCELLED = 5   // 已取消（文件已删除）

    private const val APK_NAME = "notex-update.apk"
    private const val USER_AGENT = "NoteX-Update/1.0"

    @Volatile private var status = STATUS_IDLE
    @Volatile private var done = 0L
    @Volatile private var total = 0L
    @Volatile private var cancelFlag = false

    private var worker: Thread? = null
    private var env: BridgeEnv? = null
    private var cbName = ""

    @Synchronized
    fun start(env: BridgeEnv, url: String, fileName: String, cbName: String): Long {
        if (url.isBlank()) return -1L
        if (status == STATUS_DOWNLOADING) return 0L // 已有任务在跑，前端应轮询进度
        if (status == STATUS_PAUSED) return resume(env, url, cbName)
        val ctx = env.activity
        cancelFlag = false
        done = 0L
        total = 0L
        status = STATUS_DOWNLOADING
        this.env = env
        this.cbName = cbName
        val part = partFile(ctx)
        if (part.exists()) part.delete()
        worker = Thread({ run(ctx, url) }, "notex-update-dl").also { it.start() }
        return 1L
    }

    @Synchronized
    fun resume(env: BridgeEnv, url: String, cbName: String): Long {
        if (url.isBlank()) return -1L
        if (status == STATUS_DOWNLOADING) return 0L
        val part = partFile(env.activity)
        if (!part.exists() || part.length() <= 0L) {
            status = STATUS_IDLE
            return -1L // 无可续传内容，调用方应按新任务处理
        }
        cancelFlag = false
        status = STATUS_DOWNLOADING
        this.env = env
        this.cbName = cbName
        worker = Thread({ run(env.activity, url) }, "notex-update-dl").also { it.start() }
        return 1L
    }

    /** 查询进度："已下载字节,总字节(未知为 0),状态码" */
    fun progress(): String = "$done,$total,$status"

    @Synchronized
    fun pause() {
        if (status == STATUS_DOWNLOADING) status = STATUS_PAUSED
    }

    @Synchronized
    fun cancel(env: BridgeEnv) {
        cancelFlag = true
        status = STATUS_CANCELLED
        done = 0L
        total = 0L
        partFile(env.activity).delete()
        finalFile(env.activity).delete()
    }

    fun install(env: BridgeEnv): Boolean {
        val ctx = env.activity
        return try {
            val f = finalFile(ctx)
            if (!f.exists()) return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !ctx.packageManager.canRequestPackageInstalls()
            ) {
                openInstallPermissionSettings(ctx)
                return false
            }
            val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", f)
            val i = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(i)
            true
        } catch (_: Exception) {
            false
        }
    }

    /** 已下载完成包的绝对路径；未完成返回空串 */
    fun downloadedPath(env: BridgeEnv): String {
        val f = finalFile(env.activity)
        return if (status == STATUS_DONE && f.exists()) f.absolutePath else ""
    }

    /**
     * 下载源测速：对候选 URL 各拉取 128 KB，耗时最短者胜出。
     * 异步执行并通过 window[cbName](url, kbps) 回调；全部失败回调空串。
     */
    fun probe(env: BridgeEnv, urlsCsv: String, cbName: String) {
        val candidates = urlsCsv.split("|||").map { it.trim() }.filter { it.startsWith("http") }
        if (candidates.isEmpty()) {
            env.callback(cbName, "''", "0")
            return
        }
        Thread({
            var best = ""
            var bestKbps = -1.0
            for (u in candidates) {
                var conn: HttpURLConnection? = null
                try {
                    conn = (URL(u).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 4000
                        readTimeout = 6000
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", USER_AGENT)
                        setRequestProperty("Range", "bytes=0-131071")
                    }
                    val t0 = System.nanoTime()
                    val ins = conn.inputStream
                    val buf = ByteArray(16 * 1024)
                    var got = 0
                    while (got < 131072) {
                        val n = ins.read(buf)
                        if (n < 0) break
                        got += n
                    }
                    val ms = (System.nanoTime() - t0) / 1_000_000.0
                    ins.close()
                    if (got <= 0 || ms <= 0.0) continue
                    val kbps = got / 1024.0 / (ms / 1000.0)
                    if (kbps > bestKbps) {
                        bestKbps = kbps
                        best = u
                    }
                } catch (_: Exception) {
                    // 该源不可达，继续下一个
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }
            }
            if (best.isNotEmpty()) {
                env.callback(cbName, env.jsStr(best), String.format(Locale.US, "%.0f", bestKbps))
            } else {
                env.callback(cbName, "''", "0")
            }
        }, "notex-update-probe").start()
    }

    // ---------------- 内部 ----------------

    private fun dir(env: BridgeEnv): File =
        env.activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: env.activity.filesDir

    private fun partFile(ctx: Activity): File = File(dirOf(ctx), "$APK_NAME.part")

    private fun finalFile(ctx: Activity): File = File(dirOf(ctx), APK_NAME)

    private fun dirOf(ctx: Activity): File =
        ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: ctx.filesDir

    private fun run(ctx: Activity, url: String) {
        var conn: HttpURLConnection? = null
        try {
            val part = partFile(ctx)
            val existing = if (part.exists()) part.length() else 0L
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 30000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", USER_AGENT)
                if (existing > 0L) setRequestProperty("Range", "bytes=$existing-")
            }
            val code = conn.responseCode
            if (code != 200 && code != 206) throw IllegalStateException("HTTP $code")
            val contentLen = conn.contentLengthLong
            if (code == 206) {
                total = existing + contentLen.coerceAtLeast(0L)
            } else {
                done = 0L
                total = contentLen.coerceAtLeast(0L)
                if (part.exists()) part.delete()
            }
            val out = FileOutputStream(part, code == 206)
            try {
                conn.inputStream.use { ins ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        if (cancelFlag || status != STATUS_DOWNLOADING) return // 暂停/取消：保留 .part
                        val n = ins.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        done += n
                    }
                }
            } finally {
                try { out.close() } catch (_: Exception) {}
            }
            if (cancelFlag || status != STATUS_DOWNLOADING) return
            val dest = finalFile(ctx)
            if (dest.exists()) dest.delete()
            val ok = part.renameTo(dest)
            if (!ok) throw IllegalStateException("rename failed")
            if (total <= 0L) total = done
            done = total
            status = STATUS_DONE
            env?.let { e ->
                e.callback(cbName, "true", e.jsStr(dest.absolutePath))
            }
        } catch (_: Exception) {
            if (!cancelFlag && status == STATUS_DOWNLOADING) status = STATUS_ERROR
        } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
        }
    }

    private fun openInstallPermissionSettings(ctx: Activity) {
        try {
            ctx.startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${ctx.packageName}")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            toast(ctx, "请允许本应用安装应用，然后返回重试")
        } catch (_: Exception) {
            try {
                ctx.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:${ctx.packageName}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                toast(ctx, "请在应用详情中开启「安装未知应用」后重试")
            } catch (_: Exception) {
                toast(ctx, "请在系统设置中允许本应用安装应用")
            }
        }
    }

    private fun toast(ctx: Activity, msg: String) {
        try { Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show() } catch (_: Exception) {}
    }
}
