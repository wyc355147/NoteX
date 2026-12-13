/*
 * @file UpdateManager.kt
 * @description 应用内更新下载器：多源探测择优、多分片并发、断点续传、SHA-256 校验。
 *              单例，进程内唯一；前台服务（UpdateService）负责保活与通知，
 *              JS 侧只轮询 snapshotJson() 拿状态，不直接触碰下载线程。
 *              设计取舍：不使用系统 DownloadManager——它无法可靠暂停/继续，
 *              也不能保证并发分片与失败换源，而这两点是本项目更新体验的核心。
 * @version 1.3.2
 */
package com.baiyunstudio.notex.update

import android.content.Context
import com.baiyunstudio.notex.R
import android.os.Build
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONArray
import org.json.JSONObject

object UpdateManager {

    /** 下载状态；PAUSED 是用户主动暂停（可续），FAILED 是彻底失败（需重新开始） */
    enum class State { IDLE, PROBING, DOWNLOADING, PAUSED, VERIFYING, DONE, FAILED }

    /** 单个下载线路：name 用于 UI 展示「直连 / 加速线路」，url 是完整可下载地址 */
    data class Source(val name: String, val url: String)

    private class Chunk(val start: Long, val end: Long) {
        @Volatile var pos: Long = start
        @Volatile var done: Boolean = false
        @Volatile var error: String? = null
    }

    private class Probe(val source: Source, val total: Long, val speed: Long, val ranged: Boolean)

    @Volatile var state: State = State.IDLE
        private set
    @Volatile var bytes: Long = 0
        private set
    @Volatile var total: Long = 0
        private set
    @Volatile var speed: Long = 0
        private set
    @Volatile var sourceName: String = ""
        private set
    @Volatile var errorText: String = ""
        private set

    /**
     * 测速选线进度：已测完的线路数 / 线路总数。
     * 四线并发探测最坏要等 5–6 秒（超时那条最慢），只显示"正在选择最快线路…"
     * 会让用户以为卡死；把 n/4 报给前端，等待就有了确定进度。
     */
    @Volatile var probeDone: Int = 0
        private set
    @Volatile var probeTotal: Int = 0
        private set

    /** 应用上下文：只用于取错误文案资源；start() 时注入，避免各处重复传 Context */
    @Volatile private var appCtx: Context? = null

    /** 取本地化文案；未注入上下文时返回空串（调用点都发生在 start() 之后） */
    private fun str(id: Int, vararg args: Any): String =
        appCtx?.getString(id, *args) ?: ""

    /** 目标版本名与文件名，供通知与「安装」找回产物 */
    @Volatile var targetVersion: String = ""
        private set
    @Volatile var fileName: String = ""
        private set
    /** 本次下载分配的产物文件（未开始或失败时为 null） */
    @Volatile var apkPath: String = ""
        private set

    private val cancelFlag = AtomicBoolean(false)
    private val pauseFlag = AtomicBoolean(false)
    private val globalBytes = AtomicLong(0)
    private val lock = Object()

    private var worker: Thread? = null
    private var speedWorker: Thread? = null
    private var chunks: Array<Chunk> = emptyArray()
    private var useRanged = true
    private var sources: List<Source> = emptyList()
    private var expectedSha = ""
    private var outFile: File? = null
    private var pickedProbe: Probe? = null

    /** 前台服务在下载期间每 500ms 刷新一次通知；无服务时为空操作 */
    @Volatile var notifier: ((State) -> Unit)? = null

    private fun setState(s: State) {
        state = s
        try {
            notifier?.invoke(s)
        } catch (_: Exception) {
        }
    }

    fun isRunning(): Boolean = state == State.PROBING || state == State.DOWNLOADING ||
            state == State.VERIFYING

    fun isActive(): Boolean = isRunning() || state == State.PAUSED

    /** 已完成时指向产物文件：桥接层据此判断"直接安装"而不必再起一次服务 */
    fun doneFile(): File? = if (state == State.DONE) outFile else null

