package com.baiyunstudio.notex.bridge

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 应用内更新下载器（v3，极简可靠）。
 *
 * 设计：前台单线程下载，.part 续传；进度通过 WebAppBridge 回调注入的 JS 回调
 * window[cbName](phase, done, total) 推送。
 *
 * 方法（WebAppBridge 暴露）：
 *  - start(env, url, fileName, cbName): Long  开始（0 成功 / -1 失败）
 *  - progress(): String                       查询（"done,total,status"）
 *  - cancel(env)                              取消（删 .part）
 *  - install(env): Boolean                    安装（FileProvider）
 */
object UpdateDownloader {
    const val STATUS_IDLE = 0
    const val STATUS_RUNNING = 1
    const val STATUS_DONE = 2
    const val STATUS_CANCELED = 3
    const val STATUS_FAILED = 4

    @Volatile private var status = STATUS_IDLE
    @Volatile private var done = 0L
    @Volatile private var total = 0L
    @Volatile private var file: File? = null
    @Volatile private var thread: Thread? = null
    private val running = AtomicBoolean(false)

    fun start(env: BridgeEnv, url: String, fileName: String, cbName: String): Long {
        if (running.get()) return -1L
        val name = if (fileName.isBlank()) "noteX-update.apk" else fileName.trim()
        val part = partFile(env, name)
        val out = finalFile(env, name)
        val cb = cbName.trim().ifBlank { "__updDlCb" }
        done = 0L
        total = 0L
        status = STATUS_RUNNING
        file = out
        running.set(true)
        val t = Thread({
            var ok = false
            try {
                // 若 .part 已存在则续传，否则全量
                val resumeFrom = if (part.isFile) part.length() else 0L
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15_000
                    readTimeout = 30_000
                    instanceFollowRedirects = true
                    if (resumeFrom > 0) {
                        setRequestProperty("Range", "bytes=$resumeFrom-")
                    }
                }
                conn.connect()
                val code = conn.responseCode
                val contentLength = conn.contentLengthLong
                val isRange = code == 206
                val append = isRange && resumeFrom > 0
                if (!append) {
                    done = 0L
                    total = if (contentLength > 0) contentLength else 0L
                } else {
                    done = resumeFrom
                    total = if (contentLength > 0) contentLength + resumeFrom else 0L
                }
                env.callback(cb, "update", "progress", done.toString(), total.toString())
                FileOutputStream(part, append).use { fos ->
                    conn.inputStream.use { input ->
                        val buf = ByteArray(64 * 1024)
                        var n = 0
                        var lastEmit = 0L
                        while (running.get() && input.read(buf).also { n = it } > 0) {
                            fos.write(buf, 0, n)
                            done += n
                            val now = System.currentTimeMillis()
                            if (now - lastEmit > 300) {
                                lastEmit = now
                                env.callback(cb, "update", "progress", done.toString(), total.toString())
                            }
                        }
                    }
                }
                if (!running.get()) {
                    status = STATUS_CANCELED
                    return@Thread
                }
                // 完成：重命名为正式文件
                out.delete()
                part.renameTo(out)
                status = STATUS_DONE
                env.callback(cb, "update", "done", done.toString(), total.toString())
                ok = true
            } catch (e: Exception) {
                status = STATUS_FAILED
                env.callback(cb, "update", "error", e.message ?: "download failed", "0")
            } finally {
                running.set(false)
            }
        }, "NoteX-UpdateDownloader")
        t.isDaemon = true
        t.start()
        thread = t
        return 0L
    }

    fun progress(): String = "$done,$total,$status"

    /** 暂停：停线程但保留 .part，下次 start 自动续传 */
    fun pause() {
        running.set(false)
        status = STATUS_IDLE
        try {
            thread?.interrupt()
        } catch (_: Exception) {
        }
    }

    fun cancel(env: BridgeEnv) {
        running.set(false)
        status = STATUS_CANCELED
        try {
            thread?.interrupt()
        } catch (_: Exception) {
        }
        file?.let { f ->
            try {
                val part = File(f.parentFile, f.name + ".part")
                if (part.isFile) part.delete()
            } catch (_: Exception) {
            }
        }
        env.callback("__updDlCb", "update", "canceled", "0", "0")
    }

    fun install(env: BridgeEnv): Boolean {
        val f = file ?: return false
        if (!f.isFile) return false
        return try {
            val ctx: Activity = env.activity
            val uri: Uri =
                FileProvider.getUriForFile(ctx, "${ctx.packageName}.downloads", f)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    fun downloadedPath(env: BridgeEnv): String = finalFile(env, "noteX-update.apk").absolutePath

    private fun partFile(env: BridgeEnv, name: String): File =
        File(env.activity.filesDir, "$name.part")

    private fun finalFile(env: BridgeEnv, name: String): File =
        File(env.activity.filesDir, name)
}
