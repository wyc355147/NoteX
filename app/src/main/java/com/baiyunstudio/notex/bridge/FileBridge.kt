/*
 * @file FileBridge.kt
 * @description webapp.* 文件 IO 组兼容实现：getdira/b/c、gainfile/getfile、savefile/addfile/awayfile、
 *              listfile、stayfile、gainsize、readfileChunk。路径与返回形态严格对齐前端契约
 *              （目录以 / 开头、listfile 用 \ 分隔且目录项 / 结尾、文件内容走 Base64）。
 * @version 1.2.0
 */
package com.baiyunstudio.notex.bridge

import android.net.Uri
import android.os.Build
import android.os.Environment
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile

class FileBridge(private val env: BridgeEnv) {

    /** 目录列表缓存：绝对路径 -> (目录 mtime, listfile 结果)，容量很小，满了直接清空 */
    private val dirCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, String>>()

    /**
     * 外置公共存储根，对应旧 getdira()。
     *
     * 关键：Android 11+ 强制分区存储，App 无法写入 /storage/emulated/0/ 下的自定义目录。
     * 前端用 getdira() 拼出备份目录（BaiyunStudio.data/CloudNoteX/backup/）并直接写入，
     * 若这里返回公共根，备份必然失败且只能降级到"浏览器下载"（WebView 里不会生效）。
     * 因此返回应用专属外部目录，前端拼出的路径天然可写。
     *
     * 注意：Android 11+ 起 `Android/data/` 对第三方文件管理器整体隐藏，
     * 用户既看不到也拿不出这里的备份；卸载应用时该目录会被系统一并删除。
     * 因此需要给用户取回副本的能力，见 [exportPublic]。
     */
    fun getdira(): String = ensureSlash(
        if (hasAllFilesAccess()) {
            Environment.getExternalStorageDirectory().absolutePath
        } else {
            env.activity.getExternalFilesDir(null)?.absolutePath
                ?: File(env.activity.filesDir, "external").absolutePath
        }
    )