    /**
     * 开始一次更新下载。sourcesJson 是 [{name,url}] 数组，按优先级排列；
     * 内部仍会实测吞吐重新排序，避免前端静态排序在弱网下选错线路。
     */
    fun start(
        ctx: Context,
        sourcesJson: String,
        version: String,
        name: String,
        sha256: String
    ): Boolean {
        appCtx = ctx.applicationContext
        synchronized(lock) {
            if (isRunning()) return false
            /* 上次已经下完：直接复用产物。
               start() 只拦 PROBING/DOWNLOADING/VERIFYING，DONE 不在其中，
               不拦的话用户再点一次「立即更新」就会从 0 重下一遍，
               界面也退回"正在下载"——这正是"下载完成后按钮还是暂停/取消"的成因。 */
            val cached = outFile
            if (state == State.DONE && cached != null && cached.exists() && cached.length() > 0) {
                return true
            }
            val list = parseSources(sourcesJson)
            if (list.isEmpty()) {
                errorText = str(R.string.update_err_no_source)
                setState(State.FAILED)
                return false
            }
            targetVersion = version
            fileName = name
            expectedSha = sha256.trim()
            sources = list
            cancelFlag.set(false)
            pauseFlag.set(false)
            globalBytes.set(0)
            bytes = 0
            total = 0
            speed = 0
            sourceName = ""
            errorText = ""
            pickedProbe = null
            chunks = emptyArray()
            useRanged = true

            val dir = File(ctx.getExternalFilesDir(null), "updates")
            if (!dir.exists()) dir.mkdirs()
            val f = File(dir, name)
            outFile = f
            apkPath = f.absolutePath
            try {
                if (f.exists()) f.delete()
                f.createNewFile()
            } catch (e: Exception) {
                errorText = str(R.string.update_err_create_file, e.message ?: "")
                setState(State.FAILED)
                return false
            }
            setState(State.PROBING)
            val t = Thread({ runJob(ctx.applicationContext) }, "notex-update-download")
            t.isDaemon = true
            worker = t
            t.start()
            return true
        }
    }

    /** 用户暂停：保留分片进度，下一次 resume() 从这里续传 */
    fun pause(): Boolean {
        synchronized(lock) {
            if (state != State.DOWNLOADING && state != State.PROBING) return false
            pauseFlag.set(true)
            // 立刻回显暂停：传输线程要等当前 read 返回才会退出（最长一个读超时），
            // 若等它退出才切状态，用户点下暂停后界面会"卡"十几秒，误以为没生效。
            speed = 0
            setState(State.PAUSED)
            return true
        }
    }

    fun resume(ctx: Context): Boolean {
        synchronized(lock) {
            if (state != State.PAUSED) return false
            val f = outFile ?: return false
            if (!f.exists()) {
                errorText = str(R.string.update_err_file_cleared)
                setState(State.FAILED)
                return false
            }
            pauseFlag.set(false)
            setState(State.DOWNLOADING)
            val t = Thread({ runJob(ctx.applicationContext) }, "notex-update-resume")
            t.isDaemon = true
            worker = t
            t.start()
            return true
        }
    }

    /**
     * 丢弃已完成/已失败的产物，状态回到 IDLE。
     * 没有这一步，`state` 会一直停在 DONE，前端每次轮询都认为"已下载完成"，
     * 用户重新检查更新时也没法重新开始。
     */
    fun reset(): Boolean {
        synchronized(lock) {
            if (isRunning() || state == State.PAUSED) return false
            outFile?.let {
                try {
                    if (it.exists()) it.delete()
                } catch (_: Exception) {
                }
            }
            outFile = null
            apkPath = ""
            bytes = 0
            total = 0
            speed = 0
            errorText = ""
            chunks = emptyArray()
            pickedProbe = null
            globalBytes.set(0)
            setState(State.IDLE)
            return true
        }
    }

    fun cancel() {
        synchronized(lock) {
            cancelFlag.set(true)
            pauseFlag.set(false)
            if (worker == null) {
                state = State.IDLE
            }
        }
        // 让下载线程尽快退出；不在此处 join，避免阻塞 JS 桥线程
        Thread {
            val w = worker
            try {
                w?.join(2500)
            } catch (_: InterruptedException) {
            }
            synchronized(lock) {
                chunks = emptyArray()
                outFile?.let { if (it.exists()) it.delete() }
                outFile = null
                bytes = 0
                total = 0
                speed = 0
                sourceName = ""
                apkPath = ""
                globalBytes.set(0)
                setState(State.IDLE)
            }
        }.start()
    }

    /** 下载完成后的 APK 路径；未完成或未知返回 null */
    fun readyApk(): File? {
        if (state != State.DONE) return null
        val p = apkPath
        if (p.isEmpty()) return null
        val f = File(p)
        return if (f.exists() && f.length() > 0) f else null
    }

