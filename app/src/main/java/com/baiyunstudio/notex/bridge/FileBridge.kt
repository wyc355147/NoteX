/*
 * @file FileBridge.kt
 * @description webapp.* 文件 IO 组兼容实现：getdira/b/c、gainfile/getfile、savefile/addfile/awayfile、
 *              listfile、stayfile、gainsize、readfileChunk。路径与返回形态严格对齐前端契约
 *              （目录以 / 开头、listfile 用 \ 分隔且目录项 / 结尾、文件内容走 Base64）。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile

class FileBridge(private val env: BridgeEnv) {

    /** 外置公共存储根，对应旧 getdira() */
    fun getdira(): String = ensureSlash(android.os.Environment.getExternalStorageDirectory().absolutePath)

    /** 应用专属外部目录，对应旧 getdirb() */
    fun getdirb(): String = ensureSlash(env.activity.getExternalFilesDir(null)?.absolutePath
        ?: File(env.activity.filesDir, "external").absolutePath)

    /** 内部数据目录，对应旧 getdirc() */
    fun getdirc(): String = ensureSlash(env.activity.filesDir.absolutePath)

    /** 读文件 Base64，对应 gainfile/getfile */
    fun readBase64(path: String): String? = try {
        val bytes = File(path).readBytes()
        Base64.encodeToString(bytes, Base64.NO_WRAP)
    } catch (e: Exception) {
        null
    }

    /** 写文件（b64 为空则建目录），对应 savefile */
    fun savefile(path: String, b64: String?): Boolean = try {
        if (b64.isNullOrEmpty()) {
            File(path).mkdirs()
        } else {
            val f = File(path)
            f.parentFile?.mkdirs()
            val bytes = Base64.decode(b64, Base64.NO_WRAP)
            FileOutputStream(f, false).use { it.write(bytes) }
        }
        true
    } catch (e: Exception) {
        false
    }

    /** 追加写文件，对应 addfile */
    fun addfile(path: String, b64: String): Boolean = try {
        val f = File(path)
        f.parentFile?.mkdirs()
        val bytes = Base64.decode(b64, Base64.NO_WRAP)
        FileOutputStream(f, true).use { it.write(bytes) }
        true
    } catch (e: Exception) {
        false
    }

    /** 删除文件/目录（递归），对应 awayfile */
    fun awayfile(path: String) {
        try {
            val f = File(path)
            if (f.isDirectory) f.deleteRecursively() else f.delete()
        } catch (_: Exception) {
        }
    }

    /** 列目录：子项以 \ 分隔，目录项以 / 结尾，对应 listfile */
    fun listfile(path: String): String = try {
        val dir = File(path)
        val children = dir.listFiles() ?: return ""
        children.joinToString("\\") { if (it.isDirectory) it.name + "/" else it.name }
    } catch (_: Exception) {
        ""
    }

    /** 目录是否存在，对应 stayfile */
    fun stayfile(path: String): Boolean = try { File(path).let { it.exists() && it.isDirectory } } catch (_: Exception) { false }

    /** 文件字节数，不存在返回 -1，对应 gainsize */
    fun gainsize(path: String): Long = try {
        val f = File(path)
        if (f.exists() && f.isFile) f.length() else -1L
    } catch (_: Exception) {
        -1L
    }

    /** 分块读文件，回调 window[cb](base64, bytesRead, totalSize)，对应 readfileChunk */
    fun readfileChunk(path: String, offset: Int, length: Int, cbName: String) {
        try {
            val raf = RandomAccessFile(File(path), "r")
            raf.use { r ->
                val total = r.length()
                val len = minOf(length.toLong(), total - offset).toInt().coerceAtLeast(0)
                r.seek(offset.toLong())
                val buf = ByteArray(len)
                val read = r.read(buf)
                val actual = if (read < 0) 0 else read
                val b64 = Base64.encodeToString(buf.copyOf(actual), Base64.NO_WRAP)
                env.callback(cbName, env.jsStr(b64), actual.toString(), total.toString())
            }
        } catch (e: Exception) {
            env.callback(cbName, env.jsStr(""), "0", "-1")
        }
    }

    private fun ensureSlash(path: String): String = if (path.endsWith("/")) path else "$path/"
}