    /** 是否具备"所有文件访问"权限（MANAGE_EXTERNAL_STORAGE）；Android 11+ 读写公共存储必需 */
    fun hasAllFilesAccess(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager()

    /** 应用专属外部目录，对应旧 getdirb() */
    fun getdirb(): String = ensureSlash(
        env.activity.getExternalFilesDir(null)?.absolutePath
            ?: File(env.activity.filesDir, "external").absolutePath
    )

    /** 内部数据目录，对应旧 getdirc() */
    fun getdirc(): String = ensureSlash(env.activity.filesDir.absolutePath)

    /**
     * 分区存储路径重定向：Android 11+ 下把公共外部存储路径映射到应用专属外部目录，
     * 使前端沿用的旧路径（/storage/emulated/0/BaiyunStudio.data/...）依然可写可读。
     * Android 10 及以下不做映射，保持原语义。
     */
    private fun resolve(path: String): File {
        val f = File(path)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return f
        // 具备所有文件访问权限：公共路径真实存在，直接读写
        if (Environment.isExternalStorageManager()) return f
        val pubRoot = Environment.getExternalStorageDirectory().absolutePath
        if (!path.startsWith(pubRoot)) return f
        val extRoot = env.activity.getExternalFilesDir(null)?.absolutePath ?: return f
        // 已是应用专属目录则原样使用
        if (path.startsWith(extRoot)) return f
        val rel = path.removePrefix(pubRoot).trimStart('/')
        if (rel.isEmpty()) return f
        // 只重映射本应用自己的历史数据目录（升级前的 /storage/emulated/0/BaiyunStudio.data/…）。
        // 相册(DCIM)、截图(Pictures)、下载(Download) 都是真实存在的用户文件，
        // 一旦改写进应用专属目录必然不存在——这正是"选了图却提示图片读取失败"的根因。
        if (!rel.startsWith("BaiyunStudio.data")) return f
        return File(extRoot, rel)
    }

    /**
     * 读文件 Base64，对应 gainfile/getfile。
     * 前端除绝对路径外，还会传入相对 assets 的路径（如 libs/markdown-it/LICENSE.txt、
     * asset/font/lxgw-wenkai-v1.522/OFL.txt 供许可页展示），因此绝对路径失败时回退到 assets 读取。
     */
    fun readBase64(path: String): String? = try {
        if (path.startsWith("content://")) {
            // 分区存储下相册条目可能只给内容地址（DATA 列为空），这里直接走 ContentResolver
            readUriBase64(path)
        } else {
            val f = resolve(path)
            if (f.exists() && f.isFile) {
                Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
            } else {
                readAssetBase64(path)
            }
        }
    } catch (e: Exception) {
        if (path.startsWith("content://")) null else readAssetBase64(path)
    }

    /** 读取 content:// 资源（相册、下载、文档提供者都走这条） */
    fun readUriBase64(uriText: String): String? = try {
        env.activity.contentResolver.openInputStream(Uri.parse(uriText))?.use { input ->
            Base64.encodeToString(input.readBytes(), Base64.NO_WRAP)
        }
    } catch (e: Exception) {
        null
    }

    /** 从 assets 读取（去掉可能存在的 /android_asset/ 前缀与开头的 /） */
    private fun readAssetBase64(path: String): String? = try {
        var rel = path
        val marker = "/android_asset/"
        val idx = rel.indexOf(marker)
        if (idx >= 0) rel = rel.substring(idx + marker.length)
        rel = rel.trimStart('/')
        if (rel.isEmpty()) {
            null
        } else {
            env.activity.assets.open(rel).use { input ->
                Base64.encodeToString(input.readBytes(), Base64.NO_WRAP)
            }
        }
    } catch (e: Exception) {
        null
    }

    /**
     * 写文件（b64 为空则建目录），对应 savefile。
     * 失败时抛出异常：前端 backupIO.extWrite 只捕获异常、不看返回值，
     * 若仅返回 false，磁盘满或权限不足会被当成"备份成功"，直到恢复时才暴露损坏。
     */
    fun savefile(path: String, b64: String?): Boolean {
        // 写操作后目录内容可能变化，缓存整体作废（同秒内 mtime 未必更新）
        dirCache.clear()
        if (path.isEmpty()) throw IllegalArgumentException("savefile: empty path")
        if (b64.isNullOrEmpty()) {
            val dir = resolve(path)
            if (!dir.exists() && !dir.mkdirs()) {
                throw IllegalStateException("savefile: mkdirs failed: $path")
            }
            if (!dir.isDirectory) throw IllegalStateException("savefile: not a directory: $path")
        } else {
            val f = resolve(path)
            f.parentFile?.mkdirs()
            val bytes = Base64.decode(b64, Base64.NO_WRAP)
            FileOutputStream(f, false).use { it.write(bytes) }
            // 回读校验长度，确保没有静默截断（fuse 上写入可能延后生效）
            if (f.length() < bytes.size) {
                throw IllegalStateException("savefile: short write ${f.length()}/${bytes.size}: $path")
            }
        }
        return true
    }

    /** 追加写文件，对应 addfile。失败抛异常，理由同 savefile */
    fun addfile(path: String, b64: String): Boolean {
        // 写操作后目录内容可能变化，缓存整体作废（同秒内 mtime 未必更新）
        dirCache.clear()
        if (path.isEmpty()) throw IllegalArgumentException("addfile: empty path")
        val f = resolve(path)
        f.parentFile?.mkdirs()
        val bytes = Base64.decode(b64, Base64.NO_WRAP)
        val before = if (f.exists()) f.length() else 0L
        FileOutputStream(f, true).use { it.write(bytes) }
        val after = f.length()
        if (after < before + bytes.size) {
            throw IllegalStateException("addfile: short write ${after - before}/${bytes.size}: $path")
        }
        return true
    }

    /** 删除文件/目录（递归），对应 awayfile。失败抛异常，避免半截文件被当成有效备份 */
    fun awayfile(path: String) {
        // 写操作后目录内容可能变化，缓存整体作废（同秒内 mtime 未必更新）
        dirCache.clear()
        if (path.isEmpty()) return
        val f = resolve(path)
        if (!f.exists()) return
        val ok = if (f.isDirectory) f.deleteRecursively() else f.delete()
        if (!ok && f.exists()) {
            throw IllegalStateException("awayfile: delete failed: $path")
        }
    }

    /**
     * 列目录：子项以 \ 分隔，目录项以 / 结尾，对应 listfile。
     * 路径不存在或不可读时返回 null（前端据此区分"空目录"与"路径错误"）。
     */
    fun listfile(path: String): String? = try {
        val dir = resolve(path)
        if (!dir.exists() || !dir.isDirectory || !dir.canRead()) {
            null
        } else {
            // 目录列表缓存：选择器在快捷路径探测、全局检录、搜索时会对同一目录反复 listfile，
            // 每次都重新 readdir + 逐项 stat 会把 WebView 线程拖住。目录 mtime 变了才算失效。
            val key = dir.absolutePath
            val stamp = dir.lastModified()
            dirCache[key]?.let { if (it.first == stamp) return it.second }
            val out = dir.listFiles()
                ?.joinToString("\\") { if (it.isDirectory) it.name + "/" else it.name }
                ?: "\\"
            if (dirCache.size > 256) dirCache.clear()
            dirCache[key] = stamp to out
            out
        }
    } catch (_: Exception) {
        null
    }

    /** 路径存在（目录或文件）？对应 stayfile：前端用它判断目录是否已建好，也用于探测目录可遍历 */
    fun stayfile(path: String): Boolean = try {
        val f = resolve(path)
        f.exists() && f.isDirectory
    } catch (_: Exception) {
        false
    }

    /** 文件字节数，不存在返回 -1，对应 gainsize */
    fun gainsize(path: String): Long = try {
        val f = resolve(path)
        if (f.exists() && f.isFile) f.length() else -1L
    } catch (_: Exception) {
        -1L
    }

    /** 分块读文件，回调 window[cb](base64, bytesRead, totalSize)，对应 readfileChunk */
    fun readfileChunk(path: String, offset: Int, length: Int, cbName: String) {
        try {
            val f = resolve(path)
            if (!f.exists() || !f.isFile) {
                env.callback(cbName, env.jsStr(""), "0", "-1")
                return
            }
            RandomAccessFile(f, "r").use { r ->
                val total = r.length()
                if (offset < 0 || offset >= total) {
                    env.callback(cbName, env.jsStr(""), "0", total.toString())
                    return
                }
                val want = if (length <= 0) 64 * 1024 else length
                val len = minOf(want.toLong(), total - offset).toInt().coerceAtLeast(0)
                r.seek(offset.toLong())
                val buf = ByteArray(len)
                var read = 0
                while (read < len) {
                    val n = r.read(buf, read, len - read)
                    if (n <= 0) break
                    read += n
                }
                val b64 = Base64.encodeToString(buf.copyOf(read), Base64.NO_WRAP)
                env.callback(cbName, env.jsStr(b64), read.toString(), total.toString())
            }
        } catch (e: Exception) {
            env.callback(cbName, env.jsStr(""), "0", "-1")
        }
    }

    /**
     * 把应用内文件导出到系统公共「下载」目录，返回可用路径；失败返回空串。
     *
     * 为什么必须有这个能力：
     * 备份写在应用专属外部目录（getExternalFilesDir），而 Android 11+ 起
     * `Android/data/` 整体对第三方文件管理器隐藏，用户既看不到也拿不出备份文件；
     * 一旦卸载应用，该目录连同全部备份一起被系统删除。
     * 也就是说"已导出备份"过去实际上是**用户无法取回的**。
     *
     * Android 10+ 走 MediaStore.Downloads（写自己创建的文件不需要任何权限），
     * 落点 Download/NoTeX/；Android 9 及以下直接写公共 Downloads（WRITE_EXTERNAL_STORAGE 已在清单声明）。
     */
    fun exportPublic(path: String, displayName: String): String = try {
        val src = resolve(path)
        if (!src.exists() || !src.isFile || src.length() <= 0L) {
            ""
        } else {
            val name = (displayName.ifEmpty { src.name })
                .replace(Regex("[\\\\/:*?\"<>|]"), "_")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                exportViaMediaStore(src, name)
            } else {
                exportViaFile(src, name)
            }
        }
    } catch (_: Exception) {
        ""
    }