    fun snapshotJson(): String {
        val o = JSONObject()
        o.put("state", state.name)
        o.put("bytes", bytes)
        o.put("total", total)
        o.put("speed", speed)
        o.put("source", sourceName)
        o.put("error", errorText)
        o.put("version", targetVersion)
        o.put("file", apkPath)
        o.put("probeDone", probeDone)
        o.put("probeTotal", probeTotal)
        return o.toString()
    }

    /* ---------------- 下载主流程 ---------------- */

    private fun runJob(ctx: Context) {
        try {
            val f = outFile ?: return fail(str(R.string.update_err_file_not_ready))
            if (state == State.PROBING || pickedProbe == null) {
                val probe = pickBestSource()
                if (probe == null) return fail(str(R.string.update_err_all_sources))
                pickedProbe = probe
                total = probe.total
                useRanged = probe.ranged
                sourceName = probe.source.name
                try {
                    RandomAccessFile(f, "rw").use { it.setLength(maxOf(total, 0L)) }
                } catch (_: Exception) {
                }
            }
            val startProbe = pickedProbe ?: return fail(str(R.string.update_err_source_lost))
            if (!prepareChunks(total)) return fail(str(R.string.update_err_size_invalid))

            val remaining = sources.filter { it.url != startProbe.source.url }
                .toMutableList()
            var current = startProbe

            while (true) {
                if (cancelFlag.get()) return finishCancelled(f)
                setState(State.DOWNLOADING)
                startSpeedMeter()
                launchChunks(ctx, f, current, remaining)
                awaitChunks()
                stopSpeedMeter()
                if (cancelFlag.get()) return finishCancelled(f)
                if (pauseFlag.get()) {
                    speed = 0
                    setState(State.PAUSED)
                    return
                }
                val allDone = chunks.all { it.done }
                if (allDone) break
                val err = chunks.mapNotNull { it.error }.firstOrNull() ?: str(R.string.update_err_interrupted)
                if (remaining.isEmpty()) return fail(err)
                // 换源：保留已下载位置续传，用户不必从头再来
                val next = remaining.removeAt(0)
                current = Probe(next, total, 0, useRanged)
                sourceName = next.name
                errorText = ""
            }

            // 结束：校验
            setState(State.VERIFYING)
            speed = 0
            val ok = verifySha(f)
            if (!ok) {
                f.delete()
                apkPath = ""
                return fail(str(R.string.update_err_verify_failed))
            }
            bytes = f.length()
            total = maxOf(total, f.length())
            setState(State.DONE)
        } catch (e: Exception) {
            if (cancelFlag.get()) return finishCancelled(outFile)
            if (pauseFlag.get()) {
                setState(State.PAUSED)
                return
            }
            fail(e.message ?: str(R.string.update_err_download_failed))
        } finally {
            stopSpeedMeter()
        }
    }

    private fun finishCancelled(f: File?) {
        try {
            f?.delete()
        } catch (_: Exception) {
        }
        apkPath = ""
        bytes = 0
        total = 0
        speed = 0
        chunks = emptyArray()
        outFile = null
        setState(State.IDLE)
    }

    private fun fail(msg: String) {
        stopSpeedMeter()
        speed = 0
        errorText = msg
        setState(State.FAILED)
    }

    private fun prepareChunks(t: Long): Boolean {
        if (t <= 0) return false
        if (chunks.isNotEmpty() && chunks.size > 0) return true
        val per = 1024L * 1024L
        val n = if (!useRanged) 1 else minOf(4, maxOf(1, (t / per).toInt()))
        val each = t / n
        val arr = Array(n) { i ->
            val s = i * each
            val e = if (i == n - 1) t - 1 else s + each - 1
            Chunk(s, e)
        }
        chunks = arr
        globalBytes.set(0)
        bytes = 0
        return true
    }

    private fun launchChunks(ctx: Context, f: File, probe: Probe, spare: List<Source>) {
        val threads = chunks.map { c ->
            val t = Thread({
                try {
                    downloadChunk(ctx, f, c, probe, spare)
                } catch (e: Exception) {
                    if (!cancelFlag.get() && !pauseFlag.get()) {
                        c.error = e.message ?: str(R.string.update_err_conn_lost)
                    }
                }
            }, "notex-update-part")
            t.isDaemon = true
            t.start()
            t
        }
        threads.forEach {
            try {
                it.join()
            } catch (_: InterruptedException) {
            }
        }
    }

