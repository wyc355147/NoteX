/*
 * @file PickLauncher.kt
 * @description 系统文件选择器与运行时权限申请：pickfile 调起 ACTION_GET_CONTENT，选中后把 URI 落到
 *              应用外部 files 目录并回调 window[cb](selectedPath)；rights 在 Android 9 及以下申请存储权限。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import java.io.File
import java.io.FileOutputStream

object PickLauncher {

    const val REQUEST_PICK = 1001
    const val REQUEST_PERM = 1002
    const val REQUEST_NOTIFY = 1003
    private const val PREF = "notex_bridge"
    private const val KEY_PICK_CB = "pick_cb"
    private const val KEY_PERM_CB = "perm_cb"

    /** 记录本次选择请求的回调名并调起系统选择器 */
    fun pick(activity: Activity, intent: Intent, cbName: String, env: BridgeEnv, initialDir: String) {
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_PICK_CB, cbName).apply()
        // 初始目录：SAF 只接受 content:// 的 EXTRA_INITIAL_URI。
        // 前端传的是文件系统绝对路径（如 /storage/emulated/0/BaiyunStudio.data/CloudNoteX/backup/），
        // 用 Uri.fromFile 会在 Android 7+ 触发 FileUriExposedException 且被系统选择器忽略，
        // 因此这里不设初始目录，交给系统记住上次位置。
        try {
            activity.startActivityForResult(intent, REQUEST_PICK)
        } catch (_: Exception) {
            env.callback(cbName, env.jsStr(""))
        }
    }

    /** 申请存储权限（仅 Android 9 及以下有意义） */
    fun requestPermission(activity: Activity, cbName: String, env: BridgeEnv) {
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_PERM_CB, cbName).apply()
        try {
            activity.requestPermissions(
                arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE),
                REQUEST_PERM
            )
        } catch (_: Exception) {
            env.callback(cbName, "-1")
        }
    }

    /**
     * 申请通知权限（Android 13+ 的 POST_NOTIFICATIONS 是运行时权限）。
     * 不申请的话系统会静默丢弃所有通知——备份完成提示、系统邮件提醒都会失效。
     * 结果不回调前端：前端 notify 本身没有返回值语义，拿不到权限时静默降级即可。
     */
    fun requestNotificationPermission(activity: Activity) {
        if (Build.VERSION.SDK_INT < 33) return
        if (activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        ) return
        try {
            activity.requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_NOTIFY
            )
        } catch (_: Exception) {
        }
    }

    /** 由 MainActivity.onActivityResult 调用；把选中内容复制到应用外部目录并返回绝对路径 */
    fun handleResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
        env: BridgeEnv
    ): Boolean {
        if (requestCode != REQUEST_PICK) return false
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val cb = sp.getString(KEY_PICK_CB, "") ?: ""
        sp.edit().remove(KEY_PICK_CB).apply()
        if (cb.isEmpty()) return true
        var path = ""
        if (resultCode == Activity.RESULT_OK && data?.data != null) {
            path = copyToExternal(activity, data.data!!) ?: ""
        }
        env.callback(cb, env.jsStr(path))
        return true
    }

    /** 由 MainActivity.onRequestPermissionsResult 调用；result: 0=允许 1=拒绝 2=拒绝且不再询问 */
    fun handlePermissionResult(
        activity: Activity,
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
        env: BridgeEnv
    ): Boolean {
        if (requestCode == REQUEST_NOTIFY) {
            // 通知权限结果无需回调前端，仅记录便于排查
            return true
        }
        if (requestCode != REQUEST_PERM) return false
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val cb = sp.getString(KEY_PERM_CB, "") ?: ""
        sp.edit().remove(KEY_PERM_CB).apply()
        if (cb.isEmpty()) return true
        var result = 1
        if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            result = 0
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            permissions.isNotEmpty() && !activity.shouldShowRequestPermissionRationale(permissions[0])
        ) {
            result = 2   // 拒绝且不再询问
        }
        env.callback(cb, result.toString())
        return true
    }

    private fun copyToExternal(activity: Activity, uri: Uri): String? {
        return try {
            val displayName = queryName(activity, uri)
                ?: uri.lastPathSegment?.substringAfterLast('/') ?: "picked"
            val safeName = displayName.replace(Regex("[^A-Za-z0-9._\\-\\u4e00-\\u9fa5]"), "_")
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

    /** 优先取系统提供的真实文件名，取不到再退回 URI 末段 */
    private fun queryName(activity: Activity, uri: Uri): String? = try {
        activity.contentResolver.query(uri, null, null, null, null)?.use { c ->
            val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && c.moveToFirst()) c.getString(idx) else null
        }
    } catch (_: Exception) {
        null
    }
}
