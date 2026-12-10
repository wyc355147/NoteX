/*
 * @file AlbumBridge.kt
 * @description 相册 MediaStore 扫描兼容实现，等价替代 albumPicker.js 的 runJava 脚本。
 *              回调 window.BaiyunStudio.AlbumPicker._cb[cbName](base64Payload)。
 * @version 1.0.0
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

    /** 扫描并在主线程回调插件内部 _cb[cbName](payload) */
    fun scan(cbName: String, limit: Int) {
        scope.launch(Dispatchers.IO) {
            var payload: String
            try {
                val cr = env.activity.contentResolver
                val proj = arrayOf(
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
                        val iPath = cur.getColumnIndexOrThrow(proj[0])
                        val iFolder = cur.getColumnIndexOrThrow(proj[1])
                        val iTime = cur.getColumnIndexOrThrow(proj[2])
                        while (cur.moveToNext() && count < limit) {
                            val p = cur.getString(iPath)
                            if (!p.isNullOrEmpty()) {
                                val o = JSONObject()
                                o.put("path", p)
                                val b = cur.getString(iFolder)
                                o.put("folder", if (b.isNullOrBlank()) "other" else b.trim())
                                o.put("mtime", cur.getLong(iTime) * 1000L)
                                arr.put(o)
                            }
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
            env.eval("try{window.BaiyunStudio&&window.BaiyunStudio.AlbumPicker&&" +
                    "typeof window.BaiyunStudio.AlbumPicker._cb['$cbName']==='function'&&" +
                    "window.BaiyunStudio.AlbumPicker._cb['$cbName'](" + env.jsStr(payload) + ");}catch(e){}")
        }
    }
}