    private fun exportViaMediaStore(src: File, name: String): String {
        val cr = env.activity.contentResolver
        val values = android.content.ContentValues().apply {
            put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name)
            put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
            put(
                android.provider.MediaStore.Downloads.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/NoTeX"
            )
            put(android.provider.MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = cr.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: return ""
        return try {
            cr.openOutputStream(uri)?.use { out ->
                src.inputStream().use { it.copyTo(out) }
            } ?: throw IllegalStateException("openOutputStream null")
            values.clear()
            values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0)
            cr.update(uri, values, null, null)
            "Download/NoTeX/$name"
        } catch (e: Exception) {
            // 半成品必须删除，否则公共目录会留下一个长度为 0 的假备份
            try {
                cr.delete(uri, null, null)
            } catch (_: Exception) {
            }
            throw e
        }
    }

    @Suppress("DEPRECATION")
    private fun exportViaFile(src: File, name: String): String {
        val dir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "NoTeX"
        )
        if (!dir.exists() && !dir.mkdirs()) return ""
        val out = File(dir, name)
        src.inputStream().use { i -> FileOutputStream(out).use { o -> i.copyTo(o) } }
        return if (out.length() > 0L) out.absolutePath else ""
    }

    private fun ensureSlash(path: String): String =
        if (path.endsWith("/")) path else "$path/"
}
