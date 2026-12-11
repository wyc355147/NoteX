/*
 * @file AlbumBridge.kt
 * @description 相册 MediaStore 扫描兼容实现，等价替代 albumPicker.js 的 runJava 脚本。
 *              回调 window.BaiyunStudio.AlbumPicker._cb[cbName](base64Payload)。
 *              v1.2.0 起在扫描前校验媒体读取权限：缺失时发起系统申请，授权后自动续扫。
 * @version 1.2.0
 */
package com.baiyunstudio.notex.bridge

import android.provider.MediaStore
import android.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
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
                val arr = JSONArray()
                var count = 0
                if (cur != null) {
                    try {
                        val iId = cur.getColumnIndexOrThrow(proj[0])
                        val iPath = cur.getColumnIndex(proj[1])
                        val iFolder = cur.getColumnIndex(proj[2])
                        val iTime = cur.getColumnIndex(proj[3])
                        while (cur.moveToNext() && count < limit) {
                            val p = if (iPath >= 0) cur.getString(iPath) else null
                            val id = if (iId >= 0) cur.getLong(iId) else -1L
                            // 只统计真正进入结果的条目，保证返回数量与 limit 语义一致
                            val path = when {
                                !p.isNullOrEmpty() -> p
                                id > 0 -> "content://media/external/images/media/$id"
                                else -> null
                            } ?: continue
                            val o = JSONObject()
                            o.put("path", path)
                            val b = if (iFolder >= 0) cur.getString(iFolder) else null
                            o.put("folder", if (b.isNullOrBlank()) "other" else b.trim())
                            o.put("mtime", if (iTime >= 0) cur.getLong(iTime) * 1000L else 0L)
                            arr.put(o)
                            count++
                        }
                    } finally {
                        cur.close()
                    }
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
