/*
 * @file PickLauncher.kt
 * @description 系统文件选择器：pickfile 调起 ACTION_GET_CONTENT，选中后把 URI 落到外部缓存并回调
 *              window[cb](selectedPath)（回调路径形态对齐前端期望的绝对路径）。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.app.Activity
import android.content.Intent
import android.net.Uri
import java.io.File
import java.io.FileOutputStream

object PickLauncher {

    const val REQUEST_PICK = 1001
    private const val PICK_TAG = "notex_pick_cb"

    /** 记录本次请求对应的 JS 回调名，MainActivity.onActivityResult 时取出 */
    fun pick(activity: Activity, intent: Intent, cbName: String, env: BridgeEnv) {
        activity.getSharedPreferences(PICK_TAG, Activity.MODE_PRIVATE)
            .edit().putString("cb", cbName).apply()
        try {
            activity.startActivityForResult(intent, REQUEST_PICK)
        } catch (_: Exception) {
            env.callback(cbName, env.jsStr(""))
        }
    }

    /** 由 MainActivity.onActivityResult 调用；把选中内容复制到外部 files 目录并返回绝对路径 */
    fun handleResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?, env: BridgeEnv): Boolean {
        if (requestCode != REQUEST_PICK) return false
        val cb = activity.getSharedPreferences(PICK_TAG, Activity.MODE_PRIVATE)
            .getString("cb", "") ?: ""
        if (cb.isEmpty()) return true
        var path = ""
        if (resultCode == Activity.RESULT_OK && data?.data != null) {
            path = copyToExternal(activity, data.data!!, data.clipData, env) ?: ""
        }
        env.callback(cb, env.jsStr(path))
        return true
    }

    private fun copyToExternal(activity: Activity, uri: Uri, clip: android.content.ClipData?, env: BridgeEnv): String? {
        return try {
            val displayName = uri.lastPathSegment?.substringAfterLast('/') ?: "picked"
            val safeName = displayName.replace(Regex("[^A-Za-z0-9._-]"), "_")
            val outDir = File(activity.getExternalFilesDir(null), "picked").apply { mkdirs() }
            val out = File(outDir, "${System.currentTimeMillis()}_$safeName")
            activity.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(out).use { output -> input.copyTo(output) }
            } ?: return null
            out.absolutePath
        } catch (_: Exception) {
            null
        }
    }
}