    private fun downloadChunk(ctx: Context, f: File, c: Chunk, probe: Probe, spare: List<Source>) {
        var url = probe.source.url
        var lastError = ""
        var attempt = 0
        // 换源/重试会再进这个函数：清掉上一轮的失败标记，否则主循环会一直看到旧 error
        c.error = null
        while (attempt <= spare.size) {
            if (cancelFlag.get() || pauseFlag.get()) return
            if (c.pos > c.end && useRanged) {
                c.done = true
                return
            }
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = true
                    connectTimeout = 10000
                    readTimeout = 12000
                    setRequestProperty("User-Agent", UA)
                    setRequestProperty("Accept-Encoding", "identity")
                    if (useRanged) {
                        val e = c.end
                        setRequestProperty("Range", "bytes=${c.pos}-$e")
                    }
                }
                val code = conn.responseCode
                if (code != 206 && code != 200) throw IOException(str(R.string.update_err_http, code))
                // 分片模式下线路回 200 说明它忽略了 Range：继续写会把数据落到错误偏移，
                // 必须当作该线路不可用，交由上层换源
                if (useRanged && code == 200) throw IOException(str(R.string.update_err_no_range))
                val input = conn.inputStream
                val buf = ByteArray(64 * 1024)
                var skip = 0L
                if (!useRanged && c.pos > 0) skip = c.pos
                if (skip > 0) {
                    // 线路不支持 Range（200 全量）：丢弃已写入的头部，模拟续传
                    var left = skip
                    while (left > 0) {
                        if (cancelFlag.get() || pauseFlag.get()) {
                            input.close()
                            return
                        }
                        val n = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                        if (n < 0) break
                        left -= n
                    }
                }
                RandomAccessFile(f, "rw").use { raf ->
                    while (true) {
                        if (cancelFlag.get() || pauseFlag.get()) {
                            input.close()
                            return
                        }
                        val n = input.read(buf)
                        if (n < 0) break
                        val limit = if (!useRanged) total else c.end + 1
                        val w = minOf(n.toLong(), limit - c.pos).toInt()
                        if (w <= 0) break
                        raf.seek(c.pos)
                        raf.write(buf, 0, w)
                        c.pos += w
                        bytes = sumProgress()
                    }
                }
                input.close()
                if (c.pos > c.end || (!useRanged && c.pos >= total)) {
                    c.done = true
                    return
                }
                /* 连接在 Range 结束前就断了：绝对不能当成"完成"。
                   分片模式要求 pos 越过 end，否则主循环永远等不到 allDone——
                   界面就停在 100% + 「取消/暂停」，前台服务也退不掉，
                   系统通知因此变成常驻。这里交给下面统一的重试/换源路径。 */
                lastError = str(R.string.update_err_conn_lost)
            } catch (e: Exception) {
                lastError = e.message ?: str(R.string.update_err_conn_lost)
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
            attempt++
            if (attempt <= spare.size) {
                url = spare[attempt - 1].url
            }
        }
        c.error = lastError.ifEmpty { str(R.string.update_err_download_failed) }
    }

    private fun awaitChunks() {
        // launchChunks 已经 join；这里只做一次可见性屏障，等待 finally 里的状态收敛
        // launchChunks 内部已 join 完所有分片线程，这个循环只是可见性屏障；
        // 兜底从 15 分钟缩到 90 秒，避免异常时用户对着 100% 干等
        val deadline = System.currentTimeMillis() + 90_000
        while (System.currentTimeMillis() < deadline) {
            if (chunks.all { it.done } || chunks.any { it.error != null } ||
                cancelFlag.get() || pauseFlag.get()
            ) return
            Thread.sleep(50)
        }
    }

    private fun startSpeedMeter() {
        stopSpeedMeter()
        val t = Thread({
            var last = sumProgress()
            var idle = 0
            while (state == State.DOWNLOADING || state == State.PROBING) {
                try {
                    Thread.sleep(1000)
                } catch (_: InterruptedException) {
                    break
                }
                val now = sumProgress()
                speed = (now - last).coerceAtLeast(0)
                last = now
                if (state != State.DOWNLOADING) idle++ else idle = 0
                if (idle > 3) break
            }
        }, "notex-update-speed")
        t.isDaemon = true
        speedWorker = t
        t.start()
    }

    private fun stopSpeedMeter() {
        try {
            speedWorker?.interrupt()
        } catch (_: Exception) {
        }
        speedWorker = null
        speed = 0
    }

    /* ---------------- 线路探测 ---------------- */

    private fun pickBestSource(): Probe? {
        val pool = Executors.newFixedThreadPool(minOf(4, sources.size.coerceAtLeast(1)))
        val results = java.util.Collections.synchronizedList(mutableListOf<Probe>())
        probeTotal = sources.size
        probeDone = 0
        val tasks = sources.map { s ->
            pool.submit {
                try {
                    val p = probeOne(s) ?: return@submit
                    results.add(p)
                } finally {
                    // 失败也算"测过"：进度条要往前走，否则用户看到 n 卡住更迷惑
                    synchronized(lock) { if (probeDone < probeTotal) probeDone++ }
                }
            }
        }
        tasks.forEach {
            try {
                it.get()
            } catch (_: Exception) {
            }
        }
        pool.shutdown()
        val list = results.toList()
        if (list.isEmpty()) return null
        // 已支持 Range 的线路优先（断点续传与分片并发的前提），其次按实测吞吐
        return list.sortedWith(
            compareByDescending<Probe> { it.ranged }.thenByDescending { it.speed }
        ).firstOrNull()
    }

    private fun probeOne(s: Source): Probe? {
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(s.url).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 5000
                readTimeout = 6000
                setRequestProperty("User-Agent", UA)
                setRequestProperty("Range", "bytes=0-65535")
                setRequestProperty("Accept-Encoding", "identity")
            }
            val code = conn.responseCode
            if (code != 206 && code != 200) return null
            val ranged = code == 206
            val t = if (ranged) parseTotal(conn.getHeaderField("Content-Range"))
            else conn.contentLengthLong.takeIf { it > 0 } ?: -1L
            val t0 = System.currentTimeMillis()
            var got = 0L
            val buf = ByteArray(16 * 1024)
            val deadline = t0 + 3500
            try {
                conn.inputStream.use { input ->
                    while (got < 65536 && System.currentTimeMillis() < deadline) {
                        val n = input.read(buf)
                        if (n < 0) break
                        got += n
                    }
                }
            } catch (_: Exception) {
            }
            val dt = (System.currentTimeMillis() - t0).coerceAtLeast(1)
            if (got < 8192) return null
            return Probe(s, t, got * 1000 / dt, ranged)
        } catch (_: Exception) {
            return null
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun parseTotal(contentRange: String?): Long {
        if (contentRange.isNullOrEmpty()) return -1L
        val slash = contentRange.lastIndexOf('/')
        if (slash < 0) return -1L
        return contentRange.substring(slash + 1).trim().toLongOrNull() ?: -1L
    }

    /* ---------------- 校验 ---------------- */

    private fun verifySha(f: File): Boolean {
        val want = expectedSha.removePrefix("sha256:").trim().lowercase()
        if (want.isEmpty()) return true // 发行方未提供摘要时仅依赖系统签名校验
        if (f.length() <= 0) return false
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { input ->
            val buf = ByteArray(256 * 1024)
            while (true) {
                if (cancelFlag.get()) return false
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        val got = md.digest().joinToString("") { "%02x".format(it) }
        return got.equals(want, ignoreCase = true)
    }

    /** 已写入的字节总量：按分片偏移求和，续传/换源后依然准确 */
    private fun sumProgress(): Long = chunks.sumOf { it.pos - it.start }

    private fun parseSources(json: String): List<Source> {
        if (json.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(json)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val u = o.optString("url").trim()
                if (u.isEmpty()) null
                else Source(o.optString("name").trim().ifEmpty { str(R.string.update_err_line, i + 1) }, u)
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    /* 单例 object 不能再嵌套 companion，成员直接平铺；调用点仍为 UpdateManager.UA */
    const val UA = "NoteX-Android-Updater/1.0"

    /** 供服务与桥共用的轻量辅助：解析 APK 的包名与版本，便于安装前确认产物 */
    fun apkVersionName(ctx: Context, f: File): String? {
        return try {
            val pm = ctx.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageArchiveInfo(f.absolutePath, android.content.pm.PackageManager.GET_ACTIVITIES)
            } else {
                pm.getPackageArchiveInfo(f.absolutePath, 0)
            }
            info?.versionName
        } catch (_: Exception) {
            null
        }
    }
}
