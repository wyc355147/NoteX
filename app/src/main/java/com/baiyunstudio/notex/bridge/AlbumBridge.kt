/*
 * @file AlbumBridge.kt
 * @description 相册 MediaStore 扫描兼容实现，等价替代 albumPicker.js 的 runJava 脚本。
 *              回调 window.BaiyunStudio.AlbumPicker._cb[cbName](base64Payload)。
 *              v1.2.0 起在扫描前校验媒体读取权限：缺失时发起系统申请，授权后自动续扫。
 * @version 1.2.0
 */
package com.baiyunstudio.notex.bridge

import com.baiyunstudio.notex.R
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class AlbumBridge(private val env: BridgeEnv, private val scope: CoroutineScope) {

    /**
     * 权限申请在途时暂存的续扫动作。
     * 保存 cbName 是为了在用户拒绝后仍能回调同一个前端 Promise，
     * 否则前端会一直挂在 await 上等不到结果。
     */
    private var pending: Pair<String, () -> Unit>? = null

    /** 扫描并在主线程回调插件内部 _cb[cbName](payload) */
    fun scan(cbName: String, limit: Int) {
        val activity = env.activity
        if (PickLauncher.hasMediaPermission(activity)) {
            doScan(cbName, limit)
            return
        }
        // 无媒体读取权限：先申请。Android 13+ 需要 READ_MEDIA_IMAGES，
        // Android 10–12 需要 READ_EXTERNAL_STORAGE；缺权限时 MediaStore 查询返回空游标，
        // 用户看到的是"相册里一张照片都没有"，而不是权限提示。
        pending = cbName to { doScan(cbName, limit) }
        if (!PickLauncher.requestMediaPermission(activity)) {
            // 无法申请：权限其实已齐备（理论上被上面拦下），或用户此前选了"不再询问"。
            // 回空列表而非 ERROR，让前端走"暂无图片"的正常空态，而不是弹错误提示。
            pending = null
            deliver(cbName, JSONArray())
        }
    }

    /** 由 MainActivity.onRequestPermissionsResult(REQUEST_MEDIA) 驱动，授权后自动续扫 */
    fun onPermissionResult(granted: Boolean) {
        val p = pending ?: return
        pending = null
        if (granted) {
            p.second.invoke()
        } else {
            deliver(p.first, JSONArray())
        }
    }

    private fun doScan(cbName: String, limit: Int) {
        scope.launch(Dispatchers.IO) {
            var payload: String
            try {
                val cr = env.activity.contentResolver
                // Android 10+ 分区存储下 DATA 列已废弃，可能返回 null；
                // 仍以 DATA 为主（前端按文件路径读图），缺失时用 ID 拼 content:// 兜底
                val proj = arrayOf(
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DATA,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
                    MediaStore.Images.Media.DATE_MODIFIED
                )
                val cur = cr.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI, proj, null, null,
                    MediaStore.Images.Media.DATE_MODIFIED + " DESC"
                )
                val rows = ArrayList<Row>()
                if (cur != null) {
                    try {
                        val iId = cur.getColumnIndexOrThrow(proj[0])
                        val iPath = cur.getColumnIndex(proj[1])
                        val iFolder = cur.getColumnIndex(proj[2])
                        val iTime = cur.getColumnIndex(proj[3])
                        while (cur.moveToNext() && rows.size < limit) {
                            val p = if (iPath >= 0) cur.getString(iPath) else null
                            val id = if (iId >= 0) cur.getLong(iId) else -1L
                            val path = when {
                                !p.isNullOrEmpty() -> p
                                id > 0 -> "content://media/external/images/media/$id"
                                else -> null
                            } ?: continue
                            val b = if (iFolder >= 0) cur.getString(iFolder) else null
                            rows.add(
                                Row(
                                    path,
                                    if (b.isNullOrBlank()) "other" else b.trim(),
                                    if (iTime >= 0) cur.getLong(iTime) * 1000L else 0L
                                )
                            )
                        }
                    } finally {
                        cur.close()
                    }
                }
                // 缩略图：并行生成前 THUMB_LIMIT 张并写入应用缓存目录。
                // 原实现把原图地址直接交给 WebView 解码（单张 5–15MB），一屏十几张就要几秒；
                // 改成交付 320px 小图后，命中缓存时几乎零开销，首次也只是并行采样解码。
                val thumbs = arrayOfNulls<String>(rows.size)
                if (rows.isNotEmpty()) {
                    coroutineScope {
                        rows.take(THUMB_LIMIT).mapIndexed { idx, r ->
                            async {
                                val t = thumbPath(r.path)
                                if (t != null) idx to t else null
                            }
                        }.awaitAll().forEach { p -> if (p != null) thumbs[p.first] = p.second }
                    }
                }
                val arr = JSONArray()
                for (i in rows.indices) {
                    val o = JSONObject()
                    o.put("path", rows[i].path)
                    o.put("folder", rows[i].folder)
                    o.put("mtime", rows[i].mtime)
                    thumbs[i]?.let { o.put("thumb", it) }
                    arr.put(o)
                }
                payload = Base64.encodeToString(
                    arr.toString().toByteArray(Charsets.UTF_8), Base64.NO_WRAP
                )
            } catch (e: Exception) {
                payload = Base64.encodeToString(
                    ("ERROR:" + (e.message ?: "unknown")).toByteArray(Charsets.UTF_8), Base64.NO_WRAP
                )
            }
            emit(cbName, payload)
        }
    }

    /**
     * 原生解码 + 等比压缩，回调 data:image/jpeg;base64,…（失败回 ERROR: 前缀）。
     *
     * 插入图片不再需要把原图整段搬进 WebView 再用 canvas 二次压缩：
     * 相册原图动辄 5–15MB，`gainfile` + canvas 会长时间占住主线程，低端机直接 OOM。
     * 这里在 IO 线程用 inSampleSize 采样解码，只把压缩后的小图交给前端。
     */
    fun readImageScaled(path: String, edge: Int, quality: Int, cbName: String) {
        scope.launch(Dispatchers.IO) {
            val out = try {
                imageToDataUrl(path, edge.coerceIn(160, 4096), quality.coerceIn(30, 100))
            } catch (e: Exception) {
                "ERROR:" + (e.message ?: env.activity.getString(R.string.error_decode_failed))
            }
            emit(cbName, out)
        }
    }

    private fun imageToDataUrl(path: String, edge: Int, quality: Int): String {
        val dst = decodeSampled(path, edge)
            ?: return "ERROR:" + env.activity.getString(R.string.error_cannot_decode_image)
        val bos = ByteArrayOutputStream()
        dst.compress(Bitmap.CompressFormat.JPEG, quality, bos)
        bos.close()
        dst.recycle()
        return "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP)
    }

    /** 采样解码并把长边压到 edge 以内；调用方负责 recycle 返回的位图 */
    private fun decodeSampled(path: String, edge: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openImageStream(path)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        // 先按 2 的幂采样把解码尺寸压到目标长边附近，避免整张大图进内存
        var sample = 1
        val longSide = maxOf(bounds.outWidth, bounds.outHeight)
        while (longSide / (sample * 2) >= edge) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        val src = openImageStream(path)?.use { BitmapFactory.decodeStream(it, null, opts) }
            ?: return null
        val cur = maxOf(src.width, src.height)
        if (cur <= edge) return src
        val s = edge.toFloat() / cur
        val dst = Bitmap.createScaledBitmap(
            src,
            (src.width * s).toInt().coerceAtLeast(1),
            (src.height * s).toInt().coerceAtLeast(1),
            true
        )
        if (dst !== src) src.recycle()
        return dst
    }

    /** 单次扫描最多预生成缩略图的条数：覆盖首屏与常翻的几屏，其余条目仍按原图兜底 */
    private companion object {
        const val THUMB_LIMIT = 150
        const val THUMB_EDGE = 320
    }

    private class Row(val path: String, val folder: String, val mtime: Long)

    /** 缩略图缓存目录：位于 cacheDir，系统空间紧张时会清理，下次扫描自动重建 */
    private val thumbDir: File by lazy {
        File(env.activity.cacheDir, "thumbs").apply { mkdirs() }
    }

    /** 生成（或复用）缩略图并返回绝对路径；失败返回 null，调用方回退原图地址 */
    private fun thumbPath(path: String): String? = try {
        val md5 = MessageDigest.getInstance("MD5").digest(path.toByteArray(Charsets.UTF_8))
        val name = md5.joinToString("") { "%02x".format(it) } + ".jpg"
        val f = File(thumbDir, name)
        if (f.isFile && f.length() > 0) {
            f.absolutePath
        } else {
            val bmp = decodeSampled(path, THUMB_EDGE) ?: return null
            FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.JPEG, 82, it) }
            bmp.recycle()
            if (f.length() > 0) f.absolutePath else null
        }
    } catch (_: Exception) {
        null
    }

    /** 支持普通文件路径与 content:// 内容地址 */
    private fun openImageStream(path: String): java.io.InputStream? = try {
        if (path.startsWith("content://")) {
            env.activity.contentResolver.openInputStream(Uri.parse(path))
        } else {
            java.io.File(path).takeIf { it.isFile }?.inputStream()
        }
    } catch (e: Exception) {
        null
    }

    private fun deliver(cbName: String, arr: JSONArray) {
        emit(
            cbName,
            Base64.encodeToString(arr.toString().toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        )
    }

    private fun emit(cbName: String, payload: String) {
        env.eval(
            "try{window.BaiyunStudio&&window.BaiyunStudio.AlbumPicker&&" +
                    "typeof window.BaiyunStudio.AlbumPicker._cb['$cbName']==='function'&&" +
                    "window.BaiyunStudio.AlbumPicker._cb['$cbName'](" + env.jsStr(payload) + ");}catch(e){}"
        )
    }
}
